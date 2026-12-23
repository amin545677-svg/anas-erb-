import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
import {createFleetState,openTrip,loadTrip,recordTruckSale,recordCustomerReturn,returnToMainWarehouse,transferBetweenTrucks,calculateTripInventory,toQuantityUnits,fromQuantityUnits} from '../fleet/truck-settlement-engine.mjs';
const sandbox={structuredClone};vm.runInNewContext(readFileSync(new URL('../truck-warehouse-reconciliation.js',import.meta.url),'utf8'),sandbox);const {commitWarehouseTransfer,reconcileTruckInventory}=sandbox.ANASTruckWarehouseReconciliation,engine={createFleetState,openTrip,loadTrip,recordTruckSale,recordCustomerReturn,returnToMainWarehouse,calculateTripInventory,toQuantityUnits,fromQuantityUnits};
const stableJSON=value=>JSON.stringify(value,(_key,item)=>typeof item==='bigint'?item.toString():item);
function app(stock='250.000'){const state=openTrip(createFleetState({products:[{id:'P1',mainStock:stock}],trucks:[{id:'T1',warehouseName:'Truck 1',stockUnits:{}}]}),{tripId:'TRIP-1',truckId:'T1',driverId:'D1'},'open').state;return{products:[{id:'P1',stock,warehouseStock:{'Truck 1':'0.000'}}],warehouses:[{name:'Truck 1',type:'mobile'}],anasFleetState:state,warehouseTransfers:[],stockMovements:[],auditTrail:[],currentUser:{id:'D1'}};}
test('atomic transfer updates both warehouses and auditTrail',async()=>{const d={products:[{id:'P1',stock:'10.000',warehouseStock:{}}],warehouseTransfers:[],stockMovements:[],auditTrail:[]};await commitWarehouseTransfer(d,{id:'TR-G',productId:'P1',quantity:'3.125',from:'المخزن الرئيسي',to:'W1'},{saveDB:()=>true,saveDBDurably:async()=>true});assert.equal(d.products[0].stock,'6.875');assert.equal(d.products[0].warehouseStock.W1,'3.125');assert.deepEqual(d.stockMovements.map(x=>x.qty),[-3.125,3.125]);assert.equal(d.auditTrail[0].eventType,'WAREHOUSE_TRANSFER_COMMITTED');});
test('truck transfer uses fleet engine and prevents duplicate transfer',async()=>{const d=app();await commitWarehouseTransfer(d,{id:'TR-T',productId:'P1',quantity:'4.125',from:'المخزن الرئيسي',to:'Truck 1'},{fleetEngine:engine,saveDB:()=>true,saveDBDurably:async()=>true});assert.equal(d.products[0].stock,'245.875');assert.equal(d.products[0].warehouseStock['Truck 1'],'4.125');const before=structuredClone(d);await assert.rejects(commitWarehouseTransfer(d,{id:'TR-T',productId:'P1',quantity:'4.125',from:'المخزن الرئيسي',to:'Truck 1'},{fleetEngine:engine,saveDB:()=>true,saveDBDurably:async()=>true}),/duplicate transfer identity/);assert.equal(stableJSON(d),stableJSON(before));});
test('insufficient source balance is rejected without negative stock',async()=>{const d=app('2.000'),before=structuredClone(d);await assert.rejects(commitWarehouseTransfer(d,{id:'TR-L',productId:'P1',quantity:'2.001',from:'المخزن الرئيسي',to:'Truck 1'},{fleetEngine:engine,saveDB:()=>true,saveDBDurably:async()=>true}),/INSUFFICIENT_MAIN_STOCK/);assert.equal(stableJSON(d),stableJSON(before));});
test('truck custody equation is exact to milli-unit',()=>{let s=openTrip(createFleetState({products:[{id:'P1',mainStock:'250'}],trucks:[{id:'T1',warehouseName:'Truck 1',stockUnits:{}}]}),{tripId:'TR-EQ',truckId:'T1',driverId:'D1'},'open-eq').state;s=loadTrip(s,'TR-EQ',[{productId:'P1',quantity:'100'}],'load').state;s=recordTruckSale(s,'TR-EQ',{productId:'P1',quantity:'60',catalogPrice:'10',salePrice:'10',cashPaid:'600',invoiceId:'INV'},'sale',{id:'D1'}).state;s=returnToMainWarehouse(s,'TR-EQ','P1','10','return-main').state;s=recordCustomerReturn(s,'TR-EQ',{productId:'P1',quantity:'5',invoiceId:'INV',reason:'مرتجع صالح'},'return-customer',{id:'D1'}).state;const r=reconcileTruckInventory(s.trips[0],{P1:'35.000'});assert.equal(calculateTripInventory(s.trips[0]).P1,'35.000');assert.equal(r.ok,true);assert.equal(r.inventory.P1.expectedUnits,'35000');assert.equal(reconcileTruckInventory(s.trips[0],{P1:'34.999'}).inventory.P1.varianceUnits,'-1');});
test('failed durable save restores full AppData snapshot',async()=>{const d=app();d.deep={rows:[{id:'x',values:[1,2]}]};const before=structuredClone(d);await assert.rejects(commitWarehouseTransfer(d,{id:'TR-R',productId:'P1',quantity:'5',from:'المخزن الرئيسي',to:'Truck 1'},{fleetEngine:engine,saveDB:()=>true,saveDBDurably:async()=>false}),/saveDBDurably did not confirm/);assert.equal(stableJSON(d),stableJSON(before));});
test('backup normalizer retains warehouseStock and auditTrail',()=>{const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),nl=String.fromCharCode(10),a=html.indexOf('function anasNormalizeBackupInventory(incoming) {'),b=html.indexOf(nl+'        function ',a+20);assert.ok(a>=0&&b>a);const incoming={products:[{id:'P1',warehouseStock:{W1:'3.125'}}],warehouses:[{name:'W1'}],auditTrail:[{eventType:'WAREHOUSE_TRANSFER_COMMITTED'}]},ctx={AppData:{products:[],warehouses:[]},incoming,anasBackupWarehouseStockEntries:p=>Object.entries(p.warehouseStock||{}),anasBackupInventorySignature:x=>x};vm.runInNewContext(html.slice(a,b)+nl+'result=anasNormalizeBackupInventory(incoming);',ctx);assert.equal(ctx.result.products[0].warehouseStock.W1,'3.125');assert.equal(ctx.result.auditTrail[0].eventType,'WAREHOUSE_TRANSFER_COMMITTED');});

