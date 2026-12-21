'use strict';

const crypto = require('node:crypto');
const { ACCOUNT, createCapitalJournalPlan } = require('./capital-ledger.js');
const { authorizeFinancialScope } = require('./lib/user-rbac-bridge.js');

const own = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
function fail(code, message) { const error = new Error(message || code); error.code = code; throw error; }
function requiredText(value, label, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail('invalid-argument', label + ' is invalid');
  return value.trim();
}
function normalizeCapitalRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('invalid-argument', 'Capital operation request is required.');
  if (own(input, 'tenantId') || own(input, 'storeId') || own(input, 'ownerUid')) {
    fail('permission-denied', 'Tenant, store and owner identity are resolved from trusted server context.');
  }
  const allowed = new Set(['operationId','periodId','operationType','effectiveDate','amountCents','sourceAccount','destinationAccount','assetType','reference','reason','memo']);
  const unknown = Object.keys(input).filter(key => !allowed.has(key));
  if (unknown.length) fail('invalid-argument', 'Unsupported capital request fields: ' + unknown.join(', '));
  const operationId = requiredText(input.operationId, 'operationId');
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,159}$/.test(operationId)) fail('invalid-argument', 'operationId format is invalid.');
  const periodId = requiredText(input.periodId, 'periodId', 128);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(periodId)) fail('invalid-argument', 'periodId format is invalid.');
  const operationType = requiredText(input.operationType, 'operationType');
  const reason = requiredText(input.reason, 'reason', 500);
  if (reason.length < 3) fail('invalid-argument', 'A reason of at least three characters is required.');
  const close = operationType === 'close_profit' || operationType === 'close_loss';
  if (close && own(input, 'amountCents')) fail('invalid-argument', 'Period close amount is derived from the trusted result account.');
  if (!close && (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0)) {
    fail('invalid-argument', 'amountCents must be a positive safe integer.');
  }
  return Object.freeze({
    operationId, periodId, operationType, effectiveDate: requiredText(input.effectiveDate, 'effectiveDate', 10),
    amountCents: close ? null : input.amountCents,
    sourceAccount: input.sourceAccount || null, destinationAccount: input.destinationAccount || null,
    assetType: input.assetType || null,
    reference: input.reference == null ? null : requiredText(input.reference, 'reference', 160),
    reason, memo: input.memo == null ? null : requiredText(input.memo, 'memo', 500)
  });
}
function requiredAccountCodes(request) {
  if (request.operationType === 'cash_contribution') return [request.sourceAccount === 'cash' ? ACCOUNT.CASH : ACCOUNT.BANK, ACCOUNT.OWNER_CAPITAL];
  if (request.operationType === 'asset_contribution') return [request.assetType === 'inventory' ? ACCOUNT.INVENTORY : ACCOUNT.FIXED_ASSETS, ACCOUNT.OWNER_CAPITAL];
  if (request.operationType === 'owner_withdrawal') return [ACCOUNT.OWNER_WITHDRAWALS, request.sourceAccount === 'cash' ? ACCOUNT.CASH : ACCOUNT.BANK];
  if (request.operationType === 'capital_reduction') return [ACCOUNT.OWNER_CAPITAL, request.destinationAccount === 'cash' ? ACCOUNT.CASH : ACCOUNT.BANK];
  if (request.operationType === 'close_profit' || request.operationType === 'close_loss') return [ACCOUNT.CURRENT_YEAR_RESULT, ACCOUNT.RETAINED_EARNINGS];
  fail('invalid-argument', 'Unsupported capital operation.');
}
function expectedNormalBalance(code) {
  return [ACCOUNT.CASH, ACCOUNT.BANK, ACCOUNT.INVENTORY, ACCOUNT.FIXED_ASSETS, ACCOUNT.OWNER_WITHDRAWALS].includes(code) ? 'DEBIT' : 'CREDIT';
}
function safeCounter(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) fail('failed-precondition', label + ' is missing or malformed.');
  return value;
}
function safeAdd(a, b, label) {
  const sum = a + b;
  if (!Number.isSafeInteger(sum) || sum < 0) fail('failed-precondition', label + ' exceeds the safe integer range.');
  return sum;
}
function documentId(tenantId, suffix) {
  if (typeof tenantId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(tenantId)) fail('failed-precondition', 'Trusted tenant ID is malformed.');
  return tenantId + '__' + suffix;
}

