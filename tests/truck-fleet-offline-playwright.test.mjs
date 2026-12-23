import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {buildStagingHosting} from "../scripts/build-staging-hosting.mjs";
import {chromium} from "playwright";
import {MUTATION_KEYS} from "../sync/mutation_keys.mjs";
import {createFleetState,settleTrip,transferBetweenTrucks,calculateTripInventory} from "../fleet/truck-settlement-engine.mjs";

const DB_KEY=MUTATION_KEYS.appData;
function safeJson(value){try{return JSON.stringify(value);}catch(error){return JSON.stringify({serializationError:String(error?.stack||error)});}}
function fixture(){const customer={id:"C1",name:"زبون قديم",phone:"0000000000",debt:20,credit_limit:100};return{
 appName:"ANAS ERP Truck Offline Acceptance",
 storeConfig:{name:"ANAS ERP",footer:"Offline staging acceptance"},
 currentUser:{id:"DRIVER-1",name:"سائق الاختبار",role:"مدير عام",warehouse:"المخزن الرئيسي",secondaryWarehouse:""},
 activePosScreenTab:1,activePriceTier:1,posScreensCarts:{1:[],2:[],3:[],4:[],quote:[]},
 caisseBalance:100,
 products:[{id:"TRUCK-P1",name:"شاي اختبار الشاحنة",stock:200,buyPrice:2,lastPurchaseCost:2,price1:10,price2:9,price3:8,unit:"قطعة",barcode:"TRUCKP1",warehouseStock:{}}],
 customers:[customer],suppliers:[],supplierMovements:[],purchases:[],purchaseInvoices:[],expenses:[],
 invoices:[{id:"OLD-DEBT-INV",date:"2026-11-20",customer:customer.name,customerObj:customer,customerId:"C1",items:[{id:"TRUCK-P1",name:"شاي اختبار الشاحنة",qty:2,price:10,total:20}],subtotal:20,discount:0,total:20,paid:0,remaining:20,warehouse:"المخزن الرئيسي",warehouseName:"المخزن الرئيسي",invoiceLedgerVersion:2}],
 cashMovements:[],stockMovements:[],clientMovements:[],settlementAllocations:[],auditTrail:[],
 users:[],alerts:[],warehouseTransfers:[],warehouses:[],truckTrips:[],trucks:[],returns:[],stocktakeRecords:[],syncUrl:""
};}
function staticServer(root){
 root=path.resolve(root);
 return async(req,res)=>{
  try{
   let cleanPath;
   try{cleanPath=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);}catch{res.writeHead(400);res.end("bad request");return;}
   const relative=cleanPath.startsWith("/")?cleanPath.slice(1):cleanPath;
   let target=path.resolve(root,relative||"index.html");
   if(!path.extname(target))target=path.join(target,"index.html");
   if(target!==root&&!target.startsWith(root+path.sep)){res.writeHead(403);res.end("forbidden");return;}
   let bytes;
   try{bytes=await fs.readFile(target);}catch{res.writeHead(404);res.end("not found");return;}
   const ext=path.extname(target);
   const contentTypes={
    ".html":"text/html; charset=utf-8",
    ".js":"application/javascript; charset=utf-8",
    ".mjs":"application/javascript; charset=utf-8",
    ".css":"text/css; charset=utf-8",
    ".json":"application/json; charset=utf-8",
    ".webmanifest":"application/manifest+json; charset=utf-8"
   };
   const type=contentTypes[ext]||"application/octet-stream";
   res.writeHead(200,{"Content-Type":type,"Cache-Control":"no-store"});
   res.end(bytes);
  }catch{
   if(!res.headersSent)res.writeHead(500);
   if(!res.writableEnded)res.end("internal server error");
  }finally{
   if(!res.writableEnded&&!res.destroyed)res.end();
  }
 };
}
test("fleet settlement rejects inventory rows that were never part of the trip",()=>{
 const state=createFleetState({
  products:[{id:"P1",name:"Loaded product",mainStockUnits:0n},{id:"P2",name:"Unrelated product",mainStockUnits:0n}],
  trucks:[{id:"T1",stockUnits:{P1:1000n}}],
  trips:[{id:"TRIP-1",truckId:"T1",status:"ACTIVE",openingUnits:{},loadedUnits:{P1:1000n},customerReturnUnits:{},soldUnits:{},returnedToMainUnits:{},damagedUnits:{},cashSalesMinor:0n,oldDebtPaymentsMinor:0n,fieldExpensesMinor:0n}],
  movements:[],auditTrail:[],appliedOperations:[]
 });
 assert.throws(()=>settleTrip(state,"TRIP-1",{actualCounts:{P1:"1.000",P2:"1.000"},actualCash:"0.00"},"settle-extra-product",{id:"manager",canApproveVariance:true}),/ACTUAL_COUNT_NOT_IN_TRIP:P2/);
 assert.equal(state.products.find(p=>p.id==="P2").mainStockUnits,0n,"rejected settlement must not create stock for an unrelated product");
 assert.equal(state.trucks.find(t=>t.id==="T1").stockUnits.P1,1000n,"rejected settlement must leave truck custody unchanged");
});

test("truck-to-truck transfer updates both custody equations atomically and replays once",()=>{
 const state=createFleetState({
  products:[{id:"P1",name:"Transfer product",mainStockUnits:0n}],
  trucks:[{id:"T1",stockUnits:{P1:5000n}},{id:"T2",stockUnits:{P1:1000n}}],
  trips:[
   {id:"TRIP-A",truckId:"T1",driverId:"D1",status:"ACTIVE",openingUnits:{},loadedUnits:{P1:5000n},customerReturnUnits:{},soldUnits:{},returnedToMainUnits:{},damagedUnits:{},cashSalesMinor:0n,oldDebtPaymentsMinor:0n,fieldExpensesMinor:0n},
   {id:"TRIP-B",truckId:"T2",driverId:"D2",status:"ACTIVE",openingUnits:{},loadedUnits:{P1:1000n},customerReturnUnits:{},soldUnits:{},returnedToMainUnits:{},damagedUnits:{},cashSalesMinor:0n,oldDebtPaymentsMinor:0n,fieldExpensesMinor:0n}
  ],movements:[],auditTrail:[],appliedOperations:[]
 });
 const moved=transferBetweenTrucks(state,"TRIP-A","TRIP-B","P1","2.000","transfer-001",{id:"D1"});
 assert.equal(moved.duplicate,false);
 assert.equal(moved.state.trucks.find(x=>x.id==="T1").stockUnits.P1,3000n);
 assert.equal(moved.state.trucks.find(x=>x.id==="T2").stockUnits.P1,3000n);
 assert.equal(calculateTripInventory(moved.state.trips.find(x=>x.id==="TRIP-A")).P1,"3.000");
 assert.equal(calculateTripInventory(moved.state.trips.find(x=>x.id==="TRIP-B")).P1,"3.000");
 assert.equal(moved.state.movements.filter(x=>x.type==="TRUCK_TO_TRUCK_TRANSFER").length,1);
 assert.equal(moved.state.auditTrail.filter(x=>x.type==="TRUCK_TO_TRUCK_TRANSFER").length,1);
 const replay=transferBetweenTrucks(moved.state,"TRIP-A","TRIP-B","P1","2.000","transfer-001",{id:"D1"});
 assert.equal(replay.duplicate,true);
 assert.equal(replay.state.trucks.find(x=>x.id==="T1").stockUnits.P1,3000n);
 assert.throws(()=>transferBetweenTrucks(state,"TRIP-A","TRIP-B","P1","2.000","transfer-denied",{id:"D3"}),/TRUCK_TRANSFER_PERMISSION_REQUIRED/);
});

