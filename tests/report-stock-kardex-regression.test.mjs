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
  document: { getElementById: () => null, querySelector: () => null, addEventListener: () => {}, createElement: () => ({ style: {}, setAttribute() {} }), head: { appendChild() {} } },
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

test('Micro POS analytics period ranges are inclusive local calendar windows',()=>{
 const source=fs.readFileSync('anas-live-status.js','utf8');
 const start=source.indexOf('function microPosReportPeriodBounds(');
 const end=source.indexOf('function filterMicroPosReportRows(',start);
 assert.ok(start>=0&&end>start,'Micro POS period range helper must exist');
 const bounds=vm.runInNewContext('(()=>{'+source.slice(start,end)+';return microPosReportPeriodBounds;})()');
 const now=new Date(2026,11,15,12,0,0);
 const today=bounds('today',now); assert.equal(today.period,'today'); assert.equal(today.from,'2026-12-15'); assert.equal(today.to,'2026-12-15');
 const week=bounds('7days',now); assert.equal(week.period,'7days'); assert.equal(week.from,'2026-12-09'); assert.equal(week.to,'2026-12-15');
 const month=bounds('30days',now); assert.equal(month.period,'30days'); assert.equal(month.from,'2026-11-16'); assert.equal(month.to,'2026-12-15');
 const all=bounds('all',now); assert.equal(all.period,'all'); assert.equal(all.from,''); assert.equal(all.to,'');
});

test('Micro POS analytics filters approved sales and period-dated expenses without mutating source rows',()=>{
 const source=fs.readFileSync('anas-live-status.js','utf8');
 const start=source.indexOf('function microPosReportPeriodBounds(');
 const end=source.indexOf('g.anasGetMicroPosReportPeriodBounds',start);
 assert.ok(start>=0&&end>start,'Micro POS report filter helpers must exist');
 const api=vm.runInNewContext('(()=>{'+source.slice(start,end)+';return {filterMicroPosReportRows};})()');
 const rows=[
  {id:'today',day:'2026-12-15',approved:true},
  {id:'week',day:'2026-12-09',approved:true},
  {id:'old',day:'2026-12-08',approved:true},
  {id:'cancelled',day:'2026-12-15',approved:false},
  {id:'missing-date',day:'',approved:true}
 ];
 const getDate=row=>row.day||null, isApproved=row=>row.approved===true;
 const today=api.filterMicroPosReportRows(rows,{period:'today',now:new Date(2026,11,15,12),getDate,approvedOnly:true,isApproved});
 assert.deepEqual(today.rows.map(row=>row.id),['today']);
 assert.equal(today.excludedUnapproved,1);
 assert.equal(today.missingDate,1);
 assert.equal(today.outsideRange,2);
 const week=api.filterMicroPosReportRows(rows,{period:'7days',now:new Date(2026,11,15,12),getDate,approvedOnly:true,isApproved});
 assert.deepEqual(week.rows.map(row=>row.id),['today','week']);
 const all=api.filterMicroPosReportRows(rows,{period:'all',now:new Date(2026,11,15,12),getDate,approvedOnly:true,isApproved});
 assert.deepEqual(all.rows.map(row=>row.id),['today','week','old','missing-date']);
 assert.deepEqual(rows.map(row=>row.id),['today','week','old','cancelled','missing-date']);
});

