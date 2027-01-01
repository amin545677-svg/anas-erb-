'use strict';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function reportParseDate(value) {');
const end=html.indexOf("\n        const ANAS_REPORT_RANGE_STORAGE_KEY",start);
assert.ok(start>=0&&end>start,'report parser must exist');
const parseDate=vm.runInNewContext('(()=>{'+html.slice(start,end)+';return reportParseDate;})()');
test('five real-world invoice date shapes including Arabic clock suffixes are accepted',()=>{
 const invoices=[
  {id:'INV-1',date:'2026/11/14, 12:43:17'},
  {id:'INV-2',date:'2026/11/8, 2:31:22 م'},
  {id:'INV-3',date:'2026/11/7, 7:40:03 ص'},
  {id:'INV-4',invoiceDate:'2026-11-06T09:15:00'},
  {id:'INV-5',createdAt:'14/11/2026'}
 ];
 const parsed=invoices.map(x=>parseDate(x.date||x.invoiceDate||x.createdAt));
 assert.equal(parsed.filter(Boolean).length,5);
 assert.deepEqual(parsed.map(d=>d&&[d.getFullYear(),d.getMonth()+1,d.getDate()]),[[2026,11,14],[2026,11,8],[2026,11,7],[2026,11,6],[2026,11,14]]);
 assert.equal(parseDate('2026-02-31'),null);
 assert.equal(parseDate('2026-04-31'),null);
 assert.ok(parseDate('2024-02-29'));
});
test('Arabic-Indic and Persian digits and epoch milliseconds parse safely',()=>{
 assert.deepEqual([parseDate('٢٠٢٦/١١/٨'),parseDate('۲۰۲۶-۱۱-۰۷')].map(d=>d&&[d.getFullYear(),d.getMonth()+1,d.getDate()]),[[2026,11,8],[2026,11,7]]);
 assert.ok(parseDate(Date.UTC(2026,10,14)));
});
test('report range prioritizes supported alternate date fields',()=>{
 const start=html.indexOf('function reportItemInRange('),end=html.indexOf('\n        function getReportInvoices',start);
 assert.ok(start>=0&&end>start);
 const source=html.slice(start,end);
 for(const key of ["'date'","'invoiceDate'","'createdAt'","'timestamp'","'time'","'day'"])assert.ok(source.includes(key),key+' must be supported');
});

test('store movement buttons render the full modal with SVG, print and CSV actions',()=>{
 const runtime=fs.readFileSync(new URL('../anas-live-status.js',import.meta.url),'utf8');
 for(const token of ['renderStoreMovementReport','customReportModal','anas-store-movement-kpis','data-store-print','data-store-csv','<svg viewBox'])assert.ok(runtime.includes(token),token+' must be wired');
 assert.match(runtime,/title==='حركة المتجر'\|\|title==='حركة المتجر - رسم بياني'/);
});
test('customer ledger uses the shared ordered date resolver and inquiry tabs exist',()=>{
 const runtime=fs.readFileSync('anas-live-status.js','utf8');
 assert.ok(runtime.includes('const dateOf=row=>reportRecordDate(row)'));
 for(const token of ['invoiceDate','createdAt','timestamp','time','day','anas-inquiry-filter-tabs'])assert.ok(runtime.includes(token),token+' must be supported');
});

test('sales report includes all five Arabic date/time invoice shapes and falls through invalid preferred fields',()=>{
 const rangeStart=html.indexOf('function reportItemInRange(');
 const rangeEnd=html.indexOf('function getReportPurchases()',rangeStart);
 assert.ok(rangeStart>=0&&rangeEnd>rangeStart,'sales report range functions must be isolatable');
 const rangeSource=html.slice(rangeStart,rangeEnd);
 const invoices=[
  {id:'INV-AR-1',date:'2026/11/14, 12:43:17'},
  {id:'INV-AR-2',date:'2026/11/8, 2:31:22 م'},
  {id:'INV-AR-3',date:'2026/11/7, 7:40:03 ص'},
  {id:'INV-AR-4',invoiceDate:'2026-11-06T09:15:00'},
  {id:'INV-AR-5',createdAt:'14/11/2026'},
  {id:'INV-AR-6',date:'invalid-date',invoiceDate:'2026-11-12T14:00:00 م'}
 ];
 const context={AppData:{invoices},getReportRange:()=>({from:'2026-11-01',to:'2026-11-30'}),
  reportParseDate:parseDate,reportLocalDateValue:d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
 vm.createContext(context);vm.runInContext(rangeSource,context);
 const matched=vm.runInContext('getReportInvoices()',context);
 assert.equal(matched.length,6,'all five Arabic/alternate date shapes plus invalid-first-field fallback must be included');
 assert.deepEqual(matched.map(x=>x.id),invoices.map(x=>x.id));
});


test('approved sales reports exclude cancelled, voided, draft and unposted invoices',()=>{
 const helperStart=html.indexOf('function anasIsApprovedReportInvoice(');
 const helperEnd=html.indexOf('function applyReportDateRange()',helperStart);
 assert.ok(helperStart>=0&&helperEnd>helperStart,'approved report invoice helpers must exist');
 const context={
  getReportInvoices:()=>[
   {id:'OK',total:'10.00'},
   {id:'CANCEL',total:'90.00',status:'CANCELLED'},
   {id:'VOID',total:'80.00',status:'VOIDED'},
   {id:'DRAFT',total:'70.00',status:'DRAFT'},
   {id:'PENDING',total:'60.00',status:'PENDING'},
   {id:'UNPOSTED',total:'50.00',posted:false}
  ],
  anasProfitInvoiceIsApproved:invoice=>{
   const status=String(invoice.status||'').toUpperCase();
   return invoice.cancelled!==true&&invoice.isCancelled!==true&&invoice.reversed!==true&&invoice.approved!==false&&invoice.isApproved!==false&&invoice.posted!==false&&!['CANCELLED','CANCELED','VOID','VOIDED','DRAFT','PENDING','AWAITING_APPROVAL','UNCONFIRMED','REJECTED','REVERSED','DELETED','PENDING_APPROVAL','UNAPPROVED'].includes(status);
  },
  anasProfitMoneyToCents:value=>{
   if(typeof value!=='number'&&typeof value!=='string')return null;
   const m=/^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value).trim());
   if(!m)return null;const n=BigInt(m[2])*100n+BigInt((m[3]||'').padEnd(2,'0'));return m[1]==='-'?-n:n;
  }
 };
 vm.createContext(context);vm.runInContext(html.slice(helperStart,helperEnd),context);
 const approved=context.getReportApprovedInvoices();
 assert.deepEqual(approved.map(x=>x.id),['OK']);
 assert.equal(context.reportSumCurrency(approved,['total']),10);
 assert.ok(Number.isNaN(context.reportSumCurrency([{total:'10.00'},{total:'bad'}],['total'])));
 assert.equal(context.reportSumCurrency([{total:'0.10'},{total:0.2},{total:'100.01'}],['total']),100.31);
});

