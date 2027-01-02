import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const legacy=readFileSync(new URL("../warehouse-transfer-audit.js",import.meta.url),"utf8");
const native=readFileSync(new URL("../android/app/src/main/java/dz/anaserp/mobile/MainActivity.kt",import.meta.url),"utf8");
const manifest=readFileSync(new URL("../android/app/src/main/AndroidManifest.xml",import.meta.url),"utf8");
const engine=readFileSync(new URL("../printing/arabic-escpos-engine.js",import.meta.url),"utf8");
const section=(id)=>{const start=html.indexOf('<section id="'+id+'"');assert.ok(start>=0);const re=/<section\b[^>]*>|<\/section>/gi;re.lastIndex=start;let depth=0,m;while((m=re.exec(html))){if(/^<section\b/i.test(m[0]))depth++;else depth--;if(depth===0)return html.slice(start,re.lastIndex);}throw Error("unclosed "+id);};
const settings=section("view-settings"),screen=section("view-printer-settings"),panel=section("anasPrinterSettings");
test("MicroPOS printer settings are isolated and the legacy injected duplicate is removed",()=>{
 assert.equal((html.match(/id="anasPrinterSettings"/g)||[]).length,1);
 assert.match(screen,/id="anasPrinterSettings"/);
 assert.doesNotMatch(settings,/cfgPrinter(FontSizePx|RightMarginPx|Copies|DeviceName|Width|Transport)/);
 assert.doesNotMatch(legacy,/anasThermalPrinterPanel|anasThermalSave|anasThermalTest/);
 assert.match(panel,/onclick="anasDiscoverPrinterFromSettings\(\)">بحث/);
 assert.match(html,/async function anasDiscoverPrinterFromSettings\(\)[\s\S]{0,900}getPairedPrinters/);
 assert.match(html,/async function anasDiscoverPrinterFromSettings\(\)[\s\S]{0,3000}setDefaultPrinter/);
 assert.match(html,/const bluetoothRadio=document\.querySelector\(\x27input\[name="cfgPrinterTransportChoice"\]\[value="android"\]\x27\)/);
 assert.match(html,/printerTransport:\x27android\x27/);
 assert.ok(html.includes("const transport=(window.__ANAS_ANDROID_NATIVE__===true?'android':String(sc.printerTransport||printer.transport||'android').toLowerCase());"));
 assert.match(panel,/min-width:64px;white-space:nowrap;flex-shrink:0/);
 assert.match(html,/result\?\.status===\x27HANDED_OFF\x27/);
 assert.match(html,/result\?\.errorCode\|\|result\?\.nativeCode/);
 assert.match(html,/async function savePrinterSettings\(\)[\s\S]{0,1300}saveDBDurably\(\)/);
 assert.equal((panel.match(/onclick="savePrinterSettings\(\)">حفظ/g)||[]).length,1);
 assert.equal((panel.match(/id="anasPrinterTestButton"[^>]*onclick="window\.anasPrinterTestClick\(event\)">اختبار الطباعة/g)||[]).length,1);
 assert.match(panel,/position:fixed;left:0;right:0;bottom:calc\(68px \+ env\(safe-area-inset-bottom,0px\)\);z-index:10030/);
});
test("independent printer navigation exists in More and Settings",()=>{
 assert.match(settings,/onclick="openView\('printer-settings'\)">🖨️ إعدادات الطابعة/);
 assert.match(html,/data-secondary-module="printer-settings" onclick="openView\('printer-settings'\)"/);
 assert.match(screen,/onclick="openView\('settings'\)"/);
});

test("paired-device Android Bluetooth SPP uses CONNECT permission and guards optional discovery cancellation",()=>{
 assert.match(manifest,/android\.permission\.BLUETOOTH_CONNECT/);
 assert.doesNotMatch(manifest,/android\.permission\.BLUETOOTH_SCAN/);
 assert.match(native,/hasBluetoothConnectPermission\(\)/);
 assert.match(native,/Manifest\.permission\.BLUETOOTH_CONNECT/);
 assert.match(native,/Manifest\.permission\.BLUETOOTH_SCAN/);
 assert.match(native,/cancelDiscovery\(\)/);
 assert.match(native,/checkSelfPermission\(this@MainActivity, Manifest\.permission\.BLUETOOTH_SCAN\)/);
 assert.match(native,/createRfcommSocketToServiceRecord\(sppUuid\)/);
 assert.match(native,/output\.write\(bytes\); output\.flush\(\)/);
 assert.match(native,/lastPrintErrorCode = when \(error\)/);
 assert.match(native,/IOException: read failed/);
 assert.match(native,/DEVICE_NOT_CONNECTED/);
 assert.match(engine,/getLastPrintErrorCode/);
 assert.match(engine,/error\.code=nativeCode/);
});


test("Bluetooth SPP native failure preserves Android error code and never falls through to PrintManager or RawBT", async () => {
 const previousBridge=globalThis.AnasPrintBridge;
 try {
  globalThis.AnasPrintBridge={
   printEscPosBase64(){return false;},
   getLastPrintError(){return "IOException: read failed — RFCOMM SPP connection failed";},
   getLastPrintErrorCode(){return "IOException: read failed";}
  };
  globalThis.__ANAS_ANDROID_NATIVE__=true;
  await import("../printing/arabic-escpos-engine.js");
  const engine=globalThis.ANASArabicEscPos;
  await assert.rejects(
   engine.sendPreferred(new Uint8Array([0x1b,0x40]),{transport:"android"}),
   error=>error.code==="IOException: read failed"&&error.nativeCode==="IOException: read failed"
  );
  const nativeSource=readFileSync(new URL("../android/app/src/main/java/dz/anaserp/mobile/MainActivity.kt",import.meta.url),"utf8");
  const start=nativeSource.indexOf("fun printEscPosBase64(payload: String): Boolean");
  const end=nativeSource.indexOf("private fun requestBluetoothPermissions()",start);
  assert.ok(start>=0&&end>start,"native SPP method boundaries must exist");
  const spp=nativeSource.slice(start,end);
  assert.doesNotMatch(spp,/printHtmlDocument|printCurrentPage|PrintManager|PRINT_SERVICE/);
  assert.doesNotMatch(spp,/rawbt|RawBT/i);
  assert.match(nativeSource,/val missing: Array<String> = if/);
  const resultCatch=readFileSync(new URL("../printing/arabic-escpos-engine.js",import.meta.url),"utf8");
  assert.match(resultCatch,/error\?\.nativeCode\|\|error\?\.code\|\|error\?\.name/);
 } finally {
  if(previousBridge===undefined)delete globalThis.AnasPrintBridge;else globalThis.AnasPrintBridge=previousBridge;
  delete globalThis.__ANAS_ANDROID_NATIVE__;
 }
});
