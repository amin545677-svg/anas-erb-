const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const helperStart = html.indexOf('const ANAS_QTY_SCALE = 1000000;');
const helperEnd = html.indexOf('function updatePaymentMethodFromAmount()', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'integer stock quantity helpers must be present and isolatable');
const helperSource = html.slice(helperStart, helperEnd);
const auditHelperStart = html.indexOf('function anasAppendAuditTrailEvent(event)');
const auditHelperEnd = html.indexOf('function anasEnsurePosCartZeroPriceApproved', auditHelperStart);
assert.ok(auditHelperStart >= 0 && auditHelperEnd > auditHelperStart, 'audit writer must be isolatable');
const auditHelperSource = html.slice(auditHelperStart, auditHelperEnd);
const permissionStart = html.indexOf('const USER_TASKS = [');
const permissionEnd = html.indexOf('function renderUsers()', permissionStart);
assert.ok(permissionStart >= 0 && permissionEnd > permissionStart, 'user permission policy must be isolatable');
const permissionSource = html.slice(permissionStart, permissionEnd);
const start = html.indexOf('async function editSalesInvoice(invoiceId) {');
const end = html.indexOf('// ================= إدارة المخزون وحساب الأرباح =================', start);
assert.ok(start >= 0 && end > start, 'editSalesInvoice must be present and isolatable');
const source = helperSource + auditHelperSource + permissionSource + html.slice(start, end);

async function run({qty = '2', price = '10', total = 10, paid = 0, remaining = 10, customerDebt = 0, invoiceLedgerVersion = null, invoiceStatus = null, invoiceFlags = {}, settlementAllocations = [], clientMovements = [], returns = [], durableResult = true, currentUser = {id:'U1',name:'Manager',role:'مدير عام'}} = {}) {
  const invoice = {id:'INV-SAFE-1', items:[{id:'P1', name:'Test', qty:1, price:10}], subtotal:total, total, paid, remaining, customer:'Customer', ...invoiceFlags};
  if (invoiceLedgerVersion !== null) invoice.invoiceLedgerVersion = invoiceLedgerVersion;
  if (invoiceStatus !== null) invoice.status = invoiceStatus;
  const product = {id:'P1', name:'Test', stock:10, warehouseStock:{}};
  const customer = {id:'C1', name:'Customer', debt:customerDebt};
  const data = {invoices:[invoice], products:[product], customers:[customer], stockMovements:[], settlementAllocations, clientMovements, returns, currentUser, users:[currentUser]};
  const answers = [qty, price];
  const alerts = [];
  let saves = 0, confirmations = 0, prompts = 0, durableSaves = 0;
  const ctx = {
    AppData:data, prompt:()=>{prompts++;return answers.shift();}, confirm:()=>{confirmations++;return true;},
    alert:m=>alerts.push(String(m)), saveDB:()=>{saves++;return true;},
    async saveDBDurably(){durableSaves++;return durableResult;},
    renderInvoicesList(){}, renderInventoryList(){},
    wtAvailableStock:(p, warehouse)=>warehouse==='المخزن الرئيسي'?p.stock:(p.warehouseStock?.[warehouse]??0),
    console, Number, String, Object, Array, Map, Set, Math, Date
  };
  vm.createContext(ctx);
  await vm.runInContext(source + '\neditSalesInvoice("INV-SAFE-1");', ctx);
  return {data,invoice,product,customer,alerts,saves,confirmations,prompts,durableSaves};
}