test('warehouse transfer UI rejects precision finer than the fleet milli-unit ledger before mutation',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const start=html.indexOf('function wtCreateTransfer(){');
 const end=html.indexOf('function wtRenderHistory(){',start);
 assert.ok(start>=0&&end>start,'warehouse transfer handler must exist');
 const handler=html.slice(start,end);
 assert.ok(handler.includes("qtyRaw=String(document.getElementById('wtQty').value||'').trim()"),'raw quantity text must be validated');
 assert.ok(handler.includes('{1,3}'),'transfer UI must cap precision at three decimal places');
 assert.ok(handler.indexOf('qtyRaw')<handler.indexOf('const hadStockMovements'),'precision guard must run before inventory mutation');
 assert.match(html,/id="wtQty"[^>]*step="0\.001"/,'quantity input must advertise milli-unit precision');
});
test('warehouse transfer service rejects precision finer than one milli-unit without saving',async()=>{
 const d={products:[{id:'P1',stock:'10.000',warehouseStock:{}}],warehouseTransfers:[],stockMovements:[],auditTrail:[]};
 const before=structuredClone(d);let saves=0;
 await assert.rejects(commitWarehouseTransfer(d,{id:'TR-PRECISION',productId:'P1',quantity:'1.0001',from:'المخزن الرئيسي',to:'W1'},{saveDB:()=>{saves++;return true;},saveDBDurably:async()=>true}),/precision invalid/);
 assert.equal(stableJSON(d),stableJSON(before));
 assert.equal(saves,0);
});

test('truck-to-truck transfers are included in both custody equations and stocktake reconciliation',()=>{
 let s=createFleetState({products:[{id:'P1',mainStock:'100'}],trucks:[{id:'T1',warehouseName:'Truck 1',stockUnits:{}},{id:'T2',warehouseName:'Truck 2',stockUnits:{}}]});
 s=openTrip(s,{tripId:'TR-SOURCE',truckId:'T1',driverId:'D1'},'open-source').state;
 s=openTrip(s,{tripId:'TR-DEST',truckId:'T2',driverId:'D2'},'open-dest').state;
 s=loadTrip(s,'TR-SOURCE',[{productId:'P1',quantity:'20'}],'load-source').state;
 s=loadTrip(s,'TR-DEST',[{productId:'P1',quantity:'1'}],'load-dest').state;
 s=transferBetweenTrucks(s,'TR-SOURCE','TR-DEST','P1','5','truck-transfer-1',{id:'D1'}).state;
 const source=s.trips.find(t=>t.id==='TR-SOURCE'),destination=s.trips.find(t=>t.id==='TR-DEST');
 assert.equal(calculateTripInventory(source).P1,'15.000');
 assert.equal(calculateTripInventory(destination).P1,'6.000');
 const sourceCheck=reconcileTruckInventory(source,{P1:'15.000'});
 const destinationCheck=reconcileTruckInventory(destination,{P1:'6.000'});
 assert.equal(sourceCheck.ok,true);
 assert.equal(destinationCheck.ok,true);
 assert.equal(sourceCheck.inventory.P1.expectedUnits,'15000');
 assert.equal(destinationCheck.inventory.P1.expectedUnits,'6000');
 assert.equal(reconcileTruckInventory(source,{P1:'20.000'}).ok,false);
 assert.equal(reconcileTruckInventory(destination,{P1:'1.000'}).ok,false);
});

