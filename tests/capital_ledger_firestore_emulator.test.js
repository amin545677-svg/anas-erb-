'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const functionsRequire = createRequire(require.resolve('../functions/package.json'));
const { initializeApp, deleteApp } = functionsRequire('firebase-admin/app');
const { getFirestore, FieldValue } = functionsRequire('firebase-admin/firestore');
const { createCapitalLedgerHandler } = require('../functions/capital-ledger-service.js');

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-anas-erp';
const app = initializeApp({ projectId: PROJECT_ID }, 'capital-ledger-emulator');
const db = getFirestore(app);
after(async () => deleteApp(app));
class TestHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }

const ACCOUNT_CODES = ['1010','3000','3100'];
const accountRef = (tenantId, code) => db.collection('capitalLedgerAccounts').doc(tenantId + '__' + code);
const periodRef = (tenantId, periodId) => db.collection('capitalLedgerPeriods').doc(tenantId + '__' + periodId);
const operationRef = (tenantId, operationId) => db.collection('capitalLedgerOperations').doc(tenantId + '__' + operationId);
const snapshotRef = uid => db.collection('users').doc(uid).collection('snapshots').doc('latest');
function createHandler() {
  return createCapitalLedgerHandler({ db,
    getUser: async uid => ({ uid, disabled: false, displayName: 'Capital Emulator Owner' }),
    FieldValue, HttpsError: TestHttpsError });
}
function request(uid, operationId, overrides = {}) {
  return { auth: { uid }, app: { appId: 'capital-emulator-test' }, data: {
    operationId, periodId: 'FY-2026', operationType: 'cash_contribution',
    effectiveDate: '2026-12-22', amountCents: 2500, sourceAccount: 'cash',
    reason: 'Firestore emulator capital test', ...overrides
  } };
}
async function seed(t, { permissions = ['capital.contribute'], cashDebit = 100000, capitalCredit = 500000 } = {}) {
  const uid = 'cap-' + crypto.randomUUID();
  const tenantId = 'TENANT-' + crypto.randomUUID().replace(/-/g, '');
  const periodId = 'FY-2026';
  await db.collection('reverseLedgerGrants').doc(uid).set({ uid, tenantId, status: 'ACTIVE', schemaVersion: 1, permissions, storeIds: [] });
  await periodRef(tenantId, periodId).set({
    tenantId, periodId, status: 'OPEN',
    startDate: '2026-01-01', endDate: '2026-12-31'
  });
  for (const code of ACCOUNT_CODES) {
    const debitCents = code === '1010' ? cashDebit : 0;
    const creditCents = code === '3000' ? capitalCredit : 0;
    await accountRef(tenantId, code).set({ tenantId, accountCode: code, currency: 'DZD',
      normalBalance: code === '1010' || code === '3100' ? 'DEBIT' : 'CREDIT', debitCents, creditCents });
  }
  await snapshotRef(uid).set({ payload: JSON.stringify({ caisseBalance: Number((cashDebit / 100).toFixed(2)), cashMovements: [] }) });
  t.after(async () => {
    const [entries, ops] = await Promise.all([
      db.collection('capitalLedgerEntries').where('tenantId', '==', tenantId).get(),
      db.collection('capitalLedgerOperations').where('tenantId', '==', tenantId).get()
    ]);
    await Promise.all([
      ...entries.docs.map(doc => doc.ref.delete()),
      ...ops.docs.map(doc => doc.ref.delete()),
      ...ACCOUNT_CODES.map(code => accountRef(tenantId, code).delete()),
      periodRef(tenantId, periodId).delete(),
      db.collection('reverseLedgerGrants').doc(uid).delete(),
      snapshotRef(uid).delete()
    ]);
  });
  return { uid, tenantId };
}

test('Firestore atomically posts journal, cashbox movement, balance and idempotency record', async t => {
  const ctx = await seed(t), operationId = 'CAP-' + crypto.randomUUID(), handler = createHandler();
  const call = request(ctx.uid, operationId);
  const result = await handler(call);
  assert.equal(result.status, 'POSTED');
  assert.equal(result.debitCents, result.creditCents);
  const [cash, capital, operation, entries, snapshot] = await Promise.all([
    accountRef(ctx.tenantId, '1010').get(), accountRef(ctx.tenantId, '3000').get(),
    operationRef(ctx.tenantId, operationId).get(),
    db.collection('capitalLedgerEntries').where('operationId', '==', operationId).get(),
    snapshotRef(ctx.uid).get()
  ]);
  assert.equal(cash.get('debitCents'), 102500);
  assert.equal(capital.get('creditCents'), 502500);
  assert.equal(operation.get('status'), 'POSTED');
  assert.equal(entries.size, 2);
  const state = JSON.parse(snapshot.get('payload'));
  assert.equal(state.caisseBalance, 1025);
  assert.equal(state.cashMovements.length, 1);
  assert.deepEqual(await handler(call), result);
  assert.equal((await db.collection('capitalLedgerEntries').where('operationId', '==', operationId).get()).size, 2);
});

test('concurrent duplicate requests converge to one posting and one cash movement', async t => {
  const ctx = await seed(t), operationId = 'CAP-' + crypto.randomUUID(), handler = createHandler();
  const call = request(ctx.uid, operationId);
  const results = await Promise.all(Array.from({ length: 5 }, () => handler(call)));
  for (const result of results) assert.deepEqual(result, results[0]);
  const [cash, entries, snapshot] = await Promise.all([
    accountRef(ctx.tenantId, '1010').get(),
    db.collection('capitalLedgerEntries').where('operationId', '==', operationId).get(),
    snapshotRef(ctx.uid).get()
  ]);
  assert.equal(cash.get('debitCents'), 102500);
  assert.equal(entries.size, 2);
  assert.equal(JSON.parse(snapshot.get('payload')).cashMovements.length, 1);
});

test('concurrent withdrawals cannot overdraw cashbox or GL cash account', async t => {
  const ctx = await seed(t, { permissions: ['capital.withdraw'], cashDebit: 1000 });
  const handler = createHandler(), first = 'CAP-' + crypto.randomUUID(), second = 'CAP-' + crypto.randomUUID();
  const outcomes = await Promise.allSettled([
    handler(request(ctx.uid, first, { operationType: 'owner_withdrawal', amountCents: 700 })),
    handler(request(ctx.uid, second, { operationType: 'owner_withdrawal', amountCents: 700 }))
  ]);
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(x => x.status === 'rejected').length, 1);
  const [cash, snapshot, entries] = await Promise.all([
    accountRef(ctx.tenantId, '1010').get(), snapshotRef(ctx.uid).get(),
    db.collection('capitalLedgerEntries').where('tenantId', '==', ctx.tenantId).get()
  ]);
  assert.equal(cash.get('debitCents') - cash.get('creditCents'), 300);
  assert.equal(JSON.parse(snapshot.get('payload')).caisseBalance, 3);
  assert.equal(entries.size, 2);
});
