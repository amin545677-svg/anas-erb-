'use strict';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync('index.html', 'utf8');

test('reportParseDate rejects impossible calendar dates and accepts valid leap dates', () => {
  const start = html.indexOf('function reportParseDate(value) {');
  const end = html.indexOf("\n        const ANAS_REPORT_RANGE_STORAGE_KEY", start);
  assert.ok(start >= 0 && end > start, 'strict report date parser must exist');
  const source = html.slice(start, end);
  const parseDate = vm.runInNewContext('(() => {' + source + '; return reportParseDate; })()');
  assert.equal(parseDate('2026-02-31'), null);
  assert.equal(parseDate('2026-04-31'), null);
  assert.ok(parseDate('2024-02-29') && Number.isFinite(parseDate('2024-02-29').getTime()));
  assert.ok(parseDate('2026-11-14') && Number.isFinite(parseDate('2026-11-14').getTime()));
});

test('product kardex gathers complete history before splitting opening and period movements', () => {
  const start = html.indexOf("} else if(title === 'تقرير بحركة منتج' || title === 'حركة منتج') {");
  const end = html.indexOf("} else if(title === 'جرد مخزني')", start);
  assert.ok(start >= 0 && end > start, 'product movement report must exist');
  const block = html.slice(start, end);
  for (const source of [
    'AppData.stockMovements', 'AppData.inventoryMovements', 'AppData.purchases',
    'AppData.invoices', 'AppData.returns', 'AppData.warehouseTransfers',
    'AppData.stockAdjustments'
  ]) assert.ok(block.includes(source), source + ' must feed the kardex');
  assert.ok(!/AppData\.(?:purchases|invoices|returns|warehouseTransfers|transfers|stockAdjustments|damagedStock)[^;]*?\.filter\([^)]*reportItemInRange/.test(block),
    'historical source rows must not be range-filtered before opening-balance calculation');
  assert.match(block, /const before=all\.filter/);
  assert.match(block, /let balance=before\.reduce/);
  assert.match(block, /const current=all\.filter/);
});


test('generic sales reports use the canonical approved-invoice gate',()=>{
 const genericStart=html.indexOf('const renderGenericReport = title => {');
 const genericEnd=html.indexOf('const rangeMeta=getReportRange()',genericStart);
 assert.ok(genericStart>=0&&genericEnd>genericStart,'generic report renderer must exist');
 const generic=html.slice(genericStart,genericEnd);
 assert.match(generic,/const salesInvoices=allInvoices\.filter\(anasIsApprovedReportInvoice\)/);
});

test('product kardex excludes cancelled, reversed, draft and unposted invoices through the canonical gate',()=>{
 const start=html.indexOf("title === 'تقرير بحركة منتج' || title === 'حركة منتج'");
 const end=html.indexOf("} else if(title === 'جرد مخزني')",start);
 assert.ok(start>=0&&end>start,'product movement report branch must exist');
 const source=html.slice(start,end);
 assert.match(source,/AppData\.invoices\|\|\[\]\)\.filter\(anasIsApprovedReportInvoice\)/);
 assert.doesNotMatch(source,/status==='cancelled'\|\|p\.status==='CANCELLED'/);
});

const runtime = fs.readFileSync('anas-live-status.js', 'utf8');
const reportWindow = {
  document: { getElementById: () => null, addEventListener: () => {} },
  navigator: { onLine: true },
  addEventListener: () => {},
  showReportDetails: () => 'original'
};
vm.runInNewContext(runtime, { window: reportWindow, BigInt, Map, Set, Date, String, Number, Object, Array, Math, JSON, RegExp });

test('runtime kardex counts linked sale/purchase stock movements once and normalizes return quantities',()=>{
 const result=reportWindow.anasBuildProductKardexRows({
  products:[{id:'P1',name:'منتج'}],
  stockMovements:[
   {id:'SM-PUR',productId:'P1',qty:5,type:'PURCHASE_IN',referenceType:'purchase_invoice',referenceId:'PUR-1',date:'2026-01-01'},
   {id:'SM-SALE',productId:'P1',qty:-2,type:'SALE_OUT',referenceType:'sales_invoice',referenceId:'INV-1',date:'2026-01-02'}
  ],
  purchases:[{id:'PUR-1',ledgerVersion:1,date:'2026-01-01',items:[{productId:'P1',qty:5}]}],
  invoices:[{id:'INV-1',date:'2026-01-02',items:[{productId:'P1',qty:2}]}],
  returns:[
   {returnId:'RET-QTY',status:'POSTED',returnType:'SALE_RETURN',originalInvoiceType:'sales_invoice',date:'2026-01-03',items:[{productId:'P1',quantity:'0.5'}]},
   {returnId:'RET-MICRO',status:'POSTED',returnType:'SALE_RETURN',originalInvoiceType:'sales_invoice',date:'bad',createdAt:'2026-01-04',items:[{productId:'P1',quantityMicroUnits:2500000}]}
  ]
 },{from:'',to:''});
 assert.deepEqual(Array.from(result.movements,row=>String(row.delta)),['5000000','-2000000','500000','2500000']);
 assert.deepEqual(Array.from(result.movements,row=>row.date),['2026-01-01','2026-01-02','2026-01-03','2026-01-04']);
 assert.equal(result.rows.at(-1)[5],'6');
});
test('runtime supplier report subtracts return_credit and preserves exact opening balance',()=>{
 const result=reportWindow.anasBuildSupplierStatementReportRows({
  suppliers:[{id:'S1',name:'مورد'}],
  supplierMovements:[
   {id:'P',supplierId:'S1',type:'purchase',amount:100,date:'2026-01-01'},
   {id:'PAY',supplierId:'S1',type:'payment',amount:20,date:'2026-01-02'},
   {id:'RET',supplierId:'S1',type:'return_credit',amount:10,date:'bad',createdAt:'2026-01-03'}
  ]
 },{from:'2026-01-02',to:'2026-01-03'});
 assert.equal(result.rows.length,3);
 assert.match(result.rows.at(-1)[5],/^70,00 د\.ج$/);
 assert.equal(result.invalidRows,0);
});