test('Z report uses Algeria-local calendar day rather than UTC date at local midnight',()=>{
 const start=html.indexOf('function printZReport() {');
 const end=html.indexOf('\n        function ',start+20);
 assert.ok(start>=0&&end>start,'Z report function must exist');
 const captured={};
 class FixedLocalDate extends Date {
  constructor(...args){if(args.length)super(...args);else super('2026-11-29T23:30:00.000Z');}
  getFullYear(){return 2026;} getMonth(){return 10;} getDate(){return 30;}
  toISOString(){return '2026-11-29T23:30:00.000Z';}
 }
 const area={innerHTML:''};
 let fallbackPrinted=false,fallbackMarkup='';
 const popup={document:{open(){fallbackMarkup='';},write(value){fallbackMarkup+=String(value);},close(){}},focus(){},print(){fallbackPrinted=true;}};
 const context={
  Date:FixedLocalDate,AppData:{cashMovements:[],caisseBalance:1234,appName:'ANAS ERP',storeConfig:{printerWidth:'80mm'}},
  applyReportDateRange:()=>true,getReportApprovedInvoices:()=>[{total:10,paid:10,remaining:0}],
  getReportRange:()=>({from:'',to:''}),
  reportLocalDateValue:d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),
  anasPrintWithNativeBridge:()=>false,
  anasGetZReportTotal:()=>10,anasFormatZReportTotal:v=>String(v),
  anasFormatZReportCashBalance:v=>String(v),anasEscapeHTML:v=>String(v),
  document:{getElementById:id=>id==='receiptPrintArea'?area:null},
  window:{anasBuildCashDailyClosing:(movements,day,balance)=>{captured.day=day;captured.balance=balance;return{matches:true};},open:()=>popup,print:()=>{}}
 };
 vm.createContext(context);vm.runInContext(html.slice(start,end),context);context.printZReport();
 assert.equal(captured.day,'2026-11-30');
 assert.equal(captured.balance,1234);
 assert.equal(fallbackPrinted,true);
 assert.ok(fallbackMarkup.includes('@page{size:auto;margin:0}'));
 assert.ok(fallbackMarkup.includes('width:80mm'));
 assert.ok(!fallbackMarkup.includes('58mm auto'));
});

