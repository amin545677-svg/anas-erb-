const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

const html = fs.readFileSync('index.html', 'utf8');
const expenseRuntime = fs.readFileSync('expense-ledger-runtime.js', 'utf8');
const builder = fs.readFileSync('scripts/build-staging-hosting.mjs', 'utf8');
const helperStart = html.indexOf('const ANAS_QTY_SCALE = 1000000;');
const helperEnd = html.indexOf('function updatePaymentMethodFromAmount()', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'integer-centime helpers must be present and isolatable');
const helperSource = html.slice(helperStart, helperEnd);
const start = expenseRuntime.indexOf('async function submitExpenseOperation() {');
const end = expenseRuntime.indexOf('function renderExpenseLedger() {', start + 20);
assert.ok(start >= 0 && end > start, 'async submitExpenseOperation must be present and isolatable');
const source = helperSource + expenseRuntime.slice(start, end);
const fixedNow = 1234567890123;
class FixedDate extends Date {
  static now() { return fixedNow; }
  constructor(...args) { super(...(args.length ? args : [fixedNow])); }
}
async function runExpense({ expenses = [], math = Math, saveResult = true, durableResults = null, amount = '10', cash = 100, confirmResult = true, openingInput = '0', paymentMethod = 'cash', auditThrows = false } = {}) {
  const alerts = [];
  let saves = 0;
  const fields = {
    expAmountInput: { value: amount, focus() {} },
    expDescInput: { value: 'Test expense' },
    expAccountInput: { value: 'General' },
    expPaymentMethod: { value: paymentMethod }
  };
  const appData = { caisseBalance: cash, expenses: expenses.map(x => ({ ...x })) };
  const context = {
    AppData: appData,
    document: { getElementById: id => fields[id] || null },
    alert: message => alerts.push(String(message)),
    confirm: message => { alerts.push('CONFIRM: ' + String(message)); return confirmResult; },
    prompt: () => openingInput,
    anasAppendAuditTrailEvent: event => { if (auditThrows) throw new Error('simulated audit ledger failure'); if (!Array.isArray(appData.auditTrail)) appData.auditTrail = []; appData.auditTrail.unshift({ ...event }); },
    saveDB: () => true,
    saveDBDurably: async () => {
      saves++;
      if (!saveResult) throw new Error('simulated IndexedDB write failure');
      return Array.isArray(durableResults) && durableResults.length ? durableResults.shift() : true;
    },
    updateCashUI() {},
    renderExpenseLedger() {},
    Date: FixedDate,
    Math: math,
    Number, String, Object, Array, Set, console
  };
  vm.createContext(context);
  await vm.runInContext(source + '\nsubmitExpenseOperation();', context);
  return { appData, alerts, saves };
}

test('duplicate expense ledger IDs fail closed before IndexedDB writes', async () => {
  const result = await runExpense({ expenses: [{ id: 'EXP-DUP' }, { id: 'EXP-DUP' }] });
  assert.equal(result.saves, 0);
  assert.equal(result.appData.caisseBalance, 100);
  assert.equal(result.appData.expenses.length, 2);
  assert.ok(result.alerts.some(message => message.includes('معرّفات مكررة')));
});

test('generated expense ID collisions are resolved without losing ledger entries', async () => {
  const deterministicMath = Object.create(Math);
  deterministicMath.random = () => 0.5;
  const baseId = 'EXP-' + fixedNow.toString(36).toUpperCase() + '-' + (0.5).toString(36).slice(2, 7).toUpperCase();
  const result = await runExpense({ expenses: [{ id: baseId, amt: 1 }], math: deterministicMath });
  assert.equal(result.saves, 1);
  assert.equal(result.appData.expenses.length, 2);
  assert.equal(result.appData.expenses[1].id, baseId + '-1');
  assert.equal(new Set(result.appData.expenses.map(x => x.id)).size, 2);
  assert.equal(result.appData.caisseBalance, 90);
});

test('fractional cash expense settles exactly in integer centimes after durable save', async () => {
  const result = await runExpense({ amount: '0.1', cash: 100.1 });
  assert.equal(result.saves, 1);
  assert.equal(result.appData.caisseBalance, 100);
  assert.equal(result.appData.expenses[0].amt, 0.1);
});

test('empty-cashbox expense can be recorded as pending driver advance without cash deduction', async () => {
  const result = await runExpense({ amount: '2000', cash: 0, confirmResult: true });
  assert.equal(result.saves, 1);
  assert.equal(result.appData.caisseBalance, 0);
  assert.equal(result.appData.expenses.length, 1);
  assert.equal(result.appData.expenses[0].paymentMethod, 'driver_advance');
  assert.equal(result.appData.expenses[0].settlementStatus, 'pending');
  assert.equal(result.appData.cashMovements, undefined);
});

test('explicit driver-advance selection saves with zero cash and creates no cash movement', async () => {
  const result = await runExpense({ amount: '2000', cash: 0, paymentMethod: 'driver_advance' });
  assert.equal(result.saves, 1);
  assert.equal(result.appData.caisseBalance, 0);
  assert.equal(result.appData.expenses[0].paymentMethod, 'driver_advance');
  assert.equal(result.appData.expenses[0].settlementStatus, 'pending');
  assert.equal(result.appData.cashMovements, undefined);
  assert.equal(result.alerts.some(message => message.startsWith('CONFIRM:')), false);
});

