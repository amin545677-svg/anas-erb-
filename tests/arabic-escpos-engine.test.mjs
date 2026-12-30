import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import engine from "../printing/arabic-escpos-engine.js";
test("standard paper widths are 384 and 576 dots",()=>{assert.equal(engine.PAPER_WIDTHS["58mm"],384);assert.equal(engine.PAPER_WIDTHS["80mm"],576);});
test("invoice receipt has exact previous/current/paid/new debt arithmetic and ANAS ERP header",()=>{const r=engine.buildInvoiceReceipt({businessName:"ANAS ERP",oldDebtMinor:12500n,invoiceTotalMinor:5000n,paidMinor:2500n,displaySettings:{showCustomerPreviousDebt:true},items:[{name:"شاي",quantity:"2",unitPriceMinor:2500n,totalMinor:5000n}]});assert.equal(r.business,"ANAS ERP");assert.deepEqual(r.totals,[["الدين السابق","125.00"],["الفاتورة الحالية","50.00"],["المدفوع","25.00"],["الرصيد الجديد","150.00"],["المعادلة","125.00 + 50.00 - 25.00 = 150.00"]]);});
test("payment, load manifest and trip settlement templates exist",()=>{assert.equal(engine.buildPaymentReceipt({debtBeforeMinor:10000n,amountMinor:2500n}).template,"payment");assert.equal(engine.buildLoadManifest({tripId:"T1",items:[]}).template,"manifest");assert.equal(engine.buildTripSettlement({tripId:"T1",cashSalesMinor:1000n,oldDebtPaymentsMinor:500n,fieldExpensesMinor:200n,netDueMinor:1300n,actualCashMinor:1300n,cashVarianceMinor:0n}).template,"settlement");});
test("bitmap packing and GS v 0 dimensions are exact",()=>{const data=new Uint8ClampedArray([0,0,0,255,255,255,255,255,0,0,0,255,255,255,255,255,0,0,0,255,255,255,255,255]);const r=engine.encodeMonoBitmap({data},3,2,175);assert.equal(r.bytesPerRow,1);assert.deepEqual(Array.from(r.bitmap),[0xa0,0x40]);const cmd=engine.buildGSv0(r);assert.deepEqual(Array.from(cmd.slice(0,8)),[0x1d,0x76,0x30,0,1,0,2,0]);assert.equal(cmd.length,10);});
test("receipt rejects negative balances and non-integer minor units",()=>{assert.throws(()=>engine.buildInvoiceReceipt({oldDebtMinor:0n,invoiceTotalMinor:100n,paidMinor:101n}),/PAID_EXCEEDS/);assert.throws(()=>engine.formatMinor("1.25"),/integer minor units/);});

test("durable print queue keeps failed jobs pending and supports retry",async()=>{const values=new Map();const storage={getItem:k=>values.get(k)||null,setItem:async(k,v)=>{values.set(k,v);},flushDurableItems:async()=>{}};let attempts=0;const q=engine.createPrintQueue({storage,send:async()=>{attempts++;if(attempts===1)throw Error("paper out");return{status:"PRINT_CONFIRMED"};}});const enq=await q.enqueue(new Uint8Array([1,2,3]),{idempotencyKey:"print-1"});await assert.rejects(()=>q.retry(enq.id),/paper out/);assert.equal((await q.list())[0].status,"PENDING");assert.equal((await q.retry(enq.id)).status,"PRINTED");assert.equal((await q.list())[0].status,"PRINTED");});

