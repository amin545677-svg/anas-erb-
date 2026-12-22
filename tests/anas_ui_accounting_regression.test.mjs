import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('..', import.meta.url);
const read = path => fs.readFileSync(new URL(path, root), 'utf8');
const html = read('index.html');
const builder = read('scripts/build-staging-hosting.mjs');
const cartJs = read('anas-pos-floating-cart.js');
const cartCss = read('anas-pos-floating-cart.css');
const safeCss = read('anas-erp-ui-safe-enhancements.css');
const salesReportEngine = read('sales-report-engine.js');

function contrastRatio(foreground, background) {
  const lum = hex => {
    const rgb = hex.match(/[0-9a-f]{2}/gi).map(v => parseInt(v,16)/255).map(v => v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
    return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];
  };
  const a=lum(foreground),b=lum(background);
  return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
}

test('strict report date parser rejects impossible calendar dates', () => {
  const start=html.indexOf('function reportParseDate(value)');
  const end=html.indexOf('\n        const ANAS_REPORT_RANGE_STORAGE_KEY',start);
  assert.ok(start>=0&&end>start);
  const context={};
  vm.runInNewContext(html.slice(start,end)+';globalThis.parseDate=reportParseDate;',context);
  assert.equal(context.parseDate('2026-02-31'),null);
  assert.equal(context.parseDate('2026-02-28').getDate(),28);
});

test('inventory cost aggregation is centime-exact and flags missing cost', () => {
  const start=html.indexOf('function anasInventoryCostAggregateCents(products)');
  const end=html.indexOf('\n        function anasPurchaseLineTotalForRecordCents',start);
  assert.ok(start>=0&&end>start);
  const context={
    anasPurchaseToQtyUnits:value=>Number.isFinite(Number(value))?Math.round(Number(value)*1000000):NaN,
    anasPurchaseToCents:value=>value==null||String(value).trim()===''?NaN:Math.round(Number(value)*100),
    anasPurchaseStockValueCents:(qty,cost)=>Number((BigInt(qty)*BigInt(cost)+500000n)/1000000n)
  };
  vm.runInNewContext(html.slice(start,end)+';globalThis.aggregate=anasInventoryCostAggregateCents;',context);
  const result=context.aggregate([{stock:'1.25',buyPrice:'10.01'},{stock:'0.5',buyPrice:'2.50'},{stock:'0',buyPrice:''},{stock:'2',buyPrice:''}]);
  assert.equal(result.totalCentimes,1376);
  assert.equal(result.validRecords,3);
  assert.equal(result.invalidRecords,1);
});

test('fractional POS weights use BigInt milliquantity and centime rounding', () => {
  const start=cartJs.indexOf('const QUICK_WEIGHT_MILLIS_MAP');
  const end=cartJs.indexOf('function currentCart()',start);
  assert.ok(start>=0&&end>start);
  const context={window:{}};
  vm.runInNewContext(cartJs.slice(start,end)+';globalThis.api={parseQtyToMillisBigInt,computeLineTotalCentimesBigInt,formatMillisToQtyString};',context);
  assert.equal(String(context.api.parseQtyToMillisBigInt('0.25')),'250');
  assert.equal(String(context.api.computeLineTotalCentimesBigInt(12500n,250n)),'3125');
  assert.equal(context.api.formatMillisToQtyString(250n),'0.25');
});