test('cash expense can be funded by an auditable opening-balance movement', async () => {
  const result = await runExpense({ amount: '2000', cash: 0, confirmResult: false, openingInput: '2000' });
  assert.equal(result.saves, 1);
  assert.equal(result.appData.caisseBalance, 0);
  assert.equal(result.appData.expenses.length, 1);
  assert.equal(result.appData.expenses[0].paymentMethod, 'cash');
  assert.equal(result.appData.expenses[0].settlementStatus, 'settled');
  assert.equal(result.appData.cashMovements.length, 2, 'opening balance and cash expense must each have their own ledger row');
  const opening = result.appData.cashMovements.find(row => row.referenceType === 'opening_balance');
  const expense = result.appData.cashMovements.find(row => row.referenceType === 'expense');
  assert.ok(opening);
  assert.equal(opening.amount, 2000);
  assert.ok(expense);
  assert.equal(expense.amount, 2000);
  assert.equal(expense.balanceBeforeCentimes, 200000);
  assert.equal(expense.balanceAfterCentimes, 0);
});

test('failed durable expense save restores the cashbox and both ledgers', async () => {
  const result = await runExpense({ amount: '25', cash: 100, saveResult: false });
  assert.equal(result.appData.caisseBalance, 100);
  assert.equal(result.appData.expenses.length, 0);
  assert.equal(result.saves, 2, 'one failed write plus one rollback attempt must be awaited');
  assert.ok(result.alerts.some(message => message.includes('التخزين الدائم')));
});

test('false durable ACK rejects the expense and persists the restored financial snapshot', async () => {
  const result = await runExpense({ amount: '25', cash: 100, durableResults: [false, true] });
  assert.equal(result.appData.caisseBalance, 100, 'false durable ACK must restore the original cashbox balance');
  assert.equal(result.appData.expenses.length, 0, 'false durable ACK must not leave a successful expense');
  assert.equal(result.saves, 2, 'the rejected expense and restored snapshot must each reach the durable boundary');
  assert.ok(result.alerts.some(message => message.includes('التخزين الدائم')));
  assert.equal(result.alerts.some(message => message.includes('تم تسجيل المصروف بنجاح')), false,
    'a false durable acknowledgement must never display success');
});

test('expense ledger screen is injected into the staging shell and refreshes from AppData', () => {
  for (const id of ['expenseLedgerPanel','expenseLedgerRows','expenseLedgerSearch','expenseLedgerMethod','expenseLedgerStatus','expenseLedgerFrom','expenseLedgerTo']) {
    assert.ok(builder.includes(id), 'staging builder must inject ' + id);
  }
  assert.ok(builder.includes("if(viewName === 'expenses') renderExpenseLedger();"));
  assert.ok(builder.includes('<script src="./expense-ledger-runtime.js"></script>'));
  assert.ok(builder.includes("'expense-ledger-runtime.js'"));
});

test('expense ledger renderer filters by payment method and settlement status and totals in integer centimes', () => {
  const start = expenseRuntime.indexOf('function renderExpenseLedger() {');
  const end = expenseRuntime.indexOf('root.submitExpenseOperation', start);
  assert.ok(start >= 0 && end > start);
  const fields = {
    expenseLedgerRows: { innerHTML: '' }, expenseLedgerSummary: { innerHTML: '' },
    expenseLedgerSearch: { value: '' }, expenseLedgerMethod: { value: 'card' },
    expenseLedgerStatus: { value: 'pending' }, expenseLedgerFrom: { value: '' }, expenseLedgerTo: { value: '' }
  };
  const context = {
    AppData: { expenses: [
      { id: 'E-CASH', desc: 'Fuel', account: 'Transport', amt: 100, paymentMethod: 'cash', settlementStatus: 'settled', date: '2026-12-01' },
      { id: 'E-CARD', desc: 'Internet', account: 'Office', amt: 25.50, paymentMethod: 'card', settlementStatus: 'pending', date: '2026-12-02' }
    ] },
    document: { getElementById: id => fields[id] || null },
    anasToCents: value => Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) : NaN,
    anasEscapeHTML: value => String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])),
    reportParseDate: value => { const date = new Date(value); return Number.isNaN(date.getTime()) ? null : date; },
    reportLocalDateValue: date => date.getFullYear() + '-' + String(date.getMonth()+1).padStart(2,'0') + '-' + String(date.getDate()).padStart(2,'0'),
    Date, BigInt, Number, String, Array, Object, console
  };
  vm.createContext(context);
  vm.runInContext(expenseRuntime.slice(start, end) + '; renderExpenseLedger();', context);
  assert.match(fields.expenseLedgerRows.innerHTML, /Internet/);
  assert.doesNotMatch(fields.expenseLedgerRows.innerHTML, /Fuel/);
  assert.match(fields.expenseLedgerSummary.innerHTML, /25,50/);
});

test('expense audit preparation failure rolls back cash, expense and movement mutations', async () => {
  const result = await runExpense({ amount: '25', cash: 100, auditThrows: true });
  assert.equal(result.saves, 0, 'a failed audit append must be rejected before persistence');
  assert.equal(result.appData.caisseBalance, 100);
  assert.equal(result.appData.expenses.length, 0);
  assert.equal(result.appData.cashMovements, undefined);
  assert.equal(result.appData.auditTrail, undefined);
  assert.ok(result.alerts.some(message => message.includes('أُعيدت جميع البيانات المالية')));
});