function createCapitalLedgerHandler({ db, getUser, FieldValue, HttpsError }) {
  function mapError(error) {
    if (error instanceof HttpsError) return error;
    const code = error && error.code;
    if (['unauthenticated','permission-denied','invalid-argument','failed-precondition','already-exists','resource-exhausted'].includes(code)) {
      return new HttpsError(code, String(error.message || code).slice(0, 400));
    }
    return new HttpsError('internal', String(error && error.message || 'Capital posting failed').slice(0, 400));
  }
  return async request => {
    if (!request.auth || !request.auth.uid) throw new HttpsError('unauthenticated', 'A verified Firebase user session is required.');
    if (!request.app) throw new HttpsError('failed-precondition', 'A valid Firebase App Check token is required.');
    let normalized;
    try { normalized = normalizeCapitalRequest(request.data); } catch (error) { throw mapError(error); }
    const uid = request.auth.uid;
    let authUser;
    try { authUser = await getUser(uid); }
    catch (_) { throw new HttpsError('permission-denied', 'Firebase account is unavailable.'); }
    if (!authUser || authUser.disabled) throw new HttpsError('permission-denied', 'Firebase account is disabled or unavailable.');

    const grantRef = db.collection('reverseLedgerGrants').doc(uid);
    const intentHash = crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
    try {
      return await db.runTransaction(async transaction => {
        const [grantSnap] = await transaction.getAll(grantRef);
        if (!grantSnap.exists) fail('permission-denied', 'No trusted financial authorization grant exists.');
        const grant = grantSnap.data();
        const tenantId = requiredText(grant.tenantId, 'trusted tenantId', 128);
        const action = normalized.operationType === 'cash_contribution' || normalized.operationType === 'asset_contribution'
          ? 'capital.contribute'
          : normalized.operationType === 'owner_withdrawal' ? 'capital.withdraw'
            : normalized.operationType === 'capital_reduction' ? 'capital.reduce' : 'capital.close_period';
        try { authorizeFinancialScope({ uid, grant, action, resource: { tenantId }, state: {} }); }
        catch (error) { fail('permission-denied', String(error.message || 'Capital permission denied.')); }

        const operationRef = db.collection('capitalLedgerOperations').doc(documentId(tenantId, normalized.operationId));
        const [operationSnap] = await transaction.getAll(operationRef);
        if (operationSnap.exists) {
          const previous = operationSnap.data();
          if (previous.ownerUid !== uid || previous.tenantId !== tenantId ||
              previous.intentHash !== intentHash || previous.status !== 'POSTED') {
            fail('already-exists', 'Operation ID is already used by a different or incomplete capital operation.');
          }
          return previous.result;
        }

        const periodRef = db.collection('capitalLedgerPeriods').doc(documentId(tenantId, normalized.periodId));
        const codes = requiredAccountCodes(normalized);
        const accountRefs = codes.map(code => db.collection('capitalLedgerAccounts').doc(documentId(tenantId, code)));
        const [periodSnap, ...accountSnaps] = await transaction.getAll(periodRef, ...accountRefs);
        if (!periodSnap.exists) fail('failed-precondition', 'The tenant financial period is not configured.');
        const period = periodSnap.data();
        if (period.tenantId !== tenantId || period.periodId !== normalized.periodId || period.status !== 'OPEN') {
          fail('failed-precondition', 'The tenant financial period is not OPEN or its identity is inconsistent.');
        }

        const accountByCode = new Map();
        for (let index = 0; index < codes.length; index++) {
          const snap = accountSnaps[index], code = codes[index];
          if (!snap.exists) fail('failed-precondition', 'Required chart account ' + code + ' is not provisioned; no opening balance was fabricated.');
          const account = snap.data();
          if (account.tenantId !== tenantId || account.accountCode !== code || account.currency !== 'DZD' ||
              account.normalBalance !== expectedNormalBalance(code)) {
            fail('failed-precondition', 'Chart account ' + code + ' has an invalid tenant, currency or normal-balance contract.');
          }
          accountByCode.set(code, { ref: accountRefs[index],
            debitCents: safeCounter(account.debitCents, 'Account ' + code + ' debitCents'),
            creditCents: safeCounter(account.creditCents, 'Account ' + code + ' creditCents') });
        }

        let amountCents = normalized.amountCents;
        if (normalized.operationType === 'close_profit' || normalized.operationType === 'close_loss') {
          const resultAccount = accountByCode.get(ACCOUNT.CURRENT_YEAR_RESULT);
          const profit = resultAccount.creditCents - resultAccount.debitCents;
          const loss = resultAccount.debitCents - resultAccount.creditCents;
          amountCents = normalized.operationType === 'close_profit' ? profit : loss;
          if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
            fail('failed-precondition', 'Current-year result does not contain the requested profit or loss balance.');
          }
        }

        let plan;
        try {
          plan = createCapitalJournalPlan({ operationId: normalized.operationId, tenantId, ownerUid: uid,
            operationType: normalized.operationType, effectiveDate: normalized.effectiveDate,
            amountCents, currency: 'DZD', sourceAccount: normalized.sourceAccount,
            destinationAccount: normalized.destinationAccount, assetType: normalized.assetType,
            reference: normalized.reference, memo: normalized.memo || normalized.reason });
        } catch (error) { fail('invalid-argument', String(error.message || error)); }

        const nextBalances = new Map();
        for (const entry of plan.lines) {
          const current = accountByCode.get(entry.accountCode);
          if (!current) fail('failed-precondition', 'Journal references an unprovisioned chart account.');
          const next = { ...current };
          if (entry.side === 'DEBIT') next.debitCents = safeAdd(next.debitCents, entry.amountCents, 'Debit balance');
          else next.creditCents = safeAdd(next.creditCents, entry.amountCents, 'Credit balance');
          nextBalances.set(entry.accountCode, next);
        }
        for (const [code, next] of nextBalances) {
          if ([ACCOUNT.CASH, ACCOUNT.BANK].includes(code) && next.debitCents < next.creditCents) {
            fail('failed-precondition', 'Insufficient available balance in cash/bank account ' + code + '.');
          }
          if (code === ACCOUNT.OWNER_CAPITAL && next.creditCents < next.debitCents) {
            fail('failed-precondition', 'Capital reduction exceeds the posted owner-capital balance.');
          }
          if (code === ACCOUNT.CURRENT_YEAR_RESULT && next.debitCents !== next.creditCents) {
            fail('failed-precondition', 'Period closing does not fully settle the current-year result.');
          }
        }

        const postedAt = FieldValue.serverTimestamp(), entryIds = [];
        for (let index = 0; index < plan.lines.length; index++) {
          const line = plan.lines[index], entryId = documentId(tenantId, normalized.operationId + '__' + index);
          entryIds.push(entryId);
          transaction.create(db.collection('capitalLedgerEntries').doc(entryId), {
            schemaVersion: 1, tenantId, ownerUid: uid, operationId: normalized.operationId,
            periodId: normalized.periodId, operationType: normalized.operationType,
            effectiveDate: normalized.effectiveDate, currency: 'DZD', lineIndex: index,
            accountCode: line.accountCode, side: line.side, amountCents: line.amountCents,
            reference: normalized.reference, reason: normalized.reason, memo: normalized.memo, postedAt
          });
        }
        for (const [code, next] of nextBalances) {
          transaction.update(next.ref, { debitCents: next.debitCents, creditCents: next.creditCents,
            updatedAt: postedAt, lastOperationId: normalized.operationId });
        }
        const result = Object.freeze({ ok: true, status: 'POSTED', operationId: normalized.operationId,
          tenantId, periodId: normalized.periodId, operationType: normalized.operationType,
          amountCents, debitCents: plan.debitCents, creditCents: plan.creditCents,
          entryIds, requestHash: plan.requestHash });
        transaction.create(operationRef, { schemaVersion: 1, tenantId, ownerUid: uid,
          operationId: normalized.operationId, periodId: normalized.periodId,
          operationType: normalized.operationType, intentHash, requestHash: plan.requestHash,
          status: 'POSTED', result, createdAt: postedAt, postedAt });
        if (normalized.operationType === 'close_profit' || normalized.operationType === 'close_loss') {
          transaction.update(periodRef, { status: 'CLOSED', closedBy: uid,
            closeOperationId: normalized.operationId, closedAt: postedAt });
        }
        return result;
      }, { maxAttempts: 5 });
    } catch (error) { throw mapError(error); }
  };
}

module.exports = Object.freeze({ createCapitalLedgerHandler, normalizeCapitalRequest });
