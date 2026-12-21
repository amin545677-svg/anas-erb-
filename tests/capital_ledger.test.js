'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ACCOUNT, createCapitalJournalPlan } = require('../functions/capital-ledger.js');

const base = {
  operationId: 'CAP-001',
  tenantId: 'TENANT-A',
  ownerUid: 'OWNER-A',
  effectiveDate: '2026-12-22',
  amountCents: 125050,
  currency: 'DZD'
};
const plan = overrides => createCapitalJournalPlan({ ...base, ...overrides });

test('cash contribution debits cash and credits owner capital in equal cents', () => {
  const result = plan({ operationType: 'cash_contribution', sourceAccount: 'cash' });
  assert.deepEqual(result.lines, [
    { accountCode: ACCOUNT.CASH, side: 'DEBIT', amountCents: 125050 },
    { accountCode: ACCOUNT.OWNER_CAPITAL, side: 'CREDIT', amountCents: 125050 }
  ]);
  assert.equal(result.debitCents, result.creditCents);
  assert.equal(result.status, 'PREPARED');
});

test('bank contribution uses the bank asset account', () => {
  const result = plan({ operationType: 'cash_contribution', sourceAccount: 'bank' });
  assert.equal(result.lines[0].accountCode, ACCOUNT.BANK);
});

test('in-kind inventory contribution debits inventory, not cash', () => {
  const result = plan({ operationType: 'asset_contribution', assetType: 'inventory' });
  assert.equal(result.lines[0].accountCode, ACCOUNT.INVENTORY);
  assert.equal(result.lines[1].accountCode, ACCOUNT.OWNER_CAPITAL);
});

test('fixed asset contribution debits fixed assets', () => {
  const result = plan({ operationType: 'asset_contribution', assetType: 'fixed_asset' });
  assert.equal(result.lines[0].accountCode, ACCOUNT.FIXED_ASSETS);
});

test('owner withdrawal is contra-equity and credits the funding account', () => {
  const result = plan({ operationType: 'owner_withdrawal', sourceAccount: 'bank' });
  assert.equal(result.lines[0].accountCode, ACCOUNT.OWNER_WITHDRAWALS);
  assert.equal(result.lines[0].side, 'DEBIT');
  assert.equal(result.lines[1].accountCode, ACCOUNT.BANK);
  assert.equal(result.lines[1].side, 'CREDIT');
});

test('capital reduction debits capital and credits the paid-out cash account', () => {
  const result = plan({ operationType: 'capital_reduction', destinationAccount: 'cash' });
  assert.equal(result.lines[0].accountCode, ACCOUNT.OWNER_CAPITAL);
  assert.equal(result.lines[1].accountCode, ACCOUNT.CASH);
});

test('profit close transfers current result to retained earnings exactly once per planned operation', () => {
  const result = plan({ operationType: 'close_profit' });
  assert.equal(result.lines[0].accountCode, ACCOUNT.CURRENT_YEAR_RESULT);
  assert.equal(result.lines[0].side, 'DEBIT');
  assert.equal(result.lines[1].accountCode, ACCOUNT.RETAINED_EARNINGS);
  assert.equal(result.lines[1].side, 'CREDIT');
});

test('loss close reduces retained earnings against current year result', () => {
  const result = plan({ operationType: 'close_loss' });
  assert.equal(result.lines[0].accountCode, ACCOUNT.RETAINED_EARNINGS);
  assert.equal(result.lines[1].accountCode, ACCOUNT.CURRENT_YEAR_RESULT);
});

test('same financial intent has deterministic request hash', () => {
  const a = plan({ operationType: 'cash_contribution', sourceAccount: 'cash' });
  const b = plan({ operationType: 'cash_contribution', sourceAccount: 'cash' });
  assert.equal(a.requestHash, b.requestHash);
});

test('changed financial intent changes request hash', () => {
  const a = plan({ operationType: 'cash_contribution', sourceAccount: 'cash' });
  const b = plan({ operationType: 'cash_contribution', sourceAccount: 'bank' });
  assert.notEqual(a.requestHash, b.requestHash);
});

test('rejects zero, negative, fractional-cent and unsafe amounts', () => {
  for (const amountCents of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '1250']) {
    assert.throws(() => plan({ operationType: 'cash_contribution', sourceAccount: 'cash', amountCents }),
      error => error.code === 'INVALID_AMOUNT_CENTS');
  }
});

test('rejects unknown operation and account types', () => {
  assert.throws(() => plan({ operationType: 'manual_journal' }), error => error.code === 'UNSUPPORTED_CAPITAL_OPERATION');
  assert.throws(() => plan({ operationType: 'cash_contribution', sourceAccount: 'wallet' }), error => error.code === 'INVALID_SOURCE_ACCOUNT');
  assert.throws(() => plan({ operationType: 'asset_contribution', assetType: 'goodwill' }), error => error.code === 'INVALID_ASSET_TYPE');
});

test('rejects malformed dates and non-DZD currency', () => {
  assert.throws(() => plan({ operationType: 'cash_contribution', sourceAccount: 'cash', effectiveDate: '2026-02-30' }), error => error.code === 'INVALID_EFFECTIVE_DATE');
  assert.throws(() => plan({ operationType: 'cash_contribution', sourceAccount: 'cash', currency: 'EUR' }), error => error.code === 'UNSUPPORTED_CAPITAL_CURRENCY');
});

test('requires tenant, owner, operation ID and date', () => {
  for (const key of ['tenantId', 'ownerUid', 'operationId', 'effectiveDate']) {
    assert.throws(() => plan({ [key]: '' }));
  }
});

test('does not accept caller-supplied journal lines or allow unbalanced construction', () => {
  const result = plan({ operationType: 'cash_contribution', sourceAccount: 'cash', lines: [{ side: 'CREDIT', amountCents: 1 }] });
  assert.equal(result.lines.length, 2);
  assert.equal(result.debitCents, result.creditCents);
});
