'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildCashLedger, parseCashCentimes } = require('../cashbox-readonly-ledger.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const expenseRuntime = fs.readFileSync(path.join(__dirname, '..', 'expense-ledger-runtime.js'), 'utf8');
const source = fs.readFileSync(path.join(__dirname, '..', 'cashbox-readonly-ledger.js'), 'utf8');

test('index.html loads the standalone read-only cashbox ledger module', () => {
  assert.match(html, /<script\b[^>]*src=["']\.\/?cashbox-readonly-ledger\.js["'][^>]*><\/script>/i);
  assert.equal(typeof buildCashLedger, 'function');
});

test('cash ledger returns centime totals and keeps malformed records visible', () => {
  const result = buildCashLedger([
    { id:'C1', type:'add', amount:10, description:'قبض' },
    { id:'C2', type:'subtract', amount:3, description:'صرف' },
    { id:'BAD', type:'unknown', amount:'x', description:'سجل غير صالح' }
  ]);
  assert.equal(result.total, 3);
  assert.equal(result.invalid, 1);
  assert.equal(result.incoming, 1000);
  assert.equal(result.outgoing, 300);
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows.find(row => !row.valid).description, 'سجل غير صالح');
});

test('cash ledger uses exact centimes and rejects over-precision instead of rounding', () => {
  const result = buildCashLedger([
    { id:'A', type:'add', amount:'0.10' },
    { id:'B', type:'add', amount:'0.20' },
    { id:'C', type:'subtract', amount:'0.10' },
    { id:'BAD-1', type:'add', amount:'1.005' },
    { id:'BAD-2', type:'add', amount:'1e2' },
    { id:'BAD-3', type:'add', amount:'0.001' }
  ]);
  assert.equal(result.incoming, 30);
  assert.equal(result.outgoing, 10);
  assert.equal(result.invalid, 3);
  assert.equal(result.rows.length, 6);
  assert.equal(result.rows.filter(row => !row.valid).length, 3);
});

test('cash ledger filters by type and case-insensitive search without changing source data', () => {
  const movements = [
    { id:'C1', type:'add', amount:10, description:'قبض عميل' },
    { id:'C2', type:'subtract', amount:3, description:'مصاريف نقل' }
  ];
  const before = structuredClone(movements);
  const incoming = buildCashLedger(movements, 'عميل', 'add');
  assert.equal(incoming.rows.length, 1);
  assert.equal(incoming.rows[0].description, 'قبض عميل');
  assert.deepEqual(movements, before);
});

test('renderer is read-only and uses safe text nodes for modern dated ledger cards', () => {
  assert.match(source, /root\.anasRenderCashLedger\s*=\s*renderCashLedgerUI/);
  assert.match(source, /desc\.textContent\s*=\s*row\.description/);
  assert.match(source, /acl-day/);
  assert.match(source, /toLocaleTimeString/);
  assert.match(source, /acl-item/);
  assert.doesNotMatch(source, /innerHTML\s*=/);
  assert.doesNotMatch(source, /AppData\.cashMovements\s*=|AppData\.cashMovements\.push\(|AppData\.cashMovements\.splice\(/);
});

test('expected closing cash includes cash only and excludes non-cash collection channels', () => {
  const { expectedClosingCash } = require('../cashbox-readonly-ledger.js');
  const cashMovements = [
    { id:'CASH-1', type:'add', amount:'12.50', paymentChannel:'cash' },
    { id:'NONCASH-IN-CASH', type:'add', amount:'90.00', paymentChannel:'transfer', cashImpact:false },
    { id:'CASH-2', type:'subtract', amount:'2.00', paymentChannel:'cash' }
  ];
  const bankMovements = [
    { id:'BANK-1', type:'add', amount:'50.00', paymentChannel:'cheque', cashImpact:false },
    { id:'BANK-2', type:'add', amount:'20.00', paymentChannel:'card', cashImpact:false }
  ];
  assert.equal(expectedClosingCash('100.00', cashMovements, bankMovements), 11050);
});


test('daily cash closing reconciles the exact centime balance chain and cash-only movements',()=>{
 const {buildDailyCashClosing}=require('../cashbox-readonly-ledger.js'),day='2026-11-24';
 const rows=[
  {id:'DAY-IN',type:'add',amount:'12.50',date:day+'T09:00:00.000Z',balanceBeforeCentimes:10000,balanceAfterCentimes:11250},
  {id:'DAY-OUT',type:'subtract',amount:'2.00',date:day+'T10:00:00.000Z',balanceBeforeCentimes:11250,balanceAfterCentimes:11050},
  {id:'BANK-IN',type:'add',amount:'90.00',date:day+'T11:00:00.000Z',paymentChannel:'transfer',cashImpact:false}
 ];
 const result=buildDailyCashClosing(rows,day,'110.50');
 assert.equal(result.openingBalanceCentimes,10000);assert.equal(result.incomingCentimes,1250);assert.equal(result.outgoingCentimes,200);
 assert.equal(result.expectedClosingCentimes,11050);assert.equal(result.actualClosingCentimes,11050);assert.equal(result.varianceCentimes,0);
 assert.equal(result.matches,true);assert.equal(result.movementCount,2);
 const mismatch=buildDailyCashClosing(rows,day,'110.49');assert.equal(mismatch.matches,false);assert.equal(mismatch.varianceCentimes,-1);
 assert.throws(()=>buildDailyCashClosing([...rows,{...rows[0]}],day,'110.50'),/مكرر/);
 const broken=rows.map(x=>({...x}));broken[1].balanceBeforeCentimes=11249;
 assert.throws(()=>buildDailyCashClosing(broken,day,'110.50'),/تسلسل/);
});
test('cash operation retry reuses one idempotency key and daily Z close reconciles',async()=>{
 const fields={
  cashAmountInput:{value:'12.50',listeners:{},addEventListener(n,fn){this.listeners[n]=fn;},focus(){}},
  cashDescInput:{value:'تحصيل اختبار',listeners:{},addEventListener(n,fn){this.listeners[n]=fn;}},
  optAddCash:{classList:{contains:()=>true},addEventListener(){}},
  optSubCash:{classList:{contains:()=>false},addEventListener(){}}
 };
 const store=new Map(),localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const ctx={AppData:{caisseBalance:100,cashMovements:[],auditTrail:[],currentUser:{id:'U1',name:'Tester'}},
  document:{getElementById:id=>fields[id]||null,querySelector:()=>null},localStorage,alert(){},updateCashUI(){},
  anasToCents:v=>Math.round(Number(v)*100),anasCentsToCurrency:v=>v/100,saveDB:()=>true,saveDBDurably:async()=>true,
  anasAppendAuditTrailEvent:event=>ctx.AppData.auditTrail.push(event),console:{error(){}}};
 ctx.window=ctx;
 const start=html.indexOf('async function submitCashOperation()'),end=html.indexOf('async function submitExpenseOperation()',start);
 assert.ok(start>=0&&end>start);
 vm.runInNewContext(html.slice(start,end)+'\nthis.submitCashOperation=submitCashOperation;',ctx);
 vm.runInNewContext(source,ctx);
 await ctx.submitCashOperation();
 const firstKey=ctx.AppData.cashMovements[0].idempotencyKey;
 await ctx.submitCashOperation();
 assert.equal(ctx.AppData.cashMovements.length,1);
 assert.equal(ctx.AppData.cashMovements[0].idempotencyKey,firstKey);
 fields.cashAmountInput.listeners.input();fields.cashAmountInput.value='13.00';
 await ctx.submitCashOperation();
 assert.equal(ctx.AppData.cashMovements.length,2);
 assert.notEqual(ctx.AppData.cashMovements[1].idempotencyKey,firstKey);
 const day=new Date().toISOString().slice(0,10);
 assert.equal(ctx.anasBuildCashDailyClosing(ctx.AppData.cashMovements,day,ctx.AppData.caisseBalance).matches,true);
});
test('Z-report consumes daily cash reconciliation and persists the idempotency key',()=>{
 assert.match(html,/anasBuildCashDailyClosing\(AppData\.cashMovements/);assert.match(html,/مطابقة حركات الصندوق ليوم/);
 assert.match(html,/idempotencyKey: cashIdempotencyKey/);assert.match(html,/balanceBeforeCentimes: previousBalanceCents/);
 assert.match(html,/balanceAfterCentimes: nextBalanceCents/);
 assert.match(html,/existingCashOperation = \(Array\.isArray\(AppData\.cashMovements\) \? AppData\.cashMovements : \[\]\)\.find/);
 assert.match(source,/ANAS_CASH_OPERATION_REQUEST_V1/);assert.match(source,/__ANAS_CASH_OPERATION_IDEMPOTENCY_KEY__/);
});

test('cash ledger excludes legacy cheque and transfer entries even if they remain in cashMovements', () => {
  const result = buildCashLedger([
    { id:'CASH', type:'add', amount:12.5, paymentChannel:'cash', cashImpact:true },
    { id:'OLD-TRANSFER', type:'add', amount:90, paymentChannel:'transfer', cashImpact:false },
    { id:'OLD-CHEQUE', type:'add', amount:50, paymentChannel:'cheque', cashImpact:false }
  ]);
  assert.equal(result.total, 1);
  assert.equal(result.incoming, 1250);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].reference, '—');
});


test('cash closing rejects missing or malformed opening balances and unknown cash movements', () => {
  const { expectedClosingCash } = require('../cashbox-readonly-ledger.js');
  assert.throws(() => expectedClosingCash('', [], []), /مفقودة أو غير صالحة/);
  assert.throws(() => expectedClosingCash(undefined, [], []), /مفقودة أو غير صالحة/);
  assert.throws(() => expectedClosingCash('10.00', [{ id:'BAD', amount:'1.00', type:'mystery' }]), /نوع حركة/);
  assert.throws(() => expectedClosingCash('10.00', [{ id:'BAD', amount:'11.00', type:'subtract' }]), /تتجاوز رصيد/);
  assert.equal(expectedClosingCash('10,00', [{ id:'IN', amount:'0,25', type:'add' }]), 1025);
});

test('daily close rejects impossible dates, malformed actual cash and missing prior-day balances', () => {
  const { buildDailyCashClosing } = require('../cashbox-readonly-ledger.js');
  assert.throws(() => buildDailyCashClosing([], '2026-02-30', '10.00'), /تاريخ الإغلاق/);
  assert.throws(() => buildDailyCashClosing([], '2026-11-30', 'not-money'), /غير صالح/);
  const rows = [
    { id:'PRIOR', type:'add', amount:'1.00', date:'2026-11-29', balanceBeforeCentimes:1000, balanceAfterCentimes:null },
    { id:'TODAY', type:'add', amount:'1.00', date:'2026-11-30', balanceBeforeCentimes:2000, balanceAfterCentimes:2100 }
  ];
  assert.throws(() => buildDailyCashClosing(rows, '2026-11-30', '30.00'), /يفتقد رصيداً موثقاً/);
  assert.throws(() => buildDailyCashClosing([
    { id:'BAD-DATE', type:'add', amount:'1.00', date:'2026-02-30', balanceBeforeCentimes:0, balanceAfterCentimes:100 }
  ], '2026-03-01', '1.00'), /تاريخ حركة/);
});


test('cash-paid expense creates exactly one linked cash movement with a reconciled balance chain', async () => {
  const start = expenseRuntime.indexOf('async function submitExpenseOperation()');
  const end = expenseRuntime.indexOf('function renderExpenseLedger()', start);
  assert.ok(start >= 0 && end > start, 'expense operation source must be present');
  const ctx = {
    AppData: { caisseBalance: 100, cashMovements: [], expenses: [], auditTrail: [], currentUser: { id: 'U-CASH', name: 'Cash tester' } },
    document: { getElementById: id => ({
      expAmountInput: { value: '10.25' }, expDescInput: { value: 'اختبار مصروف نقدي' },
      expAccountInput: { value: 'مصاريف اختبار' }, expPaymentMethod: { value: 'cash' }
    })[id] || null },
    anasToCents: value => Math.round(Number(value) * 100),
    anasCentsToCurrency: value => value / 100,
    saveDB: () => true,
    saveDBDurably: async () => true,
    anasAppendAuditTrailEvent: event => ctx.AppData.auditTrail.push(event),
    updateCashUI() {}, renderExpenseLedger() {}, alert() {}, confirm() { throw new Error('unexpected confirmation'); },
    console: { error() {} }
  };
  vm.runInNewContext(expenseRuntime.slice(start, end) + '\nthis.submitExpenseOperation = submitExpenseOperation;', ctx);
  await ctx.submitExpenseOperation();
  assert.equal(ctx.AppData.caisseBalance, 89.75);
  assert.equal(ctx.AppData.expenses.length, 1);
  assert.equal(ctx.AppData.cashMovements.length, 1);
  const movement = ctx.AppData.cashMovements[0];
  assert.equal(movement.type, 'subtract');
  assert.equal(movement.amount, 10.25);
  assert.equal(movement.balanceBeforeCentimes, 10000);
  assert.equal(movement.balanceAfterCentimes, 8975);
  assert.equal(movement.referenceType, 'expense');
  assert.equal(movement.referenceId, ctx.AppData.expenses[0].id);
  assert.equal(movement.idempotencyKey, 'EXPENSE:' + ctx.AppData.expenses[0].id);
  assert.equal(ctx.AppData.auditTrail.length, 1);
  assert.equal(ctx.AppData.auditTrail[0].eventType, 'EXPENSE_COMMITTED');
  const closing = require('../cashbox-readonly-ledger.js').buildDailyCashClosing(
    [{ ...movement, date: new Date().toISOString(), balanceBeforeCentimes: 10000, balanceAfterCentimes: 8975 }],
    new Date().toISOString().slice(0, 10), '89.75'
  );
  assert.equal(closing.matches, true);
});


test('legacy cash-affecting sales, purchases and settlements remain auditable and incomplete chains fail closed', () => {
  const anchors = [
    'تحصيل نقدي من فاتورة البيع',
    'دفع نقدي لفاتورة شراء',
    'تحصيل دين موزع تلقائياً FIFO',
    'تسديد مستحقات المورد'
  ];
  for (const anchor of anchors) {
    const at = html.indexOf(anchor);
    assert.ok(at >= 0, 'missing cash flow: ' + anchor);
    const movementStart = html.lastIndexOf('AppData.cashMovements.', at);
    assert.ok(movementStart >= 0 && at - movementStart < 1800, 'cash movement block not found for ' + anchor);
    const movementEnd = html.indexOf('});', at);
    assert.ok(movementEnd > at, 'cash movement object must close for ' + anchor);
    const block = html.slice(movementStart, movementEnd);
    assert.match(block, /referenceType/);
    assert.match(block, /referenceId/);
    assert.match(block, /date:/);
  }
  const { buildDailyCashClosing } = require('../cashbox-readonly-ledger.js');
  assert.throws(() => buildDailyCashClosing([
    { id:'LEGACY-UNRECONCILED', type:'add', amount:'1.00', date:'2026-11-24T09:00:00.000Z' }
  ], '2026-11-24', '1.00'), /حركة اليوم تفتقد رصيداً موثقاً أو مبلغاً صالحاً/);
});
test('cash balance UI uses a safe centime parser and never renders invalid stored balances as zero', () => {
  assert.match(source, /const balanceCents=parseCashCentimes\(root\.AppData\?\.caisseBalance\)/);
  assert.match(source, /Number\.isSafeInteger\(balanceCents\)/);
  assert.match(source, /رصيد غير صالح/);
  assert.match(source, /minimumFractionDigits:2,maximumFractionDigits:2/);
});


test('cash operation retry guard listens to the actual subtract button id', () => {
  assert.match(source, /'optAddCash','optSubCash'/);
  assert.match(html, /id="optSubCash"/);
  assert.doesNotMatch(source, /optSubtractCash/);
});


test('cash and expense entry paths reject fractions smaller than one centime', () => {
  const { parseCashCentimes } = require('../cashbox-readonly-ledger.js');
  assert.equal(parseCashCentimes('1.005'), null);
  assert.equal(parseCashCentimes('0.001'), null);
  assert.equal(parseCashCentimes('1.01'), 101);
  assert.ok(source.includes("const cents=parseCashCentimes(String(amount?.value??'').trim().replace(',','.'))"));
  assert.ok(source.includes("const expenseCents=parseCashCentimes(String(input?.value??'').trim().replace(',','.'))"));
  assert.match(source, /مبلغ المصروف غير صالح/);
  assert.match(source, /المبلغ غير صالح/);
});


test('duplicate cash IDs remain visible and are excluded from totals', () => {
  const result = buildCashLedger([
    { id: 'DUP-1', type: 'add', amount: 100 },
    { id: 'DUP-1', type: 'add', amount: 100 },
    { id: 'UNIQUE', type: 'subtract', amount: 20 }
  ]);
  assert.equal(result.total, 3);
  assert.equal(result.duplicateCount, 2);
  assert.equal(result.incoming, 0);
  assert.equal(result.outgoing, 2000);
  assert.equal(result.rows.filter(row => row.duplicate).length, 2);
  assert.equal(result.rows.filter(row => row.valid).length, 1);
});

test('duplicate movementId values are detected in legacy cash rows', () => {
  const result = buildCashLedger([
    { movementId: 'LEGACY-1', type: 'add', amount: 10 },
    { movementId: 'LEGACY-1', type: 'add', amount: 10 }
  ]);
  assert.equal(result.duplicateCount, 2);
  assert.equal(result.incoming, 0);
});

test('expected closing cash rejects duplicate movement identities', () => {
  assert.throws(() => expectedClosingCash('100', [
    { id: 'DUP-CASH', type: 'add', amount: '10' },
    { id: 'DUP-CASH', type: 'add', amount: '10' }
  ]), /مكرر/);
});

test('cash ledger sorts valid timestamps newest-first and retains date/time metadata', () => {
  const result = buildCashLedger([
    { id:'OLD', type:'add', amount:5, date:'2026-12-29T08:10:00.000Z' },
    { id:'NEW', type:'subtract', amount:2, date:'2026-12-31T16:45:30.000Z' },
    { id:'MID', type:'add', amount:1, date:'2026-12-30T12:00:00.000Z' }
  ]);
  assert.deepEqual(result.rows.map(row => row.identity), ['NEW','MID','OLD']);
  assert.equal(result.rows[0].time, Date.parse('2026-12-31T16:45:30.000Z'));
  assert.equal(result.rows[0].date, '2026-12-31T16:45:30.000Z');
});
