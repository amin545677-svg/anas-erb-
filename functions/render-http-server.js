'use strict';

const http = require('node:http');
const { URL } = require('node:url');

const ROUTES = Object.freeze({
  executeReverseLedger: 'executeReverseLedger',
  executeSettlementAllocation: 'executeSettlementAllocation',
  createTrustedReverseLedgerBackup: 'createTrustedReverseLedgerBackup',
  restoreTrustedReverseLedgerBackup: 'restoreTrustedReverseLedgerBackup',
  postCapitalLedgerOperation: 'postCapitalLedgerOperation',
  postSaleInvoice: 'postSaleInvoice'
});
const SAFE_CODES = new Set([
  'unauthenticated', 'permission-denied', 'invalid-argument',
  'failed-precondition', 'already-exists', 'not-found',
  'resource-exhausted', 'unavailable'
]);

function json(res, status, body, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders
  });
  res.end(JSON.stringify(body));
}

function readJson(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        if (!req.__anasTooLarge) {
          req.__anasTooLarge = true;
          reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        }
        return;
      }
      if (!req.__anasTooLarge) chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          return reject(Object.assign(new Error('JSON object required'), { status: 400 }));
        }
        resolve(value);
      } catch (_) {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function createRenderServer({
  handlers,
  verifyIdToken,
  verifyAppCheck,
  allowedOrigins,
  expectedAppId,
  maxBodyBytes = 64 * 1024
}) {
  if (!handlers || typeof verifyIdToken !== 'function' ||
      typeof verifyAppCheck !== 'function' || !Array.isArray(allowedOrigins) ||
      allowedOrigins.length === 0 || allowedOrigins.includes('*') ||
      typeof expectedAppId !== 'string' || !expectedAppId.trim()) {
    throw new Error('Render financial API requires handlers, Firebase verifiers and an explicit origin allowlist.');
  }
  const origins = new Set(allowedOrigins);

  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const cors = {};
    if (origin && origins.has(origin)) {
      cors['access-control-allow-origin'] = origin;
      cors['vary'] = 'Origin';
      cors['access-control-allow-headers'] = 'authorization, content-type, x-firebase-appcheck';
      cors['access-control-allow-methods'] = 'POST, GET, OPTIONS';
    } else if (origin) {
      return json(res, 403, { ok: false, error: 'origin_not_allowed' });
    }

    if (req.method === 'OPTIONS') {
      if (!origin || !origins.has(origin)) return json(res, 403, { ok: false, error: 'origin_not_allowed' });
      res.writeHead(204, cors);
      return res.end();
    }

    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/healthz') {
      return json(res, 200, { ok: true, service: 'anas-erp-financial-api', mode: 'staging', financialApiReady: true }, cors);
    }

    if (req.method !== 'POST') {
      res.setHeader('allow', 'GET, POST, OPTIONS');
      return json(res, 405, { ok: false, error: 'method_not_allowed' }, cors);
    }

    const match = /^\\/v1\\/financial\\/([A-Za-z][A-Za-z0-9]+)$/.exec(url.pathname);
    const handlerName = match && ROUTES[match[1]];
    if (!handlerName || typeof handlers[handlerName] !== 'function') {
      return json(res, 404, { ok: false, error: 'route_not_found' }, cors);
    }

    const authHeader = req.headers.authorization || '';
    const bearer = /^Bearer\\s+(.+)$/i.exec(authHeader);
    const appCheckToken = req.headers['x-firebase-appcheck'];
    if (!bearer || !appCheckToken || typeof appCheckToken !== 'string') {
      return json(res, 401, { ok: false, error: 'authentication_required' }, cors);
    }

    try {
      const [decodedIdToken, decodedAppCheck] = await Promise.all([
        verifyIdToken(bearer[1]),
        verifyAppCheck(appCheckToken)
      ]);
      if (!decodedIdToken || !decodedIdToken.uid || !decodedAppCheck) {
        return json(res, 401, { ok: false, error: 'invalid_firebase_credentials' }, cors);
      }
      if (decodedAppCheck.appId !== expectedAppId) {
        return json(res, 403, { ok: false, error: 'app_check_app_mismatch' }, cors);
      }
      if (String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
        return json(res, 415, { ok: false, error: 'application_json_required' }, cors);
      }
      const data = await readJson(req, maxBodyBytes);
      const result = await handlers[handlerName]({
        auth: { uid: decodedIdToken.uid, token: decodedIdToken },
        app: decodedAppCheck,
        data
      });
      return json(res, 200, { ok: true, result }, cors);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      const status = error && error.status === 413 ? 413 :
        error && error.status === 400 ? 400 :
        error && SAFE_CODES.has(String(error.code)) ?
          (error.code === 'unauthenticated' ? 401 :
           error.code === 'permission-denied' ? 403 :
           error.code === 'not-found' ? 404 :
           error.code === 'resource-exhausted' ? 429 : 400) : 500;
      const code = error && SAFE_CODES.has(String(error.code)) ? error.code :
        status === 413 ? 'request_too_large' : status === 400 ? 'invalid_request' : 'internal';
      const message = status === 500 ? 'Financial operation failed.' :
        String(error && error.message || code).slice(0, 240);
      return json(res, status, { ok: false, error: code, message }, cors);
    }
  });
}

module.exports = Object.freeze({ ROUTES, createRenderServer });
