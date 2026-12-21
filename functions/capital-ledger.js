'use strict';

const { createHash } = require('node:crypto');

const ACCOUNT = Object.freeze({
  CASH: '1010',
  BANK: '1020',
  INVENTORY: '1300',
  FIXED_ASSETS: '1500',
  OWNER_CAPITAL: '3000',
  OWNER_WITHDRAWALS: '3100',
  RETAINED_EARNINGS: '3200',
  CURRENT_YEAR_RESULT: '3300'
});

const OPERATION_TYPES = Object.freeze([
  'cash_contribution',
  'asset_contribution',
  'owner_withdrawal',
  'capital_reduction',
  'close_profit',
  'close_loss'
]);

function fail(code) {
  const error = new TypeError(code);
  error.code = code;
  throw error;
}

function requiredText(value, code) {
  if (typeof value !== 'string' || !value.trim()) fail(code);
  return value.trim();
}

function assertDate(value) {
  const date = requiredText(value, 'EFFECTIVE_DATE_REQUIRED');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('INVALID_EFFECTIVE_DATE');
  const parsed = new Date(date + 'T00:00:00.000Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    fail('INVALID_EFFECTIVE_DATE');
  }
  return date;
}

function assertAmountCents(value) {
  if (!Number.isSafeInteger(value) || value <= 0) fail('INVALID_AMOUNT_CENTS');
  return value;
}

function line(accountCode, side, amountCents) {
  return Object.freeze({ accountCode, side, amountCents });
}

/**
 * Build a deterministic, balanced journal plan for an owner-capital operation.
 * This function performs no I/O and never mutates source data. Posting,
 * authorization, period locking, balance checks and idempotency reservation
 * must be enforced by the trusted server transaction before persistence.
 */
function createCapitalJournalPlan(input = {}) {
  const operationId = requiredText(input.operationId, 'OPERATION_ID_REQUIRED');
  const tenantId = requiredText(input.tenantId, 'TENANT_ID_REQUIRED');
  const ownerUid = requiredText(input.ownerUid, 'OWNER_UID_REQUIRED');
  const operationType = requiredText(input.operationType, 'OPERATION_TYPE_REQUIRED');
  if (!OPERATION_TYPES.includes(operationType)) fail('UNSUPPORTED_CAPITAL_OPERATION');
  const effectiveDate = assertDate(input.effectiveDate);
  const amountCents = assertAmountCents(input.amountCents);
  const currency = input.currency == null ? 'DZD' : requiredText(input.currency, 'INVALID_CURRENCY');
  if (currency !== 'DZD') fail('UNSUPPORTED_CAPITAL_CURRENCY');

  let lines;
  if (operationType === 'cash_contribution') {
    const source = input.sourceAccount;
    const debit = source === 'bank' ? ACCOUNT.BANK : source === 'cash' ? ACCOUNT.CASH : null;
    if (!debit) fail('INVALID_SOURCE_ACCOUNT');
    lines = [line(debit, 'DEBIT', amountCents), line(ACCOUNT.OWNER_CAPITAL, 'CREDIT', amountCents)];
  } else if (operationType === 'asset_contribution') {
    const asset = input.assetType;
    const debit = asset === 'inventory' ? ACCOUNT.INVENTORY :
      asset === 'fixed_asset' ? ACCOUNT.FIXED_ASSETS : null;
    if (!debit) fail('INVALID_ASSET_TYPE');
    lines = [line(debit, 'DEBIT', amountCents), line(ACCOUNT.OWNER_CAPITAL, 'CREDIT', amountCents)];
  } else if (operationType === 'owner_withdrawal') {
    const source = input.sourceAccount;
    const credit = source === 'bank' ? ACCOUNT.BANK : source === 'cash' ? ACCOUNT.CASH : null;
    if (!credit) fail('INVALID_SOURCE_ACCOUNT');
    lines = [line(ACCOUNT.OWNER_WITHDRAWALS, 'DEBIT', amountCents), line(credit, 'CREDIT', amountCents)];
  } else if (operationType === 'capital_reduction') {
    const destination = input.destinationAccount;
    const credit = destination === 'bank' ? ACCOUNT.BANK : destination === 'cash' ? ACCOUNT.CASH : null;
    if (!credit) fail('INVALID_DESTINATION_ACCOUNT');
    lines = [line(ACCOUNT.OWNER_CAPITAL, 'DEBIT', amountCents), line(credit, 'CREDIT', amountCents)];
  } else if (operationType === 'close_profit') {
    lines = [line(ACCOUNT.CURRENT_YEAR_RESULT, 'DEBIT', amountCents), line(ACCOUNT.RETAINED_EARNINGS, 'CREDIT', amountCents)];
  } else {
    lines = [line(ACCOUNT.RETAINED_EARNINGS, 'DEBIT', amountCents), line(ACCOUNT.CURRENT_YEAR_RESULT, 'CREDIT', amountCents)];
  }

  const debitCents = lines.filter(x => x.side === 'DEBIT').reduce((sum, x) => sum + x.amountCents, 0);
  const creditCents = lines.filter(x => x.side === 'CREDIT').reduce((sum, x) => sum + x.amountCents, 0);
  if (!Number.isSafeInteger(debitCents) || !Number.isSafeInteger(creditCents) ||
      debitCents <= 0 || debitCents !== creditCents) fail('UNBALANCED_JOURNAL');

  const canonical = JSON.stringify({
    tenantId, ownerUid, operationType, effectiveDate, amountCents, currency,
    sourceAccount: input.sourceAccount || null,
    destinationAccount: input.destinationAccount || null,
    assetType: input.assetType || null,
    reference: input.reference || null,
    memo: input.memo || null,
    lines
  });
  const requestHash = createHash('sha256').update(canonical).digest('hex');

  return Object.freeze({
    schemaVersion: 1,
    operationId,
    tenantId,
    ownerUid,
    operationType,
    effectiveDate,
    currency,
    amountCents,
    debitCents,
    creditCents,
    requestHash,
    reference: input.reference == null ? null : String(input.reference).trim(),
    memo: input.memo == null ? null : String(input.memo).trim(),
    status: 'PREPARED',
    lines: Object.freeze(lines)
  });
}

module.exports = { ACCOUNT, OPERATION_TYPES, createCapitalJournalPlan };