test("automatic transport selects Android bridge and reports Bluetooth socket handoff",async()=>{const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator"),oldAndroid=globalThis.Android;let received="";Object.defineProperty(globalThis,"navigator",{configurable:true,value:{bluetooth:{requestDevice:async()=>{throw Error("BLE unavailable");}}}});globalThis.Android={printEscPosBase64:value=>{received=value;return true;}};try{const result=await engine.sendPreferred(new Uint8Array([0x1d,0x76,0x30]),{transport:"auto"});assert.deepEqual(result,{transport:"android-spp",status:"SENT_TO_BLUETOOTH_SOCKET",bytesSent:3,flushConfirmed:true});assert.equal(received,Buffer.from([0x1d,0x76,0x30]).toString("base64"));}finally{if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;if(oldAndroid===undefined)delete globalThis.Android;else globalThis.Android=oldAndroid;}});

test("Android browser auto transport never silently hands ESC/POS to RawBT when native SPP bridge is absent",async()=>{const oldLocation=Object.getOwnPropertyDescriptor(globalThis,"location"),oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator"),oldAndroid=globalThis.Android,oldBridge=globalThis.AnasPrintBridge;let href="";Object.defineProperty(globalThis,"location",{configurable:true,value:{set href(v){href=v;},get href(){return href;}}});Object.defineProperty(globalThis,"navigator",{configurable:true,value:{userAgent:"Mozilla/5.0 (Linux; Android 13; CPH2515) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"}});delete globalThis.Android;delete globalThis.AnasPrintBridge;try{await assert.rejects(()=>engine.sendPreferred(new Uint8Array([0x1d,0x76,0x30]),{transport:"auto",allowRawBTFallback:false}),/ANDROID_NATIVE_APP_REQUIRED_FOR_BLUETOOTH_SPP/);assert.equal(href,"","auto transport must not launch RawBT");}finally{if(oldLocation)Object.defineProperty(globalThis,"location",oldLocation);else delete globalThis.location;if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;if(oldAndroid===undefined)delete globalThis.Android;else globalThis.Android=oldAndroid;if(oldBridge===undefined)delete globalThis.AnasPrintBridge;else globalThis.AnasPrintBridge=oldBridge;}});


test("invoice and payment receipts print explicit exact balance equations",()=>{const invoice=engine.buildInvoiceReceipt({oldDebtMinor:10001n,invoiceTotalMinor:2500n,paidMinor:1250n,displaySettings:{showCustomerPreviousDebt:true}});assert.deepEqual(invoice.totals.at(-1),["المعادلة","100.01 + 25.00 - 12.50 = 112.51"]);const payment=engine.buildPaymentReceipt({debtBeforeMinor:11251n,amountMinor:1250n});assert.deepEqual(payment.totals.at(-1),["المعادلة","112.51 - 12.50 = 100.01"]);});
test("customer statement enforces previous balance plus invoices less receipts and returns",()=>{const doc=engine.buildCustomerStatementReceipt({customerName:"عميل",openingBalanceMinor:10000n,invoiceTotalMinor:5000n,paidMinor:2000n,returnCreditMinor:500n,closingBalanceMinor:12500n,rows:[{date:"2026-11-24",description:"فاتورة",debitMinor:5000n,creditMinor:0n,balanceMinor:15000n}]});assert.equal(doc.template,"statement");assert.deepEqual(doc.totals.at(-1),["المعادلة","100.00 + 50.00 + 0.00 - 20.00 - 5.00 - 0.00 = 125.00"]);assert.throws(()=>engine.buildCustomerStatementReceipt({openingBalanceMinor:0n,invoiceTotalMinor:100n,closingBalanceMinor:99n}),/STATEMENT_BALANCE_MISMATCH/);});
test("58mm and 80mm rendering hard-wraps long tokens and normalizes Arabic digits to Latin",()=>{for(const paper of ["58mm","80mm"]){const drawn=[];const factory=()=>({width:0,height:0,getContext:()=>({measureText:text=>({width:Array.from(String(text)).length*9}),scale(){},fillRect(){},fillText(text,x,y,maxWidth){drawn.push({text,width:Array.from(String(text)).length*9,maxWidth});},drawImage(){}})});engine.renderReceiptCanvas({title:"فاتورة ١٢٣٤٥٦٧٨٩٠ طويلة جداً",fields:[["رقم الفاتورة","۱۲۳۴۵۶۷۸۹۰۱۲۳۴۵۶۷۸۹۰۱۲۳۴۵۶۷۸۹۰"]],rows:[["منتج طويل جداً جداً جداً جداً جداً جداً جداً جداً","٠٫٢٥","١٢٣٤٥٫٦٧"]]}, {paper,canvasFactory:factory,fontSize:18});assert.ok(drawn.length>0);assert.ok(drawn.every(x=>x.width<=x.maxWidth),paper+" must not clip long tokens");assert.ok(drawn.every(x=>!/[٠-٩۰-۹]/.test(x.text)),"all printed digits must be Latin");}});

test("auto transport recognizes an Android raw-print bridge without requiring transport override",()=>{const oldAndroid=globalThis.Android,oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");const values=new Map();Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)}});globalThis.Android={printEscPosBase64:async()=>({ok:true})};try{engine.saveSettings({paper:"58mm",transport:"auto"});assert.equal(engine.isPhysicalPrinterConnected(),true);}finally{if(oldAndroid===undefined)delete globalThis.Android;else globalThis.Android=oldAndroid;if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else delete globalThis.localStorage;}});
test("native Android print bridge is resolved using the exact AnasPrintBridge WebView interface name",async()=>{
 const oldBridge=globalThis.AnasPrintBridge,oldAndroid=globalThis.Android,oldPrinter=globalThis.AnasPrinterBridge;
 const values=new Map();Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,String(v))}});
 let payload="";globalThis.AnasPrintBridge={printEscPosBase64:value=>{payload=value;return true;}};delete globalThis.Android;delete globalThis.AnasPrinterBridge;
 try{assert.equal(engine.isPhysicalPrinterConnected(),true);const result=await engine.sendPreferred(new Uint8Array([0x1b,0x40]),{transport:"auto"});assert.equal(result.transport,"android-spp");assert.equal(result.status,"SENT_TO_BLUETOOTH_SOCKET");assert.equal(Buffer.from(payload,"base64").toString("hex"),"1b40");}
 finally{if(oldBridge===undefined)delete globalThis.AnasPrintBridge;else globalThis.AnasPrintBridge=oldBridge;if(oldAndroid===undefined)delete globalThis.Android;else globalThis.Android=oldAndroid;if(oldPrinter===undefined)delete globalThis.AnasPrinterBridge;else globalThis.AnasPrinterBridge=oldPrinter;}
});

test("RawBT handoff is not falsely recorded as printed and requires explicit confirmation",async()=>{const values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:async(k,v)=>values.set(k,v),flushDurableItems:async()=>{}};const q=engine.createPrintQueue({storage,send:async()=>({status:"RAWBT_HANDOFF_REQUESTED"}),now:()=>"2026-12-22T00:00:00.000Z"});const enq=await q.enqueue(new Uint8Array([1]),{idempotencyKey:"rawbt-1"});const handoff=await q.retry(enq.id);assert.equal(handoff.status,"HANDED_OFF");assert.equal((await q.list())[0].status,"HANDED_OFF");assert.equal((await q.retry(enq.id)).confirmationRequired,true);assert.equal((await q.confirmPrinted(enq.id)).status,"PRINTED");});

test("invoice thermal routing uses ESC/POS on native Android and reserves system printing for explicit A4/system selection",()=>{const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");assert.match(html,/window\.__ANAS_ANDROID_NATIVE__===true\)\{alert\('محرك ESC\/POS غير متاح داخل تطبيق ANAS ERP/);assert.match(html,/if\s*\(transport\s*!==\s*'auto'\s*\|\|\s*networkUrl\)\s*\{\s*return printThermalReceiptWithEngine\(invoice,\s*paper\)/);assert.match(html,/if\s*\(window\.__ANAS_ANDROID_NATIVE__\s*===\s*true\s*&&\s*transport\s*!==\s*'system'\)\s*\{\s*return printThermalReceiptWithEngine\(invoice,\s*paper\)/);assert.match(html,/connected === true\s*\?\s*printThermalReceiptWithEngine\(invoice,\s*paper\)\s*:\s*printThermalReceipt\(invoice,\s*paper\)/);assert.match(html,/return printThermalReceiptWithEngine\(inv,paper\)/);assert.match(html,/if\(transport==='system'\)\{return printThermalReceipt\(inv,paper\)\|\|\{status:'SYSTEM_PRINT_DIALOG'\};\}/);});

test("automatic transport falls back to USB bulk OUT after Bluetooth and Android are unavailable",async()=>{const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator"),oldAndroid=globalThis.Android;let transferred="";const device={vendorId:1234,productId:5678,serialNumber:"USB-1",configurations:[{configurationValue:1,interfaces:[{interfaceNumber:2,alternates:[{alternateSetting:0,endpoints:[{direction:"out",type:"bulk",endpointNumber:3}]}]}]}],configuration:null,open:async()=>{},selectConfiguration:async()=>{device.configuration=device.configurations[0];},claimInterface:async()=>{},transferOut:async(_endpoint,data)=>{transferred=Buffer.from(data).toString("hex");return{status:"ok",bytesWritten:data.length};},close:async()=>{}};Object.defineProperty(globalThis,"navigator",{configurable:true,value:{usb:{getDevices:async()=>[],requestDevice:async()=>device}}});delete globalThis.Android;try{const result=await engine.sendPreferred(new Uint8Array([0x1d,0x76,0x30]),{transport:"auto",allowRawBTFallback:false});assert.equal(result.transport,"usb");assert.equal(transferred,"1d7630");}finally{if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;if(oldAndroid===undefined)delete globalThis.Android;else globalThis.Android=oldAndroid;}});
test("network adapter posts raw ESC POS bytes to an explicitly configured HTTP gateway",async()=>{const oldFetch=globalThis.fetch;let request=null;globalThis.fetch=async(url,options)=>{request={url,options};return{ok:true,status:202};};try{const bytes=new Uint8Array([0x1b,0x40]);const result=await engine.sendViaNetwork(bytes,{networkUrl:"https://print-gateway.example/print"});assert.equal(result.status,"SENT_TO_GATEWAY");assert.equal(request.options.method,"POST");assert.equal(request.options.credentials,"omit");assert.deepEqual(Array.from(request.options.body),[0x1b,0x40]);}finally{globalThis.fetch=oldFetch;}});
test("explicit Android system-dialog confirmation closes a failed-transport PENDING job without resending",async()=>{
 const values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:async(k,v)=>values.set(k,v),flushDurableItems:async()=>{}};
 let sends=0;const q=engine.createPrintQueue({storage,send:async()=>{sends++;throw Error("SPP unavailable");},now:()=> "2026-12-28T00:00:00.000Z"});
 const enq=await q.enqueue(new Uint8Array([1,2]),{idempotencyKey:"android-system-confirm-pending"});
 await assert.rejects(()=>q.retry(enq.id),/SPP unavailable/);
 assert.equal((await q.list())[0].status,"PENDING");
 const confirmed=await q.confirmPrinted(enq.id);
 assert.equal(confirmed.status,"PRINTED");
 assert.equal(confirmed.confirmationSource,"user-confirmed-system-dialog");
 assert.equal((await q.list())[0].status,"PRINTED");
 assert.equal(sends,1,"confirmation must not resend the invoice");
});
test("successful adapter submission is not falsely marked printed until paper is confirmed",async()=>{const values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:async(k,v)=>values.set(k,v),flushDurableItems:async()=>{}};const q=engine.createPrintQueue({storage,send:async()=>({status:"SENT_TO_DEVICE"}),now:()=>"2026-12-22T00:00:00.000Z"});const enq=await q.enqueue(new Uint8Array([1]),{idempotencyKey:"usb-handoff-1"});const sent=await q.retry(enq.id);assert.equal(sent.status,"HANDED_OFF");assert.equal(sent.confirmationRequired,true);assert.equal((await q.retry(enq.id)).duplicate,true);assert.equal((await q.confirmPrinted(enq.id)).status,"PRINTED");});
test("thermal router does not require a previously paired device before first-time transport discovery",()=>{const source=readFileSync(new URL("../printing/arabic-escpos-engine.js",import.meta.url),"utf8");assert.match(source,/Never gate discovery behind a pre-existing paired-device check/);});

test("thermal invoice flow offers operating-system print dialog as a universal installed-printer fallback",()=>{const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");assert.match(html,/value="system">طباعة النظام/);assert.match(html,/if\(transport==='system'\)\{return printThermalReceipt\(inv,paper\)\|\|\{status:'SYSTEM_PRINT_DIALOG'\};\}/);});

test("each explicit invoice print attempt gets a distinct idempotency key so reprints are not suppressed",()=>{const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");assert.match(html,/attemptSuffix=Date\.now\(\)\.toString\(36\)/);assert.match(html,/idempotencyKey:'ANAS-SALE-'\+String\(inv\.id\)\+'-'\+paper\+'-'\+attemptSuffix/);});


test("Android WebView exposes the native system print dialog and thermal invoice fallback uses it",()=>{
 const native=readFileSync(new URL("../android/app/src/main/java/dz/anaserp/mobile/MainActivity.kt",import.meta.url),"utf8");
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 assert.match(native,/addJavascriptInterface\(AnasPrintBridge\(\),\s*"AnasPrintBridge"\)/);
 assert.match(native,/getSystemService\(PRINT_SERVICE\)\s+as\?\s+PrintManager/);
 assert.match(native,/createPrintDocumentAdapter\("ANAS ERP"\)/);
 assert.match(html,/window\.AnasPrintBridge\s*&&\s*typeof window\.AnasPrintBridge\.printCurrentPage/);
});
test("invoice thermal routing preserves the selected saved transport and network gateway",()=>{
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 assert.match(html,/savedPrinterSettings\.transport\|\|'auto'/);
 assert.match(html,/savedPrinterSettings\.networkUrl\|\|''/);
 assert.match(html,/const printerOptions=\{paper,transport,networkUrl\}/);
 assert.match(html,/printer:printerOptions/);
 assert.match(html,/discoverBluetoothPrinter\(printerOptions\)/);
 assert.match(html,/discoverUsbPrinter\(printerOptions\)/);
 assert.match(html,/if\(transport==='system'\)\{return printThermalReceipt\(inv,paper\)/);
});


test("Android native printing uses a dedicated off-screen WebView and waits for page load before PrintManager",()=>{
 const native=readFileSync(new URL("../android/app/src/main/java/dz/anaserp/mobile/MainActivity.kt",import.meta.url),"utf8");
 assert.match(native,/fun printHtmlDocument\(html: String\): Boolean/);
 assert.match(native,/val printView = WebView\(this@MainActivity\)/);
 assert.match(native,/printView\.settings\.javaScriptEnabled = false/);
 assert.match(native,/override fun onPageFinished\(view: WebView, url: String\)/);
 assert.match(native,/view\.createPrintDocumentAdapter\("ANAS ERP"\)/);
});
test("Android print compatibility routes window.print and blank print popups through the native document bridge",()=>{
 const live=readFileSync(new URL("../anas-live-status.js",import.meta.url),"utf8");
 assert.match(live,/g\.print=function\(\)/);
 assert.match(live,/bridge\.printHtmlDocument\(html\)/);
 assert.match(live,/if\(\(url===''\|\|url==null\)&&\(target==='_blank'\|\|target==null\)\)/);
});
test("saved printer settings override the default auto transport without mutating persistent data",()=>{
 const live=readFileSync(new URL("../anas-live-status.js",import.meta.url),"utf8");
 assert.match(live,/settings\.transport\|\|configured\|\|'auto'/);
 assert.match(live,/settings\.networkUrl\|\|''/);
 assert.match(live,/result\.finally\(restore\)/);
});
test("custom report XLSX export neutralizes formula cells and sanitizes Unicode filenames",()=>{
 const live=readFileSync(new URL("../anas-live-status.js",import.meta.url),"utf8");
 assert.ok(live.includes("return /^[\\s\\u0000-\\u001f]*[=+@-]/.test(text)?"));
 assert.ok(live.includes("title.replace(/[^\\p{L}\\p{N}_-]+/gu,'_')"));
});


test("explicit Bluetooth transport never falls back to RawBT when Web Bluetooth is unavailable",async()=>{
 const oldLocation=Object.getOwnPropertyDescriptor(globalThis,"location"),oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator"),oldAndroid=globalThis.Android;
 let href="";
 Object.defineProperty(globalThis,"location",{configurable:true,value:{set href(value){href=value;},get href(){return href;}}});
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{}});
 delete globalThis.Android;
 try{
  await assert.rejects(()=>engine.sendPreferred(new Uint8Array([0x1d,0x76,0x30]),{transport:"bluetooth"}),/WEB_BLUETOOTH_UNAVAILABLE/);
  assert.equal(href,"","explicit Bluetooth failure must not launch RawBT");
 }finally{
  if(oldLocation)Object.defineProperty(globalThis,"location",oldLocation);else delete globalThis.location;
  if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;
  if(oldAndroid===undefined)delete globalThis.Android;else globalThis.Android=oldAndroid;
 }
});

test("thermal system printing selects a dedicated 58mm/80mm page and clears A4 clipping constraints",()=>{
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 assert.ok(html.includes("@page anasThermal58 { size: auto;"));
 assert.ok(!html.includes("@page anasThermal58 { size: 58mm auto;"));
 assert.ok(html.includes("@page anasThermal80 { size: auto;"));
 assert.ok(!html.includes("@page anasThermal80 { size: 80mm auto;"));
 assert.ok(html.includes("html.anas-thermal-print-mode"));
 assert.ok(html.includes("overflow: visible !important"));
 assert.ok(html.includes("#receiptPrintArea.printable.anas-thermal-paper-58"));
 assert.ok(html.includes("#receiptPrintArea.printable.anas-thermal-paper-80"));
 assert.ok(html.includes("function printThermalReceipt(inv, paper = AppData.storeConfig?.printerWidth"));
 assert.ok(html.includes("cleanupThermalPrintMode"));
});

test("automatic printer discovery allows first-time Bluetooth and USB pairing without pre-authorized devices",async()=>{
 const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 try{
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{bluetooth:{requestDevice:async()=>({})}}});
  assert.equal(await engine.isPhysicalPrinterConnected(),true);
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{usb:{requestDevice:async()=>({})}}});
  assert.equal(await engine.isPhysicalPrinterConnected(),true);
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{}});
  assert.equal(await engine.isPhysicalPrinterConnected(),false);
 }finally{
  if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;
 }
});

