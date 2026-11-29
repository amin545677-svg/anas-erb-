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
 const runtime=fs.readFileSync('anas-live-status.js','utf8');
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
 const context={
  Date:FixedLocalDate,AppData:{cashMovements:[],caisseBalance:1234,appName:'ANAS ERP'},
  applyReportDateRange:()=>true,getReportApprovedInvoices:()=>[{total:10,paid:10,remaining:0}],
  getReportRange:()=>({from:'',to:''}),
  reportLocalDateValue:d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),
  anasGetZReportTotal:()=>10,anasFormatZReportTotal:v=>String(v),
  anasFormatZReportCashBalance:v=>String(v),anasEscapeHTML:v=>String(v),
  document:{getElementById:id=>id==='receiptPrintArea'?area:null},
  window:{anasBuildCashDailyClosing:(movements,day,balance)=>{captured.day=day;captured.balance=balance;return{matches:true};},print:()=>{}}
 };
 vm.createContext(context);vm.runInContext(html.slice(start,end),context);context.printZReport();
 assert.equal(captured.day,'2026-11-30');
 assert.equal(captured.balance,1234);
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