async function main() {

{
  const r = await run({currentUser:{id:'SELLER-1',name:'Seller',role:'بائع',permissions:['dashboard','sales']}});
  assert.equal(r.prompts,0,'sales access alone must not authorize historical invoice price edits');
  assert.equal(r.saves,0);
  assert.equal(r.durableSaves,0);
  assert.equal(r.invoice.total,10);
  assert.equal(r.product.stock,10);
  assert.ok(r.alerts.some(x=>x.includes('ليس لديك صلاحية')));
}
{
  const r = await run({currentUser:{id:'CUSTOM-1',name:'Custom',role:'مخصص',permissions:['dashboard','sales']}});
  assert.equal(r.prompts,0,'custom users require the dedicated invoice-edit permission');
  assert.equal(r.saves,0);
  assert.ok(r.alerts.some(x=>x.includes('ليس لديك صلاحية')));
}
{
  const r = await run({invoiceFlags:{discount:5}});
  assert.equal(r.prompts,0,'discounted invoices must not be edited by a subtotal-only legacy editor');
  assert.equal(r.saves,0);
  assert.equal(r.invoice.total,10);
  assert.equal(r.invoice.subtotal,10);
}
{
  const r = await run({invoiceFlags:{taxAmount:2}});
  assert.equal(r.prompts,0,'taxed invoices must not be edited without tax-aware recalculation');
  assert.equal(r.saves,0);
}
{
  const r = await run({invoiceFlags:{items:[{id:'P1',name:'Free',qty:1,price:0,isFreeItem:true}]}});
  assert.equal(r.prompts,0,'free/non-inventory lines must not pass through the legacy price editor');
  assert.equal(r.saves,0);
}

{
  const r = await run({invoiceLedgerVersion:2, qty:'1', price:'10', total:10, remaining:10});
  assert.equal(r.prompts,0,'version-2 posted invoices must be locked before any edit prompt');
  assert.equal(r.saves,0,'version-2 posted invoices must not be rewritten by the legacy editor');
  assert.equal(r.product.stock,10,'locked version-2 invoice must not mutate stock');
  assert.equal(r.invoice.total,10,'locked version-2 invoice total must remain immutable');
  assert.ok(r.alerts.some(x=>x.includes('دفتر مالي معتمد')));
}
{
  const r = await run({settlementAllocations:[{partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-SAFE-1',sourceMovementType:'customer_debt',amountCentimes:100}]});
  assert.equal(r.prompts,0,'invoice-linked settlement history must lock the original invoice');
  assert.equal(r.saves,0);
  assert.equal(r.product.stock,10);
  assert.equal(r.invoice.total,10);
}
{
  const r = await run({invoiceStatus:'CANCELLED', qty:'1', price:'10', total:10, remaining:10});
  assert.equal(r.prompts,0,'cancelled invoices must not be editable');
  assert.equal(r.saves,0);
  assert.equal(r.product.stock,10);
}

{
  const r = await run({qty:'1', price:String(Number.MAX_SAFE_INTEGER + 2), total:10, remaining:10});
  assert.equal(r.saves,0,'unsafe computed invoice total must not be persisted');
  assert.equal(r.product.stock,10,'unsafe invoice total must not mutate stock');
  assert.equal(r.invoice.total,10,'unsafe invoice total must not mutate invoice');
  assert.ok(r.alerts.some(x=>x.includes('المجال المالي الآمن') || x.includes('السعر غير صحيح')));
}
{
  const r = await run({qty:'2', price:'10', total:10, remaining:10, customerDebt:Number.MAX_SAFE_INTEGER - 5});
  assert.equal(r.saves,0,'customer debt overflow must not be persisted');
  assert.equal(r.confirmations,0,'customer debt overflow must be rejected before confirmation');
  assert.equal(r.product.stock,10,'customer debt overflow must not mutate stock');
  assert.equal(r.invoice.total,10,'customer debt overflow must not mutate invoice');
  assert.equal(r.customer.debt,Number.MAX_SAFE_INTEGER - 5,'customer debt must remain unchanged');
  assert.ok(r.alerts.some(x=>x.includes('تسوية دين العميل')));
}
{
  const r = await run({qty:'2', price:'10', total:Number.MAX_SAFE_INTEGER + 2, remaining:Number.MAX_SAFE_INTEGER + 2});
  assert.equal(r.saves,0,'unsafe historical invoice balances must be rejected');
  assert.equal(r.product.stock,10,'unsafe historical balances must not mutate stock');
  assert.equal(r.invoice.total,Number.MAX_SAFE_INTEGER + 2,'historical invoice must remain unchanged');
  assert.ok(r.alerts.some(x=>x.includes('غير متطابقة') || x.includes('المجال المالي الآمن')));
}
{
  const r = await run({qty:'7', price:'0.1', total:0.7, paid:0.3, remaining:0.4, customerDebt:0.4, invoiceFlags:{items:[{id:'P1',name:'Test',qty:1,price:0.7}]}});
  assert.equal(r.saves,1);
  assert.equal(r.durableSaves,1,'successful invoice edits must wait for one durable acknowledgement');
  assert.equal(r.invoice.total,0.7,'invoice edit must store the exact 0.70 total for 7 x 0.10');
  assert.equal(r.invoice.subtotal,0.7,'invoice subtotal must stay aligned with edited line totals when no adjustments exist');
  assert.equal(r.invoice.paid,0.3);
  assert.equal(r.invoice.remaining,0.4,'invoice remaining must remain exact to the centime');
  assert.equal(r.customer.debt,0.4,'customer debt must remain aligned with invoice remaining');
  assert.equal(r.invoice.items[0].total,0.7,'edited invoice line must persist its authoritative centime total');
}
{
  const r = await run({qty:'1', price:'10', total:0.3, paid:0.1, remaining:0.194, customerDebt:0.194});
  assert.equal(r.saves,0,'a historical invoice with even a sub-dinar centime mismatch must be rejected');
  assert.equal(r.confirmations,0,'exact invoice identity must be checked before confirmation');
  assert.equal(r.invoice.total,0.3,'invalid historical invoice must remain unchanged');
  assert.ok(r.alerts.some(x=>x.includes('غير متطابقة')));
}

{
  const r = await run({durableResult:false, qty:'2', price:'10', total:10, paid:0, remaining:10, customerDebt:10});
  assert.equal(r.saves,1,'legacy snapshot staging must be attempted before durable acknowledgement');
  assert.equal(r.durableSaves,1,'the edit must await durable storage');
  assert.equal(r.invoice.total,10,'failed durable write must restore the original invoice total');
  assert.equal(r.invoice.subtotal,10,'failed durable write must restore the original invoice subtotal');
  assert.equal(r.invoice.items[0].qty,1,'failed durable write must restore original invoice lines');
  assert.equal(r.product.stock,10,'failed durable write must restore stock');
  assert.equal(r.customer.debt,10,'failed durable write must restore customer debt');
  assert.equal(r.data.stockMovements.length,0,'failed durable write must remove the uncommitted stock adjustment');
  assert.equal(r.data.auditTrail,undefined,'failed durable write must remove the uncommitted audit event');
  assert.ok(r.alerts.some(x=>x.includes('لم يتم اعتماد تعديل الفاتورة')));
}


{
  const invoice = {id:'INV-SAFE-1', customerId:'C1', items:[{id:'P1', name:'Test', qty:1, price:10, total:10}], total:10, paid:0, remaining:10, customer:'Customer', warehouse:'المخزن الرئيسي'};
  const product = {id:'P1', name:'Test', stock:10, warehouseStock:{}};
  const customer = {id:'C1', name:'Customer', debt:10};
  const currentUser = {id:'U1',name:'Manager',role:'مدير عام'};
  const data = {invoices:[invoice], products:[product], customers:[customer], stockMovements:[], settlementAllocations:[], clientMovements:[], returns:[], currentUser, users:[currentUser]};
  const answers = ['2','10'];
  const alerts = [];
  let prompts = 0, saves = 0, durableSaves = 0, releaseDurable;
  const durablePromise = new Promise(resolve => { releaseDurable = resolve; });
  const context = {
    AppData:data, prompt:()=>{prompts++;return answers.shift();}, confirm:()=>true,
    alert:m=>alerts.push(String(m)), saveDB:()=>{saves++;return true;},
    saveDBDurably:()=>{durableSaves++;return durablePromise;},
    renderInvoicesList(){}, renderInventoryList(){},
    wtAvailableStock:(p, warehouse)=>warehouse==='المخزن الرئيسي'?p.stock:(p.warehouseStock?.[warehouse]??0),
    console, Number, String, Object, Array, Map, Set, Math, Date
  };
  vm.createContext(context);
  const edit = vm.runInContext(source + '\nglobalThis.__editSalesInvoice = editSalesInvoice; __editSalesInvoice;', context);
  const firstEdit = edit('INV-SAFE-1');
  const promptsAfterFirst = prompts;
  const duplicateEdit = await edit('INV-SAFE-1');
  assert.equal(duplicateEdit, false, 'a concurrent second edit must be rejected while the first awaits durable storage');
  assert.equal(prompts, promptsAfterFirst, 'the rejected duplicate must not prompt or mutate invoice fields');
  assert.equal(saves, 1, 'only the first edit may stage a storage write');
  assert.equal(durableSaves, 1, 'only the first edit may await durable acknowledgement');
  releaseDurable(true);
  assert.equal(await firstEdit, true, 'the first edit must finish after durable acknowledgement');
  assert.equal(invoice.total,20);
  assert.equal(product.stock,9);
  assert.equal(customer.debt,20);
  assert.ok(alerts.some(x=>x.includes('قيد الحفظ بالفعل')));
}



{
  const r = await run({currentUser:{id:'CUSTOM-UPDATE-ONLY',name:'Custom',role:'مخصص',permissions:['sales.update']}});
  assert.equal(r.prompts,0,'sales.update without sales access must be denied');
  assert.equal(r.saves,0);
}
{
  const r = await run({currentUser:{id:'CUSTOM-ALLOWED',name:'Custom',role:'مخصص',permissions:['dashboard','sales','sales.update']}});
  assert.equal(r.saves,1,'explicit sales and sales.update permissions must authorize the operation');
  assert.equal(r.durableSaves,1);
}
{
  const r = await run({currentUser:{id:'MANAGER-DEFAULT',name:'Manager',role:'مدير'}});
  assert.equal(r.saves,1,'manager defaults must include the invoice update permission');
  assert.equal(r.durableSaves,1);
}
{
  const r = await run({price:'0'});
  assert.equal(r.saves,0,'the legacy editor must not convert a normal sale line into a zero-price item');
  assert.equal(r.product.stock,10);
  assert.ok(r.alerts.some(x=>x.includes('سعر الوحدة يجب أن يكون موجباً')));
}

{
  const r = await run({invoiceFlags:{total:9}});
  assert.equal(r.prompts,0,'inconsistent historical invoice total must be rejected before asking for edits');
  assert.equal(r.saves,0);
  assert.equal(r.invoice.total,9);
}

{
  const r = await run({invoiceFlags:{subtotal:9}});
  assert.equal(r.prompts,0,'mismatched historical subtotal must fail closed before editing');
  assert.equal(r.saves,0);
  assert.equal(r.invoice.total,10);
}

{
  assert.match(html, /if \(anasHasUserPermission\('sales\.update'\)\) actions\.append\(edit\)/,
    'invoice edit control must be hidden when the dedicated permission is absent');
  assert.match(html, /!anasHasUserPermission\('sales\.update'\)/,
    'the invoice edit operation itself must enforce permission independent of button visibility');
  assert.match(html, /\['sales\.update','تعديل الفواتير والأسعار'\]/,
    'invoice edit permission must be configurable per user');
}

{
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(helperSource + `
    globalThis.__centimeCases = [
      anasToCents('1.005'),
      anasToCents('0.10'),
      anasToQtyUnits('0.000001'),
      anasLineTotalCents(anasToQtyUnits('3'), 10),
      anasCartTotalCents([{qty:'7',price:'0.10'}])
    ];
  `, ctx);
  assert.deepEqual(Array.from(ctx.__centimeCases), [101,10,1,30,70],
    'decimal strings and line/cart totals must resolve through exact integer base units');
  const signedCtx = {};
  vm.createContext(signedCtx);
  vm.runInContext(helperSource + `
    globalThis.__signedDecimalCases = [
      anasToCents('-5'),
      anasToCents('-1.005'),
      anasToCents('-0.10'),
      anasToQtyUnits('-0.000001'),
      anasToCents('-0'),
      anasToCents('+1.005'),
      anasToCents('-90071992547409.91')
    ];
  `, signedCtx);
  assert.deepEqual(Array.from(signedCtx.__signedDecimalCases),
    [-500,-101,-10,-1,0,101,-Number.MAX_SAFE_INTEGER],
    'signed decimal conversion must preserve negative financial balances and round symmetrically');
  assert.ok(Number.isNaN(vm.runInContext("anasToCents('-90071992547409.92')", signedCtx)),
    'negative values outside the safe integer range must be rejected');

  assert.ok(Number.isNaN(vm.runInContext("anasCartTotalCents([{qty:'0',price:'5'}])", ctx)),
    'a zero-quantity line must invalidate the cart preview rather than silently pass');
}
{
  const r = await run({qty:'0.3', price:'10', total:10, paid:0, remaining:10, customerDebt:10});
  assert.equal(r.saves,1);
  assert.equal(r.product.stock,10.7,'invoice edit must return exactly 0.7 units to stock');
  assert.equal(r.data.stockMovements[0].qty,0.7,'stock adjustment ledger must use the same micro-unit delta');
  assert.equal(r.invoice.total,3);
  assert.equal(r.invoice.remaining,3);
  assert.equal(r.customer.debt,3);
}
console.log('Invoice edit safe financial arithmetic tests passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