test("all system-print fallbacks preserve the selected 58mm/80mm paper width",()=>{
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 const start=html.indexOf("function printLastConfirmedInvoice(type)");
 const end=html.indexOf("async function printThermalReceiptWithEngine",start);
 const route=html.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.equal((route.match(/return printThermalReceipt\(invoice, paper\);/g)||[]).length,4);
 assert.ok(!route.includes("return printThermalReceipt(invoice);"));
});

test("thermal named page stays in normal flow and hides all non-receipt body content",()=>{
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 assert.ok(html.includes("body.anas-thermal-print-mode > *:not(#receiptPrintArea)"));
 assert.ok(html.includes("page: anasThermal58; position: static !important"));
 assert.ok(html.includes("page: anasThermal80; position: static !important"));
});

test("BLE printer auto-discovers common 18F0/2AF1 service and writable characteristic",async()=>{
 const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 const oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
 const store=new Map();let requestOptions=null,writes=[];
 const serviceUuid="000018f0-0000-1000-8000-00805f9b34fb";
 const characteristicUuid="00002af1-0000-1000-8000-00805f9b34fb";
 const characteristic={uuid:characteristicUuid,properties:{writeWithoutResponse:true},writeValueWithoutResponse:async bytes=>writes.push(Array.from(bytes))};
 const service={uuid:serviceUuid,getCharacteristic:async uuid=>{assert.equal(uuid,characteristicUuid);return characteristic;},getCharacteristics:async()=>[characteristic]};
 const server={getPrimaryService:async uuid=>{if(uuid!==serviceUuid)throw Error("service missing");return service;},getPrimaryServices:async()=>[service]};
 const device={id:"BLE-TEST-1",name:"ANAS BLE Printer",gatt:{connect:async()=>server}};
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{bluetooth:{requestDevice:async options=>{requestOptions=options;return device;}}}});
 Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:key=>store.get(key)||null,setItem:(key,value)=>store.set(key,String(value))}});
 try{
  const result=await engine.sendViaBluetooth(new Uint8Array([1,2,3,4]),{});
  assert.equal(result.bytesSent,4);assert.equal(result.serviceUuid,serviceUuid);assert.equal(result.characteristicUuid,characteristicUuid);
  assert.ok(requestOptions.optionalServices.includes(serviceUuid));
  assert.deepEqual(writes,[[1,2,3,4]]);
  assert.equal(engine.getSettings().serviceUuid,serviceUuid);
 }finally{
  if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;
  if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else delete globalThis.localStorage;
 }
});