test('kardex falls back per product and does not deduplicate legacy invoice lines by product id',()=>{
 const result=reportWindow.anasBuildProductKardexRows({
  products:[{id:'P1',name:'منتج 1'},{id:'P2',name:'منتج 2'}],
  stockMovements:[{id:'SM-PART',productId:'P1',qty:-2,type:'SALE_OUT',referenceType:'sales_invoice',referenceId:'INV-PART',date:'2026-02-01'}],
  invoices:[
   {id:'INV-PART',date:'2026-02-01',items:[{id:'P1',productId:'P1',qty:2},{id:'P2',productId:'P2',qty:3}]},
   {id:'INV-OLD-1',date:'2026-02-02',items:[{id:'P1',productId:'P1',qty:1}]},
   {id:'INV-OLD-2',date:'2026-02-03',items:[{id:'P1',productId:'P1',qty:4}]}
  ]
 },{from:'',to:''});
 assert.deepEqual(Array.from(result.movements,row=>[row.pid,String(row.delta)]),[
  ['P1','-2000000'],['P2','-3000000'],['P1','-1000000'],['P1','-4000000']
 ]);
 assert.deepEqual(Array.from(result.movements,row=>row.ref),['INV-PART','INV-PART','INV-OLD-1','INV-OLD-2']);
});

test('supplier statement rejects negative source amounts instead of reversing their accounting sign',()=>{
 const result=reportWindow.anasBuildSupplierStatementReportRows({
  suppliers:[{id:'S2',name:'مورد غير صالح'}],
  supplierMovements:[{id:'NEG-PAY',supplierId:'S2',type:'payment',amount:-5,date:'2026-01-02'}]
 },{from:'',to:''});
 assert.equal(result.invalidRows,1);
 assert.equal(result.rows.length,1);
 assert.equal(result.rows[0][4],'قيمة غير صالحة');
 assert.equal(result.rows[0][5],'0,00 د.ج');
});

test('generic supplier purchase reports exclude cancelled, reversed, draft and unposted purchases through the canonical approval gate',()=>{
 const genericStart=html.indexOf('const renderGenericReport = title => {');
 const genericEnd=html.indexOf('const rangeMeta=getReportRange()',genericStart);
 assert.ok(genericStart>=0&&genericEnd>genericStart,'generic report renderer must exist');
 const generic=html.slice(genericStart,genericEnd);
 assert.ok(generic.includes("const purchaseRows=genericInRange(genericArray('purchases')).filter(anasIsApprovedReportInvoice);"));
 assert.ok(generic.includes('const purchaseItems=purchaseRows.flatMap'));
 assert.ok(html.includes('function getReportPurchases(){return (AppData.purchases||[]).filter(i=>reportItemInRange(i)&&anasIsApprovedReportInvoice(i));}'));
 const gateStart=html.indexOf('function anasIsApprovedReportInvoice(invoice) {');
 const gateEnd=html.indexOf("\\n        function getReportApprovedInvoices()",gateStart);
 assert.ok(gateStart>=0&&gateEnd>gateStart,'canonical invoice approval gate must exist');
 const gateSource=html.slice(gateStart,gateEnd);
 const isApproved=vm.runInNewContext('(()=>{'+gateSource+';return anasIsApprovedReportInvoice;})()');
 assert.equal(isApproved({id:'PUR-POSTED',status:'POSTED'}),true);
 for(const row of [
  {id:'PUR-CANCELLED',status:'CANCELLED'},
  {id:'PUR-DRAFT',status:'DRAFT'},
  {id:'PUR-PENDING',status:'PENDING'},
  {id:'PUR-REVERSED',reversed:true},
  {id:'PUR-UNPOSTED',posted:false},
  {id:'PUR-UNAPPROVED',approved:false}
 ]) assert.equal(isApproved(row),false,row.id+' must not enter generic purchase reports');
});

test('product kardex restores stock for cancelled sales invoices and removes stock for cancelled purchase invoices',()=>{
 const start=html.indexOf('function anasReportReturnStockSign(returnDoc) {');
 const end=html.indexOf("\\n        function anasIsApprovedReportInvoice(invoice)",start);
 assert.ok(start>=0&&end>start,'return stock direction helper must exist');
 const source=html.slice(start,end);
 const sign=vm.runInNewContext('(()=>{'+source+';return anasReportReturnStockSign;})()');
 assert.equal(sign({returnType:'SALE_RETURN'}),1);
 assert.equal(sign({returnType:'PURCHASE_RETURN'}),-1);
 assert.equal(sign({returnType:'INVOICE_CANCEL',originalInvoiceType:'sales_invoice'}),1);
 assert.equal(sign({returnType:'INVOICE_CANCEL',originalInvoiceType:'purchase_invoice'}),-1);
 assert.equal(sign({returnType:'INVOICE_CANCEL'}),null,'unknown cancellation origin must fail closed');
 const kardexStart=html.indexOf("title === 'تقرير بحركة منتج' || title === 'حركة منتج'");
 const kardexEnd=html.indexOf("} else if(title === 'جرد مخزني')",kardexStart);
 assert.ok(kardexStart>=0&&kardexEnd>kardexStart,'product kardex report must exist');
 assert.ok(html.slice(kardexStart,kardexEnd).includes('anasReportReturnStockSign(r)'));
});
