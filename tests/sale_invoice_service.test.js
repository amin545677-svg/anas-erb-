'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  moneyToCentimes, decimalMicroUnits, normalizeSaleRequest,
  resolveUnitPrice, allocateDiscount, buildSalePosting, calculateSaleLineProfit, buildSaleProfitReport, createSaleInvoiceHandler
} = require('../functions/sale-invoice-service.js');
const ReverseLedger = require('../functions/lib/reverse-ledger.js');

const request = overrides => normalizeSaleRequest({
  operationId:'SALE-OP-00000001', periodId:'FY-2026-12',
  warehouseId:'WH-MAIN', priceTier:1, customerId:'C-1',
  paidCentimes:1000, paymentChannel:'cash', discountCentimes:0,
  lines:[{productId:'P-1',quantityMicroUnits:1000000}],
  ...overrides
});
const ids = {
  invoiceId:'INV-TEST-1', paymentMovementId:'PAY-TEST-1',
  clientDebitId:'DEBIT-TEST-1', clientReceiptId:'RECEIPT-TEST-1',
  allocationId:'ALLOC-TEST-1', stockMovementIds:{'P-1':'STOCK-TEST-1'}
};
function fixture({stock='4',buyPrice='6.00',warehouse='main'}={}) {
  const isMain=warehouse==='main';
  return {
    tenantId:'TENANT-1', caisseBalance:0,
    warehouses:[{id:isMain?'WH-MAIN':'WH-TRUCK',name:isMain?'المخزن الرئيسي':'الشاحنة 1',
      kind:isMain?'MAIN':'TRUCK',tenantId:'TENANT-1',storeId:'STORE-1'}],
    products:[{id:'P-1',name:'Product 1',stock:isMain?stock:'9',
      warehouseStock:isMain?{}:{'WH-TRUCK':stock},price1:'10.00',price2:'8.00',price3:'7.00',buyPrice}],
    customers:[{id:'C-1',ledgerVersion:2,debt:0,tenantId:'TENANT-1',storeId:'STORE-1'}],
    invoices:[],purchases:[],stockMovements:[],cashMovements:[],bankMovements:[],
    clientMovements:[],settlementAllocations:[]
  };
}