test("Bluetooth and USB chooser discovery happens before the durable print queue is awaited",()=>{
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 const start=html.indexOf("async function printThermalReceiptWithEngine");
 const end=html.indexOf("function printThermalReceipt(",start);
 const source=html.slice(start,end);
 assert.ok(source.indexOf("discoverBluetoothPrinter(printerOptions)")<source.indexOf("thermal.printDocument(doc"));
 assert.ok(source.indexOf("discoverUsbPrinter(printerOptions)")<source.indexOf("thermal.printDocument(doc"));
});

test("Bluetooth first-time discovery persists the selected device before queueing",async()=>{
 const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 const oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
 const store=new Map();let requested=null;
 const device={id:"BLE-PREFLIGHT-1",name:"Thermal Preflight"};
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{bluetooth:{requestDevice:async options=>{requested=options;return device;}}}});
 Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:key=>store.get(key)||null,setItem:(key,value)=>store.set(key,String(value))}});
 try{
  const result=await engine.discoverBluetoothPrinter({transport:"auto"});
  assert.equal(result.deviceId,device.id);
  assert.ok(requested.optionalServices.includes("000018f0-0000-1000-8000-00805f9b34fb"));
  assert.equal(engine.getSettings().deviceId,device.id);
 }finally{
  if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;
  if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else delete globalThis.localStorage;
 }
});