test("Staging fleet + POS + debt collection survive airplane hard reload, replay once, and expose 409 fleet conflict",async t=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),"anas-truck-offline-"));
 const out=path.join(temp,"site");
 let server,browser,context,page;
 const errors=[],consoleErrors=[],durableDiagnostics=[],durableDiagTasks=[],dialogMessages=[],local404s=[],externalScripts=[],mockRequests=[],snapshotTrace=[],firebaseAuthRequests=[],requestFailures=[],blockedRequests=[];
 try{
  const buildSha="d3adb33fd3adb33fd3adb33fd3adb33fd3adb33f";
  await buildStagingHosting({rootDir:process.cwd(),outDir:out,env:{FIREBASE_STAGING_WEB_API_KEY:"STAGING_PUBLIC_API_KEY",FIREBASE_STAGING_WEB_APP_ID:"1:123456:web:staging",GITHUB_SHA:buildSha,ANAS_BUILD_SHA:buildSha}});
  // Derive the acceptance identity from the exact generated artifacts. Never pin a stale
  // worker generation in a browser test: the build stamp, status badge and SW must agree.
  const [builtHtml,builtServiceWorker]=await Promise.all([
   fs.readFile(path.join(out,"erp","index.html"),"utf8"),
   fs.readFile(path.join(out,"erp","sw.js"),"utf8")
  ]);
  const workerVersionMatch=builtServiceWorker.match(/^\s*const APP_VERSION\s*=\s*['"](r\d+)['"]\s*;/m);
  const buildStampMatch=builtHtml.match(/Build SHA:\s*([0-9a-f]{7,40})\s*\|\s*SW:\s*(r\d+)\s*\|\s*Env:\s*Staging/);
  assert.ok(workerVersionMatch,"generated Service Worker must expose its canonical APP_VERSION");
  assert.ok(buildStampMatch,"generated ERP shell must expose its canonical staging build stamp");
  assert.equal(buildStampMatch[1],buildSha.slice(0,7),"About-app build SHA must match the exact seven-character test build identity");
  assert.equal(buildStampMatch[2],workerVersionMatch[1],"About-app stamp and Service Worker version must match");
  const expectedBuildBadge="SW: "+workerVersionMatch[1]+" | Build SHA: "+buildSha.slice(0,7);
  server=http.createServer(staticServer(out));
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const port=server.address().port;
  browser=await chromium.launch({headless:true,args:["--no-proxy-server","--proxy-bypass-list=*"]});
  context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:"allow",viewport:{width:1365,height:900},locale:"fr-DZ"});
  await context.addInitScript(({key,data})=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify(data));localStorage.setItem("ANAS_ERP_WORKER_URL","https://anas-erp-firebase-snapshot-staging.amin545677.workers.dev");window.__ANAS_WORKER_STORAGE_TRACE__=[];const originalGet=Storage.prototype.getItem,originalSet=Storage.prototype.setItem;Storage.prototype.getItem=function(name){const value=originalGet.call(this,name);if(name==="ANAS_ERP_WORKER_URL")window.__ANAS_WORKER_STORAGE_TRACE__.push({op:"get",value,href:location.href});return value;};Storage.prototype.setItem=function(name,value){if(name==="ANAS_ERP_WORKER_URL")window.__ANAS_WORKER_STORAGE_TRACE__.push({op:"set",value:String(value),href:location.href});return originalSet.call(this,name,value);};window.__ANAS_ALLOW_V42_RUNTIME_ON_LOCALHOST__=true;},{key:DB_KEY,data:fixture()});
  page=await context.newPage();
  const localOrigin="http://127.0.0.1:"+port;
  page.on("pageerror",e=>errors.push(e.stack||e.message));
  page.on("requestfailed",request=>requestFailures.push({
   url:request.url(),method:request.method(),failureText:request.failure()?.errorText||"unknown request failure"
  }));
  page.on("console",msg=>{
   if(msg.type()==="error")consoleErrors.push(msg.text());
   if(msg.text().includes("[DIAG-DURABLE]"))durableDiagTasks.push((async()=>{
    const args=await Promise.all(msg.args().map(arg=>arg.jsonValue().catch(()=>null)));
    durableDiagnostics.push(args[1]||msg.text());
   })());
  });
  page.on("response",response=>{
   if(response.status()===404&&response.url().startsWith(localOrigin+"/"))local404s.push(response.url());
  });
  let promptNumber=0;
  page.on("dialog",async dialog=>{dialogMessages.push({type:dialog.type(),message:dialog.message()});if(dialog.type()==="prompt"){promptNumber++;await dialog.accept("10.00");}else await dialog.accept();});
  let serverSnapshot=JSON.stringify(fixture()),revision="rev-1",conflictBudget=0,postCount=0;
  const cors={"Access-Control-Allow-Origin":"http://127.0.0.1:"+port,"Access-Control-Allow-Headers":"Authorization, Content-Type","Access-Control-Allow-Methods":"GET, POST, OPTIONS"};
  const firebaseUid="playwright-anonymous-user";
  const authIssuedAt=Math.floor(Date.now()/1000);
  const jwtPart=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
  const authIdToken=[
   jwtPart({alg:"RS256",typ:"JWT"}),
   jwtPart({iss:"https://securetoken.google.com/anas-erp-staging-a25e1",aud:"anas-erp-staging-a25e1",auth_time:authIssuedAt,user_id:firebaseUid,sub:firebaseUid,iat:authIssuedAt,exp:authIssuedAt+3600,firebase:{identities:{},sign_in_provider:"anonymous"}}),
   Buffer.from("playwright-test-signature").toString("base64url")
  ].join(".");
  const authCorsFor=request=>{
   const headers=request.headers(),origin=headers.origin||"*";
   return {
    "Access-Control-Allow-Origin":origin,
    "Access-Control-Allow-Methods":"POST, GET, OPTIONS",
    "Access-Control-Allow-Headers":headers["access-control-request-headers"]||
     "Content-Type, X-Client-Version, X-Firebase-Client, X-Firebase-GMPID, X-Firebase-Locale, X-Goog-Api-Key",
    "Access-Control-Max-Age":"3600",
    "Vary":"Origin"
   };
  };
  const recordBlocked=(request,reason)=>{
   blockedRequests.push({url:request.url(),method:request.method(),failureText:reason});
  };
  await page.route("**/*",async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.protocol==="http:"&&url.hostname==="127.0.0.1"&&Number(url.port)===port){await route.continue();return;}
   const identityToolkit=url.hostname==="identitytoolkit.googleapis.com";
   const secureToken=url.hostname==="securetoken.googleapis.com";
   if(identityToolkit||secureToken){
    const corsHeaders=authCorsFor(request);
    if(request.method()==="OPTIONS"){
     firebaseAuthRequests.push({method:request.method(),url:request.url()});
     await route.fulfill({status:204,headers:corsHeaders});
     return;
    }
    if(request.method()!=="POST"){
     recordBlocked(request,"unsupported Firebase Auth mock method");
     await route.abort();
     return;
    }
    const isSignup=identityToolkit&&url.pathname==="/v1/accounts:signUp";
    const isLookup=identityToolkit&&url.pathname==="/v1/accounts:lookup";
    const isToken=secureToken&&url.pathname==="/v1/token";
    if(!isSignup&&!isLookup&&!isToken){
     recordBlocked(request,"unsupported Firebase Auth mock endpoint");
     await route.abort();
     return;
    }
    firebaseAuthRequests.push({method:request.method(),url:request.url()});
    const body=isSignup?{
     kind:"identitytoolkit#SignupNewUserResponse",
     localId:firebaseUid,idToken:authIdToken,
     refreshToken:"playwright-anonymous-refresh-token",
     expiresIn:"3600",isNewUser:true
    }:isLookup?{
     kind:"identitytoolkit#GetAccountInfoResponse",
     users:[{localId:firebaseUid,createdAt:String(authIssuedAt*1000),
      lastLoginAt:String(authIssuedAt*1000),lastRefreshAt:new Date(authIssuedAt*1000).toISOString()}]
    }:{
     access_token:"playwright-anonymous-access-token",
     id_token:authIdToken,
     refresh_token:"playwright-anonymous-refresh-token",
     expires_in:"3600",
     token_type:"Bearer",
     user_id:firebaseUid
    };
    await route.fulfill({status:200,headers:{...corsHeaders,"Content-Type":"application/json"},
     contentType:"application/json",body:JSON.stringify(body)});
    return;
   }
      if(url.hostname==="anas-erp-firebase-snapshot-staging.amin545677.workers.dev"&&url.pathname==="/health"&&(request.method()==="GET"||request.method()==="OPTIONS")){
    const origin=request.headers().origin||"*";
    const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":request.headers()["access-control-request-headers"]||"Authorization, Content-Type, Accept","Access-Control-Max-Age":"86400","Vary":"Origin"};
    if(request.method()==="OPTIONS"){await route.fulfill({status:204,headers});return;}
    await route.fulfill({status:200,headers:{...headers,"Content-Type":"application/json; charset=utf-8"},body:JSON.stringify({ok:true,service:"anas-erp-firebase-snapshot-staging",projectId:"anas-erp-staging-a25e1",configured:true})});
    return;
   }
   if(url.hostname==="anas-erp-firebase-snapshot-staging.amin545677.workers.dev"&&url.pathname==="/snapshot"){
    await route.fallback();
    return;
   }
   if(request.resourceType()==="script"){
    externalScripts.push(request.url());
    await route.fulfill({status:200,contentType:"application/javascript; charset=utf-8",body:"/* optional external script disabled in offline acceptance */"});
    return;
   }
   recordBlocked(request,"blocked by offline acceptance catch-all");
   await route.abort();
  });
  await page.route("https://anas-erp-firebase-snapshot-staging.amin545677.workers.dev/snapshot**",async route=>{
   const req=route.request(),method=req.method(),url=req.url(),requestHeaders=req.headers();
   const origin=requestHeaders.origin||"*";
   const corsHeaders={
    "Access-Control-Allow-Origin":origin,
    "Access-Control-Allow-Methods":"GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers":requestHeaders["access-control-request-headers"]||"Authorization, Content-Type, Accept",
    "Access-Control-Max-Age":"86400",
    "Vary":"Origin"
   };
   let status,body,postedPayload=null,postedSnapshot=null;
   const cloudBeforeRequest=(()=>{try{return JSON.parse(serverSnapshot);}catch{return null;}})();
   const revisionBeforeRequest=revision;
   if(method==="OPTIONS"){status=204;await route.fulfill({status,headers:corsHeaders});}
   else if(method==="GET"){
    status=200;
    const metadata=new URL(url).searchParams.get("metadata")==="1";
    body=metadata?{ok:true,exists:true,revision}:{ok:true,exists:true,data:serverSnapshot,parts:1,revision};
    await route.fulfill({status,headers:{...corsHeaders,"Content-Type":"application/json; charset=utf-8"},body:JSON.stringify(body)});
   }else if(method==="POST"||method==="PUT"){
    postCount++;
    postedPayload=req.postDataJSON();
    try { postedSnapshot=typeof postedPayload?.data==="string"?JSON.parse(postedPayload.data):null; } catch {}
    if(conflictBudget>0){
     conflictBudget--;revision="rev-"+(postCount+1);status=409;
     body={error:"Snapshot conflict: the cloud copy changed after it was read. Download the latest copy and retry.",conflict:true};
    }else{
     if(!postedPayload||typeof postedPayload.data!=="string"||!postedPayload.data){status=400;body={error:"Expected serialized application JSON in the data field"};}
     else{serverSnapshot=postedPayload.data;revision="rev-"+(postCount+1);status=200;body={ok:true,saved:true,uid:"playwright-anonymous-user",parts:1,revision};}
    }
    await route.fulfill({status,headers:{...corsHeaders,"Content-Type":"application/json; charset=utf-8"},body:JSON.stringify(body)});
   }else{
    status=405;body={error:"Method not allowed"};
    await route.fulfill({status,headers:{...corsHeaders,"Content-Type":"application/json; charset=utf-8"},body:JSON.stringify(body)});
   }
   const traceDebtRows=value=>(Array.isArray(value?.cashMovements)?value.cashMovements:[]).filter(row=>row?.referenceType==="customer_debt").map(row=>({id:row.id,type:row.type,amount:row.amount,referenceId:row.referenceId}));
   snapshotTrace.push({method,status,revisionBefore:revisionBeforeRequest,requestDebtRows:traceDebtRows(postedSnapshot),requestCashMovementCount:Array.isArray(postedSnapshot?.cashMovements)?postedSnapshot.cashMovements.length:null,requestCaisseBalance:postedSnapshot?.caisseBalance??null,requestFleetDebtPayments:(postedSnapshot?.anasFleetState?.trips||[]).reduce((n,trip)=>n+(trip.debtPayments||[]).length,0),cloudDebtRowsBefore:traceDebtRows(cloudBeforeRequest),cloudCashMovementCountBefore:Array.isArray(cloudBeforeRequest?.cashMovements)?cloudBeforeRequest.cashMovements.length:null});
   mockRequests.push({method,url,status});
  });
  await page.goto("http://127.0.0.1:"+port+"/erp/",{waitUntil:"domcontentloaded",timeout:30000});
  try {
   await page.waitForFunction(()=>document.getElementById('anas-live-status-bar')?.dataset.buildIdentityState==='verified',null,{timeout:10000});
  } catch (error) {
   const identityDiagnostics=await page.evaluate(()=>({
    buildStamp:document.getElementById('anasBuildStamp')?.textContent??null,
    statusBadge:document.getElementById('anas-status-version-badge')?.textContent??null,
    buildIdentityState:document.getElementById('anas-live-status-bar')?.dataset.buildIdentityState??null,
    buildSha:document.getElementById('anas-live-status-bar')?.dataset.buildSha??null,
    buildVersion:document.getElementById('anas-live-status-bar')?.dataset.buildVersion??null,
    statusScriptGuard:window.__ANAS_LIVE_DURABILITY_STATUS_R46__??null,
    statusScriptLoaded:[...document.scripts].some(script=>script.src.includes('anas-live-status.js'))
   }));
   console.error("[truck-offline] build identity diagnostics:",JSON.stringify(identityDiagnostics));
   throw error;
  }
  assert.equal(await page.locator('#anas-status-version-badge').innerText(),expectedBuildBadge);
  const runtimeReady=()=>window.ANASResilientStorage?.ready()===true&&window.ANASMutationSync?.status==="installed"&&document.getElementById("anasFleetEnginePanel");
  try{
   await page.waitForFunction(runtimeReady,null,{timeout:30000});
  }catch(error){
   const conditionState=await page.evaluate(()=>({
    storageReady:window.ANASResilientStorage?.ready?.()===true,
    mutationSyncInstalled:window.ANASMutationSync?.status==="installed",
    fleetPanelPresent:!!document.getElementById("anasFleetEnginePanel"),
    workerStorageValue:(()=>{try{return localStorage.getItem("ANAS_ERP_WORKER_URL");}catch(error){return "READ_ERROR:"+String(error);}})(),
    workerInputValue:document.getElementById("anasWorkerUrl")?.value??null,
    hostname:location.hostname,
    workerStorageTrace:window.__ANAS_WORKER_STORAGE_TRACE__||[]
   }));
   console.error("[truck-offline] runtimeReady bootstrap failed:",error?.stack||error);
   console.error("[truck-offline] runtime condition state:",JSON.stringify(conditionState));
   console.error("[truck-offline] page errors:",JSON.stringify(errors));
   console.error("[truck-offline] console errors:",JSON.stringify(consoleErrors));
   console.error("[truck-offline] local 404 responses:",JSON.stringify(local404s));
   console.error("[truck-offline] optional external scripts stubbed:",JSON.stringify(externalScripts));
   throw error;
  }
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  if(!(await page.evaluate(()=>!!navigator.serviceWorker?.controller)))await page.reload({waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>!!navigator.serviceWorker?.controller&&window.ANASResilientStorage?.ready()===true&&window.ANASMutationSync?.status==="installed"&&document.getElementById("anasFleetEnginePanel"),null,{timeout:30000});
  // Install diagnostics only after the possible Service Worker activation reload.
  // A reload clears window properties; diagnostics must wrap the final runtime instance.
  await page.evaluate(()=>{
   const original=window.saveDBDurably,originalSaveDB=window.saveDB;
   if(typeof original!=="function"||typeof originalSaveDB!=="function")throw new Error("Durable save functions are unavailable after Service Worker activation");
   const stats={calls:0,completed:0,rejected:0,saveDBCalls:0,lastState:"not-called",lastError:null,callTraces:[],saveDBTraces:[]};
   window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__=stats;
   window.saveDB=function(...args){stats.saveDBCalls++;stats.saveDBTraces.push(new Error("saveDB call #"+stats.saveDBCalls).stack);return originalSaveDB.apply(this,args);};
   window.saveDBDurably=async function(...args){
    const callNumber=++stats.calls;
    stats.callTraces.push({callNumber,stack:new Error("saveDBDurably call #"+callNumber).stack});
    stats.lastState="pending";stats.lastError=null;
    try{const result=await original.apply(this,args);stats.completed++;stats.lastState="completed";return result;}
    catch(error){stats.rejected++;stats.lastState="rejected";stats.lastError=String(error?.stack||error);throw error;}
   };
  });
  await page.evaluate(()=>{window.__ANAS_SET_APP_DATA__(window.__ANAS_GET_APP_DATA__());});
  const logSyncSafetyState=async label=>console.log("[truck-offline] sync safety "+label,JSON.stringify(await page.evaluate(()=>({marker:window.ANASResilientStorage?.getItem("ANAS_UNSUPPORTED_LOCAL_MUTATIONS_V1")??null,runtime:window.__ANAS_V42_GET_PENDING_STATE__?.()??null,queue:(window.ANASResilientStorage?.getItem("ANAS_PENDING_MUTATIONS_V1")||[]).map(x=>({type:x.type,status:x.status,seq:x.localSeq}))}))));
  await logSyncSafetyState("after-boot");
  if(postCount===0)serverSnapshot=await page.evaluate(()=>JSON.stringify(AppData));
  await page.evaluate(()=>openView("trucks"));
  await page.locator("#fleetPlate").fill("12345-31");
  await page.locator("#fleetDriver").fill("سائق الاختبار");
  await page.locator("[data-fleet='open']").click();
  // Wait for the async open-trip action to finish durable persistence before continuing.
  await page.waitForFunction(()=>document.getElementById("anasFleetMessage")?.textContent?.trim().startsWith("تم فتح الجولة وإنشاء مخزن شاحنة فعلي"));
  await page.locator("#fleetProduct").selectOption("TRUCK-P1");
  await page.locator("#fleetQty").fill("100");
  await page.locator("[data-fleet='add']").click();
  await page.locator("[data-fleet='load']").click();
  await logSyncSafetyState("after-load-click");
  // Stock is mirrored synchronously before durable storage acknowledges the load.
  // Wait for the completion message before starting another fleet action.
  await page.waitForFunction(()=>
    (AppData.products[0].stock=== "100.000"||Number(AppData.products[0].stock)===100) &&
    document.getElementById("anasFleetMessage")?.textContent?.trim()==="تم تحويل الحمولة من المستودع إلى مخزن الشاحنة."
  ,null,{timeout:15000});
  await page.locator("[data-fleet='pos']").click();
  // Diagnose application state only if the POS navigation wait fails.
  try {
    await page.locator("#view-pos.page-view.active").waitFor({state:"visible",timeout:15000});
  } catch(error) {
    const navigationState=await page.evaluate(()=>{
      const pos=document.getElementById("view-pos");
      const active=document.querySelector(".page-view.active");
      const notices=Array.from(document.querySelectorAll('[role="alert"],[role="status"],.toast,.toast-message,.notification'))
        .map(node=>(node.textContent||"").trim()).filter(Boolean);
      return {activeView:active?.id||null,posClassName:pos?.className||null,
        posDisplay:pos?getComputedStyle(pos).display:null,
        fleetMessage:document.getElementById("anasFleetMessage")?.textContent?.trim()||null,
        notices};
    });
    console.error("[truck-offline] POS navigation diagnostics:",JSON.stringify({
      ...navigationState,pageErrors:errors,consoleErrors
    }));
    throw error;
  }
  await page.locator("#posSearchField").waitFor({state:"visible",timeout:15000});
  assert.equal(await page.locator("#posSearchField").isVisible(),true,
    "truck POS action must finish navigation and expose the cashier search field");
  await page.locator("#posSearchField").fill("شاي اختبار الشاحنة");
  const result=page.locator("#posSearchResults .pos-search-result").filter({hasText:"شاي اختبار الشاحنة"});
  await result.waitFor({state:"visible",timeout:10000});
  await result.click();
  const tier=page.locator("#anasPosPriceTierModal");
  if(await tier.count()){await tier.waitFor({state:"visible"});await tier.locator("button").filter({hasText:"سعر التجزئة (الدفعة)"}).click();}
  await page.locator("#anasPosFloatingCart [data-mini-action='checkout']").click();
  await page.locator("#hasibModal.active").waitFor({state:"visible"});
  await page.locator("#hasibPaidAmount").fill("10.00");
  await page.evaluate(async()=>{
   if(typeof window.__ANAS_FLEET_AWAIT_PENDING_DURABLE_SAVE__!=="function")
    throw new Error("fleet POS must expose the prior V42 durable-ACK barrier");
   await window.__ANAS_FLEET_AWAIT_PENDING_DURABLE_SAVE__();
  });
  const priorDurableBarrier=await page.evaluate(()=>window.__ANAS_FLEET_LAST_DURABLE_BARRIER__||null);
  console.log("[truck-offline] prior V42 durable barrier:",JSON.stringify(priorDurableBarrier));
  const posSaveCountsBefore=await page.evaluate(()=>({saveDB:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.saveDBCalls,durable:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.calls}));
  await page.locator("#hasibModal button[onclick='confirmHasibPaymentDurable()']").click();
  await page.evaluate(async()=>{
    const acknowledgement=window.__ANAS_POS_CART_DURABLE_SAVE__;
    if(!acknowledgement||typeof acknowledgement.then!=="function")throw new Error("POS confirmation did not expose its full durable acknowledgement");
    await acknowledgement;
  });
  const posSaveCountsAfter=await page.evaluate(()=>({saveDB:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.saveDBCalls,durable:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.calls}));
  assert.equal(posSaveCountsAfter.saveDB-posSaveCountsBefore.saveDB,1,"truck POS invoice must call saveDB exactly once");
  assert.equal(posSaveCountsAfter.durable-posSaveCountsBefore.durable,1,"truck POS invoice must perform exactly one durable save");
  const committedSale=await page.evaluate(()=>{
    const snapshot=window.ANASResilientStorage.getCommittedSnapshot();
    const invoices=snapshot.invoices.filter(x=>String(x.warehouse)==="شاحنة 12345-31");
    const invoice=invoices[0]||null;
    const sales=snapshot.anasFleetState.trips.flatMap(t=>t.sales||[]);
    return {
      invoiceCount:invoices.length,
      truckSales:sales.length,
      linkedSaleCount:invoice?sales.filter(s=>String(s.invoiceId)===String(invoice.id)).length:0,
      linkedSaleIds:invoice?sales.filter(s=>String(s.invoiceId)===String(invoice.id)).map(s=>String(s.id)):[]
    };
  });
  assert.equal(committedSale.invoiceCount,1,"POS ACK must include the durable invoice");
  assert.equal(committedSale.truckSales,1,"POS ACK must include the durable truck-invoice linkage");
  assert.equal(committedSale.linkedSaleCount,1,"the durable fleet sale must be linked to the exact POS invoice ID");
  await page.waitForFunction(()=>AppData.invoices.some(x=>String(x.warehouse)==="شاحنة 12345-31"),null,{timeout:15000});
  await page.waitForFunction(()=>AppData.anasFleetState?.trips?.some(t=>t.sales?.some(s=>s.invoiceId)),null,{timeout:15000});
  const customerDebtAfterPosSale=await page.evaluate(()=>Number(AppData.customers.find(x=>String(x.id)==="C1")?.debt));
  assert.equal(customerDebtAfterPosSale,20,"a fully paid cash invoice without a selected customer must not change C1 debt");
  await logSyncSafetyState("after-pos");
  const v42PendingAfterPos=await page.evaluate(()=>window.__ANAS_V42_GET_PENDING_STATE__?.()||null);
  console.log("[truck-offline] V42 pending state after POS:",JSON.stringify(v42PendingAfterPos));
  const debtRollbackBefore=await page.evaluate(({pendingKey})=>{
    const q=window.ANASResilientStorage.getItem(pendingKey)||[];
    const d=AppData,t=d.anasFleetState.trips.find(x=>x.status==="ACTIVE");
    const customer=d.customers.find(x=>String(x.id)==="C1");
    const invoices=(d.invoices||[]).filter(inv=>String(inv.customerId??inv.customerObj?.id??"")==="C1");
    if(!window.__ANAS_DEBT_ROLLBACK_REFS__) window.__ANAS_DEBT_ROLLBACK_REFS__={root:d,customer,invoices:d.invoices,invoiceObjects:invoices,products:d.products,product:d.products[0],warehouseStock:d.products[0]?.warehouseStock,auditTrail:d.auditTrail};
    return {debt:Number(customer?.debt),cash:Number(d.caisseBalance),
     receipts:d.cashMovements.filter(x=>x.referenceType==="customer_debt").length,
     clientRows:d.clientMovements.length,allocations:d.settlementAllocations.length,
     invoiceBalances:invoices.map(inv=>({id:String(inv.id),paid:inv.paid,remaining:inv.remaining,status:inv.status})),
           tripPayments:(t?.debtPayments||[]).length,queue:Array.isArray(q)?q.length:Object.keys(q||{}).length,
      queueRows:Array.isArray(q)?q.map(item=>({opId:item?.opId,type:item?.type,status:item?.status,localSeq:item?.localSeq,fleetTripSales:item?.payload?.nextState?.trips?.map(t=>({id:t.id,sales:(t.sales||[]).length,debtPayments:(t.debtPayments||[]).length})),fleetDeltas:Object.keys(item?.payload?.collectionDeltas||{})})):[]};
   },{pendingKey:MUTATION_KEYS.pending});
  await page.evaluate(()=>{
     const original=typeof window.__ANAS_GET_SAVE_DB__==="function"?window.__ANAS_GET_SAVE_DB__():window.saveDB;
     const set=typeof window.__ANAS_SET_SAVE_DB__==="function"?window.__ANAS_SET_SAVE_DB__:fn=>{window.saveDB=fn;};
     let rejectOnce=true;
     set(function(...args){if(rejectOnce){rejectOnce=false;return false;}return original.apply(this,args);});
  });
  const debtFailureSaveCountsBefore=await page.evaluate(()=>({saveDB:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.saveDBCalls,durable:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.calls}));
  await page.evaluate(async()=>{await collectCustDebt("C1");});
  const debtFailureSaveCountsAfter=await page.evaluate(()=>({saveDB:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.saveDBCalls,durable:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.calls}));
  console.log("[truck-offline] debt save call deltas:",JSON.stringify({saveDB:debtFailureSaveCountsAfter.saveDB-debtFailureSaveCountsBefore.saveDB,durable:debtFailureSaveCountsAfter.durable-debtFailureSaveCountsBefore.durable,prepareError:await page.evaluate(()=>window.__ANAS_FLEET_DEBT_PREPARE_ERROR__||null)}));
  const debtRollbackAfter=await page.evaluate(({pendingKey})=>{
    const q=window.ANASResilientStorage.getItem(pendingKey)||[];
    const d=AppData,t=d.anasFleetState.trips.find(x=>x.status==="ACTIVE");
    const customer=d.customers.find(x=>String(x.id)==="C1");
    const invoices=(d.invoices||[]).filter(inv=>String(inv.customerId??inv.customerObj?.id??"")==="C1");
    return {debt:Number(customer?.debt),cash:Number(d.caisseBalance),
     receipts:d.cashMovements.filter(x=>x.referenceType==="customer_debt").length,
     clientRows:d.clientMovements.length,allocations:d.settlementAllocations.length,
     invoiceBalances:invoices.map(inv=>({id:String(inv.id),paid:inv.paid,remaining:inv.remaining,status:inv.status})),
     tripPayments:(t?.debtPayments||[]).length,queue:Array.isArray(q)?q.length:Object.keys(q||{}).length,
      queueRows:Array.isArray(q)?q.map(item=>({opId:item?.opId,type:item?.type,status:item?.status,localSeq:item?.localSeq,fleetTripSales:item?.payload?.nextState?.trips?.map(t=>({id:t.id,sales:(t.sales||[]).length,debtPayments:(t.debtPayments||[]).length})),fleetDeltas:Object.keys(item?.payload?.collectionDeltas||{})})):[]};
   },{pendingKey:MUTATION_KEYS.pending});
  const debtHookAfter=await page.evaluate(()=>window.__ANAS_FLEET_LAST_DEBT_HOOK__||null);
   assert.ok(debtHookAfter,"fleet debt hook must wrap the lexical collectCustDebt function");
   assert.deepEqual(debtHookAfter.added,[],"a rejected debt save must not create a cash movement for fleet debt recording");
   assert.deepEqual(debtRollbackAfter,debtRollbackBefore,"a rejected debt saveDB must rollback the public ledgers and truck custody without queueing a partial mutation");
  const debtRollbackReferenceDiagnostics=await page.evaluate(()=>{
    const refs=window.__ANAS_DEBT_ROLLBACK_REFS__;
    const customer=AppData.customers.find(x=>String(x.id)==="C1");
    return {refsPresent:Boolean(refs),rollbackTrace:window.__ANAS_DEBT_ROLLBACK_TRACE__||null,appDataRoot:refs?.root===AppData,customer:refs?.customer===customer,invoicesArray:refs?.invoices===AppData.invoices,
      invoiceRecords:refs?.invoiceObjects?.map(invoice=>AppData.invoices.includes(invoice))||[],
      productsArray:refs?.products===AppData.products,product:refs?.product===AppData.products[0],
      warehouseStock:refs?.warehouseStock===AppData.products[0]?.warehouseStock,auditTrail:refs?.auditTrail===AppData.auditTrail};
  });
  console.log("[truck-offline] debt rollback reference diagnostics:",JSON.stringify(debtRollbackReferenceDiagnostics));
  assert.equal(Object.values(debtRollbackReferenceDiagnostics).every(value=>Array.isArray(value)?value.every(Boolean):value),true,"deep rollback reference identity diagnostics: "+JSON.stringify(debtRollbackReferenceDiagnostics));
  await logSyncSafetyState("before-debt-commit");
  const debtSaveCountsBefore=await page.evaluate(()=>({saveDB:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.saveDBCalls,durable:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.calls}));
  await page.evaluate(async()=>{await collectCustDebt("C1");});
  const debtSaveCountsAfter=await page.evaluate(()=>({saveDB:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.saveDBCalls,durable:window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__.calls}));
  assert.equal(debtSaveCountsAfter.saveDB-debtSaveCountsBefore.saveDB,1,"truck debt collection must call saveDB exactly once for the public and fleet ledgers");
  assert.equal(debtSaveCountsAfter.durable-debtSaveCountsBefore.durable,1,"truck debt collection must perform exactly one durable save for the public and fleet ledgers");
  await page.waitForFunction(()=>AppData.cashMovements.some(x=>x.referenceType==="customer_debt"),null,{timeout:15000});
  await page.waitForFunction(()=>AppData.anasFleetState.trips.some(t=>t.debtPayments?.length),null,{timeout:15000});
  await logSyncSafetyState("after-debt-commit");
  const firebaseAuthBeforeReload=await page.evaluate(async()=>{
   const token=await window.anasGetFirebaseIdToken(8000);
   const auth=window.firebase?.auth?.();
   return {uid:auth?.currentUser?.uid??null,tokenPresent:Boolean(token)};
  });
  assert.deepEqual(firebaseAuthBeforeReload,{uid:"playwright-anonymous-user",tokenPresent:true},
   "Firebase anonymous auth must be established through the mocked Identity Toolkit endpoint before the offline hard reload");
  assert.equal(firebaseAuthRequests.filter(request=>new URL(request.url).pathname==="/v1/accounts:signUp").length,1,"the test must exercise exactly one Firebase anonymous sign-up request");
  await context.setOffline(true);
  await page.reload({waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.ANASResilientStorage?.ready()===true&&window.ANASMutationSync?.status==="installed"&&document.getElementById("anasFleetEnginePanel"),null,{timeout:30000});
  const firebaseAuthAfterReload=await page.evaluate(async()=>{
   const auth=window.firebase?.auth?.();
   const token=await window.anasGetFirebaseIdToken(8000);
   return {uid:auth?.currentUser?.uid??null,tokenPresent:Boolean(token)};
  });
  assert.deepEqual(firebaseAuthAfterReload,{uid:"playwright-anonymous-user",tokenPresent:true},
   "Firebase LOCAL persistence must restore currentUser and its ID token after the offline hard reload without a network sign-in");
  await logSyncSafetyState("after-hard-reload");
  const localProof=await page.evaluate(({pendingKey})=>{
   const storage=window.ANASResilientStorage,s=storage.getCommittedSnapshot(),q=storage.getItem(pendingKey)||[];
   const invoice=s.invoices.find(x=>String(x.warehouse||"").startsWith("شاحنة "));
   const addedRows=(delta,field="id")=>{
    const before=new Set((delta?.before||[]).map(row=>String(row?.[field]??"")));
    return (delta?.after||[]).filter(row=>row&&!before.has(String(row?.[field]??"")));
   };
   const changedRows=(delta,field="id")=>{
    const before=new Map((delta?.before||[]).map(row=>[
     String(row?.[field]??""),JSON.stringify(row)
    ]));
    return (delta?.after||[]).filter(row=>row&&(
     !before.has(String(row?.[field]??""))||
     JSON.stringify(row)!==before.get(String(row?.[field]??""))
    ));
   };
   const fleetSalesAdded=(operation,invoiceId)=>{
    const baseTrips=operation?.payload?.baseState?.trips||[];
    const prior=new Map(baseTrips.map(trip=>[String(trip.id),new Set((trip.sales||[]).map(row=>String(row.id)))]));
    return (operation?.payload?.nextState?.trips||[]).flatMap(trip=>(trip.sales||[]).filter(row=>
     !(prior.get(String(trip.id))||new Set()).has(String(row.id))&&String(row.invoiceId)===String(invoiceId)
    ));
   };
   const fleetSaleAuditRows=(operation,invoiceId)=>{
    const saleIds=new Set(fleetSalesAdded(operation,invoiceId).map(row=>String(row.id)));
    const base=operation?.payload?.baseState||{},next=operation?.payload?.nextState||{};
    const before=new Set((base.auditTrail||[]).map(row=>[row?.type,row?.tripId,row?.saleId].map(x=>String(x??"")).join("|")));
    return (next.auditTrail||[]).filter(row=>
     saleIds.has(String(row?.saleId??""))&&
     !before.has([row?.type,row?.tripId,row?.saleId].map(x=>String(x??"")).join("|"))
    );
   };
   const fleetStockMatchesSales=(operation,sales)=>{
    const baseTrucks=new Map((operation?.payload?.baseState?.trucks||[]).map(row=>[String(row.id),row]));
    const nextState=operation?.payload?.nextState||{};
    const units=value=>BigInt(value&&typeof value==="object"?value.__anasFleetBigInt??"0":value??"0");
    return sales.length>0&&sales.every(sale=>{
     const trip=(nextState.trips||[]).find(row=>(row.sales||[]).some(x=>String(x.id)===String(sale.id)));
     const baseTruck=baseTrucks.get(String(trip?.truckId??""));
     const nextTruck=(nextState.trucks||[]).find(row=>String(row.id)===String(trip?.truckId??""));
     if(!baseTruck||!nextTruck)return false;
     return units(baseTruck.stockUnits?.[sale.productId])-units(nextTruck.stockUnits?.[sale.productId])===units(sale.quantityUnits);
    });
   };
   const inspectFleetOperation=(item)=>{
    const deltas=item?.payload?.collectionDeltas||{};
    const invoiceId=String(invoice?.id??"");
    const invoiceCustomerId=String(invoice?.customerId??invoice?.customerObj?.id??"");
    const addedInvoices=addedRows(deltas.invoices);
    const addedCash=addedRows(deltas.cashMovements);
    const addedStock=addedRows(deltas.stockMovements);
    const changedCustomers=changedRows(deltas.customers);
    const fleetSales=fleetSalesAdded(item,invoiceId);
    const auditRows=fleetSaleAuditRows(item,invoiceId);
    const checks={
     opType:item?.type==="TRUCK_FLEET_OPERATION",
     status:item?.status==="PENDING",
     invoice:addedInvoices.some(row=>String(row.id)===invoiceId),
     cashMovements:addedCash.some(row=>row.referenceType==="sales_invoice"&&String(row.referenceId)===invoiceId),
     stockMovements:addedStock.some(row=>row.referenceType==="sales_invoice"&&String(row.referenceId)===invoiceId),
     customer:invoiceCustomerId===""&&changedCustomers.length===0,
     truckTripSale:fleetSales.length>0,
     truckStock:fleetStockMatchesSales(item,fleetSales),
     auditTrail:auditRows.length===fleetSales.length&&fleetSales.length>0
    };
    return {matches:Object.values(checks).every(Boolean),checks,fleetSales,auditRows};
   };
    const fleetLengths=state=>{
     const trips=state?.trips||[],trucks=state?.trucks||[];
     return {
      schemaVersion:state?.schemaVersion??null,
      products:(state?.products||[]).map(row=>({id:row?.id,mainStockUnits:row?.mainStockUnits})),
      trucks:trucks.map(row=>({id:row?.id,warehouseName:row?.warehouseName,stockUnits:row?.stockUnits})),
      trips:trips.map(row=>({id:row?.id,status:row?.status,driverId:row?.driverId,truckId:row?.truckId,sales:(row?.sales||[]).map(x=>x?.id),debtPayments:(row?.debtPayments||[]).map(x=>x?.referenceId)})),
      tripSalesLen:trips.reduce((n,trip)=>n+(Array.isArray(trip?.sales)?trip.sales.length:0),0),
      truckStockLen:trucks.reduce((n,truck)=>n+Object.keys(truck?.stockUnits||{}).length,0)
     };
    };
    const operationChain=(Array.isArray(q)?q:[]).filter(item=>item?.type==="TRUCK_FLEET_OPERATION").map((item,index,all)=>({
     opId:item.opId,localSeq:item.localSeq??null,status:item.status,
     base:fleetLengths(item.payload?.baseState),next:fleetLengths(item.payload?.nextState),
     previousNextMatchesBase:index===0?null:JSON.stringify(all[index-1]?.payload?.nextState??null)===JSON.stringify(item.payload?.baseState??null)
    }));
   const pendingOperationDiagnostics=(Array.isArray(q)?q:[]).map(item=>{
    const inspection=inspectFleetOperation(item);
    const deltas=item?.payload?.collectionDeltas||{};
    const identityFields={clientMovements:"movementId",settlementAllocations:"allocationId"};
    const collectionMetrics=Object.fromEntries(Object.entries(deltas).map(([key,delta])=>{
     const before=Array.isArray(delta?.before)?delta.before:[];
     const after=Array.isArray(delta?.after)?delta.after:[];
     const field=identityFields[key]||"id";
     const beforeById=new Map(before.map(row=>[String(row?.[field]??""),JSON.stringify(row)]));
     const afterById=new Map(after.map(row=>[String(row?.[field]??""),JSON.stringify(row)]));
     const addedLen=after.filter(row=>!beforeById.has(String(row?.[field]??""))).length;
     const changedLen=after.filter(row=>{
      const id=String(row?.[field]??"");
      return beforeById.has(id)&&beforeById.get(id)!==JSON.stringify(row);
     }).length;
     return [key,{beforeLen:before.length,afterLen:after.length,addedLen,changedLen}];
    }));
    return {
     opType:String(item?.type??"unknown"),
     status:String(item?.status??"unknown"),
     collectionDeltas:collectionMetrics,
     baseState:fleetLengths(item?.payload?.baseState),
     nextState:fleetLengths(item?.payload?.nextState),
     failedConditions:Object.entries(inspection.checks).filter(([,passed])=>!passed).map(([name])=>name)
    };
   });
   const bundle=Array.isArray(q)?q.find(item=>inspectFleetOperation(item).matches):null;
   const deltas=bundle?.payload?.collectionDeltas||{},invoiceId=String(invoice?.id??"");
   const debtBundle=(Array.isArray(q)?q:[]).find(item=>{
    if(item?.type!=="TRUCK_FLEET_OPERATION"||item?.status!=="PENDING")return false;
    const delta=item?.payload?.collectionDeltas||{};
    const cash=addedRows(delta.cashMovements).filter(row=>row?.type==="add"&&row?.referenceType==="customer_debt"&&String(row?.referenceId)==="C1"&&Number(row?.amount)===10);
    const customers=changedRows(delta.customers).filter(row=>String(row?.id)==="C1"&&Number(row?.debt)===10);
    const allocations=addedRows(delta.settlementAllocations,"allocationId");
    const movements=addedRows(delta.clientMovements,"movementId").filter(row=>String(row?.clientId)==="C1");
    const beforeTrips=item?.payload?.baseState?.trips||[];
    const beforePayments=new Set(beforeTrips.flatMap(trip=>(trip.debtPayments||[]).map(row=>String(row.referenceId))));
    const nextTrips=item?.payload?.nextState?.trips||[];
    const payments=nextTrips.flatMap(trip=>(trip.debtPayments||[]).filter(row=>String(row.customerId)==="C1"&&String(row.referenceId)&&!beforePayments.has(String(row.referenceId))));
    return cash.length===1&&customers.length===1&&allocations.length===1&&movements.length===2&&payments.length===1;
   })||null;
   const debtBundleProof=debtBundle?(()=>{
    const delta=debtBundle.payload.collectionDeltas||{};
    return {
     type:debtBundle.type,status:debtBundle.status,
     cashReceipts:addedRows(delta.cashMovements).filter(row=>row?.type==="add"&&row?.referenceType==="customer_debt"&&String(row?.referenceId)==="C1"&&Number(row?.amount)===10).length,
     customerDebtRows:changedRows(delta.customers).filter(row=>String(row?.id)==="C1"&&Number(row?.debt)===10).length,
     clientMovements:addedRows(delta.clientMovements,"movementId").filter(row=>String(row?.clientId)==="C1").length,
     settlementAllocations:addedRows(delta.settlementAllocations,"allocationId").length,
     tripDebtPayments:(debtBundle.payload.nextState?.trips||[]).flatMap(trip=>(trip.debtPayments||[]).filter(row=>String(row?.customerId)==="C1")).length
    };
   })():null;
   const debtOperationDiagnostics=(Array.isArray(q)?q:[]).filter(item=>item?.type==="TRUCK_FLEET_OPERATION").map(item=>{
    const delta=item?.payload?.collectionDeltas||{};
    const cash=addedRows(delta.cashMovements).filter(row=>row?.type==="add"&&row?.referenceType==="customer_debt"&&String(row?.referenceId)==="C1");
    const customers=changedRows(delta.customers).filter(row=>String(row?.id)==="C1");
    const clients=addedRows(delta.clientMovements,"movementId").filter(row=>String(row?.clientId)==="C1");
    const allocations=addedRows(delta.settlementAllocations,"allocationId");
    const trips=item?.payload?.nextState?.trips||[];
    const payments=trips.flatMap(trip=>(trip.debtPayments||[]).filter(row=>String(row?.customerId)==="C1"));
    const checks={cashReceipt:cash.length===1&&Number(cash[0]?.amount)===10,
     customerDebt:customers.some(row=>Number(row?.debt)===10),clientMovements:clients.length===2,
     settlementAllocation:allocations.length===1,tripDebtPayment:payments.length===1};
    return {type:item.type,status:item.status,checks,actual:{cash:cash.map(row=>({id:row.id,amount:row.amount,referenceId:row.referenceId})),
     customers:customers.map(row=>({id:row.id,debt:row.debt})),
     clientMovements:clients.map(row=>({movementId:row.movementId,clientId:row.clientId,type:row.type,direction:row.direction,amountCentimes:String(row.amountCentimes??"")})),
     settlementAllocations:allocations.map(row=>({allocationId:row.allocationId,partyId:row.partyId,amountCentimes:String(row.amountCentimes??"")})),
     tripDebtPayments:payments.map(row=>({customerId:row.customerId,referenceId:row.referenceId,amountMinor:String(row.amountMinor??"")}))}};
   });
   const saleOps=(Array.isArray(q)?q:[]).filter(item=>item?.type==="SALE_INVOICE"&&String(item.payload?.invoice?.id??"")===invoiceId);
   return{
    invoiceCount:s.invoices.filter(x=>String(x.warehouse||"").startsWith("شاحنة ")).length,
    truckSales:s.anasFleetState.trips.reduce((n,t)=>n+(t.sales||[]).length,0),
    debtPayments:s.anasFleetState.trips.reduce((n,t)=>n+(t.debtPayments||[]).length,0),
    cashReceipts:s.cashMovements.filter(x=>x.referenceType==="customer_debt").length,
    saleCashReceipts:s.cashMovements.filter(x=>x.referenceType==="sales_invoice").length,
    saleStockMovements:s.stockMovements.filter(x=>x.referenceType==="sales_invoice").length,
    invoiceTotal:Number(invoice?.total),invoicePaid:Number(invoice?.paid),invoiceRemaining:Number(invoice?.remaining),
    invoiceCustomerId:String(invoice?.customerId??invoice?.customerObj?.id??""),
    customerDebt:Number(s.customers.find(x=>String(x.id)==="C1")?.debt),cashBalance:Number(s.caisseBalance),
    truckWarehouseStock:Number(s.products.find(x=>String(x.id)==="TRUCK-P1")?.warehouseStock?.["شاحنة 12345-31"]),
    pendingTypes:q.map(x=>x.type),operationChain,
    debtBundle:debtBundleProof,
    debtOperationDiagnostics,
    posBundle:bundle?{
     type:bundle.type,status:bundle.status,
     invoiceIds:addedRows(deltas.invoices).filter(row=>String(row.id)===invoiceId).map(row=>row.id),
     cashMovementIds:addedRows(deltas.cashMovements).filter(row=>row.referenceType==="sales_invoice"&&String(row.referenceId)===invoiceId).map(row=>row.id),
     stockMovementIds:addedRows(deltas.stockMovements).filter(row=>row.referenceType==="sales_invoice"&&String(row.referenceId)===invoiceId).map(row=>row.id),
     fleetSaleIds:fleetSalesAdded(bundle,invoiceId).map(row=>row.id),
     auditIds:fleetSaleAuditRows(bundle,invoiceId).map(row=>row.saleId),
     separateSaleOps:saleOps.length
    }:null,
    pendingOperationDiagnostics,
    revision:storage.status().revision,db:storage.status().database,sequence:s.anasLocalMutationSequence,liveSequence:window.AppData?.anasLocalMutationSequence,pendingSequences:(Array.isArray(q)?q:[]).map(item=>item?.localSeq),maxPendingSequence:(Array.isArray(q)?q:[]).reduce((max,item)=>Math.max(max,Number(item?.localSeq)||0),0)
   };
  },{pendingKey:MUTATION_KEYS.pending});
  assert.equal(localProof.invoiceCount,1,"truck POS invoice must survive a complete offline reload");
  assert.equal(localProof.truckSales,1,"truck sale event must survive offline reload exactly once");
  assert.equal(localProof.debtPayments,1,"old-debt collection linked to the active truck trip must survive offline reload");
  assert.equal(localProof.cashReceipts,1,"the actual debt receipt must survive offline reload alongside the fleet allocation");
  assert.equal(localProof.saleCashReceipts,1,"the POS cash receipt must survive offline reload with the linked invoice");
  assert.equal(localProof.saleStockMovements,1,"the POS stock movement must survive offline reload with the linked invoice");
  assert.ok(localProof.pendingTypes.includes("TRUCK_FLEET_OPERATION"),"fleet operations must be durably queued");
  assert.ok(localProof.posBundle,"POS invoice must be durably queued inside its atomic TRUCK_FLEET_OPERATION; pendingOperations="+safeJson(localProof.pendingOperationDiagnostics));
  assert.equal(localProof.posBundle.invoiceIds.length,1,"the durable fleet operation must contain the complete POS invoice");
  assert.equal(localProof.posBundle.cashMovementIds.length,1,"the same durable fleet operation must contain the POS cash ledger row");
  assert.equal(localProof.posBundle.stockMovementIds.length,1,"the same durable fleet operation must contain the POS stock ledger row");
  assert.equal(localProof.posBundle.fleetSaleIds.length,1,"the durable fleet operation must contain the linked truck sale");
  assert.equal(localProof.posBundle.auditIds.length,1,"the durable fleet operation must contain the invoice audit row");
  assert.equal(localProof.posBundle.separateSaleOps,0,"the invoice must not be split into a second SALE_INVOICE queue operation");
  assert.equal(localProof.invoiceTotal,10,"one truck POS item at retail price 10 must produce a total of 10");
  assert.equal(localProof.invoicePaid,10,"the POS test pays the full invoice amount");
  assert.equal(localProof.invoiceRemaining,0,"the POS test invoice must be fully settled");
  assert.equal(localProof.invoiceCustomerId,"","the POS test uses the transient cash customer, not C1");
  assert.equal(localProof.cashBalance,120,"local POS cash and debt receipt must update the cashbox exactly once");
  assert.equal(localProof.customerDebt,10,"collecting 10 from C1 old debt of 20 must leave a balance of 10; the cash POS invoice adds no debt");
  assert.equal(localProof.truckWarehouseStock,99,"local POS must deduct truck warehouse stock exactly once");
  assert.ok(localProof.debtBundle&&localProof.debtBundle.type==="TRUCK_FLEET_OPERATION"&&localProof.debtBundle.status==="PENDING","customer debt payment must be durably queued atomically with its cash receipt, C1 balance, client movements, settlement allocation and trip debt payment; diagnostics="+safeJson({debt:localProof.debtOperationDiagnostics,pos:localProof.pendingOperationDiagnostics}));
  assert.equal(localProof.debtBundle.cashReceipts,1,"the atomic debt operation must contain exactly one 10-unit customer debt cash receipt");
  assert.equal(localProof.debtBundle.customerDebtRows,1,"the atomic debt operation must persist C1 debt at 10");
  assert.equal(localProof.debtBundle.clientMovements,2,"the atomic debt operation must contain both client ledger movements");
  assert.equal(localProof.debtBundle.settlementAllocations,1,"the atomic debt operation must contain one fleet settlement allocation");
  assert.equal(localProof.debtBundle.tripDebtPayments,1,"the atomic debt operation must link exactly one debt payment to the active trip");
  assert.ok(Number(localProof.sequence)>=4,"the four committed truck, POS and debt operations must have durable sequence numbers");
  assert.equal(Number(localProof.sequence),Number(localProof.maxPendingSequence),"the persisted mutation sequence must equal the highest durable pending sequence; a saveDB rejection before the original save must not consume a sequence");
  assert.deepEqual(localProof.pendingSequences.map(Number).sort((a,b)=>a-b),[1,2,3,4],"the four committed offline operations must have unique contiguous local sequence numbers");
  assert.match(localProof.db,/anas_erp_v42_resilient_db/i);
  assert.deepEqual(errors,[],"offline hard reload must not produce uncaught browser exceptions");
  await context.setOffline(false);
  conflictBudget=1;
  let syncResult,syncError=null;
  try { syncResult=await page.evaluate(()=>window.anasFirebaseSyncPush()); }
  catch(error) { syncError=String(error?.stack||error); }
  const syncFailureDiagnostics=await page.evaluate(({pendingKey,quarantinedKey})=>{
   const safe=(read,fallback=null)=>{try{return read();}catch(error){return fallback;}};
   const storage=window.ANASResilientStorage;
   let pending=safe(()=>storage?.getItem?.(pendingKey)||[],[]);
   if(typeof pending==="string")pending=safe(()=>JSON.parse(pending),[]);
   if(!Array.isArray(pending))pending=[];
   const status=safe(()=>storage?.status?.()||{}, {})||{};
   const firebaseAuth=safe(()=>typeof window.firebase?.auth==="function"?window.firebase.auth():null,null);
   const authUser=firebaseAuth?.currentUser||window.auth?.currentUser||window.ANASFirebaseAuth?.currentUser||null;
   const sessionUser=window.currentUser||window.AppData?.currentUser||null;
   const fleetLengths=state=>{
    const trips=state?.trips||[],trucks=state?.trucks||[];
    return {schemaVersion:state?.schemaVersion??null,truckIds:trucks.map(row=>row?.id),tripIds:trips.map(row=>row?.id),tripSalesLen:trips.reduce((n,trip)=>n+(trip?.sales||[]).length,0),tripDebtPaymentsLen:trips.reduce((n,trip)=>n+(trip?.debtPayments||[]).length,0)};
   };
   const diffPaths=(a,b,path="$",out=[])=>{
    if(out.length>=40)return out;
    if(Object.is(a,b))return out;
    if(a===null||b===null||typeof a!=="object"||typeof b!=="object"||Array.isArray(a)!==Array.isArray(b)){out.push({path,a,b});return out;}
    const keys=[...new Set([...Object.keys(a),...Object.keys(b)])].sort();
    for(const key of keys){if(out.length>=40)break;diffPaths(a[key],b[key],Array.isArray(a)?`${path}[${key}]`:`${path}.${key}`,out);}
    return out;
   };
   const lastError=status.lastError??window.ANASMutationSync?.lastError??window.ANASMutationSync?.error??window.__ANAS_SYNC_LAST_ERROR__??null;
   return {
    runtimeFlags:{
     onLine:navigator.onLine,
     session:{present:Boolean(sessionUser||authUser),appUserId:sessionUser?.id??null,firebaseUid:authUser?.uid??null},
     auth:{firebaseCurrentUser:Boolean(authUser),tokenProviderAvailable:typeof window.anasGetFirebaseIdToken==="function",authState:firebaseAuth?.currentUser?"authenticated":(firebaseAuth?"no-current-user":"not-exposed")},
     revision:{storageRevision:status.revision??null,cloudRevision:safe(()=>storage?.getItem?.("ANAS_CLOUD_REVISION_V1"),null)},
     lastError:lastError==null?null:String(lastError?.message||lastError)
    },
    pendingOps:pending.map(item=>({
     opId:item?.opId??null,opType:String(item?.type??item?.operationType??"unknown"),
     status:String(item?.status??"unknown"),
     retryCount:item?.retryCount??item?.retries??item?.attempts??null,
     lastError:item?.lastError??item?.error??null
    })),
    unsupportedMutationMarker:safe(()=>storage?.getItem?.(unsupportedKey),null),
    v42RuntimeState:safe(()=>window.__ANAS_V42_GET_PENDING_STATE__?.(),null),
     quarantinedOps:(()=>{let value=safe(()=>storage?.getItem?.(quarantinedKey)||[],[]);if(typeof value==="string"){try{value=JSON.parse(value);}catch{value=[];}}return Array.isArray(value)?value.map(item=>({opId:item?.opId??null,reason:item?.reason??null,collection:item?.collection??null,status:item?.status??null,operationType:item?.operation?.type??null,baseState:fleetLengths(item?.operation?.payload?.baseState),nextState:fleetLengths(item?.operation?.payload?.nextState),cloudState:fleetLengths(item?.cloudState),baseCloudDiff:diffPaths(item?.operation?.payload?.baseState,item?.cloudState)})):[];})()
   };
  },{pendingKey:MUTATION_KEYS.pending,quarantinedKey:MUTATION_KEYS.quarantined,unsupportedKey:MUTATION_KEYS.unsupported});
  console.log("[truck-offline] CAS replay proof:",safeJson({operationChain:localProof.operationChain,pendingOperationDiagnostics:localProof.pendingOperationDiagnostics,snapshotTrace,serverDebtRows:(JSON.parse(serverSnapshot).cashMovements||[]).filter(row=>row?.referenceType==="customer_debt"),syncFailureDiagnostics}));
  assert.ok(["synced","pushed"].includes(syncResult?.status),
   "offline operations must reconcile after the simulated 409 CAS response; diagnostics="+safeJson({
    syncResult:syncError??syncResult??null,
    mockRequests,
    firebaseAuthRequests,
    requestFailures,
    blockedRequests,
    ...syncFailureDiagnostics
   }));
  const cloud=JSON.parse(serverSnapshot);
  assert.equal(cloud.invoices.filter(x=>String(x.warehouse||"").startsWith("شاحنة ")).length,1);
  assert.equal(cloud.cashMovements.filter(x=>x.referenceType==="customer_debt").length,1);
  assert.equal(cloud.cashMovements.filter(x=>x.referenceType==="sales_invoice").length,1);
  assert.equal(cloud.stockMovements.filter(x=>x.referenceType==="sales_invoice").length,1);
  assert.equal(cloud.caisseBalance,120,"the POS sale and debt receipt must update the cashbox exactly once");
  assert.equal(Number(cloud.customers.find(x=>String(x.id)==="C1")?.debt),10,"replay must collect 10 from the old C1 debt without adding cash-sale debt");
  assert.equal(cloud.anasFleetState.trips.reduce((n,t)=>n+(t.sales||[]).length,0),1);
  assert.equal(cloud.anasFleetState.trips.reduce((n,t)=>n+(t.debtPayments||[]).length,0),1);
  assert.equal(cloud.products[0].stock,"100.000","main warehouse stock must reflect the atomic 100-unit truck load");
  assert.equal(cloud.products[0].warehouseStock["شاحنة 12345-31"],"99.000","POS sale must deduct from the truck warehouse only");
  assert.equal(cloud.currentUser.secondaryWarehouse,"شاحنة 12345-31","active truck warehouse assignment must survive CAS replay");
  assert.equal(cloud.warehouses.find(w=>w.name==="شاحنة 12345-31").assigned_user_id,"DRIVER-1");
  assert.ok(Number(cloud.anasLocalMutationSequence)>=Number(localProof.sequence),"CAS reconciliation must retain the durable local sequence watermark");
  const repeat=await page.evaluate(()=>window.anasFirebaseSyncPush());
  assert.ok(["pushed","synced","empty"].includes(repeat.status));
  const cloudAgain=JSON.parse(serverSnapshot);
  assert.equal(cloudAgain.invoices.filter(x=>String(x.warehouse||"").startsWith("شاحنة ")).length,1,"repeated sync must not duplicate truck invoices");
  assert.equal(cloudAgain.cashMovements.filter(x=>x.referenceType==="customer_debt").length,1,"repeated sync must not duplicate debt receipts");
  assert.equal(cloudAgain.cashMovements.filter(x=>x.referenceType==="sales_invoice").length,1,"repeated sync must not duplicate POS cash receipts");
  assert.equal(cloudAgain.stockMovements.filter(x=>x.referenceType==="sales_invoice").length,1,"repeated sync must not duplicate POS stock movements");
  assert.equal(cloudAgain.anasFleetState.trips.reduce((n,t)=>n+(t.sales||[]).length,0),1,"repeated sync must not duplicate linked truck sales");
  assert.equal(cloudAgain.caisseBalance,120,"repeated sync must not double-count the cashbox");
  assert.equal(Number(cloudAgain.customers.find(x=>String(x.id)==="C1")?.debt),10,"repeated sync must not double-count customer debt");
  assert.equal(cloudAgain.products[0].warehouseStock["شاحنة 12345-31"],"99.000","repeated sync must not double-count truck inventory");
  await page.evaluate(()=>openView("trucks"));
  await page.locator("#view-trucks.page-view.active").waitFor({state:"visible",timeout:10000});
  await page.locator("#fleetExpense").waitFor({state:"visible",timeout:10000});
  await page.locator("#fleetExpense").fill("1.00");
  await page.locator("#fleetExpenseCategory").fill("وقود");
  await page.locator("#fleetExpenseRef").fill("FUEL-001");
  await page.locator("[data-fleet='expense']").click();
  await page.waitForFunction(()=>AppData.anasFleetState.trips.some(t=>(t.expenses||[]).some(e=>e.receiptReference==="FUEL-001")),null,{timeout:15000});
  const remote=JSON.parse(serverSnapshot);
  const remoteActiveTrip=(remote.anasFleetState.trips||[]).find(trip=>
   String(trip?.truckId||"")==="TRUCK-12345-31"&&["OPEN","ACTIVE"].includes(String(trip?.status||"").toUpperCase())
  );
  assert.ok(remoteActiveTrip,"the remote snapshot must retain the active local truck trip");
  remote.anasFleetState.trips.push({
   id:"REMOTE-CONCURRENT-TRIP",status:"ACTIVE",driverId:"REMOTE-DRIVER",
   truckId:remoteActiveTrip.truckId,sales:[],debtPayments:[],expenses:[]
  });
  serverSnapshot=JSON.stringify(remote);
  conflictBudget=1;
  await page.evaluate(()=>{
   window.__ANAS_FLEET_QUARANTINE_EVENTS__=[];
   window.addEventListener("anas:v42-sync-quarantine",event=>{
    window.__ANAS_FLEET_QUARANTINE_EVENTS__.push(...(event.detail||[]).map(item=>({reason:item.reason,opId:item.opId})));
   });
  });
  await page.evaluate(()=>window.anasFirebaseSyncPush());
  await page.locator("#fleetConflict").getByText("تعارض شاحنة HTTP 409").waitFor({state:"visible",timeout:15000});
  await page.locator("#fleetConflict").getByText("TRUCK_FLEET_SAME_TRUCK_CONFLICT").waitFor({state:"visible",timeout:5000});
  const quarantineEventProof=await page.evaluate(()=>window.__ANAS_FLEET_QUARANTINE_EVENTS__||[]);
  assert.ok(quarantineEventProof.some(item=>item.reason==="TRUCK_FLEET_SAME_TRUCK_CONFLICT"),
   "same-truck quarantine must emit anas:v42-sync-quarantine and reach the fleet conflict center");
  assert.equal(await page.locator("#fleetConflict [data-choice='cloud']").count(),1);
  assert.equal(await page.locator("#fleetConflict [data-choice='local']").count(),1);
  assert.deepEqual(errors,[],"fleet conflict review must not produce uncaught browser exceptions");
  await context.close();
 }catch(error){
  if(page){
   try{
    const diagnostics=await page.evaluate(({pendingKey})=>{
     const safe=(read,fallback=null)=>{try{return read();}catch(error){return fallback;}};
     const d=safe(()=>window.AppData||{},{});
     const storage=safe(()=>window.ANASResilientStorage,null);
     const pending=safe(()=>storage?.getItem?.(pendingKey)||[],[]);
     const trips=safe(()=>d.anasFleetState?.trips||[],[]);
     const trucks=safe(()=>d.anasFleetState?.trucks||[],[]);
     const fleetMessage=safe(()=>document.getElementById("anasFleetMessage")?.textContent??null,null);
     const stockValue=safe(()=>window.AppData.products[0].stock,null);
     const stockExact=safe(()=>window.AppData.products[0].stock=== "100.000",false);
     const stockNumeric=safe(()=>Number(window.AppData.products[0].stock)===100,false);
     const expectedMessage="تم تحويل الحمولة من المستودع إلى مخزن الشاحنة.";
     const messageExact=safe(()=>document.getElementById("anasFleetMessage")?.textContent?.trim()===expectedMessage,false);
     const loadCondition=safe(()=>(
      (window.AppData.products[0].stock=== "100.000"||Number(window.AppData.products[0].stock)===100) &&
      document.getElementById("anasFleetMessage")?.textContent?.trim()==="تم تحويل الحمولة من المستودع إلى مخزن الشاحنة."
     ),false);
     const notices=safe(()=>Array.from(document.querySelectorAll('[role="alert"],[role="status"],.toast,.toast-message,.notification,[aria-live]'))
      .map(node=>(node.textContent||"").trim()).filter(Boolean),[]);
     const stock=safe(()=>(d.products||[]).map(p=>({id:p.id,stock:p.stock,warehouseStock:p.warehouseStock||{}})),[]);
     const durable=safe(()=>window.__ANAS_DURABLE_SAVE_DIAGNOSTICS__||{state:"instrumentation-not-installed"},{state:"diagnostics-unavailable"});
     const storageStatus=safe(()=>storage?.status?.()||null,null);
     return{
      fleetMessage,expectedFleetMessage:expectedMessage,notices,stock,stockValue,
      loadCompletionCondition:{
       expression:'(AppData.products[0].stock=== "100.000"||Number(AppData.products[0].stock)===100) && document.getElementById("anasFleetMessage")?.textContent?.trim()==="تم تحويل الحمولة من المستودع إلى مخزن الشاحنة."',
       stockExact,stockNumeric,messageExact,result:loadCondition
      },
      trucks,trips:trips.map(t=>({id:t.id,truckId:t.truckId,status:t.status,loadedUnits:t.loadedUnits})),
      durableSave:{started:durable.calls||0,completed:durable.completed||0,rejected:durable.rejected||0,lastState:durable.lastState||durable.state||"unknown",lastError:durable.lastError||null,callTraces:durable.callTraces||[],saveDBTraces:durable.saveDBTraces||[]},
      syncQueueCount:Array.isArray(pending)?pending.length:(pending&&typeof pending==="object"?Object.keys(pending).length:0),
      pendingOps:(Array.isArray(pending)?pending:[]).map(item=>({opType:String(item?.type??item?.operationType??"unknown"),status:String(item?.status??"unknown"),retryCount:item?.retryCount??item?.retries??item?.attempts??null,lastError:item?.lastError??item?.error??null})),
      storageStatus
     };
    },{pendingKey:MUTATION_KEYS.pending});
    await Promise.allSettled(durableDiagTasks);
    const diagnosticPayload={
     error:error?.stack||String(error),...diagnostics,pageErrors:errors,consoleErrors,durableDiagnostics,dialogs:dialogMessages,
     local404s,externalScripts,mockRequests,firebaseAuthRequests,requestFailures,blockedRequests,syncResult:null
    };
    console.error("[truck-offline] GLOBAL FAILURE DIAGNOSTICS:",safeJson(diagnosticPayload));
   }catch(diagnosticError){
    console.error("[truck-offline] GLOBAL DIAGNOSTICS COLLECTION FAILED:",diagnosticError?.stack||diagnosticError);
   }
  }
  console.error("[truck-offline] captured page errors:",JSON.stringify(errors));
  console.error("[truck-offline] captured console errors:",JSON.stringify(consoleErrors));
  console.error("[truck-offline] captured dialogs:",JSON.stringify(dialogMessages));
  throw error;
 }finally{
  if(browser)await browser.close();
  if(server)await new Promise(resolve=>server.close(resolve));
  await fs.rm(temp,{recursive:true,force:true});
 }
});