test('sales detail, dashboard statistics and Z report use approved invoice scope',()=>{
 const detailStart=html.indexOf('function showReportDetails(');
 const detail=html.slice(detailStart,detailStart+1800);
 const statsStart=html.indexOf('function renderAllStatistics()');
 const stats=html.slice(statsStart,statsStart+2400);
 const zStart=html.indexOf('function printZReport()');
 const z=html.slice(zStart,zStart+900);
 assert.match(detail,/getReportApprovedInvoices/);
 assert.match(stats,/getReportApprovedInvoices/);
 assert.match(z,/getReportApprovedInvoices/);
 assert.match(stats,/reportSumCurrency/);
});


test('store movement report counts only approved invoices and sums money in exact centimes',()=>{
 const runtime=fs.readFileSync('anas-live-status.js','utf8');
 const start=runtime.indexOf('function buildStoreMovementMetrics(data,range){');
 const end=runtime.indexOf('\n  g.anasFilterReportRowsByRange',start);
 assert.ok(start>=0&&end>start,'store movement metric builder must exist');
 const source=runtime.slice(start,end);
 const approved=row=>{const status=String(row.status||'').toUpperCase();return row.cancelled!==true&&row.isCancelled!==true&&row.reversed!==true&&row.approved!==false&&row.isApproved!==false&&row.posted!==false&&!['CANCELLED','CANCELED','VOID','VOIDED','DRAFT','PENDING','AWAITING_APPROVAL','UNCONFIRMED','REJECTED','REVERSED','DELETED','PENDING_APPROVAL','UNAPPROVED'].includes(status);};
 const context={g:{anasIsApprovedReportInvoice:approved,anasProfitMoneyToCents:value=>{
  if(typeof value!=='number'&&typeof value!=='string')return null;
  const m=/^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value).trim().replace(',','.'));
  if(!m)return null;const cents=BigInt(m[2])*100n+BigInt((m[3]||'').padEnd(2,'0'));return m[1]==='-'?-cents:cents;
 }},filterReportRowsInRange:rows=>rows};
 vm.createContext(context);vm.runInContext(source,context);
 const data={
  invoices:[
   {id:'A',total:'0.10',paid:'0.10',remaining:'0.00'},
   {id:'B',total:'0.20',paid:'0.10',remaining:'0.10'},
   {id:'C',total:'90.00',paid:'90.00',remaining:'0.00',status:'CANCELLED'},
   {id:'D',total:'80.00',paid:'0.00',remaining:'80.00',status:'DRAFT'}
  ],
  returns:[{status:'POSTED',originalInvoiceType:'sales_invoice',total:'0.05'}],
  purchases:[{total:'0.30'}],expenses:[{amt:'0.10'}],caisseBalance:'0.20'
 };
 const result=context.buildStoreMovementMetrics(data,{});
 assert.deepEqual(result.sales.map(x=>x.id),['A','B']);
 assert.equal(result.metrics[0][1],0.25);
 assert.equal(result.metrics[1][1],0.20);
 assert.equal(result.metrics[2][1],0.10);
 assert.equal(result.metrics[3][1],0.30);
 assert.equal(result.metrics[4][1],0.10);
 assert.equal(result.metrics[5][1],0.20);
});