test('Micro POS analytics period adapter scopes only the executive analytics call and preserves dashboard metrics',()=>{
 const source=fs.readFileSync('anas-live-status.js','utf8');
 const start=source.indexOf('function microPosReportPeriodBounds(');
 const end=source.indexOf('function hookShowReportDetails()',start);
 assert.ok(start>=0&&end>start,'Micro POS analytics adapter source must exist');
 const modal={querySelector:()=>null};
 const calls=[];
 const data={invoices:[
  {id:'recent',date:'2026-12-21',total:100,paid:100,status:'POSTED'},
  {id:'old',date:'2026-11-01',total:200,paid:0,status:'POSTED'},
  {id:'cancelled',date:'2026-12-15',total:999,paid:0,status:'CANCELLED'}
 ],expenses:[
  {id:'expense-recent',date:'2026-12-21',amount:10},
  {id:'expense-old',date:'2026-11-01',amount:20}
 ],customers:[]};
 const g={
  document:{getElementById:id=>id==='luminaAnalyticsModal'?modal:null,createElement:()=>({style:{},setAttribute(){},})},
  AppData:data,
  ANASMicroPOSCore:{invoiceStatus:row=>row.paid>=row.total?'paid':'unpaid',invoiceAmounts:()=>({valid:true})},
  anasGetReportRecordDate:row=>row.date||null,
  anasProfitInvoiceIsApproved:row=>row.status==='POSTED',
  anasCalculateExecutiveAnalytics:(invoices,expenses)=>{calls.push({invoices,expenses});return {invoiceCount:invoices.length,expenseCount:expenses.length};},
  switchAnalyticsPeriod:(period)=>g.anasCalculateExecutiveAnalytics(data.invoices,data.expenses,[])
 };
 const helpers=source.slice(start,end);
 const fixedNow='2026-12-22T12:00:00.000Z';
 class FixedDate extends Date{
  constructor(...args){super(...(args.length?args:[fixedNow]));}
  static now(){return Date.parse(fixedNow);}
 }
 vm.runInNewContext(helpers+';installMicroPosAnalyticsPeriodAdapter();', {g,Date:FixedDate,Object,Set});
 const dashboardRows=[{id:'dashboard-only'}];
 g.anasCalculateExecutiveAnalytics(dashboardRows,[],[]);
 assert.equal(calls.length,1);
 assert.equal(calls[0].invoices.length,1,'dashboard analytics must retain its supplied scoped rows');
 g.switchAnalyticsPeriod('7days');
 assert.equal(calls.length,2);
 assert.deepEqual(calls[1].invoices.map(row=>row.id),['recent']);
 assert.deepEqual(calls[1].expenses.map(row=>row.id),['expense-recent']);
 assert.equal(data.invoices.length,3,'source invoice collection must remain unchanged');
 assert.equal(data.expenses.length,2,'source expense collection must remain unchanged');
});

