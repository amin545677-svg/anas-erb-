import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const legacy=readFileSync(new URL("../warehouse-transfer-audit.js",import.meta.url),"utf8");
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
 assert.match(html,/const transport=String\(sc\.printerTransport\|\|printer\.transport\|\|\x27android\x27\)/);
 assert.match(html,/async function savePrinterSettings\(\)[\s\S]{0,1300}saveDBDurably\(\)/);
 assert.equal((panel.match(/onclick="savePrinterSettings\(\)">حفظ/g)||[]).length,1);
 assert.equal((panel.match(/onclick="anasTestPrinterSettings\(\)">اختبار الطباعة/g)||[]).length,1);
 assert.match(panel,/position:fixed;left:0;right:0;bottom:0/);
});
test("independent printer navigation exists in More and Settings",()=>{
 assert.match(settings,/onclick="openView\('printer-settings'\)">🖨️ إعدادات الطابعة/);
 assert.match(html,/data-secondary-module="printer-settings" onclick="openView\('printer-settings'\)"/);
 assert.match(screen,/onclick="openView\('settings'\)"/);
});
