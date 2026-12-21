'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCapitalLedgerHandler } = require('../functions/capital-ledger-service.js');

class TestHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const timestamp = () => 'SERVER_TIMESTAMP';
function createHarness(seed = {}) {
  const records = new Map(Object.entries(seed));
  const db = {
    collection(name) { return { doc(id) { return { path: name + '/' + id }; } }; },
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        async getAll(...refs) {
          return refs.map(ref => {
            const value = records.get(ref.path);
            return { exists: value !== undefined, data: () => value === undefined ? undefined : structuredClone(value) };
          });
        },
        create(ref, data) { writes.push({ kind: 'create', path: ref.path, data: structuredClone(data) }); },
        update(ref, data) { writes.push({ kind: 'update', path: ref.path, data: structuredClone(data) }); }
      };
      const result = await callback(tx);
      for (const write of writes) {
        if (write.kind === 'create') {
          if (records.has(write.path)) throw new Error('ALREADY_EXISTS');
          records.set(write.path, write.data);
        } else {
          if (!records.has(write.path)) throw new Error('NOT_FOUND');
          records.set(write.path, { ...records.get(write.path), ...write.data });
        }
      }
      return result;
    }
  };
  const handler = createCapitalLedgerHandler({
    db, getUser: async uid => ({ uid, disabled: false, displayName: 'Test Owner' }),
    FieldValue: { serverTimestamp: timestamp }, HttpsError: TestHttpsError
  });
  const invoke = data => handler({ auth: { uid: 'owner-1' }, app: { appId: 'test-app' }, data });
  return { records, invoke, handler };
}
function seedBase({ permissions = ['capital.contribute'], cashDebit = 100000, cashCredit = 0,
  capitalDebit = 0, capitalCredit = 500000, resultDebit = 0, resultCredit = 0 } = {}) {
  const tenantId = 'TENANT-A', id = suffix => tenantId + '__' + suffix;
  return {
    'reverseLedgerGrants/owner-1': { uid: 'owner-1', tenantId, status: 'ACTIVE', schemaVersion: 1, permissions, storeIds: [] },
    ['capitalLedgerPeriods/' + id('FY-2026')]: { tenantId, periodId: 'FY-2026', status: 'OPEN' },
    ['capitalLedgerAccounts/' + id('1010')]: { tenantId, accountCode: '1010', currency: 'DZD', normalBalance: 'DEBIT', debitCents: cashDebit, creditCents: cashCredit },
    ['capitalLedgerAccounts/' + id('1020')]: { tenantId, accountCode: '1020', currency: 'DZD', normalBalance: 'DEBIT', debitCents: 0, creditCents: 0 },
    ['capitalLedgerAccounts/' + id('1300')]: { tenantId, accountCode: '1300', currency: 'DZD', normalBalance: 'DEBIT', debitCents: 0, creditCents: 0 },
    ['capitalLedgerAccounts/' + id('1500')]: { tenantId, accountCode: '1500', currency: 'DZD', normalBalance: 'DEBIT', debitCents: 0, creditCents: 0 },
    ['capitalLedgerAccounts/' + id('3000')]: { tenantId, accountCode: '3000', currency: 'DZD', normalBalance: 'CREDIT', debitCents: capitalDebit, creditCents: capitalCredit },
    ['capitalLedgerAccounts/' + id('3100')]: { tenantId, accountCode: '3100', currency: 'DZD', normalBalance: 'DEBIT', debitCents: 0, creditCents: 0 },
    ['capitalLedgerAccounts/' + id('3200')]: { tenantId, accountCode: '3200', currency: 'DZD', normalBalance: 'CREDIT', debitCents: 0, creditCents: 0 },
    ['capitalLedgerAccounts/' + id('3300')]: { tenantId, accountCode: '3300', currency: 'DZD', normalBalance: 'CREDIT', debitCents: resultDebit, creditCents: resultCredit }
  };
}
const baseRequest = overrides => ({
  operationId: 'CAP-OP-00000001', periodId: 'FY-2026', operationType: 'cash_contribution',
  effectiveDate: '2026-12-22', amountCents: 2500, sourceAccount: 'cash',
  reason: 'Owner contribution', ...overrides
});