test('store movement report fails closed on malformed money instead of showing zero',()=>{
 const runtime=fs.readFileSync('anas-live-status.js','utf8');
 const start=runtime.indexOf('function buildStoreMovementMetrics(data,range){');
 const end=runtime.indexOf('\n  g.anasFilterReportRowsByRange',start);
 const source=runtime.slice(start,end);
 const context={g:{anasIsApprovedReportInvoice:()=>true,anasProfitMoneyToCents:value=>{
  const m=/^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value).trim().replace(',','.'));
  if(!m)return null;const cents=BigInt(m[2])*100n+BigInt((m[3]||'').padEnd(2,'0'));return m[1]==='-'?-cents:cents;
 }},filterReportRowsInRange:rows=>rows};
 vm.createContext(context);vm.runInContext(source,context);
 const result=context.buildStoreMovementMetrics({invoices:[{total:'bad',paid:'bad',remaining:'bad'}],purchases:[],expenses:[],returns:[]},{});
 assert.ok(Number.isNaN(result.metrics[0][1]));
 assert.ok(Number.isNaN(result.metrics[1][1]));
});

test('store movement invoice table uses the same cash-paid precedence and centime parser as its KPI',()=>{
 const runtime=fs.readFileSync('anas-live-status.js','utf8');
 const builderStart=runtime.indexOf('function buildStoreMovementMetrics(data,range){');
 const builderEnd=runtime.indexOf('\n  g.anasFilterReportRowsByRange',builderStart);
 const renderStart=runtime.indexOf('function renderStoreMovementReport(chartMode){');
 const renderEnd=runtime.indexOf('\n  function hookShowReportDetails()',renderStart);
 assert.ok(builderStart>=0&&builderEnd>builderStart&&renderStart>=0&&renderEnd>renderStart,'store report metric and renderer functions must exist');
 const source=runtime.slice(builderStart,builderEnd)+'\n'+runtime.slice(renderStart,renderEnd);
 const nodes={
  title:{textContent:''},
  content:{innerHTML:'',querySelector:()=>({addEventListener(){}})},
  modal:{classList:{add(){}}}
 };
 const g={
  AppData:{invoices:[{id:'INV-CASH-MISMATCH',date:'2026-02-01',total:100,paid:100,cashPaid:50,remaining:50}],purchases:[],expenses:[],returns:[],caisseBalance:50},
  applyReportDateRange:()=>true,getReportRange:()=>({from:'',to:''}),
  anasIsApprovedReportInvoice:()=>true,
  anasProfitMoneyToCents:value=>{
   if(typeof value!=='number'&&typeof value!=='string')return null;
   const m=/^(-?)([0-9]+)(?:[.]([0-9]{1,2}))?$/.exec(String(value).trim().replace(',','.'));
   if(!m)return null;
   const cents=BigInt(m[2])*100n+BigInt((m[3]||'').padEnd(2,'0'));
   return m[1]==='-'?-cents:cents;
  },
  document:{getElementById:id=>({customReportTitle:nodes.title,customReportContent:nodes.content,customReportModal:nodes.modal})[id]||null},
  open:()=>null
 };
 const context={g,BigInt,Number,String,Object,Array,Math,Date,Map,Set,reportRecordDate:row=>row.date||null,filterReportRowsInRange:rows=>rows};
 vm.createContext(context);vm.runInContext(source,context);
 assert.equal(vm.runInContext('renderStoreMovementReport(false)',context),true);
  const html=nodes.content.innerHTML,idIndex=html.indexOf('INV-CASH-MISMATCH'),rowStart=html.lastIndexOf('<tr',idIndex),rowEnd=html.indexOf('</tr>',idIndex);
  const rowHtml=rowStart>=0&&rowEnd>=0?html.slice(rowStart,rowEnd+5):'';
  const cells=rowHtml.split('<td').slice(1).map(cell=>cell.slice(cell.indexOf('>')+1,cell.indexOf('</td>')).trim());
  assert.deepEqual(cells,['INV-CASH-MISMATCH','2026-02-01','100,00 د.ج','50,00 د.ج','50,00 د.ج'],
   'invoice detail must display the same cashPaid field used by the KPI, not the later paid snapshot');
  assert.ok(html.includes('<span>المدفوع عند البيع</span><strong>50,00 د.ج</strong>'));
  g.AppData.caisseBalance=undefined;
  context.renderStoreMovementReport(false);
  assert.ok(nodes.content.innerHTML.includes('<span>الرصيد الحالي للصندوق</span><strong>غير صالح</strong>'),
   'the report must not fabricate a cash balance from invoice receipts minus expenses');
});


