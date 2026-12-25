'use strict';

const { initializeApp, getApps, cert, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getAppCheck } = require('firebase-admin/app-check');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const ReverseLedger = require('./lib/reverse-ledger.js');
const { authorizePreparedReverseOperation } = require('./reverse-ledger-adapter.js');
const { createReverseLedgerHandler } = require('./reverse-ledger-service.js');
const { createReverseLedgerBackupHandlers } = require('./reverse-ledger-backup-service.js');
const { createSettlementAllocationHandler } = require('./settlement-allocation-service.js');
const { createCapitalLedgerHandler } = require('./capital-ledger-service.js');
const { createRenderServer } = require('./render-http-server.js');
const http = require('node:http');

function getFirebaseCredentialMode(env = process.env) {
  if (String(env.GCP_WORKLOAD_IDENTITY_PROVIDER || '').trim()) return 'oidc';
  if (String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim()) return 'service-account-json';
  return 'missing';
}

function getMissingConfiguration(env = process.env) {
  const required = ['FIREBASE_APP_ID', 'FIREBASE_PROJECT_ID', 'ANAS_ALLOWED_ORIGINS'];
  const missing = required.filter(key => !String(env[key] || '').trim());
  if (getFirebaseCredentialMode(env) === 'missing') {
    missing.push('GCP_WORKLOAD_IDENTITY_PROVIDER or FIREBASE_SERVICE_ACCOUNT_JSON');
  }
  return missing;
}

function initializeFirebase(env = process.env) {
  if (getApps().length) return getApps()[0];
  const raw = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  // Prefer Render-managed OIDC/ADC whenever configured; retain JSON only as a migration fallback.
  if (String(env.GCP_WORKLOAD_IDENTITY_PROVIDER || '').trim()) {
    return initializeApp({ credential: applicationDefault(), projectId: env.FIREBASE_PROJECT_ID });
  }
  if (raw) {
    let serviceAccount;
    try { serviceAccount = JSON.parse(raw); }
    catch (_) { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON.'); }
    return initializeApp({ credential: cert(serviceAccount), projectId: env.FIREBASE_PROJECT_ID || serviceAccount.project_id });
  }
  return initializeApp({ credential: applicationDefault(), projectId: env.FIREBASE_PROJECT_ID });
}

function startHealthOnlyServer(missingKeys) {
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    if (req.method === 'GET' && req.url === '/healthz') {
      res.writeHead(200);
      return res.end(JSON.stringify({ ok: true, service: 'anas-erp-financial-api', mode: 'staging', financialApiReady: false }));
    }
    res.writeHead(503);
    return res.end(JSON.stringify({ ok: false, error: 'financial_api_not_configured' }));
  });
  const port = Number(process.env.PORT || 10000);
  server.listen(port, '0.0.0.0', () => {
    process.stderr.write('ANAS ERP staging health-only mode; financialApiReady: false; missing configuration keys: ' + missingKeys.join(', ') + String.fromCharCode(10));
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

async function main() {
  if (process.env.ANAS_ENVIRONMENT !== 'staging') {
    throw new Error('This Render service is staging-only. Set ANAS_ENVIRONMENT=staging.');
  }
  const missing = getMissingConfiguration();
  if (missing.length) {
    startHealthOnlyServer(missing);
    return;
  }
  const app = initializeFirebase();
  const auth = getAuth(app);
  const appCheck = getAppCheck(app);
  const db = getFirestore(app);
  const projectId = process.env.FIREBASE_PROJECT_ID || app.options.projectId || '';

  const executeReverseLedger = createReverseLedgerHandler({
    db, getUser: uid => auth.getUser(uid), FieldValue, HttpsError,
    ReverseLedger, authorizePreparedReverseOperation, projectId
  });
  const executeSettlementAllocation = createSettlementAllocationHandler({
    db, getUser: uid => auth.getUser(uid), FieldValue, HttpsError, ReverseLedger
  });
  const backups = createReverseLedgerBackupHandlers({ db, FieldValue, HttpsError, ReverseLedger });
  const postCapitalLedgerOperation = createCapitalLedgerHandler({
    db, getUser: uid => auth.getUser(uid), FieldValue, HttpsError
  });

  const handlers = {
    executeReverseLedger,
    executeSettlementAllocation,
    createTrustedReverseLedgerBackup: backups.createTrustedReverseLedgerBackup,
    restoreTrustedReverseLedgerBackup: backups.restoreTrustedReverseLedgerBackup,
    postCapitalLedgerOperation
  };
  const allowedOrigins = String(process.env.ANAS_ALLOWED_ORIGINS || '')
    .split(',').map(value => value.trim()).filter(Boolean);
  const server = createRenderServer({
    handlers,
    verifyIdToken: token => auth.verifyIdToken(token, true),
    verifyAppCheck: token => appCheck.verifyToken(token),
    expectedAppId: process.env.FIREBASE_APP_ID,
    allowedOrigins
  });
  const port = Number(process.env.PORT || 10000);
  server.listen(port, '0.0.0.0', () => {
    process.stdout.write('ANAS ERP staging financial API listening on ' + port + '; financialApiReady: true' + String.fromCharCode(10));
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write('ANAS ERP financial API startup failed: ' + String(error.message || error) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { getFirebaseCredentialMode, getMissingConfiguration, initializeFirebase };
