'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createRenderServer } = require('../functions/render-http-server.js');

async function withServer(options, run) {
  const server = createRenderServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try { await run('http://127.0.0.1:' + address.port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

function request(base, path, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, base);
    const req = http.request(url, {
      method: options.method || 'GET',
      headers: options.headers || {}
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => body += chunk);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: body ? JSON.parse(body) : null }));
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

const baseOptions = () => ({
  handlers: {
    executeReverseLedger: async req => ({ uid: req.auth.uid, accepted: true }),
    postSaleInvoice: async req => ({ uid: req.auth.uid, operationId: req.data.operationId, status: 'POSTED' })
  },
  verifyIdToken: async token => token === 'valid-id' ? { uid: 'user-1' } : Promise.reject(Object.assign(new Error('bad token'), { code: 'unauthenticated' })),
  verifyAppCheck: async token => token === 'valid-app' ? { appId: 'app-1' } : Promise.reject(Object.assign(new Error('bad app check'), { code: 'permission-denied' })),
  expectedAppId: 'app-1',
  allowedOrigins: ['https://staging.example.test']
});

test('health endpoint is read-only and returns minimal status', async () => {
  await withServer(baseOptions(), async base => {
    const response = await request(base, '/healthz');
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { ok: true, service: 'anas-erp-financial-api', mode: 'staging', financialApiReady: true });
  });
});

test('financial endpoint rejects missing Firebase credentials before handler execution', async () => {
  let called = false;
  const options = baseOptions();
  options.handlers.executeReverseLedger = async () => { called = true; };
  await withServer(options, async base => {
    const response = await request(base, '/v1/financial/executeReverseLedger', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(response.status, 401);
    assert.equal(called, false);
  });
});

test('financial endpoint verifies both ID token and App Check before dispatch', async () => {
  await withServer(baseOptions(), async base => {
    const response = await request(base, '/v1/financial/executeReverseLedger', {
      method: 'POST',
      headers: { authorization: 'Bearer valid-id', 'x-firebase-appcheck': 'valid-app', 'content-type': 'application/json' },
      body: JSON.stringify({ operationId: 'OP-12345678' })
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.result, { uid: 'user-1', accepted: true });
  });
});

test('App Check token must belong to the configured Firebase app', async () => {
  const options = baseOptions();
  options.verifyAppCheck = async () => ({ appId: 'different-app' });
  await withServer(options, async base => {
    const response = await request(base, '/v1/financial/executeReverseLedger', {
      method: 'POST',
      headers: { authorization: 'Bearer valid-id', 'x-firebase-appcheck': 'valid-app', 'content-type': 'application/json' },
      body: '{}'
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error, 'app_check_app_mismatch');
  });
});


test('sale invoice endpoint verifies Firebase credentials and dispatches the trusted handler', async () => {
  await withServer(baseOptions(), async base => {
    const response = await request(base, '/v1/financial/postSaleInvoice', {
      method: 'POST',
      headers: {
        authorization: 'Bearer valid-id',
        'x-firebase-appcheck': 'valid-app',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ operationId: 'SALE-OP-00000001' })
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.result, {
      uid: 'user-1', operationId: 'SALE-OP-00000001', status: 'POSTED'
    });
  });
});

test('unknown routes and unsupported methods are rejected', async () => {
  await withServer(baseOptions(), async base => {
    assert.equal((await request(base, '/v1/financial/notAFunction', { method: 'POST', body: '{}' })).status, 404);
    assert.equal((await request(base, '/v1/financial/executeReverseLedger')).status, 405);
  });
});

test('unlisted browser origins are rejected', async () => {
  await withServer(baseOptions(), async base => {
    const response = await request(base, '/healthz', { headers: { origin: 'https://evil.example' } });
    assert.equal(response.status, 403);
  });
});

test('service refuses wildcard or missing origin allowlists', () => {
  const handlers = {};
  assert.throws(() => createRenderServer({ handlers, verifyIdToken() {}, verifyAppCheck() {}, expectedAppId: 'app-1', allowedOrigins: ['*'] }));
  assert.throws(() => createRenderServer({ handlers, verifyIdToken() {}, verifyAppCheck() {}, expectedAppId: 'app-1', allowedOrigins: [] }));
  assert.throws(() => createRenderServer({ handlers, verifyIdToken() {}, verifyAppCheck() {}, allowedOrigins: ['https://staging.example.test'] }));
});
