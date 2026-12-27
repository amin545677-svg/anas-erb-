import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const sourcePath = fileURLToPath(new URL("../warehouse-transfer-audit.js", import.meta.url));
const source = fs.readFileSync(sourcePath, "utf8");
const enginePath = fileURLToPath(new URL("../printing/arabic-escpos-engine.js", import.meta.url));
const engine = fs.readFileSync(enginePath, "utf8");
const installerStart = source.indexOf("    function installThermalPrinterPanel(){");
const installerEnd = source.indexOf("    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installThermalPrinterPanel,{once:true});else installThermalPrinterPanel();", installerStart);
assert.ok(installerStart >= 0 && installerEnd > installerStart, "printer installer must be present");
const installer = "(function(){\n" + source.slice(installerStart, installerEnd) +
  "\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installThermalPrinterPanel,{once:true});else installThermalPrinterPanel();\n})();";

test("printer integration script has valid JavaScript syntax", () => {
  const result = spawnSync(process.execPath, ["--check", sourcePath], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout || "node --check failed");
});

test("printer is embedded in Settings with exactly three cards and one sticky two-action footer", () => {
  assert.match(source, /document\.getElementById\('view-settings'\)/);
  assert.match(source, /settingsHeader\.insertAdjacentElement\('afterend',panel\)/);
  assert.doesNotMatch(source, /view-printer/);
  assert.doesNotMatch(source, /anas-dashboard-printer-entry/);
  assert.doesNotMatch(source, /dashboardActions\.appendChild\(entry\)/);
  assert.match(source, /<details class="pt-card pt-advanced" id="anasThermalAdvanced">/);
  assert.match(source, /Bluetooth Classic — Android/);
  assert.match(source, /<option value="bluetooth">BLE<\/option>/);
  assert.match(source, /id="anasThermalRefreshPrinters"/);
  assert.match(source, /id="anasThermalSelectPrinter"/);
  assert.match(source, /id="anasThermalSave"[^>]*>حفظ الإعدادات/);
  assert.match(source, /id="anasThermalTest"[^>]*>اختبار الطباعة/);
  assert.equal((source.match(/id="anasThermalSave"/g) || []).length, 1);
  assert.equal((source.match(/id="anasThermalTest"/g) || []).length, 1);
  assert.match(source, /تم حفظ إعدادات الطابعة بنجاح/);
  assert.doesNotMatch(installer, /\balert\s*\(/, "printer UI must not call browser alert()");
});

test("the five receipt controls are persisted through the ESC/POS engine and application store", () => {
  for (const field of ["rightMarginPx", "fontSizePx", "cutPaperMode", "openDrawerMode", "autoPrintAfterSave"]) {
    assert.match(source, new RegExp(field));
    assert.match(engine, new RegExp(field));
  }
  assert.match(installer, /engine\.saveSettings\(s\)/);
  assert.match(installer, /window\.saveDBDurably\(\)/);
  assert.match(installer, /printerCopies:s\.copies/);
  assert.match(installer, /printer:s/);
  assert.match(engine, /function saveSettings\(/);
  assert.match(engine, /copies:settings\.copies\?\?1/);
  assert.match(engine, /INVALID_PRINTER_COPIES/);
});

test("advanced network and BLE fields stay hidden unless the matching transport or advanced disclosure is selected", () => {
  assert.match(installer, /id="anasThermalAdvanced"/);
  assert.match(installer, /id="anasThermalNetworkFields" hidden/);
  assert.match(installer, /id="anasThermalBleFields" hidden/);
  assert.match(installer, /mode==='network'/);
  assert.match(installer, /mode==='bluetooth'/);
  assert.match(installer, /id="anasThermalDiagnostic"/);
  assert.match(installer, /Chunks: /);
});