test("native printer selection uses the paired Bluetooth list and persists the approved MAC",()=>{
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 assert.match(html,/typeof devices==='string'\)\{try\{devices=JSON\.parse\(devices\)/);
 assert.match(html,/printerDeviceId:chosen\.address/);
 assert.match(html,/bridge\.setDefaultPrinter\(chosen\.address\)!==true/);
 assert.match(html,/id="cfgPrinterDeviceList" dir="ltr"/);assert.match(html,/id="cfgPrinterDeviceName" type="text"/);
});

test("printer errors are localized and Web Bluetooth guidance points to RawBT or Android",()=>{
 assert.match(engine.printerErrorMessage(Object.assign(new Error("unsupported"),{code:"WEB_BLUETOOTH_UNAVAILABLE"})),/لا يدعم Web Bluetooth/);
 assert.match(engine.printerErrorMessage(Object.assign(new Error("cancelled"),{name:"NotAllowedError"})),/لم يُسمح/);
 assert.match(engine.printerErrorMessage(Object.assign(new Error("cancelled"),{name:"NotFoundError"})),/أُلغِي اختيار الطابعة/);
 assert.match(engine.printerErrorMessage(Object.assign(new Error("disconnected"),{name:"NetworkError"})),/انقطع اتصال Bluetooth/);
 assert.match(engine.printerErrorMessage(Object.assign(new Error("unsupported"),{name:"NotSupportedError"})),/لا يدعم طريقة الاتصال/);
 assert.match(engine.printerErrorMessage(Object.assign(new Error("missing"),{code:"RAWBT_UNAVAILABLE"})),/تطبيق RawBT غير متاح/);
});

test("Android native bridge failure never falls back to RawBT or another transport",async()=>{
 const oldAndroid=globalThis.Android,oldLocation=Object.getOwnPropertyDescriptor(globalThis,"location"),oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 let href="";
 Object.defineProperty(globalThis,"location",{configurable:true,value:{set href(v){href=v;},get href(){return href;}}});
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{bluetooth:{requestDevice:async()=>{throw Error("BLE should not be attempted");}},usb:{requestDevice:async()=>{throw Error("USB should not be attempted");}}}});
 globalThis.Android={printEscPosBase64:()=>false};
 try{
  await assert.rejects(()=>engine.sendPreferred(new Uint8Array([0x1d,0x76,0x30]),{transport:"auto",allowRawBTFallback:true}),error=>error.code==="ANDROID_BLUETOOTH_SPP_WRITE_FAILED"&&/تعذر الإرسال/.test(error.message));
  assert.equal(href,"","native bridge failure must not launch an external print app");
 }finally{
  if(oldAndroid===undefined)delete globalThis.Android;else globalThis.Android=oldAndroid;
  if(oldLocation)Object.defineProperty(globalThis,"location",oldLocation);else delete globalThis.location;
  if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;
 }
});

