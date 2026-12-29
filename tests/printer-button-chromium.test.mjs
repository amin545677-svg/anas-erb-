import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('async function anasTestPrinterSettings(){');
const end = html.indexOf('function saveAppSettings()', start);
assert.ok(start >= 0 && end > start, 'printer test function boundaries must exist');
const printerTestFunction = html.slice(start, end).trim();

test('Chromium click shows immediate printer progress and the actual thrown diagnostic', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`
      <input type="radio" name="cfgPrinterTransportChoice" value="network" checked>
      <input type="radio" name="cfgPrinterPaper" value="58mm" checked>
      <select id="cfgPrinterDeviceList"><option value="">none</option></select>
      <button id="printerTest" type="button" onclick="anasTestPrinterSettings()">اختبار الطباعة</button>
      <div id="anasPrinterToast" role="status" aria-live="polite"></div>
    `);
    await page.addScriptTag({ content: `
      window.AppData = { storeConfig: {} };
      window.anasPrinterToast = (message, isError) => {
        const toast = document.getElementById('anasPrinterToast');
        toast.textContent = String(message);
        toast.dataset.error = isError ? 'true' : 'false';
      };
      window.savePrinterSettings = async () => true;
      window.printThermalReceiptWithEngine = async () => {
        await new Promise(resolve => setTimeout(resolve, 300));
        throw new Error('CHROMIUM_DIAGNOSTIC_SENTINEL');
      };
      ${printerTestFunction}
    ` });
    await page.click('#printerTest');
    await page.waitForFunction(() =>
      document.getElementById('anasPrinterToast').textContent === 'جاري الاتصال بالطابعة...'
    );
    assert.equal(await page.locator('#anasPrinterToast').textContent(), 'جاري الاتصال بالطابعة...');
    await page.waitForFunction(() =>
      document.getElementById('anasPrinterToast').textContent.includes('CHROMIUM_DIAGNOSTIC_SENTINEL')
    );
    assert.match(await page.locator('#anasPrinterToast').textContent(), /فشل اختبار الطابعة: CHROMIUM_DIAGNOSTIC_SENTINEL/);
    assert.equal(await page.locator('#anasPrinterToast').getAttribute('data-error'), 'true');
  } finally {
    await browser.close();
  }
});
