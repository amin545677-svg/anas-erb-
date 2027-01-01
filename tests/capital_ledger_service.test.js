'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCapitalLedgerHandler } = require('../functions/capital-ledger-service.js');

class TestHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const timestamp = () => 'SERVER_TIMESTAMP';
function createHarness(seed = {}) {
  const records = new Map(Object.entries(seed));
  const collectionRef = name => ({
    doc(id) {
      const path = name + '/' + id;
      return { path, collection: child => collectionRef(path + '/' + child) };
    }
  });
  const db = {
    collection: collectionRef,
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        async getAll(...refs) {
          return refs.map(ref => {
            const value = records.get(ref.path);
            return { exists: value !== undefined, data: () => value === undefined ? undefined : structuredClone(value),
              get: key => value === undefined ? undefined : value[key] };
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
  capitalDebit = 0, capitalCredit = 500000 } = {}) {
  const tenantId = 'TENANT-A', id = suffix => tenantId + '__' + suffix;
  const snapshot = { caisseBalance: Number(((cashDebit - cashCredit) / 100).toFixed(2)), cashMovements: [] };
  return {
    'reverseLedgerGrants/owner-1': { uid: 'owner-1', tenantId, status: 'ACTIVE', schemaVersion: 1, permissions, storeIds: [] },
    'users/owner-1/snapshots/latest': { payload: JSON.stringify(snapshot) },
    ['capitalLedgerPeriods/' + id('FY-2026')]: { tenantId, periodId: 'FY-2026', status: 'OPEN', startDate: '2026-01-01', endDate: '2026-12-31' },
    ['capitalLedgerAccounts/' + id('1010')]: { tenantId, accountCode: '1010', currency: 'DZD', normalBalance: 'DEBIT', debitCents: cashDebit, creditCents: cashCredit },
    ['capitalLedgerAccounts/' + id('3000')]: { tenantId, accountCode: '3000', currency: 'DZD', normalBalance: 'CREDIT', debitCents: capitalDebit, creditCents: capitalCredit },
    ['capitalLedgerAccounts/' + id('3100')]: { tenantId, accountCode: '3100', currency: 'DZD', normalBalance: 'DEBIT', debitCents: 0, creditCents: 0 }
  };
}
const baseRequest = overrides => ({
  operationId: 'CAP-OP-00000001', periodId: 'FY-2026', operationType: 'cash_contribution',
  effectiveDate: '2026-12-22', amountCents: 2500, sourceAccount: 'cash',
  reason: 'Owner contribution', ...overrides
});

test('rejects missing, malformed and impossible effective dates before financial writes', async () => {
  const h = createHarness(seedBase());
  for (const effectiveDate of [undefined, '', '2026/12/22', '2026-02-31', '2026-12-22T10:00:00Z']) {
    await assert.rejects(() => h.invoke(baseRequest({ effectiveDate })), error => error.code === 'invalid-argument');
  }
  assert.equal([...h.records.keys()].filter(key => key.startsWith('capitalLedgerEntries/')).length, 0);
});

test('posts cash contribution atomically to balanced journal and existing cashbox snapshot', async () => {
  const h = createHarness(seedBase());
  const first = await h.invoke(baseRequest());
  assert.equal(first.status, 'POSTED');
  assert.equal(first.debitCents, first.creditCents);
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__1010').debitCents, 102500);
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__3000').creditCents, 502500);
  assert.equal(h.records.get('capitalLedgerEntries/TENANT-A__CAP-OP-00000001__0').amountCents, 2500);
  const snapshot = JSON.parse(h.records.get('users/owner-1/snapshots/latest').payload);
  assert.equal(snapshot.caisseBalance, 1025);
  assert.equal(snapshot.cashMovements[0].type, 'add');
  assert.equal(snapshot.cashMovements[0].referenceType, 'manual_adjustment');
  assert.equal(snapshot.cashMovements[0].capitalOperationId, 'CAP-OP-00000001');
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

test('rejects insufficient cash without changing the snapshot or account balances', async () => {
  const h = createHarness(seedBase({ permissions: ['capital.withdraw'], cashDebit: 100, cashCredit: 0 }));
  const before = h.records.get('users/owner-1/snapshots/latest').payload;
  await assert.rejects(() => h.invoke(baseRequest({ operationType: 'owner_withdrawal', sourceAccount: 'cash', amountCents: 101 })), e => e.code === 'failed-precondition');
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__1010').debitCents, 100);
  assert.equal(h.records.get('users/owner-1/snapshots/latest').payload, before);
});

test('rejects capital reduction above the trusted capital balance', async () => {
  const h = createHarness(seedBase({ permissions: ['capital.reduce'], capitalDebit: 0, capitalCredit: 500 }));
  await assert.rejects(() => h.invoke(baseRequest({ operationType: 'capital_reduction', destinationAccount: 'cash', amountCents: 501 })), e => e.code === 'failed-precondition');
  assert.equal(h.records.get('capitalLedgerAccounts/TENANT-A__3000').creditCents, 500);
});

test('blocks bank, asset and period-close posting until their subledgers are integrated', async () => {
  const h = createHarness(seedBase({ permissions: ['capital.contribute','capital.close_period'] }));
  await assert.rejects(() => h.invoke(baseRequest({ sourceAccount: 'bank' })), e => e.code === 'failed-precondition');
  await assert.rejects(() => h.invoke(baseRequest({ operationType: 'asset_contribution', assetType: 'inventory' })), e => e.code === 'failed-precondition');
  const close = baseRequest({ operationType: 'close_profit' }); delete close.amountCents;
  await assert.rejects(() => h.invoke(close), e => e.code === 'failed-precondition');
});

test('requires the GL cash account to reconcile with the authoritative cashbox balance', async () => {
  const seed = seedBase();
  seed['users/owner-1/snapshots/latest'].payload = JSON.stringify({ caisseBalance: 999, cashMovements: [] });
  const h = createHarness(seed);
  await assert.rejects(() => h.invoke(baseRequest()), e => e.code === 'failed-precondition');
});

test('rejects a missing cashbox balance instead of assuming zero', async () => {
  const seed = seedBase();
  seed['users/owner-1/snapshots/latest'].payload = JSON.stringify({ cashMovements: [] });
  const h = createHarness(seed);
  await assert.rejects(() => h.invoke(baseRequest()), e => e.code === 'failed-precondition');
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


test('accepts inclusive financial-period start and end dates', async () => {
  for (const effectiveDate of ['2026-01-01', '2026-12-31']) {
    const h = createHarness(seedBase());
    const result = await h.invoke(baseRequest({ effectiveDate }));
    assert.equal(result.status, 'POSTED');
  }
});

test('rejects capital postings before or after the trusted financial period without writes', async () => {
  for (const effectiveDate of ['2025-12-31', '2027-01-01']) {
    const h = createHarness(seedBase());
    await assert.rejects(() => h.invoke(baseRequest({ effectiveDate })),
      error => error.code === 'failed-precondition' && /outside the requested OPEN financial period/.test(error.message));
    assert.equal([...h.records.keys()].filter(key => key.startsWith('capitalLedgerEntries/')).length, 0);
    assert.equal(h.records.has('capitalLedgerOperations/TENANT-A__CAP-OP-00000001'), false);
  }
});

test('rejects missing, malformed, impossible and reversed trusted period boundaries', async () => {
  const invalidPeriods = [
    { tenantId: 'TENANT-A', periodId: 'FY-2026', status: 'OPEN', endDate: '2026-12-31' },
    { tenantId: 'TENANT-A', periodId: 'FY-2026', status: 'OPEN', startDate: '2026-01-01' },
    { tenantId: 'TENANT-A', periodId: 'FY-2026', status: 'OPEN', startDate: '2026/01/01', endDate: '2026-12-31' },
    { tenantId: 'TENANT-A', periodId: 'FY-2026', status: 'OPEN', startDate: '2026-02-30', endDate: '2026-12-31' },
    { tenantId: 'TENANT-A', periodId: 'FY-2026', status: 'OPEN', startDate: '2026-12-31', endDate: '2026-01-01' }
  ];
  for (const period of invalidPeriods) {
    const seed = seedBase();
    seed['capitalLedgerPeriods/TENANT-A__FY-2026'] = period;
    const h = createHarness(seed);
    await assert.rejects(() => h.invoke(baseRequest()), error => error.code === 'failed-precondition');
    assert.equal([...h.records.keys()].filter(key => key.startsWith('capitalLedgerEntries/')).length, 0);
  }
});

test('accepts a real leap-day effective date only when it is inside the trusted period', async () => {
  const seed = seedBase();
  seed['capitalLedgerPeriods/TENANT-A__FY-2026'].startDate = '2024-02-29';
  seed['capitalLedgerPeriods/TENANT-A__FY-2026'].endDate = '2026-12-31';
  const h = createHarness(seed);
  const result = await h.invoke(baseRequest({ effectiveDate: '2024-02-29' }));
  assert.equal(result.status, 'POSTED');
});

test('requires App Check and authenticated Firebase identity', async () => {
  const h = createHarness(seedBase());
  await assert.rejects(() => h.handler({ data: baseRequest() }), e => e.code === 'unauthenticated');
  await assert.rejects(() => h.handler({ auth: { uid: 'owner-1' }, data: baseRequest() }), e => e.code === 'failed-precondition');
});