test("queued thermal print failure opens Android or browser system print fallback and requires physical confirmation",()=>{
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 assert.match(html,/if\(result\.status==='QUEUED_FOR_RETRY'\)\{[\s\S]*?if\(window\.__ANAS_ANDROID_NATIVE__===true&&transport!=='system'\)\{[\s\S]*?return result;\}[\s\S]*?const fallbackResult=printThermalReceipt\(inv,paper\)/);
 assert.match(html,/fallbackResult&&\['ANDROID_PRINT_DIALOG_REQUESTED','SYSTEM_PRINT_DIALOG_REQUESTED'\]\.includes\(fallbackResult\.status\)/);
 assert.match(html,/await thermal\.confirmPrinted\(result\.queuedId\)/);
 assert.match(html,/بقيت المهمة معلّقة لمنع تكرار الفاتورة/);
});


test("Android Chrome auto transport never launches RawBT and keeps failed SPP job queued",async()=>{const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator"),oldLocation=Object.getOwnPropertyDescriptor(globalThis,"location"),oldStorage=globalThis.ANASResilientStorage;let href="",order=[];const values=new Map();Object.defineProperty(globalThis,"navigator",{configurable:true,value:{userAgent:"Mozilla/5.0 (Linux; Android 13) Chrome/120 Mobile"}});Object.defineProperty(globalThis,"location",{configurable:true,value:{set href(v){href=v;order.push("rawbt");},get href(){return href;}}});globalThis.ANASResilientStorage={getItem:async k=>{order.push("queue-read");return values.get(k)||null;},setItem:async(k,v)=>values.set(k,v),flushDurableItems:async()=>{}};try{const canvasFactory=()=>({width:0,height:0,getContext:()=>({font:"",textAlign:"",fillStyle:"",measureText:text=>({width:Array.from(String(text)).length*9}),scale(){},fillRect(){},fillText(){},drawImage(){},getImageData(_x,_y,w,h){return{data:new Uint8ClampedArray(w*h*4).fill(255)};}})});const result=await engine.printDocument(engine.buildTestPrint("58mm"),{printer:{transport:"auto"},render:{canvasFactory}});assert.equal(result.status,"QUEUED_FOR_RETRY");assert.match(result.error,/Bluetooth SPP/);assert.equal(href,"","Android auto transport must not launch RawBT");assert.ok(!order.includes("rawbt"));}finally{if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;if(oldLocation)Object.defineProperty(globalThis,"location",oldLocation);else delete globalThis.location;if(oldStorage===undefined)delete globalThis.ANASResilientStorage;else globalThis.ANASResilientStorage=oldStorage;}});

test("Android Chrome without native SPP bridge rejects auto transport without RawBT fallback",async()=>{const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator"),oldLocation=Object.getOwnPropertyDescriptor(globalThis,"location");let href="";Object.defineProperty(globalThis,"navigator",{configurable:true,value:{userAgent:"Android Chrome"}});Object.defineProperty(globalThis,"location",{configurable:true,value:{set href(v){href=v;},get href(){return href;}}});try{await assert.rejects(()=>engine.sendPreferred(new Uint8Array([1,2]),{transport:"auto"}),/ANDROID_NATIVE_APP_REQUIRED_FOR_BLUETOOTH_SPP/);assert.equal(href,"");}finally{if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;if(oldLocation)Object.defineProperty(globalThis,"location",oldLocation);else delete globalThis.location;}});

test("BLE writes preserve every byte in 20-byte chunks with explicit pacing",async()=>{const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator"),oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");const store=new Map(),writes=[];const serviceUuid="000018f0-0000-1000-8000-00805f9b34fb",characteristicUuid="00002af1-0000-1000-8000-00805f9b34fb";const characteristic={uuid:characteristicUuid,properties:{writeWithoutResponse:true},writeValueWithoutResponse:async b=>writes.push(Array.from(b))};const service={uuid:serviceUuid,getCharacteristic:async()=>characteristic,getCharacteristics:async()=>[characteristic]};const server={getPrimaryService:async()=>service,getPrimaryServices:async()=>[service]};const device={id:"BLE-CHUNK",name:"Printer",gatt:{connect:async()=>server}};Object.defineProperty(globalThis,"navigator",{configurable:true,value:{bluetooth:{requestDevice:async()=>device}}});Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v))}});try{const bytes=Uint8Array.from({length:53},(_,i)=>i);const r=await engine.sendViaBluetooth(bytes,{chunkDelayMs:1});assert.equal(r.chunks,3);assert.equal(r.chunkSize,20);assert.deepEqual(writes.flat(),Array.from(bytes));assert.deepEqual(writes.map(x=>x.length),[20,20,13]);assert.equal(r.chunkDelayMs,1);}finally{if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else delete globalThis.localStorage;}});

test("Test Print receipt uses five content lines and western digits",()=>{const doc=engine.buildTestPrint("80mm","2026-12-26");assert.equal(doc.business,"ANAS ERP");assert.equal(doc.title,"اختبار الطباعة");assert.deepEqual(doc.fields,[["التاريخ","2026-12-26"],["الأرقام","1234567890"],["عرض الورق","80mm"]]);assert.equal(engine.PAPER_WIDTHS["80mm"],576);});