test('warehouse transfer runtime excludes the source warehouse and disables confirmation without a valid destination',()=>{
 const runtime=readFileSync(new URL('../anas-live-status.js',import.meta.url),'utf8');
 assert.match(runtime,/function applyWarehouseTransferDestinationGuard\(\)/);
 assert.ok(runtime.includes("const targets=sourceNames.filter(name=>name!==String(from.value||''));"));
 assert.match(runtime,/button\.disabled=!targets\.length\|\|!to\.value\|\|to\.value===from\.value/);
});
test('warehouse transfer rechecks source and destination balances after explicit confirmation',()=>{
 const runtime=readFileSync(new URL('../anas-live-status.js',import.meta.url),'utf8');
 assert.match(runtime,/function installWarehouseTransferConfirmGuard\(\)/);
 assert.match(runtime,/startsWith\('تأكيد تحويل '\)/);
 assert.match(runtime,/qty>available/);
 assert.match(runtime,/destinationBalance\+qty>Number\.MAX_SAFE_INTEGER/);
});

test('fleet POS barrier waits for scheduled V42 durable retries to become quiescent before posting',()=>{
 const live=readFileSync(new URL('../anas-live-status.js',import.meta.url),'utf8');
 const fleet=readFileSync(new URL('../fleet/truck-runtime.mjs',import.meta.url),'utf8');
 assert.match(live,/function awaitDurableSaveQuiescence\(/);
 assert.match(live,/__ANAS_AWAIT_DURABLE_SAVE_QUIESCENCE__/);
 assert.match(fleet,/await W\.__ANAS_AWAIT_DURABLE_SAVE_QUIESCENCE__\(15000\)/);
});

test('V42 metadata compatibility wrapper does not treat non-durable saveDB as a durable acknowledgement',()=>{
 const live=readFileSync(new URL('../anas-live-status.js',import.meta.url),'utf8');
 const start=live.indexOf('function hookV42InvoiceMetadataSave(){');
 const end=live.indexOf('function watchV42RuntimeInstall(){',start);
 assert.ok(start>=0&&end>start,'V42 metadata save hook must exist');
 const hook=live.slice(start,end);
 assert.match(hook,/normalizeCommittedInvoiceMetadata\(\)/);
 assert.match(hook,/normalizeCommittedCashMovementMetadata\(\)/);
 assert.match(hook,/original\.apply\(this,arguments\)/);
 assert.match(hook,/pendingSaveDBAckTokens/);
 assert.match(hook,/token\.promise/);
 assert.match(hook,/if\(!token\.joined\)/);
 const synchronousPart=hook.slice(0,hook.indexOf('if(token.promise)'));
 assert.doesNotMatch(synchronousPart,/beginDurableWrite\(|finishDurableWrite\(/);
});

test('fleet persist prepares a typed V42 journal operation before durable acknowledgement',()=>{
 const fleet=readFileSync(new URL('../fleet/truck-runtime.mjs',import.meta.url),'utf8');
 const start=fleet.indexOf('async function persist(s)');
 const end=fleet.indexOf('const uuid=',start);
 assert.ok(start>=0&&end>start,'fleet persist function must exist');
 const persist=fleet.slice(start,end);
 assert.match(persist,/await awaitPendingV42DurableSaveAck\(\)/);
 assert.match(persist,/W\.saveDB\(\)!==true/);
 assert.match(persist,/await W\.saveDBDurably\(\)!==true/);
 assert.ok(persist.indexOf('W.saveDB()')<persist.indexOf('W.saveDBDurably()'),'V42 operation preparation must precede durable acknowledgement');
});