const runtime=fs.readFileSync('anas-live-status.js','utf8');
test('ISO report date cells are rendered as localized Algeria dates without changing invalid values',()=>{
 const start=runtime.indexOf('function formatReportDateCell(value) {');
 const end=runtime.indexOf('function applyReportMobileHardening()',start);
 assert.ok(start>=0&&end>start,'runtime report date formatter must exist');
 const formatter=vm.runInNewContext('(()=>{'+runtime.slice(start,end)+';return formatReportDateCell;})()');
 assert.notEqual(formatter('2026-11-06T09:15:00'),'2026-11-06T09:15:00');
 assert.equal(formatter('not-an-iso-date'),'not-an-iso-date');
 assert.equal(formatter('2026-02-31'),'2026-02-31');
});
test('report tables are RTL, horizontally contained, sticky-headed and use tabular numerals',()=>{
 assert.match(runtime,/anas-report-mobile-rtl-hardening/);
 assert.match(runtime,/table\.style\.tableLayout='fixed'/);
 assert.match(runtime,/fontVariantNumeric='tabular-nums'/);
 assert.match(runtime,/th\.style\.position='sticky'/);
 assert.match(runtime,/MutationObserver/);
});


test('reports expose explicit today, month, year and all-period presets',()=>{
 const runtime=fs.readFileSync('anas-live-status.js','utf8');
 const start=runtime.indexOf('function installReportPeriodPresets(){');
 const end=runtime.indexOf('function installNavigationHooks()',start);
 assert.ok(start>=0&&end>start,'report period preset installer must exist');
 const source=runtime.slice(start,end);
 for(const token of ["['today','اليوم'","['month','هذا الشهر'","['year','هذه السنة'","['all','كل الفترات'","aria-pressed","applyReportDateRange","reportDateFrom","reportDateTo"])
  assert.ok(source.includes(token),'missing report period behavior: '+token);
 assert.match(runtime,/installWarehouseTransferGuards\(\);installReportPeriodPresets\(\);/);
});

test('all-period preset clears both date bounds and custom ranges remain detectable',()=>{
 const runtime=fs.readFileSync('anas-live-status.js','utf8');
 const start=runtime.indexOf('function installReportPeriodPresets(){');
 const end=runtime.indexOf('function installNavigationHooks()',start);
 const source=runtime.slice(start,end);
 assert.match(source,/\['all','كل الفترات',\(\)=>\(\{from:'',to:''\}\)\]/);
 assert.match(source,/return'custom'/);
 assert.match(source,/updateActive\(detect\(\)\)/);
});

test('financial analytics period selector applies the chosen period to invoices and expenses',()=>{
 const runtime=fs.readFileSync('anas-live-status.js','utf8');
 const start=runtime.indexOf('function installMicroPosAnalyticsPeriodAdapter()');
 const end=runtime.indexOf('function renderCapitalReport(',start);
 assert.ok(start>=0&&end>start);
 const source=runtime.slice(start,end);
 assert.match(source,/selectedPeriod\s*=\s*['"]today['"]/);
 assert.match(source,/period:selectedPeriod,now,getDate,approvedOnly:true/);
 assert.match(source,/period:selectedPeriod,now,getDate,approvedOnly:false/);
 assert.match(source,/selectedPeriod\s*=\s*period/);
});