test('centime and micro-unit parsers reject precision loss and unsafe ranges',()=>{
  assert.equal(moneyToCentimes('10.25','price'),1025);
  assert.equal(decimalMicroUnits('1.250001','qty'),1250001);
  assert.equal(decimalMicroUnits('0','stock'),0);
  assert.throws(()=>moneyToCentimes('1.001','price'),/two decimal places/);
  assert.throws(()=>decimalMicroUnits('1.0000001','qty'),/six decimal places/);
});
test('request is strict and refuses client-controlled prices or duplicated product lines',()=>{
  assert.equal(request().lines[0].quantityMicroUnits,1000000);
  assert.throws(()=>request({lines:[{productId:'P-1',quantityMicroUnits:1000000,unitPriceCentimes:1}]}),/client-supplied prices/);
  assert.throws(()=>request({lines:[{productId:'P-1',quantityMicroUnits:1000000},{productId:'P-1',quantityMicroUnits:1000000}]}),/duplicate product lines/);
  assert.throws(()=>request({priceTier:4}),/priceTier/);
});
test('trusted server price tier resolution follows existing POS fallback rules',()=>{
  assert.equal(resolveUnitPrice({price1:'10.00',price2:'8.00',price3:'7.00'},2),800);
  assert.equal(resolveUnitPrice({price1:'10.00',price2:0,price3:null},2),1000);
  assert.equal(resolveUnitPrice({price1:'10.00',price3:0},3),1000);
});
test('discount allocation closes exactly to the requested centime amount',()=>{
  const lines=[
    {lineTotalCentimes:1000},
    {lineTotalCentimes:1000},
    {lineTotalCentimes:1000}
  ];
  const result=allocateDiscount(lines,1,3000);
  assert.equal(result.reduce((n,row)=>n+row.discountCentimes,0),1);
  assert.equal(result.reduce((n,row)=>n+row.netLineTotalCentimes,0),2999);
});
test('main warehouse sale posts one SALE_OUT and exact historical cost without touching sub-warehouse stock',()=>{
  const state=fixture();
  const posted=buildSalePosting(state,request(),ids,'2026-12-23T12:00:00.000Z');
  assert.equal(state.products[0].stock,3);
  assert.deepEqual(state.products[0].warehouseStock,{});
  assert.equal(posted.invoice.invoiceLedgerVersion,2);
  assert.equal(posted.invoice.totalCentimes,1000);
  assert.equal(posted.stockMovements.length,1);
  assert.equal(posted.stockMovements[0].type,'SALE_OUT');
  assert.equal(posted.stockMovements[0].originalSaleCostCentimes,600);
  assert.equal(posted.stockMovements[0].valuationStatus,'VALUED');
});
test('truck sale debits only warehouseStock[warehouseId]',()=>{
  const state=fixture({warehouse:'truck'});
  const posted=buildSalePosting(state,request({warehouseId:'WH-TRUCK'}),ids,'2026-12-23T12:00:00.000Z');
  assert.equal(state.products[0].stock,'9');
  assert.equal(state.products[0].warehouseStock['WH-TRUCK'],3);
  assert.equal(posted.stockMovements[0].warehouseId,'WH-TRUCK');
});
test('missing historical buyPrice is explicitly MISSING, never a zero valuation',()=>{
  const state=fixture({buyPrice:null});
  const posted=buildSalePosting(state,request(),ids,'2026-12-23T12:00:00.000Z');
  assert.equal(posted.stockMovements[0].valuationStatus,'MISSING');
  assert.equal(posted.stockMovements[0].originalSaleCostCentimes,null);
});
test('insufficient stock rejects before changing stock or writing invoice/movements',()=>{
  const state=fixture({stock:'0.5'});
  assert.throws(()=>buildSalePosting(state,request(),ids,'2026-12-23T12:00:00.000Z'),/insufficient stock/);
  assert.equal(state.products[0].stock,'0.5');
  assert.equal(state.invoices.length,0);
  assert.equal(state.stockMovements.length,0);
});
test('deterministic invoice and movement identifiers prevent a second stock deduction',()=>{
  const state=fixture();
  buildSalePosting(state,request(),ids,'2026-12-23T12:00:00.000Z');
  assert.throws(()=>buildSalePosting(state,request(),ids,'2026-12-23T12:01:00.000Z'),/deterministic sale identifiers already exist/);
  assert.equal(state.products[0].stock,3);
  assert.equal(state.stockMovements.length,1);
  assert.equal(state.invoices.length,1);
});
test('v2 client ledger, initial payment allocation and invoice balance reconcile atomically in the prepared snapshot',()=>{
  const state=fixture();
  const posted=buildSalePosting(state,request(),ids,'2026-12-23T12:00:00.000Z');
  assert.equal(state.customers[0].debt,0);
  assert.equal(state.clientMovements.length,2);
  assert.equal(state.settlementAllocations.length,1);
  assert.equal(state.settlementAllocations[0].amountCentimes,1000);
  assert.equal(ReverseLedger.validateReverseLedgerParity(state),true);
  assert.equal(posted.invoice.remainingCentimes,0);
});
test('partial payment updates only exact remaining customer debt in centimes',()=>{
  const state=fixture();
  const posted=buildSalePosting(state,request({paidCentimes:333}),ids,'2026-12-23T12:00:00.000Z');
  assert.equal(posted.invoice.remainingCentimes,667);
  assert.equal(state.customers[0].debt,6.67);
  assert.equal(ReverseLedger.validateReverseLedgerParity(state),true);
});