test('posts balanced cash contribution atomically and returns stable idempotent replay', async () => {
  const h = createHarness(seedBase());
  const first = await h.invoke(baseRequest());
  assert.equal(first.status, 'POSTED');
  assert.equal(first.debitCents, first.creditCents);
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__1010').debitCents, 102500);
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__3000').creditCents, 502500);
  assert.equal(h.records.get('capitalLedgerEntries/TENANT-A__CAP-OP-00000001__0').amountCents, 2500);
  assert.deepEqual(await h.invoke(baseRequest()), first);
});

test('rejects operation ID reuse with changed financial intent without mutating balances', async () => {
  const h = createHarness(seedBase());
  await h.invoke(baseRequest());
  const before = h.records.get('capitalLedgerAccounts/TENANT-A__1010').debitCents;
  await assert.rejects(() => h.invoke(baseRequest({ amountCents: 3000 })), e => e.code === 'already-exists');
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__1010').debitCents, before);
});

test('denies users without the exact capital permission', async () => {
  const h = createHarness(seedBase({ permissions: ['capital.read'] }));
  await assert.rejects(() => h.invoke(baseRequest()), e => e.code === 'permission-denied');
});

test('denies client-supplied tenant or owner identity', async () => {
  const h = createHarness(seedBase());
  await assert.rejects(() => h.invoke(baseRequest({ tenantId: 'TENANT-B' })), e => e.code === 'permission-denied');
  await assert.rejects(() => h.invoke(baseRequest({ ownerUid: 'someone-else' })), e => e.code === 'permission-denied');
});

test('rejects insufficient cash for owner withdrawal without changing ledger documents', async () => {
  const h = createHarness(seedBase({ permissions: ['capital.withdraw'], cashDebit: 100, cashCredit: 0 }));
  await assert.rejects(() => h.invoke(baseRequest({ operationType: 'owner_withdrawal', sourceAccount: 'cash', amountCents: 101 })), e => e.code === 'failed-precondition');
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__1010').debitCents, 100);
});

test('rejects capital reduction above the trusted capital account balance', async () => {
  const h = createHarness(seedBase({ permissions: ['capital.reduce'], capitalDebit: 0, capitalCredit: 500 }));
  await assert.rejects(() => h.invoke(baseRequest({ operationType: 'capital_reduction', destinationAccount: 'cash', amountCents: 501 })), e => e.code === 'failed-precondition');
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__3000').creditCents, 500);
});

test('requires a provisioned chart account and never fabricates opening balances', async () => {
  const seed = seedBase(); delete seed['capitalLedgerAccounts/TENANT-A__3000'];
  const h = createHarness(seed);
  await assert.rejects(() => h.invoke(baseRequest()), e => e.code === 'failed-precondition');
  assert.equal([...h.records.keys()].filter(key => key.startsWith('capitalLedgerEntries/')).length, 0);
});

test('rejects closed financial periods', async () => {
  const seed = seedBase(); seed['capitalLedgerPeriods/TENANT-A__FY-2026'].status = 'CLOSED';
  const h = createHarness(seed);
  await assert.rejects(() => h.invoke(baseRequest()), e => e.code === 'failed-precondition');
});

test('period close derives profit from trusted current-year result and closes period', async () => {
  const h = createHarness(seedBase({ permissions: ['capital.close_period'], resultDebit: 100, resultCredit: 900 }));
  const request = baseRequest({ operationType: 'close_profit' }); delete request.amountCents;
  const result = await h.invoke(request);
  assert.equal(result.amountCents, 800);
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__3300').debitCents, 900);
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__3300').creditCents, 900);
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__3200').creditCents, 800);
  assert.equal(h.records.get('capitalLedgerPeriods/TENANT-A__FY-2026').status, 'CLOSED');
});

test('requires App Check and authenticated Firebase identity', async () => {
  const h = createHarness(seedBase());
  await assert.rejects(() => h.handler({ data: baseRequest() }), e => e.code === 'unauthenticated');
  await assert.rejects(() => h.handler({ auth: { uid: 'owner-1' }, data: baseRequest() }), e => e.code === 'failed-precondition');
});
