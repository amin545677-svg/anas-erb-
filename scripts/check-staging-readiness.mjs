#!/usr/bin/env node
'use strict';

// Fail-closed contract preflight for the isolated Firebase Staging financial callables.
// This check intentionally prints no secret values and never contacts Firebase.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const checks = [];
function requireText(file, text, label) {
  const source = read(file);
  const ok = source.includes(text);
  checks.push({ label, file, ok });
  if (!ok) throw new Error('Staging readiness contract failed: ' + label + ' (' + file + ')');
  return source;
}
function requirePattern(file, pattern, label) {
  const source = read(file);
  const ok = pattern.test(source);
  checks.push({ label, file, ok });
  if (!ok) throw new Error('Staging readiness contract failed: ' + label + ' (' + file + ')');
  return source;
}

const functionsIndex = requireText('functions/index.js', 'exports.executeSettlementAllocation', 'Callable is exported');
requireText('functions/index.js', 'exports.postCapitalLedgerOperation', 'Capital ledger callable is exported');
requirePattern('functions/index.js', /exports\.postCapitalLedgerOperation\s*=\s*onCall\(\{\s*\.\.\.CALLABLE_BASE_OPTIONS/, 'Capital ledger callable enforces App Check');
const capitalService = requireText('functions/capital-ledger-service.js', 'db.runTransaction', 'Capital posting uses Firestore transaction');
requireText('functions/capital-ledger-service.js', 'request.auth.uid', 'Capital posting requires Firebase Auth');
requireText('functions/capital-ledger-service.js', 'request.app', 'Capital posting validates App Check context');
requireText('functions/capital-ledger-service.js', 'authorizeFinancialScope', 'Capital posting checks trusted financial grant');
requireText('functions/capital-ledger-service.js', 'capitalLedgerEntries', 'Capital journal entries are immutable server records');
requireText('functions/capital-ledger-service.js', 'Cashbox balance and capital cash control account do not reconcile', 'Capital posting fails closed on cashbox/GL mismatch');
requireText('functions/capital-ledger-service.js', 'Asset and period-close postings are blocked', 'Unintegrated asset and period-close sources remain blocked');
requirePattern('functions/index.js', /CALLABLE_BASE_OPTIONS[\s\S]*?enforceAppCheck:\s*true/, 'Shared callable options enforce App Check');
requirePattern('functions/index.js', /exports\.executeSettlementAllocation\s*=\s*onCall\(\{\s*\.\.\.CALLABLE_BASE_OPTIONS/, 'Settlement allocation uses shared callable options');
const service = requireText('functions/settlement-allocation-service.js', 'db.runTransaction', 'Allocation uses Firestore transaction');
requireText('functions/settlement-allocation-service.js', 'request.auth.uid', 'Allocation requires Firebase Auth');
requireText('functions/settlement-allocation-service.js', 'request.app', 'Allocation validates App Check context');
requireText('functions/settlement-allocation-service.js', 'PERMISSIONS.SETTLEMENT_ALLOCATION', 'Allocation checks financial grant permission');
requireText('functions/settlement-allocation-service.js', 'ReverseLedger.sealSettlementAllocation', 'Allocation seals immutable ledger records');
requireText('functions/settlement-allocation-service.js', "status: 'POSTED'", 'Operation is committed as POSTED');
requireText('functions/settlement-allocation-service.js', 'requestHash', 'Operation idempotency hash is enforced');
requireText('scripts/staging-grant-scope.cjs', 'ANAS_STAGING_STORE_IDS_JSON', 'Staging bootstrap requires explicit store scope');
requireText('scripts/bootstrap-staging-account.mjs', 'tenantId: grantScope.tenantId', 'Bootstrap binds trusted tenant scope');
requireText('scripts/bootstrap-staging-account.mjs', 'storeIds: [...grantScope.storeIds]', 'Bootstrap binds trusted store scope');
requireText('scripts/bootstrap-staging-account.mjs', "verifiedGrant.get('tenantId') !== grantScope.tenantId", 'Bootstrap verifies tenant scope after write');
requireText('scripts/bootstrap-staging-account.mjs', "verifiedGrant.get('storeIds')", 'Bootstrap verifies store scope after write');
requireText('staging/reverse-ledger-gateway.js', 'executeSettlementAllocation', 'Staging gateway exposes allocation callable');
requireText('staging/reverse-ledger-gateway.js', 'httpsCallable', 'Staging gateway uses Firebase callable transport');
const modal = requireText('reverse-ledger/settlement-allocation-modal.js', 'ANASSettlementAllocationServer', 'Allocation modal requires trusted gateway');
requireText('reverse-ledger/settlement-allocation-modal.js', 'gateway.execute(request)', 'Allocation modal invokes callable adapter');
requirePattern('reverse-ledger/settlement-allocation-modal.js', /async function submit\([\s\S]*?gateway\.execute\(request\)/, 'Allocation submit awaits server result');
if (/saveDB\s*\(/.test(modal)) throw new Error('Staging readiness contract failed: modal must not persist allocations through saveDB().');
checks.push({ label: 'Allocation modal has no local saveDB posting', file: 'reverse-ledger/settlement-allocation-modal.js', ok: true });
const deploy = requireText('.github/workflows/deploy-reverse-ledger-functions-staging.yml', 'functions:executeSettlementAllocation', 'Staging deployment allowlists allocation callable');
requireText('.github/workflows/deploy-reverse-ledger-functions-staging.yml', 'functions:postCapitalLedgerOperation', 'Staging deployment allowlists capital ledger callable');
requireText('.github/workflows/deploy-reverse-ledger-functions-staging.yml', 'anas-erp-staging-a25e1', 'Deployment targets isolated Staging project');
const consoleDeploy = requireText('.github/workflows/deploy-reverse-ledger-console-staging.yml', 'FIREBASE_STAGING_WEB_API_KEY', 'Console deploy requires dedicated staging runtime configuration');
const forbiddenBootstrapFallback = 'secrets.FIREBASE_STAGING_SERVICE_ACCOUNT || secrets.FIREBASE_STAGING_BOOTSTRAP_SERVICE_ACCOUNT';
if (deploy.includes(forbiddenBootstrapFallback)) throw new Error('Staging readiness contract failed: bootstrap credential must never be a deployment credential.');
if (consoleDeploy.includes(forbiddenBootstrapFallback)) throw new Error('Staging readiness contract failed: bootstrap credential must never be a console deployment credential.');
checks.push({ label: 'Deployment and bootstrap credentials are isolated', file: '.github/workflows/deploy-reverse-ledger-functions-staging.yml', ok: true });
requireText('scripts/verify-live-staging-e2e.mjs', 'allocationPostedThroughModal: true', 'Live E2E records browser allocation proof');
requireText('tests/reverse_ledger_firestore_emulator.test.js', 'createSettlementHandler', 'Firestore Emulator covers allocation callable');
requireText('tests/reverse_ledger_firestore_emulator.test.js', 'serializes two-device allocation races', 'Firestore Emulator covers concurrent allocation ceiling');
requireText('tests/settlement_allocation_modal_chromium.test.mjs', 'uses the callable', 'Chromium covers allocation modal gateway');
requireText('index.html', 'V42', 'Production shell retains V42 identity');
requireText('index.html', './core/ai-operations-engine.js', 'Offline local operations engine is loaded by the ERP shell');
requireText('core/ai-operations-engine.js', 'function classifyImportRows', 'AI import deduplication engine is available');
requireText('core/ai-operations-engine.js', 'function analyze(data,options)', 'Local stockout and debt-aging engine is available');

const report = {
  ok: true,
  projectId: 'anas-erp-staging-a25e1',
  callable: 'executeSettlementAllocation',
  capitalCallable: 'postCapitalLedgerOperation',
  checks: checks.length,
  passed: checks.filter(x => x.ok).length,
  failed: checks.filter(x => !x.ok).length,
  files: [...new Set(checks.map(x => x.file))],
  indexSha256: crypto.createHash('sha256').update(read('index.html')).digest('hex')
};
process.stdout.write('STAGING_READINESS_REPORT ' + JSON.stringify(report) + '\n');
// Keep this verifier dependency-free so CI can run it before installing emulator tooling.
