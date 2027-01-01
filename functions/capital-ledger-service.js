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
function requiredIsoDate(value, label = 'effectiveDate') {
  const date = requiredText(value, label, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('invalid-argument', label + ' must use YYYY-MM-DD.');
  const parsed = new Date(date + 'T00:00:00.000Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    fail('invalid-argument', label + ' is not a valid calendar date.');
  }
  return date;
}
function trustedPeriodDate(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    fail('failed-precondition', label + ' is missing or is not YYYY-MM-DD.');
  }
  const parsed = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    fail('failed-precondition', label + ' is not a valid calendar date.');
  }
  return value;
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
    operationId, periodId, operationType, effectiveDate: requiredIsoDate(input.effectiveDate),
    amountCents: close ? null : input.amountCents,
    sourceAccount: input.sourceAccount || null, destinationAccount: input.destinationAccount || null,
    assetType: input.assetType || null,
    reference: input.reference == null ? null : requiredText(input.reference, 'reference', 160),
    reason, memo: input.memo == null ? null : requiredText(input.memo, 'memo', 500)
  });
}
function requiredAccountCodes(request) {
  if (request.operationType === 'cash_contribution') return [ACCOUNT.CASH, ACCOUNT.OWNER_CAPITAL];
  if (request.operationType === 'owner_withdrawal') return [ACCOUNT.OWNER_WITHDRAWALS, ACCOUNT.CASH];
  if (request.operationType === 'capital_reduction') return [ACCOUNT.OWNER_CAPITAL, ACCOUNT.CASH];
  fail('failed-precondition', 'This capital operation is not enabled until its operational subledger is integrated and reconciled.');
}
function expectedNormalBalance(code) {
  return [ACCOUNT.CASH, ACCOUNT.OWNER_WITHDRAWALS].includes(code) ? 'DEBIT' : 'CREDIT';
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
function currencyToCents(value, label) {
  if (value === null || value === undefined || value === '') fail('failed-precondition', label + ' is missing.');
  const match = String(value).trim().match(/^(0|[1-9][0-9]*)(?:\.([0-9]{1,2}))?$/);
  if (!match) fail('failed-precondition', label + ' is not a valid non-negative DZD amount.');
  const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) fail('failed-precondition', label + ' exceeds the safe range.');
  return Number(cents);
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

    // Only cash movements are enabled until bank, inventory/fixed-asset and
    // income-statement subledgers have explicit atomic integration contracts.
    if ((normalized.operationType === 'cash_contribution' && normalized.sourceAccount !== 'cash') ||
        (normalized.operationType === 'owner_withdrawal' && normalized.sourceAccount !== 'cash') ||
        (normalized.operationType === 'capital_reduction' && normalized.destinationAccount !== 'cash')) {
      throw new HttpsError('failed-precondition', 'Bank movements are blocked until the bank subledger is integrated.');
    }
    if (['asset_contribution','close_profit','close_loss'].includes(normalized.operationType)) {
      throw new HttpsError('failed-precondition', 'Asset and period-close postings are blocked until their source subledgers are integrated and reconciled.');
    }

    const grantRef = db.collection('reverseLedgerGrants').doc(uid);
    const snapshotRef = db.collection('users').doc(uid).collection('snapshots').doc('latest');
    const intentHash = crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
    try {
      return await db.runTransaction(async transaction => {
        const [grantSnap] = await transaction.getAll(grantRef);
        if (!grantSnap.exists) fail('permission-denied', 'No trusted financial authorization grant exists.');
        const grant = grantSnap.data();
        const tenantId = requiredText(grant.tenantId, 'trusted tenantId', 128);
        const action = normalized.operationType === 'cash_contribution' ? 'capital.contribute' :
          normalized.operationType === 'owner_withdrawal' ? 'capital.withdraw' : 'capital.reduce';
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
        const [periodSnap, ...accountAndSnapshot] = await transaction.getAll(periodRef, ...accountRefs, snapshotRef);
        const accountSnaps = accountAndSnapshot.slice(0, accountRefs.length);
        const snapshotSnap = accountAndSnapshot[accountRefs.length];
        if (!periodSnap.exists) fail('failed-precondition', 'The tenant financial period is not configured.');
        const period = periodSnap.data();
        if (period.tenantId !== tenantId || period.periodId !== normalized.periodId || period.status !== 'OPEN') {
          fail('failed-precondition', 'The tenant financial period is not OPEN or its identity is inconsistent.');
        }
        // Period boundaries are trusted server data. Missing or malformed dates fail closed;
        // an OPEN status alone must never authorize backdated or future-dated postings.
        const periodStartDate = trustedPeriodDate(period.startDate, 'Financial period startDate');
        const periodEndDate = trustedPeriodDate(period.endDate, 'Financial period endDate');
        if (periodStartDate > periodEndDate) {
          fail('failed-precondition', 'The tenant financial period date range is reversed.');
        }
        if (normalized.effectiveDate < periodStartDate || normalized.effectiveDate > periodEndDate) {
          fail('failed-precondition', 'The effective date is outside the requested OPEN financial period.');
        }
        if (!snapshotSnap || !snapshotSnap.exists || typeof snapshotSnap.get('payload') !== 'string') {
          fail('failed-precondition', 'A valid owner cloud snapshot is required for cash-integrated capital posting.');
        }
        const snapshotPayload = snapshotSnap.get('payload');
        if (Buffer.byteLength(snapshotPayload, 'utf8') > 700 * 1024) fail('resource-exhausted', 'Cloud snapshot exceeds the 700 KiB transaction safety limit.');
        let state;
        try { state = JSON.parse(snapshotPayload); } catch (_) { fail('failed-precondition', 'Cloud snapshot payload is not valid JSON.'); }
        if (!state || typeof state !== 'object' || Array.isArray(state) || !Array.isArray(state.cashMovements)) {
          fail('failed-precondition', 'Cloud snapshot is missing a valid cash movement ledger.');
        }
        const snapshotCashCents = currencyToCents(state.caisseBalance, 'Cloud cash balance');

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
        const cashAccount = accountByCode.get(ACCOUNT.CASH);
        const ledgerCashCents = cashAccount.debitCents - cashAccount.creditCents;
        if (!Number.isSafeInteger(ledgerCashCents) || ledgerCashCents < 0 || ledgerCashCents !== snapshotCashCents) {
          fail('failed-precondition', 'Cashbox balance and capital cash control account do not reconcile; posting is blocked.');
        }

        const plan = createCapitalJournalPlan({
          operationId: normalized.operationId, tenantId, ownerUid: uid,
          operationType: normalized.operationType, effectiveDate: normalized.effectiveDate,
          amountCents: normalized.amountCents, currency: 'DZD',
          sourceAccount: normalized.sourceAccount, destinationAccount: normalized.destinationAccount,
          reference: normalized.reference, memo: normalized.memo || normalized.reason
        });
        const nextBalances = new Map();
        for (const entry of plan.lines) {
          const current = accountByCode.get(entry.accountCode);
          if (!current) fail('failed-precondition', 'Journal references an unprovisioned chart account.');
          const next = { ...current };
          if (entry.side === 'DEBIT') next.debitCents = safeAdd(next.debitCents, entry.amountCents, 'Debit balance');
          else next.creditCents = safeAdd(next.creditCents, entry.amountCents, 'Credit balance');
          nextBalances.set(entry.accountCode, next);
        }
        const cashNext = nextBalances.get(ACCOUNT.CASH);
        if (cashNext.debitCents < cashNext.creditCents) fail('failed-precondition', 'Insufficient available cash for this capital operation.');
        if (normalized.operationType === 'capital_reduction') {
          const capitalNext = nextBalances.get(ACCOUNT.OWNER_CAPITAL);
          if (capitalNext.creditCents < capitalNext.debitCents) fail('failed-precondition', 'Capital reduction exceeds the posted owner-capital balance.');
        }
        const cashLine = plan.lines.find(entry => entry.accountCode === ACCOUNT.CASH);
        const cashAfterCents = cashLine.side === 'DEBIT'
          ? safeAdd(snapshotCashCents, cashLine.amountCents, 'Cashbox balance')
          : snapshotCashCents - cashLine.amountCents;
        if (!Number.isSafeInteger(cashAfterCents) || cashAfterCents < 0) fail('failed-precondition', 'Cashbox balance would become negative.');

        const movementId = 'CAPCASH-' + crypto.createHash('sha256').update(tenantId + ':' + normalized.operationId).digest('hex').slice(0, 24);
        if (state.cashMovements.some(row => row && String(row.id ?? row.movementId ?? '') === movementId)) {
          fail('already-exists', 'Capital cash movement ID already exists in the cashbox ledger.');
        }
        const movement = {
          id: movementId,
          type: cashLine.side === 'DEBIT' ? 'add' : 'subtract',
          amount: Number((cashLine.amountCents / 100).toFixed(2)),
          description: normalized.operationType === 'cash_contribution' ? 'مساهمة رأس المال' :
            normalized.operationType === 'owner_withdrawal' ? 'مسحوبات المالك' : 'تخفيض رأس المال',
          referenceType: 'manual_adjustment',
          referenceId: null,
          capitalOperationId: normalized.operationId,
          date: normalized.effectiveDate,
          userId: uid,
          userName: authUser.displayName || uid
        };
        state.cashMovements.unshift(movement);
        state.caisseBalance = Number((cashAfterCents / 100).toFixed(2));
        const nextPayload = JSON.stringify(state);
        if (Buffer.byteLength(nextPayload, 'utf8') > 700 * 1024) fail('resource-exhausted', 'Updated cash snapshot exceeds the 700 KiB transaction safety limit.');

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
        transaction.update(snapshotRef, { payload: nextPayload, updatedAt: postedAt,
          lastCapitalOperationId: normalized.operationId });
        const result = Object.freeze({ ok: true, status: 'POSTED', operationId: normalized.operationId,
          tenantId, periodId: normalized.periodId, operationType: normalized.operationType,
          amountCents: normalized.amountCents, debitCents: plan.debitCents,
          creditCents: plan.creditCents, cashMovementId: movementId, entryIds, requestHash: plan.requestHash });
        transaction.create(operationRef, { schemaVersion: 1, tenantId, ownerUid: uid,
          operationId: normalized.operationId, periodId: normalized.periodId,
          operationType: normalized.operationType, intentHash, requestHash: plan.requestHash,
          status: 'POSTED', result, createdAt: postedAt, postedAt });
        return result;
      }, { maxAttempts: 5 });
    } catch (error) { throw mapError(error); }
  };
}

module.exports = Object.freeze({ createCapitalLedgerHandler, normalizeCapitalRequest });