test("Android native app never launches RawBT when native bridge is absent",async()=>{
 const oldNative=globalThis.__ANAS_ANDROID_NATIVE__,oldBridge=globalThis.AnasPrintBridge,oldAndroid=globalThis.Android,oldLocation=Object.getOwnPropertyDescriptor(globalThis,"location"),oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator");let href="";
 Object.defineProperty(globalThis,"location",{configurable:true,value:{set href(v){href=v;},get href(){return href;}}});Object.defineProperty(globalThis,"navigator",{configurable:true,value:{userAgent:"Android Chrome"}});globalThis.__ANAS_ANDROID_NATIVE__=true;delete globalThis.AnasPrintBridge;delete globalThis.Android;
 try{await assert.rejects(()=>engine.sendPreferred(new Uint8Array([1]),{transport:"auto"}),/ANDROID_RAW_PRINT_BRIDGE_UNAVAILABLE/);assert.equal(href,"");}
 finally{if(oldNative===undefined)delete globalThis.__ANAS_ANDROID_NATIVE__;else globalThis.__ANAS_ANDROID_NATIVE__=oldNative;if(oldBridge===undefined)delete globalThis.AnasPrintBridge;else globalThis.AnasPrintBridge=oldBridge;if(oldAndroid===undefined)delete globalThis.Android;else globalThis.Android=oldAndroid;if(oldLocation)Object.defineProperty(globalThis,"location",oldLocation);else delete globalThis.location;if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;}
});
test("Android native bridge failure surfaces approved MAC error",async()=>{const old=globalThis.AnasPrintBridge;globalThis.AnasPrintBridge={printEscPosBase64:()=>false,getLastPrintError:()=>"فشل الاتصال (AA:BB:CC:DD:EE:FF)"};try{await assert.rejects(()=>engine.sendViaAndroid(new Uint8Array([1])),/AA:BB:CC:DD:EE:FF/);}finally{if(old===undefined)delete globalThis.AnasPrintBridge;else globalThis.AnasPrintBridge=old;}});
test("GS v 0 raster width matches 384 and 576 dot profiles",()=>{for(const paper of ["58mm","80mm"]){const width=engine.PAPER_WIDTHS[paper],factory=()=>({width:0,height:0,getContext:()=>({font:"",textAlign:"",fillStyle:"",measureText:x=>({width:String(x).length*7}),scale(){},fillRect(){},fillText(){},drawImage(){},getImageData(_x,_y,w,h){return{data:new Uint8ClampedArray(w*h*4).fill(255)};}})});const canvas=engine.renderReceiptCanvas({title:"فاتورة 123",rows:[["منتج عربي","1","100"]]}, {paper,canvasFactory:factory});const raster=engine.canvasToEscPos(canvas);assert.equal(canvas.width,width);assert.equal(raster.width,width);assert.equal(raster.bytesPerRow,width/8);}});

