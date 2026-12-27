import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const source = await readFile(resolve("warehouse-transfer-audit.js"), "utf8");
const installerStart = source.indexOf("    function installThermalPrinterPanel(){");
const installerEnd = source.indexOf("    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installThermalPrinterPanel,{once:true});else installThermalPrinterPanel();", installerStart);
assert.ok(installerStart >= 0 && installerEnd > installerStart, "live printer UI installer must exist");
const installer = "(function(){\n" + source.slice(installerStart, installerEnd) +
  "\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installThermalPrinterPanel,{once:true});else installThermalPrinterPanel();\n})();";

test("live printer settings layout fits 360px and 412px Android viewports", async () => {
  const browser = await chromium.launch({ headless: true });
  const artifactDir = resolve("artifacts/printer-settings");
  await mkdir(artifactDir, { recursive: true });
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
        window.__testAlertCount = 0;
        window.alert = () => { window.__testAlertCount++; };
        window.saveDBDurably = async () => true;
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
        const controls = [...panel.querySelectorAll(".pt-field input:not([type=checkbox]), .pt-field select")].filter(control => !control.closest("[hidden]"));
        const labels = controls.map(control => {
          const label = control.parentElement.querySelector("label");
          const a = label.getBoundingClientRect(), b = control.getBoundingClientRect();
          return { id: control.id, labelText: label?.textContent, labelBottom: a.bottom, controlTop: b.top, controlHeight: b.height, controlLeft: b.left, controlRight: b.right };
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
        assert.ok(field.labelBottom <= field.controlTop + 1, "label must sit above " + field.id + " (" + field.labelText + "): " + field.labelBottom + " > " + field.controlTop);
        assert.ok(field.controlHeight >= 44, "each field must have a 44px minimum touch target");
        assert.ok(field.controlLeft >= 0 && field.controlRight <= width, "field must stay inside viewport");
      }
      await page.locator("#anasThermalSave").click();
      await page.waitForFunction(() => document.getElementById("anasThermalToast")?.hidden === false);
      const savedState = await page.evaluate(() => ({ toast: document.getElementById("anasThermalToast").textContent, margin: window.ANASArabicEscPos.getSettings().rightMarginPx, appMargin: window.AppData.storeConfig.rightMarginPx, alertCount: window.__testAlertCount }));
      assert.equal(savedState.toast, "تم حفظ إعدادات الطابعة بنجاح");
      assert.equal(savedState.margin, 0);
      assert.equal(savedState.appMargin, 0);
      assert.equal(savedState.alertCount, 0, "printer save must not invoke browser alert()");
      await page.locator("#anasThermalTransport").selectOption("bluetooth");
      const bleVisible = await page.locator("#anasThermalBleFields").evaluate(el => !el.hidden);
      assert.equal(bleVisible, true, "BLE settings must appear when BLE transport is selected");
      const screenshotPath = resolve(artifactDir, "printer-settings-" + width + ".png");
      await page.screenshot({ path: screenshotPath, fullPage: true });
      const screenshot = await stat(screenshotPath);
      assert.ok(screenshot.size > 1000, "Chromium screenshot artifact must be captured for viewport " + width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