class SaleHttpsError extends Error { constructor(code,message){super(message);this.code=code;} }
function saleRef(path) {
  return { path, id:path.split('/').pop(), collection(name){return {doc:id=>saleRef(path+'/'+name+'/'+id)};} };
}
class SaleSnapshot {
  constructor(ref,value){this.ref=ref;this.exists=value!==undefined;this.value=value===undefined?undefined:structuredClone(value);}
  data(){return this.value===undefined?undefined:structuredClone(this.value);}
  get(key){return this.value&&this.value[key];}
}
class SaleMemoryFirestore {
  constructor(seed){this.records=new Map(Object.entries(seed));this.commitCount=0;}
  collection(name){return {doc:id=>saleRef(name+'/'+id)};}
  async runTransaction(callback){
    const writes=[];
    const tx={
      getAll:async(...refs)=>refs.map(ref=>new SaleSnapshot(ref,this.records.get(ref.path))),
      update:(ref,value)=>writes.push({type:'update',ref,value:structuredClone(value)}),
      create:(ref,value)=>writes.push({type:'create',ref,value:structuredClone(value)})
    };
    const result=await callback(tx);
    const next=new Map(this.records);
    for(const w of writes){
      const exists=next.has(w.ref.path);
      if(w.type==='create'&&exists)throw new Error('ALREADY_EXISTS');
      if(w.type==='update'&&!exists)throw new Error('NOT_FOUND');
      next.set(w.ref.path,w.type==='create'?w.value:{...next.get(w.ref.path),...w.value});
    }
    this.records=next;
    if(writes.length)this.commitCount++;
    return result;
  }
  read(path){return this.records.get(path);}
}
function handlerFixture({periodStatus='OPEN',permissions=['sale_invoice_post']}={}) {
  const uid='firebase-sale-user-1';
  const data={
    operationId:'SALE-OP-00000001',periodId:'FY-2026-12',warehouseId:'WH-MAIN',
    priceTier:1,customerId:'C-1',paidCentimes:1000,paymentChannel:'cash',
    discountCentimes:0,lines:[{productId:'P-1',quantityMicroUnits:1000000}]
  };
  const state=fixture();
  const db=new SaleMemoryFirestore({
    ['users/'+uid+'/snapshots/latest']:{payload:JSON.stringify(state)},
    ['reverseLedgerGrants/'+uid]:{uid,active:true,status:'ACTIVE',schemaVersion:1,tenantId:'TENANT-1',storeIds:['STORE-1'],permissions},
    'financialPeriods/FY-2026-12':{status:periodStatus}
  });
  const handler=createSaleInvoiceHandler({
    db,getUser:async()=>({disabled:false,displayName:'Sale Test'}),
    FieldValue:{serverTimestamp:()=> 'SERVER_TIMESTAMP'},
    HttpsError:SaleHttpsError,ReverseLedger,now:()=>1798063200000
  });
  return {db,handler,request:{auth:{uid},app:{appId:'test-app'},data},uid};
}
test('server sale callable requires Firebase Auth and App Check before any write',async()=>{
  const {handler,db,request}=handlerFixture();
  await assert.rejects(()=>handler({...request,app:null}),e=>e.code==='failed-precondition');
  await assert.rejects(()=>handler({...request,auth:null}),e=>e.code==='unauthenticated');
  assert.equal(db.commitCount,0);
});
test('sale posting atomically commits snapshot and deterministic operation record, then safely replays',async()=>{
  const {handler,db,request,uid}=handlerFixture();
  const first=await handler(request);
  assert.equal(first.status,'POSTED');
  assert.equal(first.invoice.invoiceLedgerVersion,2);
  assert.equal(db.commitCount,1);
  const snapshot=JSON.parse(db.read('users/'+uid+'/snapshots/latest').payload);
  assert.equal(snapshot.products[0].stock,3);
  assert.equal(snapshot.stockMovements.filter(x=>x.type==='SALE_OUT').length,1);
  assert.equal(snapshot.invoices.length,1);
  const replay=await handler(request);
  assert.deepEqual(replay,first);
  assert.equal(db.commitCount,1);
  assert.equal(JSON.parse(db.read('users/'+uid+'/snapshots/latest').payload).products[0].stock,3);
});
test('sale callable rejects closed periods and missing operation permission without changing snapshot',async()=>{
  const closed=handlerFixture({periodStatus:'CLOSED'});
  const before=closed.db.read('users/'+closed.uid+'/snapshots/latest').payload;
  await assert.rejects(()=>closed.handler(closed.request),e=>e.code==='failed-precondition'&&/not OPEN/.test(e.message));
  assert.equal(closed.db.read('users/'+closed.uid+'/snapshots/latest').payload,before);
  assert.equal(closed.db.commitCount,0);
  const denied=handlerFixture({permissions:[]});
  await assert.rejects(()=>denied.handler(denied.request),e=>e.code==='permission-denied');
  assert.equal(denied.db.commitCount,0);
});


test('sale discount requires a separate trusted discount-approval permission',async()=>{
  const {handler,db,request,uid}=handlerFixture({permissions:['sale_invoice_post']});
  request.data.discountCentimes=100;
  const before=db.read('users/'+uid+'/snapshots/latest').payload;
  await assert.rejects(()=>handler(request),e=>e.code==='permission-denied'&&/discount approval/.test(e.message));
  assert.equal(db.read('users/'+uid+'/snapshots/latest').payload,before);
  assert.equal(db.commitCount,0);
});

test('MISSING historical cost is excluded from profit, never treated as zero',()=>{
 const result=calculateSaleLineProfit(1000,{type:'SALE_OUT',valuationStatus:'MISSING',originalSaleCostCentimes:null});
 assert.equal(result.costCentimes,null);
 assert.equal(result.profitCentimes,null);
 assert.equal(result.profitReportable,false);
});
test('VALUED historical cost produces exact centime profit',()=>{
 const result=calculateSaleLineProfit(1000,{type:'SALE_OUT',valuationStatus:'VALUED',originalSaleCostCentimes:600});
 assert.equal(result.profitCentimes,400);
 assert.equal(result.profitReportable,true);
});
test('credit sale rejects customer ledger below version 2 with a specific error and no commit',async()=>{
 const {handler,db,request,uid}=handlerFixture();
 const path='users/'+uid+'/snapshots/latest';
 const snapshot=JSON.parse(db.read(path).payload);
 snapshot.customers[0].ledgerVersion=1;
 db.records.set(path,{payload:JSON.stringify(snapshot)});
 request.data.paidCentimes=0;
 await assert.rejects(()=>handler(request),e=>e.code==='failed-precondition'&&/Customer credit sale blocked: customer ledger must be reconciled to ledgerVersion 2/.test(e.message));
 assert.equal(db.commitCount,0);
 assert.equal(JSON.parse(db.read(path).payload).invoices.length,0);
});