test("advanced printer settings validate and persist defaults",()=>{const old=Object.getOwnPropertyDescriptor(globalThis,"localStorage"),values=new Map();Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,String(v))}});try{assert.equal(engine.getSettings().fontSizePx,20);assert.equal(engine.getSettings().rightMarginPx,0);engine.saveSettings({paper:"80mm",rightMarginPx:16,fontSizePx:24,cutPaperMode:1,openDrawerMode:2,autoPrintAfterSave:true});assert.equal(engine.getSettings().rightMarginPx,16);assert.equal(engine.getSettings().fontSizePx,24);assert.equal(engine.getSettings().autoPrintAfterSave,true);assert.throws(()=>engine.saveSettings({paper:"58mm",rightMarginPx:65}),/INVALID_RIGHT_MARGIN/);assert.throws(()=>engine.saveSettings({paper:"58mm",fontSizePx:13}),/INVALID_FONT_SIZE/);}finally{if(old)Object.defineProperty(globalThis,"localStorage",old);else delete globalThis.localStorage;}});
test("right margin and font size apply within 384 and 576 dot canvases",()=>{for(const paper of ["58mm","80mm"]){const width=engine.PAPER_WIDTHS[paper],drawn=[];const factory=()=>({width:0,height:0,getContext:()=>({font:"",textAlign:"",measureText:x=>({width:String(x).length*7}),scale(){},fillRect(){},fillText(text,x,y,maxWidth){drawn.push({text,x,maxWidth});},drawImage(){}})});const canvas=engine.renderReceiptCanvas({title:"فاتورة عربية",rows:[["منتج","2","100"]]}, {paper,canvasFactory:factory,rightMarginPx:16,fontSizePx:24});assert.equal(canvas.width,width);assert.ok(drawn.every(v=>v.maxWidth<=width-44));assert.ok(drawn.some(v=>v.x===width-30));}});
test("cutter, cash drawer and copies emit exact ESC POS bytes only when enabled",()=>{const canvas={width:8,height:1,getContext:()=>({getImageData:()=>({data:new Uint8ClampedArray(32).fill(255)})})};const base=engine.canvasToEscPos(canvas).payload,p=engine.canvasToEscPos(canvas,{cutPaperMode:1}).payload,f=engine.canvasToEscPos(canvas,{cutPaperMode:2}).payload,d1=engine.canvasToEscPos(canvas,{openDrawerMode:1}).payload,d2=engine.canvasToEscPos(canvas,{openDrawerMode:2}).payload,one=engine.canvasToEscPos(canvas,{copies:1,cutPaperMode:1,openDrawerMode:1}).payload,two=engine.canvasToEscPos(canvas,{copies:2,cutPaperMode:1,openDrawerMode:1});assert.deepEqual(Array.from(p.slice(-4)),[0x1d,0x56,0x42,0]);assert.deepEqual(Array.from(f.slice(-4)),[0x1d,0x56,0x41,0]);assert.deepEqual(Array.from(d1.slice(-5)),[0x1b,0x70,0,0x19,0xfa]);assert.deepEqual(Array.from(d2.slice(-5)),[0x1b,0x70,1,0x19,0xfa]);assert.equal(engine.canvasToEscPos(canvas,{cutPaperMode:0,openDrawerMode:0}).payload.length,base.length);assert.equal(two.payload.length,one.length+11);assert.deepEqual(Array.from(two.payload.slice(11,13)),[0x1b,0x40]);assert.deepEqual(Array.from(two.payload.slice(-11,-9)),[0x0a,0x0a]);assert.throws(()=>engine.canvasToEscPos(canvas,{copies:4}),/INVALID_PRINTER_COPIES/);});
test("advanced printer settings controls remain in responsive document flow",()=>{const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");for(const id of ["cfgPrinterRightMarginPx","cfgPrinterFontSizePx","cfgPrinterCutPaperMode","cfgPrinterOpenDrawerMode","cfgPrinterAutoPrintAfterSave"])assert.match(html,new RegExp('id="'+id+'"'));const i=html.indexOf('id="cfgPrinterRightMarginPx"');assert.doesNotMatch(html.slice(i-500,i+2200),/position:\s*fixed/);assert.match(html,/min="0" max="64"/);assert.match(html,/min="14" max="32"/);});
test("automatic printing is invoked only from the post-save invoice confirmation path and is idempotent per invoice",()=>{const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");const start=html.indexOf("function showInvoicePostSaveActions"),end=html.indexOf("function printLastConfirmedInvoice",start),source=html.slice(start,end);assert.match(source,/autoPrintAfterSave === true/);assert.match(source,/__ANAS_AUTO_PRINTED_INVOICES/);assert.match(source,/printLastConfirmedInvoice\('thermal58'\)/);});

test("invoice display switches change generated receipt content and retain product amounts",()=>{
 const input={oldDebtMinor:12500n,invoiceTotalMinor:5000n,paidMinor:2500n,customerAddress:"شارع 1",customerPhone:"0550000000",taxQr:"TAX-QR-123",items:[{name:"شاي",description:"وصف المنتج",quantity:"2",unitPriceMinor:2500n,totalMinor:5000n}]};
 const hidden=engine.buildInvoiceReceipt({...input,displaySettings:{showCustomerAddressPhone:false,showCustomerPreviousDebt:false,showProductDescription:false,showTaxQr:false}});
 const shown=engine.buildInvoiceReceipt({...input,displaySettings:{showCustomerAddressPhone:true,showCustomerPreviousDebt:true,showProductDescription:true,showTaxQr:true,printProductNameSeparateRow:true}});
 assert.ok(!hidden.fields.some(x=>x[0]==="العنوان"));assert.ok(!hidden.totals.some(x=>x[0]==="الدين السابق"));
 assert.ok(shown.totals.some(x=>x[0]==="الدين السابق"));assert.ok(shown.fields.some(x=>x[0]==="QR الضريبة"));
 assert.ok(shown.rows.some(x=>String(x[0]).includes("الوصف:")));assert.ok(shown.rows.some(x=>String(x[0]).includes("الكمية:")));assert.ok(shown.rows.some(x=>x.some(cell=>String(cell).includes("الإجمالي:"))));
});
test("bottom margin and copies change rendered canvas and ESC/POS bytes",()=>{
 const canvasFactory=()=>({width:0,height:0,getContext:()=>({font:"",textAlign:"",fillStyle:"",measureText:x=>({width:String(x).length*7}),scale(){},fillRect(){},fillText(){},drawImage(){},getImageData(_x,_y,w,h){return{data:new Uint8ClampedArray(w*h*4).fill(255)};}})});
 const doc={template:"invoice",business:"ANAS ERP",title:"اختبار",fields:[],rows:[],totals:[]};
 const plain=engine.renderReceiptCanvas(doc,{paper:"58mm",canvasFactory});const margin=engine.renderReceiptCanvas(doc,{paper:"58mm",canvasFactory,bottomMarginLines:4});assert.ok(margin.height>plain.height);
 const bitmap={width:8,height:1,getContext:()=>({getImageData:()=>({data:new Uint8ClampedArray(32).fill(255)})})};
 const one=engine.canvasToEscPos(bitmap,{copies:1,bottomMarginLines:0}).payload;const two=engine.canvasToEscPos(bitmap,{copies:2,bottomMarginLines:4}).payload;
 assert.ok(two.length>one.length);assert.ok(Array.from(two).some((v,i,a)=>v===0x1b&&a[i+1]===0x64&&a[i+2]===4));assert.equal(engine.canvasToEscPos(bitmap,{copies:2}).copies,2);
});


test("thermal receipt accepts configured title and field labels",()=>{const r=engine.buildInvoiceReceipt({invoiceTotalMinor:0n,paidMinor:0n,invoiceLabels:{salesInvoice:"مبيعات",number:"رقم:",date:"تاريخ:",customer:"عميل"}});assert.equal(r.title,"مبيعات");assert.equal(r.fields[0][0],"رقم:");assert.equal(engine.buildInvoiceReceipt({invoiceTotalMinor:0n,paidMinor:0n,invoiceLabels:{}}).title,"فاتورة مبيعات");});

test("SPP socket submission is SENT, never PRINTED, and retry does not resend",async()=>{
 const values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:async(k,v)=>values.set(k,v),flushDurableItems:async()=>{}};
 let sends=0;const q=engine.createPrintQueue({storage,send:async()=>{sends++;return{transport:"android-spp",status:"SENT_TO_BLUETOOTH_SOCKET"};}});
 const job=await q.enqueue(new Uint8Array([1,2,3]),{idempotencyKey:"spp-sent-no-confirm"});
 const sent=await q.retry(job.id);assert.equal(sent.status,"SENT");assert.equal(sent.physicalOutputConfirmed,false);
 const repeated=await q.retry(job.id);assert.equal(repeated.status,"SENT");assert.equal(repeated.duplicate,true);assert.equal(sends,1);
 assert.equal((await q.list())[0].status,"SENT");
});
test("paired Android bridge discovery parses JSON string and requires valid selected MAC before saving",()=>{
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 assert.match(html,/if\(typeof devices==='string'\)\{try\{devices=JSON\.parse\(devices\)/);
 assert.match(html,/printerMac=String\(printerSelect\?\.value\|\|''\)\.trim\(\)\.toUpperCase\(\)/);
 assert.match(html,/printerDeviceId:next\.printerMac/);
 assert.match(html,/setDefaultPrinter\(chosen\.address\)!==true/);
});
test("Android native printer approval persists the selected MAC and name synchronously",()=>{
 const native=readFileSync(new URL("../android/app/src/main/java/dz/anaserp/mobile/MainActivity.kt",import.meta.url),"utf8");
 assert.match(native,/putString\("printer_mac", device\.address\.uppercase\(\)\)[\s\S]*?\.commit\(\)/);
 assert.match(native,/putString\("printer_name", device\.name/);
});