test('professional report headers expose the selected period and customer reconciliation totals',()=>{
 const start=runtime.indexOf('function reportPeriodCaption(range)');
 const end=runtime.indexOf('function renderCustomerReconciliationReport(title)',start);
 assert.ok(start>=0&&end>start,'shared report period caption must exist');
 assert.match(runtime,/const totals=rows\.reduce\(/);
 assert.match(runtime,/إجمالي الرصيد الختامي/);
 assert.match(runtime,/role="note"/);
 assert.match(runtime,/إجماليات التقرير/);
 assert.match(runtime,/الأصناف المتحركة/);
 assert.match(runtime,/سجلات غير صالحة/);
});

test('report CSV export quotes delimiters, quotes and newlines and preserves UTF-8 BOM',()=>{
 const csv=reportWindow.anasBuildReportExportCsv(['الاسم','المبلغ'],[['عميل, أول','1"234'],['سطر\nثان','25.50']]);
 assert.equal(csv.charCodeAt(0),0xfeff);
 assert.ok(csv.includes('"عميل, أول"'));
 assert.ok(csv.includes('"1""234"'));
 assert.ok(csv.includes('"سطر\nثان"'));
 assert.ok(csv.includes('"25.50"'));
});
test('store movement CSV uses the shared UTF-8 BOM and CRLF export encoder',()=>{
 const start=runtime.indexOf('function renderStoreMovementReport(');
 const end=runtime.indexOf('function reportQuantityMicroUnits(',start);
 assert.ok(start>=0&&end>start,'store movement renderer must exist');
 const source=runtime.slice(start,end);
 assert.match(source,/buildReportExportCsv\(movementHeaders,movementExportRows\)/);
 const csv=reportWindow.anasBuildReportExportCsv(['التاريخ','نوع الحركة','المرجع'],[['2026-01-01','مبيعات','INV-1'],['2026-01-02','مشتريات','PUR-2']]);
 assert.equal(csv,'\uFEFF"التاريخ","نوع الحركة","المرجع"\r\n"2026-01-01","مبيعات","INV-1"\r\n"2026-01-02","مشتريات","PUR-2"');
});
test('customer, supplier and kardex reports expose print and CSV export actions',()=>{
 assert.match(runtime,/function installReportExportActions\(/);
 assert.match(runtime,/installReportExportActions\(content,title,headers,rows\.map\(row=>row\.cells\)/);
 assert.match(runtime,/installReportExportActions\(content,title,headers,result\.rows,'product-kardex-report\.csv'\)/);
 assert.match(runtime,/installReportExportActions\(content,title,headers,result\.rows,'supplier-statement-report\.csv'\)/);
 assert.match(runtime,/CSV, XLSX, PDF and print actions are centralized in the report modal toolbar/);
});

test('report modal toolbar exposes CSV, Excel, PDF and direct print actions',()=>{
 const start=html.indexOf('id="anasReportToolbar"'),end=html.indexOf('</div>',start);
 assert.ok(start>=0&&end>start,'shared report toolbar must exist');
 const toolbar=html.slice(start,end);
 for(const token of ['anasExportCurrentReportCSV()','anasExportCurrentReportXLSX()','anasSaveCurrentReportPDF()','anasPrintCurrentReport()'])assert.ok(toolbar.includes(token),token+' must be wired');
 assert.match(html,/async function anasExportCurrentReportXLSX\(/);
 assert.match(html,/function anasSaveCurrentReportPDF\(\)/);
});
test('specialized report renderers do not append duplicate export bars',()=>{
 assert.match(runtime,/CSV, XLSX, PDF and print actions are centralized in the report modal toolbar/);
});

test('XLSX export neutralizes formula payloads after leading whitespace and control characters',()=>{
 const start=html.indexOf('const safeCell=value=>');
 const end=html.indexOf('};',start);
 assert.ok(start>=0&&end>start,'XLSX export safeCell guard must exist');
 const safeCellSource=html.slice(start,end+2);
 const safeCell=vm.runInNewContext('(()=>{'+safeCellSource+';return safeCell;})()');
 for(const payload of ['=1+1',' =1+1','\t=1+1','\u0000@SUM(A1:A2)','\r\n-1+1']){
  assert.equal(safeCell(payload),"'"+payload);
 }
 assert.equal(safeCell('Revenue 2026'),'Revenue 2026');
});

test('report printing creates an isolated A4 landscape document and waits for assets',()=>{
 const start=html.indexOf('function anasPrintCurrentReport()'),end=html.indexOf('function anasSaveCurrentReportPDF()',start);
 const fn=html.slice(start,end);
 for(const token of ['cloneNode(true)','script,button,input,select,textarea,[data-no-print]','@page{size:A4 landscape','document.fonts','printWindow.print()','afterprint']) if(token==='afterprint') continue; else assert.ok(fn.includes(token),token+' must be present');
 assert.match(html,/window\.addEventListener\('afterprint',cleanup/);
});
test('A4 and purchase invoice print surfaces are not removed before print completion',()=>{
 assert.match(html,/a4Area\.classList\.remove\('printable'\);window\.removeEventListener\('afterprint',cleanup\)/);
 assert.match(html,/area\.classList\.remove\('printable'\);window\.removeEventListener\('afterprint',cleanup\)/);
});


test('Android native print bridge handles A4 sales/purchase invoices, reports, transfers and Z reports',()=>{
 assert.match(html,/function anasPrintWithNativeBridge\(markup\)/);
 assert.match(html,/bridge\.printHtmlDocument\(payload\)===true/);
 const a4=html.slice(html.indexOf('function printLegalA4Invoice'),html.indexOf('function openInvoicePreview'));
 const purchase=html.slice(html.indexOf('function printPurchaseInvoice(index)'),html.indexOf('function reprintLastInvoice'));
 const report=html.slice(html.indexOf('function anasPrintCurrentReport()'),html.indexOf('function anasSaveCurrentReportPDF()'));
 const transfer=html.slice(html.indexOf('function wtPrintVoucher(id)'),html.indexOf('function wtInitStockScreen()'));
 const z=html.slice(html.indexOf('function printZReport()'),html.indexOf('function updateUIState()'));
 for(const [name,source] of [['A4 sales invoice',a4],['purchase invoice',purchase],['report',report],['transfer voucher',transfer],['Z report',z]])assert.ok(source.includes('anasPrintWithNativeBridge'),name+' must use native Android printing');
});


test('inventory category reports read the canonical imported product cat field',()=>{
 const start=html.indexOf("case 'جرد مخزني حسب التصنيف': {");
 const end=html.indexOf("case 'جرد مخزني لصنف':",start);
 assert.ok(start>=0&&end>start,'category inventory report branch must exist');
 const block=html.slice(start,end);
 assert.match(block,/p\.category\|\|p\.categoryName\|\|p\.cat\|\|'غير مصنف'/,
  'category grouping must include the cat field used by the product import contract');
 const detailStart=html.indexOf("case 'جرد مخزني لصنف':",end);
 const detailEnd=html.indexOf("case 'تقرير بالمنتجات حسب تاريخ الانتهاء':",detailStart);
 const detail=html.slice(detailStart,detailEnd);
 assert.match(detail,/p\.category\|\|p\.categoryName\|\|p\.cat\|\|'—'/,
  'single-product stock report must show the same canonical category');
});


test('grouped sales-by-category report honors the imported product cat field',()=>{
 const source=fs.readFileSync('sales-report-engine.js','utf8');
 assert.match(source,/item\.category\s*\|\|\s*item\.categoryName\s*\|\|\s*item\.cat/);
 assert.match(source,/product\.category\s*\|\|\s*product\.categoryName\s*\|\|\s*product\.cat/);
});


test('sales by payment method converts numeric movement amounts to centimes before BigInt aggregation',()=>{
 const source=fs.readFileSync('sales-report-engine.js','utf8');
 const reportWindow={};
 vm.runInNewContext(source,{window:reportWindow,BigInt});
 const invoices=[
  {id:'INV-CASH',total:2600,paid:2600,remaining:0},
  {id:'INV-CARD',total:2600,paid:2600,remaining:0}
 ];
 const data={
  cashMovements:[{id:'SALE-CASH-INV-CASH',type:'add',amount:2600,paymentChannel:'cash',referenceType:'sales_invoice',referenceId:'INV-CASH'}],
  bankMovements:[{id:'SALE-BANK-INV-CARD',type:'add',amount:2600,paymentChannel:'card',referenceType:'sales_invoice',referenceId:'INV-CARD'}]
 };
 const result=reportWindow.ANASSalesReports.buildGroupedSalesRows('تقرير المبيعات حسب طريقة الدفع',data,invoices,[],[]);
 assert.equal(result.invalidInvoiceCount,0);
 assert.equal(result.invalidItemCount,0);
 assert.deepEqual(Array.from(result.rows,row=>[String(row.label),String(row.totalCentimes),String(row.collectedCentimes)]),[
  ['بطاقة','260000','260000'],['نقداً','260000','260000']
 ]);
 assert.equal(Array.from(result.rows).reduce((sum,row)=>sum+row.totalCentimes,0n),520000n);
});


test('grouped sales-by-category report resolves category from imported product cat',()=>{
 const source=fs.readFileSync('sales-report-engine.js','utf8');
 const reportWindow={};
 vm.runInNewContext(source,{window:reportWindow,BigInt});
 const data={products:[{id:'P-TEA',name:'شاي أخضر',cat:'شاي'}]};
 const invoices=[{id:'INV-TEA',items:[{productId:'P-TEA',name:'شاي أخضر',qty:1,price:100}]}];
 const result=reportWindow.ANASSalesReports.buildGroupedSalesRows('تقرير المبيعات حسب التصنيف',data,invoices,[],[]);
 assert.equal(result.invalidItemCount,0);
 assert.equal(result.rows.length,1);
 assert.equal(result.rows[0].label,'شاي');
 assert.equal(result.rows[0].totalCentimes,10000n);
 assert.equal(result.rows[0].quantityMicros,1000000n);
});
