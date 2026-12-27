import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { chromium } from "playwright";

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
  assert.match(installer, /window\.saveDB\(\)/);
  assert.match(installer, /printerCopies:s\.copies/);
  assert.match(installer, /printer:s/);
  assert.match(engine, /function saveSettings\(/);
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

test("Chromium screenshots at 360px and 412px confirm the live printer settings layout is stacked, readable and non-overlapping", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [360, 412]) {
      const page = await browser.newPage({ viewport: { width, height: 860 }, deviceScaleFactor: 1 });
      const fixture = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"></head><body>' +
        '<main id="view-settings"><header class="sub-header-bar">الإعدادات</header>' +
        '<div class="field-group"><input id="cfgPrinterWidth"></div><div class="field-group"><input id="cfgPrinterTransport"></div>' +
        '<div class="field-group"><input id="cfgPrinterBleServiceUuid"></div><div class="field-group"><input id="cfgPrinterBleCharacteristicUuid"></div>' +
        '<div class="field-group"><input id="cfgPrinterBleChunkSize"></div><div class="field-group"><input id="cfgPrinterRightMarginPx"></div>' +
        '<div class="field-group"><input id="cfgPrinterFontSizePx"></div><div class="field-group"><input id="cfgPrinterCutPaperMode"></div>' +
        '<div class="field-group"><input id="cfgPrinterOpenDrawerMode"></div><div class="field-group"><input id="cfgPrinterAutoPrintAfterSave" type="checkbox"></div>' +
        '<div class="field-group"><input id="cfgPrinterGatewayUrl"></div><div class="field-group"><input id="cfgReceiptFooter"></div></main></body></html>';
      await page.setContent(fixture);
      await page.evaluate(() => {
        window.AppData = { storeConfig: {} };
        window.saveDB = () => true;
        let settings = { paper: "58mm", transport: "auto", fontSizePx: 20, rightMarginPx: 0, cutPaperMode: 0, openDrawerMode: 0, autoPrintAfterSave: false };
        window.ANASArabicEscPos = {
          getSettings: () => ({ ...settings }),
          saveSettings: value => { settings = { ...value }; return settings; },
          buildInvoiceReceipt: value => value,
          printDocument: async () => ({ status: "HANDED_OFF", queuedId: "test-job", chunks: 1, bytesSent: 128 }),
          confirmPrinted: async () => true,
          createPrintQueue: () => ({ list: async () => [], retry: async () => true }),
          sendPreferred: async () => true
        };
      });
      await page.addScriptTag({ content: installer });
      const metrics = await page.evaluate(() => {
        const panel = document.getElementById("anasThermalPrinterPanel");
        const footer = panel.querySelector(".pt-actions");
        const controls = [...panel.querySelectorAll(".pt-field input:not([type=checkbox]), .pt-field select")];
        const labels = controls.map(control => {
          const label = control.parentElement.querySelector("label");
          const a = label.getBoundingClientRect(), b = control.getBoundingClientRect();
          return { labelBottom: a.bottom, controlTop: b.top, controlHeight: b.height, controlLeft: b.left, controlRight: b.right };
        });
        const p = panel.getBoundingClientRect();
        return {
          panelWidth: p.width, panelScrollWidth: panel.scrollWidth,
          cardCount: panel.querySelectorAll(":scope > .pt-card, :scope > details.pt-card").length,
          footerActions: footer.querySelectorAll("button").length,
          saveCount: panel.querySelectorAll("#anasThermalSave").length,
          testCount: panel.querySelectorAll("#anasThermalTest").length,
          advancedClosed: !panel.querySelector("#anasThermalAdvanced").open,
          networkHidden: panel.querySelector("#anasThermalNetworkFields").hidden,
          bleHidden: panel.querySelector("#anasThermalBleFields").hidden, labels
        };
      });
      assert.ok(metrics.panelWidth <= width, "printer panel must fit viewport " + width);
      assert.ok(metrics.panelScrollWidth <= metrics.panelWidth, "printer panel must not overflow horizontally");
      assert.equal(metrics.cardCount, 3);
      assert.equal(metrics.footerActions, 2);
      assert.equal(metrics.saveCount, 1);
      assert.equal(metrics.testCount, 1);
      assert.equal(metrics.advancedClosed, true);
      assert.equal(metrics.networkHidden, true);
      assert.equal(metrics.bleHidden, true);
      for (const field of metrics.labels) {
        assert.ok(field.labelBottom <= field.controlTop + 1, "each label must sit above its own field");
        assert.ok(field.controlHeight >= 44, "each field must have a 44px minimum touch target");
        assert.ok(field.controlLeft >= 0 && field.controlRight <= width, "field must stay inside viewport");
      }
      const screenshot = await page.screenshot({ fullPage: true });
      assert.ok(screenshot.length > 1000, "Chromium screenshot must be captured for this viewport");
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