test('POS has one active checkout surface and hides legacy totals when cart is populated', () => {
  assert.match(cartJs,/view\.classList\.toggle\('anas-has-unified-cart',active&&cart\.length>0\)/);
  assert.match(cartCss,/#view-pos\.anas-has-unified-cart \.bottom-totals-bar\{display:none!important\}/);
  assert.match(cartJs,/computeLineTotalCentimesBigInt/);
});

test('customer statement invalid amounts are excluded from running balance, not converted to zero', () => {
  assert.ok(html.includes("const centsOf=m=>{if(Number.isSafeInteger(m.amountCentimes))return BigInt(m.amountCentimes);"));
  assert.ok(html.includes(String.raw`if(!/^\d+(?:\.\d{1,2})?$/.test(raw))return null;`));
  assert.ok(html.includes("const amount=centsOf(m),delta=signed(m);"));
});

test('profit report explicitly excludes incomplete-cost sales from confirmed profit', () => {
  assert.match(html,/incompleteCostRevenue/);
  assert.match(html,/ربح البنود مكتملة التكلفة فقط/);
  assert.match(html,/لم تُسجّل البنود الناقصة التكلفة كتكلفة صفر/);
  assert.doesNotMatch(html,/فسيُحسب الربح على أساس تكلفة صفر/);
});


test('profit report uses invoice-line historical cost only and never current product cost fallback', () => {
  const start=html.indexOf('function anasHistoricalSaleUnitCost(item) {');
  const end=html.indexOf('function showProfitsReportModal()',start);
  assert.ok(start>=0&&end>start);
  const context={};
  vm.runInNewContext(html.slice(start,end)+';globalThis.resolveCost=anasHistoricalSaleUnitCost;',context);
  assert.equal(context.resolveCost({buyPrice:'12.50'}),12.5);
  assert.equal(context.resolveCost({costPrice:8}),8);
  assert.equal(context.resolveCost({purchasePrice:7}),7);
  assert.equal(context.resolveCost({}),null);
  assert.equal(context.resolveCost({buyPrice:null,costPrice:'4.25'}),4.25);
  assert.equal(context.resolveCost({buyPrice:'-1'}),null);
  const profitStart=html.indexOf('function showProfitsReportModal()');
  const profitEnd=html.indexOf('const ANAS_QUERY_OPTIONS',profitStart);
  const profitSource=html.slice(profitStart,profitEnd);
  assert.equal((profitSource.match(/anasHistoricalSaleUnitCost\(it\)/g)||[]).length,2);
  assert.doesNotMatch(profitSource,/prod\s*\?\s*prod\.buyPrice/);
  assert.match(profitSource,/لا يُستخدم سعر الشراء الحالي للمنتج بديلاً عن التكلفة التاريخية/);
});

test('all previously unlinked report routes have explicit AppData-backed handlers', () => {
  const titles = [
    'تقرير بالفواتير المرتجع-مبيعات','تقرير بفواتير المبيعات التي تم إلغاؤها','تقرير بعروض الأسعار','إجمالي الضرائب حسب الصنف','إجمالي الضرائب حسب العميل',
    'تقرير بحركة الرصيد الافتتاحي والقيد للعميل','تقرير بالفواتير للعميل','تقرير بالفواتير للعميل - إجمالي','تقرير بالفواتير المرتجع لعميل',
    'تقرير بسندات القبض لعميل','تقرير بسندات الصرف لعميل','تقرير بحركة التسديد لعميل','تقرير إجمالي حسب الصنف لعميل',
    'تقرير بحركة سداد العملاء','تقرير بحركة سداد العملاء حسب طريقة الدفع','تقرير بحركة الرصيد الافتتاحي والقيد للمورد',
    'تقرير بفواتير المورد','تقرير بفواتير المورد - إجمالي','تقرير بسندات الصرف لمورد','تقرير بسندات القبض لمورد',
    'تقرير بحركة التسديد لمورد','تقرير إجمالي حسب الصنف لمورد','تقرير بحركة سداد الموردين','تقرير بحركة سداد الموردين حسب طريقة الدفع',
    'تقرير رأس المال','حساب الزكاة','تقرير بالإقرار الضريبي','تقرير بالإقرار الضريبي مع المرتجع','تقرير بالمصروفات','تقرير بالمصروفات لحساب',
    'جرد مخزني حسب التصنيف','جرد مخزني لصنف','تقرير بالمنتجات حسب تاريخ الانتهاء','تقرير بالمنتجات التالفة'
  ];
  for (const title of titles) assert.ok(html.includes("case '"+title+"'"),title);
  assert.match(html,/const renderGenericReport = title =>/);
  assert.ok(html.includes('const reportSources=auditSourceMap[title]||[];'));
  assert.match(html,/background:var\(--mp-table-head/);
  assert.match(html,/background:var\(--mp-card-bg/);
  assert.match(html,/AppData\.returns/);
  assert.match(html,/AppData\.clientMovements/);
  assert.match(html,/AppData\.supplierMovements/);
});

test('expense grouping and product movement remain backed by AppData and BigInt', () => {
  assert.match(html,/const expenses=\(Array\.isArray\(AppData\.expenses\)\?AppData\.expenses:\[\]\)\.filter\(e=>reportItemInRange\(e\)\), groups=new Map\(\)/);
  assert.match(html,/const productRows=\[\],\{from:kardexFrom,to:kardexTo\}=getReportRange\(\)/);
  assert.match(html,/const svg=bars\.map/);
});

test('dark palette meets WCAG AA for navigation and scoped actions', () => {
  assert.ok(contrastRatio('#f8fafc','#0f172a')>=4.5);
  assert.ok(contrastRatio('#f8fafc','#1e293b')>=4.5);
  assert.ok(contrastRatio('#f8fafc','#334155')>=4.5);
  assert.match(html,/#anasQuickBottomNav\{background:#0f172a;border-color:#1e293b/);
  assert.match(safeCss,/#view-settings \.settings-card/);
  assert.match(safeCss,/#aiHubTabContent \.anas-ai-quick-actions/);
});

test('Hosting trigger includes app changes while Functions trigger includes V42 sale paths but excludes unrelated UI-only changes', () => {
  const hosting=read('.github/workflows/deploy-reverse-ledger-console-staging.yml');
  const functions=read('.github/workflows/deploy-reverse-ledger-functions-staging.yml');
  const hostPush=hosting.match(/\n  push:\n([\s\S]*?)\n\npermissions:/)?.[1]||'';
  const fnPush=functions.match(/\n  push:\n([\s\S]*?)\n\npermissions:/)?.[1]||'';
  for (const pattern of ["'index.html'","'erp/**'","'sw.js'","'anas-*.js'","'anas-*.css'","'firebase/**'","'.github/workflows/**'"]) assert.ok(hostPush.includes(pattern),pattern);
  assert.ok(fnPush.includes("'functions/**'"));
  for (const pattern of ["'index.html'","'sync/**'","'tests/v42_runtime_installer.test.mjs'"]) assert.ok(fnPush.includes(pattern),pattern);
  for (const pattern of ["'erp/**'","'sw.js'","'anas-*.js'","'anas-*.css'","'firebase/**'"]) assert.ok(!fnPush.includes(pattern),pattern);
  assert.ok(fs.existsSync(new URL('.github/workflows/deploy-staging-firestore-rules.yml',root)));
});

test('saved report date range uses a real calendar-date matcher', () => {
  const start=html.indexOf('function reportParseDate(value)');
  const end=html.indexOf('// بدء التشغيل',start);
  assert.ok(start>=0&&end>start);
  const rangeInit=html.slice(start,end);
  assert.match(rangeInit,/\/\^\\d\{4\}-\\d\{2\}-\\d\{2}\$\//);
  assert.doesNotMatch(rangeInit,/\/\^\\\\d\{4\}/);
});

test('product kardex safely excludes invalid dates before computing opening balance', () => {
  assert.ok(html.includes("const before=all.filter(m=>{const d=reportParseDate(m.date);return !!(kardexFrom&&d&&reportLocalDateValue(d)<kardexFrom);});"));
  assert.ok(html.includes("sort((a,b)=>{const da=reportParseDate(a.date),db=reportParseDate(b.date);"));
});

test('dark AI quick actions and invoice/settings actions have explicit dark surfaces and readable text', () => {
  assert.match(safeCss,/#aiHubTabContent \.anas-ai-quick-actions button/);
  assert.match(safeCss,/background-color:#1e293b!important;[\s\S]*?color:#f8fafc!important/);
  assert.match(safeCss,/#view-invoices-list/);
  assert.match(safeCss,/#settingsModal/);
  assert.ok(contrastRatio('#f8fafc','#1e293b')>=4.5);
  assert.ok(contrastRatio('#f8fafc','#0f172a')>=4.5);
});

test('sale return inventory restoration reduces exact reported COGS and net profit', () => {
  assert.ok(html.includes("const totalCostCents=profitSummary.cogsCents-restoredCostCents;"));
  assert.ok(html.includes("const confirmedSalesCents=salesCents-incompleteCostRevenueCents;"));
  assert.ok(html.includes("const netProfitCents=confirmedSalesCents-returnCents-(cogsCents-restoredCostCents)-truckExpenseCents;"));
  assert.ok(html.includes("salesCents,confirmedSalesCents,returnsCents:returnCents"));
  assert.ok(html.includes("const totalRevenueCents=profitSummary.salesCents-returnCents;"));
});

test('AI executive dashboard shares the same centime-exact BigInt inventory valuation engine', () => {
  const start=html.indexOf('function anasRenderAiExecutiveDashboard()');
  const end=html.indexOf('\n        function ',start+1);
  assert.ok(start>=0&&end>start);
  const dashboard=html.slice(start,end);
  assert.match(dashboard,/const stockCostAggregate=anasInventoryCostAggregateCents\(products\)/);
  assert.match(dashboard,/const inventoryValue=stockCostAggregate\.totalCentimes\/100/);
  assert.match(dashboard,/stockCostAggregate\.invalidRecords/);
  assert.doesNotMatch(dashboard,/inventoryValue\s*\+=\s*row\.stock\s*\*\s*row\.cost/);
  assert.match(dashboard,/قيمة المخزون بسعر الشراء/);
});


test('AI hub renders four AppData-backed KPIs per tab and shares centime-exact inventory valuation', () => {
  const start=html.indexOf('function anasGetAiHubKpiMetrics(tabKey)');
  const end=html.indexOf('function anasRenderAiHubKpis()',start);
  assert.ok(start>=0&&end>start);
  const context={
    AppData:{
      products:[{stock:'2',buyPrice:'100'}],
      customers:[{debt:'20'}],
      suppliers:[{balance:'30'}],
      invoices:[{id:'I-1'}],
      clientMovements:[],
      purchases:[]
    },
    anasInventoryCostAggregateCents:()=>({totalCentimes:51154260,validRecords:1,invalidRecords:0}),
    anasPurchaseToCents:value=>value==null||String(value).trim()===''?NaN:Math.round(Number(value)*100),
    anasPurchaseToQtyUnits:value=>Number.isFinite(Number(value))?Math.round(Number(value)*1000000):NaN,
    anasGetInvoiceCollectionBalance:()=>({status:'valid',totalCents:10000,paidCents:4000,remainingCents:6000})
  };
  vm.runInNewContext(html.slice(start,end)+';globalThis.getMetrics=anasGetAiHubKpiMetrics;',context);
  for(const tab of ['all','products','customers','suppliers','invoices'])assert.equal(context.getMetrics(tab).length,4,tab);
  const allInventory=context.getMetrics('all').find(metric=>metric.label==='قيمة المخزون بسعر الشراء');
  const productInventory=context.getMetrics('products').find(metric=>metric.label==='قيمة المخزون بسعر الشراء');
  assert.equal(allInventory.value,'511,542.60 دج');
  assert.equal(productInventory.value,allInventory.value);
  assert.ok(html.includes('anasRenderAiHubKpis();'));
  assert.ok(html.includes('id="anasAiHubKpis"'));
});

test('AI KPI light theme, NIS fiscal fields and narrow labels have explicit mobile-safe styling', () => {
  assert.ok(safeCss.includes(':root:not([data-anas-theme="dark"]) #aiHubTabContent :is(.ai-stat-card,.kpi-card,.data-hub-card){background:#fff!important;color:#0f172a!important;'));
  assert.ok(safeCss.includes('.anas-ai-hub-kpi-value{display:block;color:#0f172a!important;'));
  assert.ok(safeCss.includes('[id*="NIS" i]'));
  assert.ok(safeCss.includes('direction:ltr!important;text-align:left!important;font-variant-numeric:tabular-nums!important'));
  assert.ok(safeCss.includes('.badge-active-tag'));
  assert.ok(safeCss.includes('.anas-ai-priority'));
  assert.ok(safeCss.includes('.drawer-nav-row .row-icon'));
  assert.ok(html.includes('class="anas-ai-priority"'));
});

test('all 65 visible report entries have explicit AppData-backed routes or dedicated destinations', () => {
  const start=html.indexOf('<section id="view-reports"');
  const end=html.indexOf('<!-- 11.',start);
  assert.ok(start>=0&&end>start);
  const markup=html.slice(start,end);
  const groups=[...markup.matchAll(/<section class="anas-query-group"[^>]*>([\s\S]*?)<\/section>/g)];
  const expected=[2,16,14,3,10,6,4,10];
  assert.equal(groups.length,8);
  const counts=groups.map(match=>(match[1].match(/data-report-entry/g)||[]).length);
  assert.deepEqual(counts,expected);
  assert.equal(counts.reduce((sum,value)=>sum+value,0),65);

  const entries=[...markup.matchAll(/<button\b(?=[^>]*\bdata-report-entry\b)([^>]*)>/g)];
  assert.equal(entries.length,65,'every visible report row is counted');
  const actions=entries.map(match=>match[1].match(/onclick="([^"]+)"/)?.[1]||'');
  assert.ok(actions.every(Boolean),'every report row has an explicit click action');
  const reportRoutes=actions.filter(action=>action.startsWith('showReportDetails('));
  const dedicatedActions=actions.filter(action=>!action.startsWith('showReportDetails(')).sort();
  assert.equal(reportRoutes.length,62);
  assert.deepEqual(dedicatedActions,[
    "openView('cust-debts')",
    "openView('invoices-list')",
    'showProfitsReportModal()'
  ]);
  assert.ok(html.includes('id="view-cust-debts"'),'customer-debt destination exists');
  assert.ok(html.includes('id="view-invoices-list"'),'invoice-list destination exists');

  const reportHandlerStart=html.indexOf('function showReportDetails(title)');
  const reportHandlerEnd=html.indexOf('// أدوات احترافية مشتركة لكل تقارير',reportHandlerStart);
  assert.ok(reportHandlerStart>=0&&reportHandlerEnd>reportHandlerStart);
  const handler=html.slice(reportHandlerStart,reportHandlerEnd);
  const handled=new Set([
    ...[...handler.matchAll(/case '([^']+)'/g)].map(match=>match[1]),
    ...[...handler.matchAll(/title === '([^']+)'/g)].map(match=>match[1])
  ]);
  for(const action of reportRoutes){
    const title=action.match(/^showReportDetails\('([^']+)'\)$/)?.[1];
    assert.ok(title&&handled.has(title),'missing explicit handler: '+action);
  }
  assert.ok(handler.includes('AppData.clientMovements'));
  assert.ok(handler.includes('AppData.expenses'));
  assert.ok(handler.includes('هذا التقرير غير مربوط حالياً بمصدر بيانات موثوق'));
  const profitStart=html.indexOf('function showProfitsReportModal()');
  const profitEnd=html.indexOf('function showReportDetails(title)',profitStart);
  assert.ok(profitStart>=0&&profitEnd>profitStart);
  assert.ok(html.slice(profitStart,profitEnd).includes('getReportInvoices'));
  assert.ok(html.includes('const allInvoices = Array.isArray(AppData.invoices) ? AppData.invoices : [];'));
  assert.ok(html.includes('const customers = Array.isArray(AppData?.customers) ? AppData.customers : [];'));
});

test('capital report uses canonical customer and supplier reconciliation without changing V42 index', () => {
  const live=fs.readFileSync('anas-live-status.js','utf8');
  const start=live.indexOf('function renderCapitalReport(title)');
  const end=live.indexOf('function hookShowReportDetails()',start);
  assert.ok(start>=0&&end>start,'capital report renderer is installed in the live-status extension');
  const report=live.slice(start,end);
  for(const token of ['anasBuildCustomerReconciliationRows','anasBuildSupplierStatement','valid.reconciliation',
    'ledgerVersion','supplierMovements','customerAdvances','صافي الأصول التشغيلية المعروفة',
    'مستحقات الموردين المطابقة','إضافات رأس المال الصريحة','مسحوبات رأس المال الصريحة',
    'حالة اكتمال البيانات','ليس ميزانية عمومية مكتملة',
    'أرصدة حالية/ختامية تراكمية','حركات رأس المال وحدها تُصفّى حسب الفترة المختارة']) {
    assert.ok(report.includes(token),'capital report missing '+token);
  }
  assert.match(live,/if\(title==='تقرير رأس المال'\)return renderCapitalReport\(title\)/);
  assert.ok(html.includes("case 'تقرير رأس المال':"),'the canonical V42 report entry remains in index.html; the release integrity gate verifies its exact blob fingerprint');
});

test('capital report totals isolate legacy and mismatched ledgers and preserve exact centimes', () => {
  const live=read('anas-live-status.js');
  const start=live.indexOf('function renderCapitalReport(title)');
  const end=live.indexOf('function hookShowReportDetails()',start);
  assert.ok(start>=0&&end>start);
  const titleNode={},content={},modal={classList:{add(){}}},search={value:''};
  const nodes={customReportTitle:titleNode,customReportContent:content,customReportModal:modal,anasReportSearch:search};
  const g={
    AppData:{
      caisseBalance:'100.00',
      products:[{id:'P1',stock:'10',buyPrice:'1.25'},{id:'P0',stock:'0',buyPrice:null},{id:'PBAD',stock:'2',buyPrice:'bad'}],
      customers:[{id:'C1',ledgerVersion:2},{id:'C2',ledgerVersion:2},{id:'CL',ledgerVersion:1,debt:'40.00'},{id:'CN',ledgerVersion:1,debt:'-5.00'}],
      suppliers:[{id:'S1',balance:'30.00'},{id:'S2',balance:'50.00'},{id:'S3',balance:'0.00'}],
      supplierMovements:[],clientMovements:[],invoices:[],cashMovements:[
        {id:'CAP1',date:'2026-12-10',type:'add',referenceType:'owner_contribution',amountCentimes:'1234'},
        {id:'CAP2',date:'2026-12-11',type:'subtract',referenceType:'owner_withdrawal',amountCentimes:'250'}
      ],bankMovements:[]
    },
    applyReportDateRange:()=>true,getReportRange:()=>({from:'',to:''}),
    reportParseDate:value=>new Date(value),
    anasBuildCustomerReconciliationRows:(data,range,parseDate)=>{
      assert.equal(range.from,'');assert.equal(range.to,'');assert.equal(typeof parseDate,'function');
      return [
        {customerId:'C1',closingBalanceCents:15000n,invalidRows:0,missingDateRows:0},
        {customerId:'C2',closingBalanceCents:-2000n,invalidRows:0,missingDateRows:0},
        {customerId:'CL',closingBalanceCents:999999n,invalidRows:0,missingDateRows:0}
      ];
    },
    anasBuildSupplierStatement:(id)=>{
      if(id==='S1')return {valid:{reconciliation:true,balance:true,ledger:true},balanceCentimes:3000,expectedBalanceCentimes:3000};
      if(id==='S2')return {valid:{reconciliation:false,balance:true,ledger:true},balanceCentimes:5000,expectedBalanceCentimes:4000};
      return {valid:{reconciliation:false,balance:false,ledger:true},balanceCentimes:null,expectedBalanceCentimes:-2000};
    },
    document:{getElementById:id=>nodes[id]||null}
  };
  const context={g,reportDayKey:value=>value?String(value).slice(0,10):null,
    reportRecordDate:row=>row&&row.date?String(row.date).slice(0,10):null,
    reportPeriodCaption:()=> 'الفترة: جميع الفترات',installReportExportActions:()=>true};
  vm.runInNewContext('const g=globalThis.g;const reportDayKey=globalThis.reportDayKey;const reportRecordDate=globalThis.reportRecordDate;const reportPeriodCaption=globalThis.reportPeriodCaption;const installReportExportActions=globalThis.installReportExportActions;'+live.slice(start,end)+';globalThis.run=renderCapitalReport;',context);
  const result=context.run('تقرير رأس المال');
  assert.equal(result.knownAssets,26250n);
  assert.equal(result.knownLiabilities,5000n);
  assert.equal(result.knownNet,21250n);
  assert.equal(result.receivables,15000n);
  assert.equal(result.customerAdvances,2000n);
  assert.equal(result.unverifiedLegacyReceivables,4000n);
  assert.equal(result.unverifiedLegacyCredits,500n);
  assert.equal(result.payables,3000n);
  assert.equal(result.unverifiedSupplierPayables,5000n);
  assert.equal(result.unverifiedSupplierAdvances,2000n);
  assert.equal(result.contributions,1234n);
  assert.equal(result.withdrawals,250n);
  assert.equal(result.invalidStock,1);
  assert.equal(result.verifiedSuppliers,1);
  assert.equal(result.unverifiedSuppliers,2);
  assert.ok(result.issues.length>0);
  assert.match(content.innerHTML,/غير مدققة/);
  assert.match(content.innerHTML,/غير مطابقة/);
});

test('invoice share text contains complete receipt details and item lines', () => {
  const start=html.indexOf('function buildInvoiceShareText(inv)');
  const end=html.indexOf('function closeInvoicePostSaveActions()',start);
  assert.ok(start>=0&&end>start);
  const context={AppData:{storeConfig:{name:'متجر الاختبار',footer:'شكراً'}}};
  vm.runInNewContext(html.slice(start,end)+';globalThis.share=buildInvoiceShareText;',context);
  const message=context.share({id:'INV-77',date:'2026-11-14',customer:'عميل تجريبي',items:[{name:'شاي',qty:2,total:500}],total:500,paid:300,remaining:200});
  for(const value of ['متجر الاختبار','INV-77','2026-11-14','عميل تجريبي','شاي × 2 = 500 د.ج','الإجمالي: 500 د.ج','المدفوع: 300 د.ج','المتبقي: 200 د.ج'])assert.ok(message.includes(value),value);
});

test('store movement chart route renders a real accessible SVG chart', () => {
  const start=html.indexOf("if(title === 'حركة المتجر' || title === 'حركة المتجر - رسم بياني')");
  assert.ok(start>=0);
  const end=html.indexOf("} else if(title === 'تقرير فواتير الآجل')",start);
  const chart=html.slice(start,end);
  assert.ok(chart.includes('<svg viewBox="0 0 320 190" role="img" aria-label="رسم بياني لحركة المتجر"'));
  assert.ok(chart.includes('<rect x="8"'));
  assert.ok(chart.includes('bars.map'));
});


test('net profitability reconciles approved sales, posted returns, restored COGS and truck/distribution expenses to exact centimes',()=>{
  const start=html.indexOf('function anasProfitMoneyToCents('),end=html.indexOf('function showProfitsReportModal()',start);
  assert.ok(start>=0&&end>start);
  const context={};vm.runInNewContext(html.slice(start,end)+';globalThis.calculate=anasCalculateNetProfitCents;',context);
  const result=context.calculate({
    invoices:[
      {id:'OK-1',status:'POSTED',date:'2026-11-10',total:'100.01',items:[{qty:'2',price:'50.01',total:'100.01',buyPrice:'20.00'}]},
      {id:'CANCEL-1',status:'CANCELLED',date:'2026-11-10',total:'999.99',items:[]},
      {id:'DRAFT-1',status:'DRAFT',date:'2026-11-10',total:'50.00',items:[]},
      {id:'PENDING-1',status:'PENDING',date:'2026-11-10',total:'20.00',items:[]}
    ],
    returns:[{returnId:'RET-1',status:'POSTED',returnType:'SALE_RETURN',originalInvoiceType:'sales_invoice',date:'2026-11-12',totalCentimes:1001,items:[{restoredInventoryCostCentimes:400}]},{returnId:'RET-DRAFT',status:'DRAFT',returnType:'SALE_RETURN',originalInvoiceType:'sales_invoice',date:'2026-11-12',totalCentimes:9999}],
    fleetState:{trips:[{openedAt:'2026-11-01',expenses:[{createdAt:'2026-11-11',amountMinor:{__anasFleetBigInt:'350'}}]}]},
    expenses:[{account:'نقل وتوزيع',amt:'2.25',date:'2026-11-11',settlementStatus:'settled'},{account:'مصاريف عامة',amt:'50.00',date:'2026-11-11',settlementStatus:'settled'},{account:'نقل',amt:'10.00',date:'2026-11-11',paymentMethod:'driver_advance',settlementStatus:'pending'},{account:'نقل',amt:'1.00',date:'2026-11-11',paymentMethod:'driver_advance',settlementStatus:'settled'}],
    inRange:()=>true
  });
  assert.equal(result.approvedInvoices.length,1);assert.equal(result.excludedInvoiceCount,3);
  assert.equal(result.salesCents,10001n);assert.equal(result.returnsCents,1001n);
  assert.equal(result.cogsCents,4000n);assert.equal(result.restoredCostCents,400n);
  assert.equal(result.truckExpenseCents,675n);
  assert.equal(result.netProfitCents,4725n);
  assert.equal(result.invalidRows,0);
});
test('profit report wires the exact-centime net formula and distribution-expense deduction',()=>{
  assert.match(html,/anasCalculateNetProfitCents\(/);
  assert.match(html,/profitSummary\.netProfitCents/);
  assert.match(html,/profitSummary\.truckExpenseCents/);
  assert.match(html,/المعادلة المعتمدة/);
  assert.match(html,/printing\/arabic-escpos-engine\.js/);
});
test('sales and customer debt receipts expose both thermal widths and customer statement printing',()=>{
  assert.match(html,/thermal58/);assert.match(html,/thermal80/);
  assert.match(html,/showCustomerPaymentPostSaveActions/);
  assert.match(html,/anasPrintCustomerStatementThermal/);
  assert.match(html,/buildCustomerStatementReceipt/);
});


test('capital report surfaces undated movements and applies bounded-period exclusion without silent loss',()=>{
 const live=read('anas-live-status.js');
 const start=live.indexOf('function renderCapitalReport(title)');
 const end=live.indexOf('function hookShowReportDetails()',start);
 assert.ok(start>=0&&end>start);
 const titleNode={},content={},modal={classList:{add(){}}},search={value:''};
 const nodes={customReportTitle:titleNode,customReportContent:content,customReportModal:modal,anasReportSearch:search};
 let range={from:'2026-12-01',to:'2026-12-31'};
 const g={
  AppData:{caisseBalance:'100.00',products:[],customers:[],suppliers:[],supplierMovements:[],clientMovements:[],invoices:[],
   cashMovements:[
    {id:'CAP-DATED',date:'2026-12-10',type:'owner_contribution',referenceType:'owner_contribution',amountCentimes:'1234'},
    {id:'CAP-UNDATED',type:'owner_withdrawal',referenceType:'owner_withdrawal',amountCentimes:'250'}
   ],bankMovements:[],bankAccounts:[],fixedAssets:[]},
  applyReportDateRange:()=>true,getReportRange:()=>range,
  anasBuildCustomerReconciliationRows:()=>[],
  anasBuildSupplierStatement:()=>({valid:{reconciliation:true,balance:true,ledger:true},balanceCentimes:0}),
  document:{getElementById:id=>nodes[id]||null}
 };
 const context={g,reportDayKey:value=>value?String(value).slice(0,10):null,
  reportRecordDate:row=>row&&row.date?String(row.date).slice(0,10):null,
  reportPeriodCaption:()=> 'الفترة: من 2026-12-01 — إلى 2026-12-31',installReportExportActions:()=>true};
 vm.runInNewContext('const g=globalThis.g;const reportDayKey=globalThis.reportDayKey;const reportRecordDate=globalThis.reportRecordDate;const reportPeriodCaption=globalThis.reportPeriodCaption;const installReportExportActions=globalThis.installReportExportActions;'+live.slice(start,end)+';globalThis.run=renderCapitalReport;',context);
 const bounded=context.run('تقرير رأس المال');
 assert.equal(bounded.contributions,1234n);
 assert.equal(bounded.withdrawals,0n,'undated withdrawal must not be assigned to a bounded period');
 assert.equal(bounded.undatedCapitalCount,1);
 assert.equal(bounded.undatedMovementRows.length,1);
 assert.match(content.innerHTML,/مستبعد من إجمالي الفترة لعدم توفر تاريخ موثوق/);
 assert.match(content.innerHTML,/حركة رأس مال بلا تاريخ موثوق/);
 assert.match(content.innerHTML,/عُرضت منفصلة واستُبعدت من إجمالي الفترة/);
 range={from:'',to:''};
 const allTime=context.run('تقرير رأس المال');
 assert.equal(allTime.contributions,1234n);
 assert.equal(allTime.withdrawals,250n,'all-time totals must retain undated movements');
 assert.equal(allTime.undatedMovementRows.length,0);
 assert.ok(allTime.movementRows.some(row=>row[0]==='تاريخ غير متاح'));
});

test('sales report settlement snapshot reconciles later customer debt receipts and return debt reductions', () => {
  const windowRef = {};
  const isolated = { window: windowRef, BigInt, Number, String, Object, Array, Math, Intl };
  vm.runInNewContext(salesReportEngine, isolated);
  const api = windowRef.ANASSalesReports;
  const invoice = {id:'INV-SR-1',total:'100.00',paid:'20.00',remaining:'80.00',discount:'5.00',invoiceLedgerVersion:1};
  const allocations = [
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-SR-1',sourceMovementType:'customer_debt',sourceMovementId:'MOV-SR-1',amountCentimes:3000},
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-OTHER',sourceMovementType:'customer_debt',sourceMovementId:'MOV-SR-2',amountCentimes:5000},
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-SR-1',sourceMovementType:'sales_invoice',amountCentimes:1000}
  ];
  const returns = [{status:'POSTED',returnType:'SALE_RETURN',originalInvoiceType:'sales_invoice',
    originalInvoiceId:'INV-SR-1',totalCentimes:2000,debtReductionCentimes:1000,cashRefundCentimes:1000,customerCreditCentimes:0,supplierCreditCentimes:0}];
  const result = api.snapshotInvoiceSettlement(invoice,allocations,returns);
  assert.equal(result.valid,true);
  assert.equal(result.collectedCentimes,5000);
  assert.equal(result.outstandingCentimes,4000);
  assert.equal(result.status,'جزئي');
  const reportTotals = api.buildSalesReportTotals([invoice],allocations,returns);
  assert.equal(reportTotals.valid,true);
  assert.equal(reportTotals.invoiceTotalCentimes,10000);
  assert.equal(reportTotals.collectedCentimes,5000);
  assert.equal(reportTotals.outstandingCentimes,4000);
  assert.equal(reportTotals.discountCentimes,500);
  assert.equal(reportTotals.returnCentimes,2000);
  assert.equal(reportTotals.cashRefundCentimes,1000);
  assert.equal(reportTotals.customerCreditCentimes,0);
  assert.equal(reportTotals.netCollectionsCentimes,9000);
  assert.equal(reportTotals.netSalesCentimes,8000);
  assert.equal(reportTotals.grossSalesCentimes,10500);
  const reconciledInvoice = {...invoice,subtotal:'105.00'};
  const reconciledTotals = api.buildSalesReportTotals([reconciledInvoice],[],[]);
  assert.equal(reconciledTotals.valid,true,'subtotal less discount must reconcile to the invoice total');
  assert.equal(reconciledTotals.grossSalesCentimes,10500);
  const mismatchedInvoice = {...invoice,subtotal:'100.00'};
  const mismatchedTotals = api.buildSalesReportTotals([mismatchedInvoice],[],[]);
  assert.equal(mismatchedTotals.valid,false,'an explicit subtotal/discount mismatch must invalidate the report');
  assert.equal(mismatchedTotals.invalidInvoiceCount,1);
  assert.equal(mismatchedTotals.invalidInvoiceDetails.length,1);
  assert.equal(mismatchedTotals.invalidInvoiceDetails[0].id,'INV-SR-1');
  assert.equal(mismatchedTotals.invalidInvoiceDetails[0].reason,'INVOICE_SUBTOTAL_DISCOUNT_MISMATCH');
  const legacyInvoice = {...invoice};
  delete legacyInvoice.subtotal;
  assert.equal(api.buildSalesReportTotals([legacyInvoice],[],[]).valid,true,
    'legacy invoices without subtotal must retain the documented gross fallback');
  assert.equal(reportTotals.periodCollectionsCentimes,10000);
  assert.equal(reportTotals.legacyInvoiceCount,1);
  const fullySettled = api.snapshotInvoiceSettlement(invoice,[
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-SR-1',sourceMovementType:'customer_debt',sourceMovementId:'MOV-SR-3',amountCentimes:8000}
  ],[]);
  assert.equal(fullySettled.valid,true);
  assert.equal(fullySettled.outstandingCentimes,0);
  assert.equal(fullySettled.status,'خالص');
});

test('sales report settlement rejects malformed and over-applied ledger amounts', () => {
  const windowRef = {};
  vm.runInNewContext(salesReportEngine,{window:windowRef,BigInt,Number,String,Object,Array,Math,Intl});
  const api = windowRef.ANASSalesReports;
  const invoice = {id:'INV-SR-2',total:'50.00',paid:'10.00',remaining:'40.00'};
  assert.equal(api.snapshotInvoiceSettlement(invoice,[
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-SR-2',sourceMovementType:'customer_debt',amountCentimes:'1000'}
  ],[]).valid,false);
  assert.equal(api.snapshotInvoiceSettlement(invoice,[
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-SR-2',sourceMovementType:'customer_debt',sourceMovementId:'MOV-SR-4',amountCentimes:4100}
  ],[]).valid,false);
  assert.equal(api.snapshotInvoiceSettlement(invoice,[],[
    {status:'POSTED',returnType:'SALE_RETURN',originalInvoiceType:'sales_invoice',originalInvoiceId:'INV-SR-2',totalCentimes:500,debtReductionCentimes:600,cashRefundCentimes:0,customerCreditCentimes:0,supplierCreditCentimes:0}
  ]).valid,false);
});



test('sales grouped reports reconcile product, category, customer, user, warehouse and time dimensions', () => {
  const windowRef = {};
  vm.runInNewContext(salesReportEngine,{window:windowRef,BigInt,Number,String,Object,Array,Math,Intl});
  const api = windowRef.ANASSalesReports;
  const invoice = {
    id:'INV-GROUP-1',createdAt:'2026-12-17T10:00:00.000Z',total:'100.00',paid:'20.00',remaining:'80.00',
    customer:'عميل 1',customerObj:{id:'C1',name:'عميل 1'},userId:'U1',userName:'مستخدم 1',
    warehouse:'مخزن 1',warehouseName:'مخزن 1',
    items:[{id:'P1',name:'شاي',qty:2,price:'50.00',total:'100.00',category:'مشروبات'}]
  };
  const data = {products:[{id:'P1',name:'شاي',category:'مشروبات'}]};
  const invoices=[invoice];
  const product=api.buildGroupedSalesRows('تقرير المبيعات حسب المنتج',data,invoices,[],[]);
  assert.equal(product.rows.length,1);
  assert.equal(product.rows[0].label,'شاي');
  assert.equal(product.rows[0].quantityMicros,2000000n);
  assert.equal(product.rows[0].totalCentimes,10000n);
  const category=api.buildGroupedSalesRows('تقرير المبيعات حسب التصنيف',data,invoices,[],[]);
  assert.equal(category.rows[0].label,'مشروبات');
  const customer=api.buildGroupedSalesRows('تقرير المبيعات حسب العميل',data,invoices,[],[]);
  assert.equal(customer.rows[0].label,'عميل 1');
  const user=api.buildGroupedSalesRows('تقرير المبيعات حسب المستخدم',data,invoices,[],[]);
  assert.equal(user.rows[0].label,'مستخدم 1');
  const warehouse=api.buildGroupedSalesRows('تقرير المبيعات حسب المخزن',data,invoices,[],[]);
  assert.equal(warehouse.rows[0].label,'مخزن 1');
  const daily=api.buildGroupedSalesRows('تقرير المبيعات اليومية',data,invoices,[],[]);
  assert.equal(daily.rows[0].label,'2026-12-17');
  assert.equal(api.GROUPED_REPORT_TITLES.length,15);
});




test('customer debt payment method report renders allocations from invoices outside the selected sales period', () => {
  const content={innerHTML:''};
  const data={
    settlementAllocations:[
      {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'OLD-1',sourceMovementType:'customer_debt',sourceMovementId:'MOV-OLD',amountCentimes:3000,createdAt:'2026-12-17'},
      {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'OLD-2',sourceMovementType:'customer_debt',sourceMovementId:'MOV-OLD',amountCentimes:2000,createdAt:'2026-12-17'}
    ],
    cashMovements:[{id:'MOV-OLD',referenceType:'customer_debt',paymentChannel:'cash',amountCentimes:5000}],
    bankMovements:[]
  };
  const rootWindow={
    __ANAS_GET_APP_DATA__:()=>data,
    getReportApprovedInvoices:()=>[],
    reportItemInRange:()=>true,
    showReportDetails:()=>true,
    document:{getElementById:id=>id==='customReportContent'?content:null}
  };
  vm.runInNewContext(salesReportEngine,{window:rootWindow,BigInt,Number,String,Object,Array,Math,Intl});
  rootWindow.showReportDetails('تقرير بحركة سداد العملاء حسب طريقة الدفع');
  assert.match(content.innerHTML,/إجمالي التحصيل/);
  assert.match(content.innerHTML,/نقداً/);
  assert.match(content.innerHTML,/50,00 د\.ج/);
  assert.doesNotMatch(content.innerHTML,/المتبقي/);
});

test('customer debt collection method report includes old invoices and allocates a shared receipt only by its split amounts', () => {
  const windowRef={};
  vm.runInNewContext(salesReportEngine,{window:windowRef,BigInt,Number,String,Object,Array,Math,Intl});
  const allocations=[
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'OLD-INV-1',sourceMovementType:'customer_debt',sourceMovementId:'MOV-OLD',amountCentimes:3000},
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'OLD-INV-2',sourceMovementType:'customer_debt',sourceMovementId:'MOV-OLD',amountCentimes:2000}
  ];
  const data={cashMovements:[{id:'MOV-OLD',referenceType:'customer_debt',paymentChannel:'cash',amountCentimes:5000}],bankMovements:[]};
  const grouped=windowRef.ANASSalesReports.buildGroupedSalesRows('تقرير بحركة سداد العملاء حسب طريقة الدفع',data,[],allocations,[]);
  const cash=grouped.rows.find(row=>row.key==='cash');
  assert.ok(cash);
  assert.equal(cash.totalCentimes,5000n);
  assert.equal(cash.invoiceCount,2);
  assert.equal(cash.label,'نقداً');
});

test('sales payment method report presents bank transfer and card channels in Arabic', () => {
  const windowRef = {};
  vm.runInNewContext(salesReportEngine,{window:windowRef,BigInt,Number,String,Object,Array,Math,Intl});
  const invoice={id:'INV-CHANNEL',total:'20.00',paid:'20.00',remaining:'0.00'};
  const data={cashMovements:[],bankMovements:[
    {id:'BANK-1',referenceType:'sales_invoice',referenceId:'INV-CHANNEL',paymentChannel:'bank_transfer',amountCentimes:2000}
  ]};
  const grouped=windowRef.ANASSalesReports.buildGroupedSalesRows('تقرير المبيعات حسب طريقة الدفع',data,[invoice],[],[]);
  assert.equal(grouped.rows[0].key,'bank_transfer');
  assert.equal(grouped.rows[0].label,'تحويل بنكي');
});

test('sales period comparison compares the selected range with the immediately preceding equal-length range', () => {
  const content={innerHTML:''};
  const data={invoices:[
    {id:'INV-CURRENT',createdAt:'2026-12-17T10:00:00.000Z',total:'100.00',paid:'100.00',remaining:'0.00'},
    {id:'INV-PREVIOUS',createdAt:'2026-12-16T10:00:00.000Z',total:'50.00',paid:'50.00',remaining:'0.00'}
  ],settlementAllocations:[],returns:[]};
  const rootWindow={
    __ANAS_GET_APP_DATA__:()=>data,
    getReportRange:()=>({from:'2026-12-17',to:'2026-12-17'}),
    anasIsApprovedReportInvoice:()=>true,
    showReportDetails:()=>true,
    document:{getElementById:id=>id==='customReportContent'?content:null}
  };
  vm.runInNewContext(salesReportEngine,{window:rootWindow,BigInt,Number,String,Object,Array,Math,Intl});
  rootWindow.showReportDetails('تقرير مقارنة فترات المبيعات');
  assert.match(content.innerHTML,/100,00 د\.ج/);
  assert.match(content.innerHTML,/50,00 د\.ج/);
  assert.match(content.innerHTML,/100\.0%/);
  assert.match(content.innerHTML,/السابقة \(1 يوم\)/);
});

test('payment method sales report allocates shared customer debt receipts per invoice without double counting', () => {
  const windowRef = {};
  vm.runInNewContext(salesReportEngine,{window:windowRef,BigInt,Number,String,Object,Array,Math,Intl});
  const api = windowRef.ANASSalesReports;
  const invoices=[
    {id:'INV-PAY-1',total:'50.00',paid:'0.00',remaining:'50.00'},
    {id:'INV-PAY-2',total:'50.00',paid:'0.00',remaining:'50.00'}
  ];
  const allocations=[
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-PAY-1',sourceMovementType:'customer_debt',sourceMovementId:'MOV-1',amountCentimes:3000},
    {partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-PAY-2',sourceMovementType:'customer_debt',sourceMovementId:'MOV-1',amountCentimes:2000}
  ];
  const data={cashMovements:[{id:'MOV-1',referenceType:'customer_debt',paymentChannel:'cash',amountCentimes:5000}],bankMovements:[]};
  const grouped=api.buildGroupedSalesRows('تقرير المبيعات حسب طريقة الدفع',data,invoices,allocations,[]);
  const cash=grouped.rows.find(row=>row.key==='cash');
  assert.ok(cash);
  assert.equal(cash.totalCentimes,5000n);
  assert.equal(cash.invoiceCount,2);
  assert.equal(cash.label,'نقداً');
  assert.equal(cash.collectedCentimes,5000n);
});

test('sales report exposes cost of goods sold and gross/net profit only when cost data is complete', () => {
  const content = {innerHTML:''};
  const data = {invoices:[],settlementAllocations:[],returns:[],expenses:[],anasFleetState:{}};
  const rootWindow = {
    __ANAS_GET_APP_DATA__:()=>data,
    getReportApprovedInvoices:()=>[],
    reportItemInRange:()=>true,
    anasCalculateNetProfitCents:()=>({
      cogsCents:3000n,restoredCostCents:100n,confirmedSalesCents:10000n,
      returnsCents:200n,netProfitCents:6500n,incompleteCostLines:0,invalidRows:0
    }),
    showReportDetails:()=>true,
    document:{getElementById:id=>id==='customReportContent'?content:null}
  };
  vm.runInNewContext(salesReportEngine,{window:rootWindow,BigInt,Number,String,Object,Array,Math,Intl});
  rootWindow.showReportDetails('تقرير المبيعات');
  assert.match(content.innerHTML,/تكلفة البضاعة المباعة/);
  assert.match(content.innerHTML,/مجمل الربح/);
  assert.match(content.innerHTML,/صافي الربح بعد مصاريف النقل/);
  assert.match(content.innerHTML,/29,00 د\.ج/);
  assert.match(content.innerHTML,/69,00 د\.ج/);
  rootWindow.anasCalculateNetProfitCents=()=>({
    cogsCents:3000n,restoredCostCents:0n,confirmedSalesCents:10000n,
    returnsCents:0n,netProfitCents:7000n,incompleteCostLines:1,invalidRows:0
  });
  rootWindow.showReportDetails('تقرير المبيعات');
  assert.match(content.innerHTML,/غير مكتمل/);
  assert.match(content.innerHTML,/عدد أسطر التكلفة الناقصة: 1/);
});

test('staging sales report hook renders reconciled totals without mutating AppData', () => {
  const content = {innerHTML:''};
  const data = {
    invoices:[{id:'INV-SR-3',date:'2026-12-17',customer:'عميل اختبار',total:'100.00',paid:'20.00',remaining:'80.00',discount:'5.00',invoiceLedgerVersion:1}],
    settlementAllocations:[{partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-SR-3',sourceMovementType:'customer_debt',sourceMovementId:'MOV-SR-5',amountCentimes:3000,createdAt:'2026-12-17'},{partyType:'customer',invoiceType:'sales_invoice',invoiceId:'INV-SR-3',sourceMovementType:'customer_debt',sourceMovementId:'MOV-SR-6',amountCentimes:5000,createdAt:'2026-12-18'}],
    returns:[{status:'POSTED',returnType:'SALE_RETURN',originalInvoiceType:'sales_invoice',originalInvoiceId:'INV-SR-3',totalCentimes:2000,debtReductionCentimes:1000,cashRefundCentimes:1000,customerCreditCentimes:0,supplierCreditCentimes:0,createdAt:'2026-12-17'}]
  };
  const before = JSON.stringify(data);
  const rootWindow = {
    __ANAS_GET_APP_DATA__:()=>data,
    getReportApprovedInvoices:()=>data.invoices,
    reportItemInRange:row=>row.createdAt==='2026-12-17',
    showReportDetails:()=>true,
    document:{getElementById:id=>id==='customReportContent'?content:null}
  };
  vm.runInNewContext(salesReportEngine,{window:rootWindow,BigInt,Number,String,Object,Array,Math,Intl});
  rootWindow.showReportDetails('تقرير المبيعات');
  assert.match(content.innerHTML,/تحصيلات الفترة من جميع الفواتير/);
  assert.match(content.innerHTML,/المبيعات قبل الخصم/);
  assert.match(content.innerHTML,/المبالغ المستردة نقداً/);
  assert.match(content.innerHTML,/رصيد دائن للعملاء/);
  assert.match(content.innerHTML,/صافي التحصيل بعد الاستردادات النقدية/);
  assert.match(content.innerHTML,/الضرائب المسجلة/);
  assert.match(content.innerHTML,/الرسوم المسجلة/);
  assert.match(content.innerHTML,/غير مسجل/);
  assert.match(content.innerHTML,/حقول المبالغ الضريبية والرسوم غير مسجلة/);
  assert.match(content.innerHTML,/فواتير V1/);
  assert.match(content.innerHTML,/invoiceLedgerVersion=1/);
  assert.match(content.innerHTML,/105,00 د\.ج/);
  assert.match(content.innerHTML,/المحصل على فواتير الفترة/);
  assert.match(content.innerHTML,/المتبقي بعد تسويات الفترة/);
  assert.match(content.innerHTML,/عميل اختبار/);
  assert.equal(JSON.stringify(data),before);
});
