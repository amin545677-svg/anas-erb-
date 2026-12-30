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
const { createSaleInvoiceHandler } = require('./sale-invoice-service.js');
const { createRenderServer } = require('./render-http-server.js');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const SECRET_DIRECTORY = '/etc/secrets';

function parseServiceAccount(raw, projectId) {
  let account;
  try { account = JSON.parse(raw); }
  catch (_) { throw new Error('Firebase service-account secret must contain valid JSON.'); }
  if (!account || account.type !== 'service_account' ||
      typeof account.client_email !== 'string' || !account.client_email.trim() ||
      typeof account.private_key !== 'string' || !account.private_key.includes('PRIVATE KEY') ||
      typeof account.project_id !== 'string' || account.project_id !== projectId) {
    throw new Error('Firebase service-account secret is invalid or does not match FIREBASE_PROJECT_ID.');
  }
  return account;
}

function readServiceAccountSecret(env = process.env, fsApi = fs, secretDirectories = [SECRET_DIRECTORY, process.cwd()]) {
  if (String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim()) {
    return parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT_JSON, env.FIREBASE_PROJECT_ID);
  }

  const explicitPath = String(env.FIREBASE_SERVICE_ACCOUNT_FILE || '').trim();
  const directories = [...new Set((Array.isArray(secretDirectories) ? secretDirectories : [secretDirectories])
    .map(value => String(value || '').trim()).filter(Boolean))];
  const candidates = explicitPath ? [explicitPath] : directories.flatMap(directory => {
    try {
      return fsApi.readdirSync(directory).map(name => path.join(directory, name));
    } catch (error) {
      if (error && error.code === 'ENOENT') return [];
      throw new Error('Unable to inspect Render secret files.');
    }
  });

  const matches = [];
  for (const filePath of [...new Set(candidates)]) {
    let raw;
    try {
      const stat = fsApi.statSync(filePath);
      if (!stat.isFile()) continue;
      raw = fsApi.readFileSync(filePath, 'utf8');
    } catch (error) {
      if (explicitPath) throw new Error('Configured Firebase service-account secret file is not readable.');
      continue;
    }
    try {
      const account = parseServiceAccount(raw, env.FIREBASE_PROJECT_ID);
      matches.push(account);
    } catch (_) {
      // Ignore unrelated files; only accept a validated service account for this staging project.
    }
  }
  if (matches.length > 1) throw new Error('Multiple matching Firebase service-account secret files found; set FIREBASE_SERVICE_ACCOUNT_FILE explicitly.');
  return matches[0] || null;
}

function hasGoogleOidcCredentials(env = process.env, fsApi = fs) {
  const provider = String(env.GCP_WORKLOAD_IDENTITY_PROVIDER || '').trim();
  const credentialsPath = String(env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
  if (!provider || !credentialsPath) return false;
  try {
    const config = JSON.parse(fsApi.readFileSync(credentialsPath, 'utf8'));
    return config && config.type === 'external_account' &&
      typeof config.audience === 'string' &&
      config.audience.includes(provider.replace(/^https:\/\/iam\.googleapis\.com\//, ''));
  } catch (_) {
    return false;
  }
}

function getFirebaseCredentialMode(env = process.env, fsApi = fs, secretDirectories = [SECRET_DIRECTORY, process.cwd()]) {
  if (hasGoogleOidcCredentials(env, fsApi)) return 'oidc';
  if (readServiceAccountSecret(env, fsApi, secretDirectories)) return 'service-account-file';
  return 'missing';
}

function getMissingConfiguration(env = process.env, fsApi = fs, secretDirectories = [SECRET_DIRECTORY, process.cwd()]) {
  const required = ['FIREBASE_APP_ID', 'FIREBASE_PROJECT_ID', 'ANAS_ALLOWED_ORIGINS'];
  const missing = required.filter(key => !String(env[key] || '').trim());
  if (getFirebaseCredentialMode(env, fsApi, secretDirectories) === 'missing') {
    missing.push('valid Render Firebase secret file or configured GCP OIDC credentials');
  }
  return missing;
}

function initializeFirebase(env = process.env, fsApi = fs, secretDirectories = [SECRET_DIRECTORY, process.cwd()]) {
  if (getApps().length) return getApps()[0];
  if (hasGoogleOidcCredentials(env)) {
    return initializeApp({ credential: applicationDefault(), projectId: env.FIREBASE_PROJECT_ID });
  }
  const serviceAccount = readServiceAccountSecret(env, fsApi, secretDirectories);
  if (serviceAccount) {
    return initializeApp({ credential: cert(serviceAccount), projectId: env.FIREBASE_PROJECT_ID });
  }
  throw new Error('No valid Firebase staging credentials are configured.');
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
  const postSaleInvoice = createSaleInvoiceHandler({
    db, getUser: uid => auth.getUser(uid), FieldValue, HttpsError, ReverseLedger
  });

  const handlers = {
    executeReverseLedger,
    executeSettlementAllocation,
    createTrustedReverseLedgerBackup: backups.createTrustedReverseLedgerBackup,
    restoreTrustedReverseLedgerBackup: backups.restoreTrustedReverseLedgerBackup,
    postCapitalLedgerOperation,
    postSaleInvoice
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
    process.stderr.write('ANAS ERP financial API startup failed: ' + String(error.message || error) + String.fromCharCode(10));
    process.exitCode = 1;
  });
}

module.exports = {
  getFirebaseCredentialMode,
  getMissingConfiguration,
  hasGoogleOidcCredentials,
  initializeFirebase,
  parseServiceAccount,
  readServiceAccountSecret
};