test('legacy credit sale is rejected before any in-memory invoice, stock or cash mutation',()=>{
 const state=fixture();
 state.customers[0].ledgerVersion=1;
 const before=JSON.stringify(state);
 assert.throws(()=>buildSalePosting(state,request({paidCentimes:0}),ids,'2026-12-23T12:00:00.000Z'),/Customer credit sale blocked/);
 assert.equal(JSON.stringify(state),before);
});

test('fully paid sale may reference a legacy customer without mutating its legacy ledger',async()=>{
 const {handler,db,request,uid}=handlerFixture();
 const path='users/'+uid+'/snapshots/latest';
 const snapshot=JSON.parse(db.read(path).payload);
 snapshot.customers[0].ledgerVersion=1;
 snapshot.customers[0].debt=0;
 db.records.set(path,{payload:JSON.stringify(snapshot)});
 request.data.paidCentimes=1000;
 const result=await handler(request);
 assert.equal(result.status,'POSTED');
 assert.equal(db.commitCount,1);
 const after=JSON.parse(db.read(path).payload);
 assert.equal(after.invoices.length,1);
 assert.equal(after.invoices[0].remainingCentimes,0);
 assert.equal(after.customers[0].ledgerVersion,1);
 assert.equal(after.customers[0].debt,0);
 assert.equal(after.clientMovements.length,0);
 assert.equal(after.settlementAllocations.length,0);
 assert.equal(after.cashMovements.length,1);
});

test('profit report returns null total profit when any SALE_OUT valuation is MISSING',()=>{
 const report=buildSaleProfitReport({id:'INV-1',items:[{productId:'P-1',netLineTotalCentimes:1000},{productId:'P-2',netLineTotalCentimes:500}]},[
  {type:'SALE_OUT',referenceId:'INV-1',productId:'P-1',valuationStatus:'VALUED',originalSaleCostCentimes:600},
  {type:'SALE_OUT',referenceId:'INV-1',productId:'P-2',valuationStatus:'MISSING',originalSaleCostCentimes:null}
 ]);
 assert.equal(report.valuationComplete,false);
 assert.equal(report.profitCentimes,null);
 assert.equal(report.knownProfitCentimes,400);
 assert.equal(report.unvaluedLineCount,1);
});


test('concurrent requests with the same operationId cannot post twice',async()=>{
 const {handler,db,request,uid}=handlerFixture();
 const [first,second]=await Promise.allSettled([handler(request),handler(structuredClone(request))]);
 const fulfilled=[first,second].filter(x=>x.status==='fulfilled');
 assert.equal(fulfilled.length,1,'at most one concurrent request may commit in the in-memory Firestore model');
 const snapshot=JSON.parse(db.read('users/'+uid+'/snapshots/latest').payload);
 assert.equal(db.commitCount,1);
 assert.equal(snapshot.invoices.length,1);
 assert.equal(snapshot.stockMovements.filter(x=>x.type==='SALE_OUT').length,1);
 assert.equal(snapshot.products[0].stock,3);
 assert.ok([first,second].some(x=>x.status==='rejected'&&/already|duplicate|ALREADY_EXISTS/i.test(String(x.reason&&x.reason.message))));
});

test('mixed sale preserves VALUED and MISSING cost per line and suppresses aggregate profit',()=>{
 const state=fixture();
 state.products.push({id:'P-2',name:'Product 2',stock:'5',warehouseStock:{},price1:'5.00',price2:'4.00',price3:'3.00',buyPrice:null});
 const mixedRequest=request({lines:[
  {productId:'P-1',quantityMicroUnits:1000000},
  {productId:'P-2',quantityMicroUnits:2000000}
 ]});
 const mixedIds={...ids,stockMovementIds:{'P-1':'STOCK-TEST-1','P-2':'STOCK-TEST-2'}};
 const posted=buildSalePosting(state,mixedRequest,mixedIds,'2026-12-23T12:00:00.000Z');
 assert.deepEqual(posted.stockMovements.map(row=>row.valuationStatus),['VALUED','MISSING']);
 assert.equal(posted.stockMovements[0].originalSaleCostCentimes,600);
 assert.equal(posted.stockMovements[1].originalSaleCostCentimes,null);
 const report=buildSaleProfitReport(posted.invoice,posted.stockMovements);
 assert.equal(report.valuationComplete,false);
 assert.equal(report.profitCentimes,null);
 assert.equal(report.unvaluedLineCount,1);
 assert.equal(state.products[0].stock,3);
 assert.equal(state.products[1].stock,3);
});
