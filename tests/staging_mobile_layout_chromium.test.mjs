import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import * as XLSX from 'xlsx';

const ROOT = process.cwd();
const PORT = 4175;

function startServer() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const target = path.resolve(ROOT, relative);
    if (!target.startsWith(ROOT + path.sep) && target !== path.join(ROOT, 'index.html')) {
      res.writeHead(403).end('Forbidden'); return;
    }
    fs.readFile(target, (error, bytes) => {
      if (error) { res.writeHead(404).end('Not found'); return; }
      const ext = path.extname(target);
      const mime = ext === '.html' ? 'text/html; charset=utf-8'
        : ext === '.css' ? 'text/css; charset=utf-8'
        : ext === '.js' ? 'text/javascript; charset=utf-8'
        : ext === '.mjs' ? 'text/javascript; charset=utf-8'
        : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
      res.end(bytes);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

test('ANAS ERP mobile UI hides the floating assistant and suppresses external-script overlays', async () => {
  const server = await startServer();
  let browser;
  const startupDialogs = [];
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1 });
    page.on('dialog', async dialog => {
      startupDialogs.push({ type: dialog.type(), message: dialog.message() });
      await dialog.dismiss();
    });
    await page.route('https://**/*', route => route.abort());
    await page.goto('http://127.0.0.1:' + PORT, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.body && !document.body.inert, { timeout: 15000 });
    const startup = await page.evaluate(() => ({
      fabDisplay: getComputedStyle(document.getElementById('anasContextAiFab')).display,
      fabVisibility: getComputedStyle(document.getElementById('anasContextAiFab')).visibility,
      fabPointerEvents: getComputedStyle(document.getElementById('anasContextAiFab')).pointerEvents,
      diagnosticText: document.body.innerText.includes('تشخيص أخطاء ANAS ERP — V23'),
      storedDiagnostics: localStorage.getItem('ANAS_ERP_DIAGNOSTICS_V1'),
      storedDiagnosticBuild: localStorage.getItem('ANAS_ERP_DIAGNOSTICS_BUILD'),
      externalToastVisible: !!document.querySelector('#anasActionToast.show')
    }));
    assert.equal(startup.fabDisplay, 'none');
    assert.equal(startup.fabVisibility, 'visible');
    assert.equal(startup.fabPointerEvents, 'none');
    assert.equal(startup.diagnosticText, false);
    assert.equal(startup.storedDiagnostics, null);
    assert.equal(startup.storedDiagnosticBuild, null);
    assert.deepEqual(startupDialogs, [], 'no native alert/confirm/prompt may appear during startup');
    await page.evaluate(() => {
      const script = document.createElement('script');
      script.src = 'https://invalid.example.test/anas-external-failure.js';
      document.head.appendChild(script);
    });
    await page.waitForTimeout(250);
    const afterFailure = await page.evaluate(() => ({
      diagnosticText: document.body.innerText.includes('تشخيص أخطاء ANAS ERP — V23'),
      toastVisible: !!document.querySelector('#anasActionToast.show'),
      toastText: document.getElementById('anasActionToast')?.innerText || ''
    }));
    assert.equal(afterFailure.diagnosticText, false);
    assert.equal(afterFailure.toastVisible, false);
    assert.doesNotMatch(afterFailure.toastText, /تعذر تحميل مكتبة خارجية/);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});



test('ANAS ERP ignores late customer GPS callbacks after saving or closing the form', async () => {
  const server = await startServer();
  let browser;
  const dialogs = [];
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('dialog', async dialog => {
      dialogs.push(dialog.message());
      await dialog.dismiss();
    });
    await page.route('https://**/*', route => route.abort());
    await page.goto('http://127.0.0.1:' + PORT, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.openAddCustomerModal === 'function' &&
      typeof window.detectCustomerGPS === 'function' && typeof window.closeModal === 'function');
    await page.evaluate(() => {
      let lateError;
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition(_success, error) { lateError = error; } }
      });
      window.__triggerLateGpsError = () => lateError && lateError({ code: 3 });
      window.openAddCustomerModal();
      window.detectCustomerGPS();
      window.closeModal('addCustomerModal');
      window.__triggerLateGpsError();
    });
    await page.waitForTimeout(50);
    assert.deepEqual(dialogs, [], 'a cancelled GPS request must not alert after the customer form closes');
    const requestState = await page.evaluate(() => ({
      location: document.getElementById('newCustLocationInput').value,
      modalOpen: document.getElementById('addCustomerModal').classList.contains('active')
    }));
    assert.equal(requestState.location, '', 'late GPS callbacks must not mutate a closed customer form');
    assert.equal(requestState.modalOpen, false);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('ANAS AI data cards execute file-picker and data-protection actions on mobile', async () => {
  const server = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await page.route('https://**/*', route => route.abort());
    await page.goto('http://127.0.0.1:' + PORT, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.body && !document.body.inert, { timeout: 15000 });
    await page.evaluate(() => {
      if (typeof window.openView !== 'function') throw new Error('openView is unavailable');
      if (document.body.inert) throw new Error('ERP shell is still inert before opening the AI Center');
      window.openView('ai-excel-hub', true);
    });

    const hub = page.locator('#view-ai-excel-hub');
    const excel = page.locator('label[data-anas-ai-action="excel"]');
    const pdf = page.locator('label[data-anas-ai-action="pdf"]');
    const security = page.locator('[data-anas-ai-action="security"]');
    await hub.waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
      const view = document.getElementById('view-ai-excel-hub');
      return !!view && view.classList.contains('active') && getComputedStyle(view).display !== 'none' && !document.body.inert;
    });
    // Security action starts in Overview; the file-picker cards belong to Documents.
    await security.waitFor({ state: 'visible' });
    await security.click();
    await page.locator('#aiHubTabContent [data-ai-workspace-tab="documents"]').click();
    await page.locator('#aiHubTabContent [data-ai-workspace-panel="documents"]').waitFor({ state: 'visible' });
    await excel.waitFor({ state: 'visible' });
    await pdf.waitFor({ state: 'visible' });

    const inputState = await page.evaluate(() => {
      const excelInput = document.getElementById('smartAiExcelUpload');
      const pdfInput = document.getElementById('smartAiPdfUpload');
      return {
        excel: !!excelInput && excelInput.isConnected && excelInput.type === 'file' && !excelInput.disabled && excelInput.accept.includes('.xlsx') && excelInput.accept.includes('.csv'),
        pdf: !!pdfInput && pdfInput.isConnected && pdfInput.type === 'file' && !pdfInput.disabled && pdfInput.accept.includes('.pdf')
      };
    });
    assert.deepEqual(inputState, { excel: true, pdf: true },
      'both dedicated file inputs must exist in the live DOM and remain enabled');

    const panel = page.locator('#anasAiDataProtectionPanel');
    await panel.waitFor({ state: 'visible' });
    assert.match(await page.locator('#anasAiDataProtectionDetails').innerText(), /IndexedDB/);
    await page.locator('#anasAiDataProtectionRefresh').click();
    assert.equal(await security.getAttribute('aria-expanded'), 'true');

    // Exercise PDF first: the Excel import preview is a modal and must not obscure sibling cards.
    const pdfChooserPromise = page.waitForEvent('filechooser');
    await pdf.click();
    const pdfChooser = await pdfChooserPromise;
    assert.equal(await pdfChooser.element().evaluate((el) => el.id), 'smartAiPdfUpload',
      'PDF label must natively open its associated DOM file input');
    assert.match(await pdfChooser.element().getAttribute('accept'), /\.pdf/);

    const excelChooserPromise = page.waitForEvent('filechooser');
    await excel.click();
    const excelChooser = await excelChooserPromise;
    assert.equal(await excelChooser.element().evaluate((el) => el.id), 'smartAiExcelUpload',
      'Excel/CSV label must natively open its associated DOM file input');
    assert.match(await excelChooser.element().getAttribute('accept'), /\.xlsx/);
    await excelChooser.setFiles({
      name: 'mobile-preview.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('"الكود";"الباركود";"اسم المنتج";"سعر الشراء";"سعر البيع";"المخزون";"الفئة";"الوحدة";"الحد الأدنى";"الوصف"\n"CSV-001";"611000000101";"قهوة, ممتازة";80;120;6;"مشروبات, ساخنة";"علبة";2;"وصف تجريبي"', 'utf8')
    });
    await page.locator('#smartAiExcelStatus').waitFor({ state: 'visible' });
    await page.waitForFunction(() => /تم فتح الملف بنجاح/.test(document.getElementById('smartAiExcelStatus')?.textContent || ''));
    assert.match(await page.locator('#smartAiExcelStatus').innerText(), /الفاصل المكتشف: ;/,
      'CSV delimiter detection must ignore quoted commas and identify the true semicolon separator');
    assert.equal(await page.locator('#smartImportPreviewModal table tr:first-child td').count(), 10,
      'quoted commas in product name and description must not be mistaken for CSV field separators');
    assert.equal(await page.locator('#smartImportTarget').inputValue(), 'products',
      'CSV product headers must auto-select the products import target');
    assert.equal(await page.locator('#smartImportPreviewModal').count() > 0, true,
      'Excel/CSV click must produce a local import preview');
    await page.locator('#smartImportConfirm').click();
    await page.locator('#smartImportReview').getByText('قهوة, ممتازة').waitFor({ state: 'visible' });
    assert.match(await page.locator('#smartImportReview').innerText(), /مطابقة كل البنود تلقائياً/);
    await page.locator('#smartImportConfirm').click();
    await page.locator('#smartImportPreviewModal').waitFor({ state: 'detached' });
    await page.waitForFunction(() => window.AppData?.products?.some(p => p.id === 'CSV-001'));
    const csvSaved = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('anas_erp_v42_resilient_db', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const request = db.transaction('snapshots', 'readonly').objectStore('snapshots')
        .get('ANAS_THE_ENTERPRISE_V11_OFFLINE');
      const record = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return String(record?.payload || '');
    });
    assert.ok(csvSaved.includes('قهوة, ممتازة') && csvSaved.includes('مشروبات, ساخنة'),
      'CSV import must durably persist quoted commas in supported product name and category fields');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.AppData?.products?.some(p =>
      p.id === 'CSV-001' && p.name === 'قهوة, ممتازة'
    ), { timeout: 10000 });
    const csvRestored = await page.evaluate(() => {
      const product = window.AppData.products.find(p => p.id === 'CSV-001');
      return product ? { name: product.name, stock: product.stock, price1: product.price1, cat: product.cat } : null;
    });
    assert.deepEqual(csvRestored, { name: 'قهوة, ممتازة', stock: 6, price1: 120, cat: 'مشروبات, ساخنة' },
      'CSV import must survive a full browser reload from durable local storage');

    await page.evaluate(async () => {
      if (!window.AppData) throw new Error('live AppData bridge is unavailable');
      window.AppData.products = [];
      window.AppData.invoices = [];
      window.AppData.purchases = [];
      if (typeof window.saveDB === 'function') {
        const saved = window.saveDB();
        if (saved !== true) throw new Error('test fixture did not persist');
      }
    });
    const rows = [
      ['الكود','الباركود','اسم المنتج','سعر الشراء','سعر البيع','المخزون','الفئة','الوحدة','الحد الأدنى','الوصف'],
      ['TEA-001','611000000001','أريشا كرستال 200غ',100,150,12,'مشروبات','علبة',2,''],
      ['TEA-002','611000000002','توارف ساشي 200غ',110,165,10,'مشروبات','علبة',2,''],
      ['TEA-003','611000000003','الرقيم 500غ',120,180,8,'مشروبات','علبة',1,''],
      ['TEA-004','611000000004','توارف ساشي 200غ',90,140,15,'مشروبات','علبة',3,''],
      ['TEA-005','611000000005','شاي أخضر 200غ',80,130,20,'مشروبات','علبة',4,'']
    ];
    // A full reload returns the app to its default dashboard; reopen the AI Center
    // before targeting its lazily mounted Excel file input for the second import.
    await page.evaluate(() => {
      if (typeof window.openView !== 'function') throw new Error('openView is unavailable after reload');
      window.openView('ai-excel-hub', true);
    });
    await page.locator('#view-ai-excel-hub').waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
      const view = document.getElementById('view-ai-excel-hub');
      const input = document.getElementById('smartAiExcelUpload');
      return !!view && view.classList.contains('active') && !!input && input.isConnected && !document.body.inert;
    }, { timeout: 10000 });
    await page.waitForFunction(() => {
      const engine = window.ANASAdvancedFinancialEngine;
      return !!engine &&
        typeof engine.classifyAndStageWorkbookSheets === 'function' &&
        typeof engine.executeSafeMultiSheetImport === 'function';
    }, { timeout: 15000 });

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([[]]), 'Empty');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['ملاحظات'], ['هذه الورقة ليست بيانات منتجات']]), 'Notes');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Products');
    const xlsxBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    await page.locator('#smartAiExcelUpload').setInputFiles({
      name: 'ANAS_ERP_5_products.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: xlsxBuffer
    });
    await page.locator('#smartImportMultiSheetPreview').waitFor({ state: 'visible' });
    const multiSheetText = await page.locator('#smartImportMultiSheetPreview').innerText();
    assert.match(multiSheetText, /Products/);
    assert.match(multiSheetText, /Notes/);
    assert.equal(await page.locator('#smartImportMultiSheetPreview [data-multi-sheet-target]').count(), 2,
      'every non-empty workbook sheet must expose an explicit target selector');
    await page.locator('#smartImportMultiCancel').click();
    await page.locator('#smartImportMultiSheetPreview').waitFor({ state: 'detached' });

    // Review and commit a separate single-sheet workbook through the production flow.
    const singleWorkbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(singleWorkbook, XLSX.utils.aoa_to_sheet(rows), 'Products');
    const singleBuffer = XLSX.write(singleWorkbook, { type: 'buffer', bookType: 'xlsx' });
    await page.locator('#smartAiExcelUpload').setInputFiles({
      name: 'ANAS_ERP_5_products_single.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: singleBuffer
    });
    await page.locator('#smartImportPreviewModal').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#smartImportTarget').inputValue(), 'products',
      'product columns must auto-select products and inventory');
    assert.equal(await page.locator('#smartImportBackupAck').isChecked(), true,
      'local backup must be enabled by default');
    const importBrowserErrors = [];
    page.on('pageerror', error => importBrowserErrors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') importBrowserErrors.push(message.text());
    });
    page.on('dialog', dialog => dialog.accept());
    await page.locator('#smartImportConfirm').click();
    await page.locator('#smartImportReview').getByText('أريشا كرستال 200غ').waitFor({ state: 'visible' });
    await page.locator('#smartImportConfirm').click();
    await page.waitForTimeout(1200);
    const importCommitState = await page.evaluate(() => ({
      modalPresent: !!document.getElementById('smartImportPreviewModal'),
      validation: document.getElementById('smartImportValidation')?.textContent || '',
      status: document.getElementById('smartAiExcelStatus')?.textContent || '',
      productCount: Array.isArray(window.AppData?.products) ? window.AppData.products.length : null
    }));
    assert.equal(importCommitState.modalPresent, false,
      'confirmed import must close its preview only after durable commit; state=' +
      JSON.stringify(importCommitState) + '; browserErrors=' + JSON.stringify(importBrowserErrors));
    await page.waitForFunction(() => window.AppData && window.AppData.products.length === 5);
    await page.evaluate(() => window.openView('pos', true));
    await page.locator('#posSearchField').fill('أريشا');
    await page.waitForFunction(() => {
      const results = document.getElementById('posSearchResults');
      return !!results && !results.hidden && results.querySelectorAll('.pos-search-result').length >= 1;
    });
    const acceptance = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('anas_erp_v42_resilient_db', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const backupRecord = await new Promise((resolve, reject) => {
        const tx = db.transaction('snapshots', 'readonly');
        const request = tx.objectStore('snapshots').get('ANAS_ERP_PRE_IMPORT_BACKUP_V1');
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
      const appRecord = await new Promise((resolve, reject) => {
        const tx = db.transaction('snapshots', 'readonly');
        const request = tx.objectStore('snapshots').get('ANAS_THE_ENTERPRISE_V11_OFFLINE');
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
      const backup = backupRecord?.payload ? JSON.parse(backupRecord.payload) : null;
      const savedPayload = String(appRecord?.payload || '');
      db.close();
      return {
        productCount: window.AppData.products.length,
        searchNames: [...document.querySelectorAll('#posSearchResults .pos-search-result-name')].map(el => el.textContent),
        floatingAssistantDisplay: getComputedStyle(document.getElementById('anasContextAiFab')).display,
        diagnosticVisible: document.body.innerText.includes('تشخيص أخطاء ANAS ERP — V23'),
        backupRecordPresent: !!backup && Array.isArray(backup.data?.products),
        importedProductsPersisted: ['أريشا كرستال 200غ','توارف ساشي 200غ','الرقيم 500غ','شاي أخضر 200غ'].every(name => savedPayload.includes(name)),
        backupPreImportProductCount: backup?.recordCount
      };
    });
    assert.equal(acceptance.productCount, 5);
    assert.ok(acceptance.searchNames.some(name => name.includes('أريشا كرستال 200غ')));
    assert.equal(acceptance.floatingAssistantDisplay, 'none');
    assert.equal(acceptance.diagnosticVisible, false);
    assert.equal(acceptance.backupRecordPresent, true);
    assert.equal(acceptance.importedProductsPersisted, true, 'all five imported product rows must be durably represented (including the intentional duplicate name)');
    assert.equal(acceptance.backupPreImportProductCount, 0, 'backup must be captured before the first product is added');

    // Prove the XLSX import survives a real browser reload, not only the in-memory AppData bridge.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.AppData?.products?.length === 5, { timeout: 10000 });
    const xlsxRestored = await page.evaluate(() => (window.AppData.products || [])
      .map(product => ({ id: product.id, name: product.name, stock: product.stock }))
      .sort((a, b) => a.id.localeCompare(b.id)));
    assert.deepEqual(xlsxRestored, [
      { id: 'TEA-001', name: 'أريشا كرستال 200غ', stock: 12 },
      { id: 'TEA-002', name: 'توارف ساشي 200غ', stock: 10 },
      { id: 'TEA-003', name: 'الرقيم 500غ', stock: 8 },
      { id: 'TEA-004', name: 'توارف ساشي 200غ', stock: 15 },
      { id: 'TEA-005', name: 'شاي أخضر 200غ', stock: 20 }
    ], 'XLSX import must restore all five selected-sheet rows and stock values after a full browser reload');

    // A full reload returns to the dashboard and lazily mounts the AI Center file inputs.
    // Reopen the hub before exercising the subsequent catalog-update import.
    await page.evaluate(() => {
      if (typeof window.openView !== 'function') throw new Error('openView is unavailable after XLSX reload');
      window.openView('ai-excel-hub', true);
    });
    await page.waitForFunction(() => {
      const view = document.getElementById('view-ai-excel-hub');
      const input = document.getElementById('smartAiExcelUpload');
      return !!view && view.classList.contains('active') && !!input && input.isConnected && !document.body.inert;
    }, { timeout: 10000 });

    // Re-import the same product identity with changed catalog fields and a different file stock.
    // The importer must update the catalog but never overwrite an already-posted live balance/cost basis.
    await page.evaluate(async () => {
      window.AppData.products[0].stock = 777;
      window.AppData.products[0].buyPrice = 100;
      if (typeof window.saveDBDurably === 'function') await window.saveDBDurably();
    });
    const updateWorkbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(updateWorkbook, XLSX.utils.aoa_to_sheet([
      ['الكود','الباركود','اسم المنتج','سعر الشراء','سعر البيع','المخزون','الفئة','الوحدة','الحد الأدنى','الوصف'],
      ['TEA-001','611000000001','أريشا كرستال تحديث',999,999,999,'مشروبات','علبة',99,'']
    ]), 'Products');
    await page.locator('#smartAiExcelUpload').setInputFiles({
      name: 'ANAS_ERP_Product_Update.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: XLSX.write(updateWorkbook, { type:'buffer', bookType:'xlsx' })
    });
    await page.locator('#smartImportPreviewModal').waitFor({ state:'visible' });
    assert.equal(await page.locator('#smartImportTarget').inputValue(), 'products');
    await page.locator('#smartImportConfirm').click();
    await page.locator('#smartImportReview').getByText('أريشا كرستال تحديث').waitFor({ state: 'visible' });
    await page.locator('#smartImportConfirm').click();
    await page.locator('#smartImportPreviewModal').waitFor({ state:'detached' });
    await page.waitForFunction(() => window.AppData.products[0]?.name === 'أريشا كرستال تحديث');
    const upsert = await page.evaluate(() => ({
      count:window.AppData.products.length,
      name:window.AppData.products[0].name,
      stock:window.AppData.products[0].stock,
      buyPrice:window.AppData.products[0].buyPrice,
      price1:window.AppData.products[0].price1
    }));
    assert.deepEqual(upsert, {
      count:5, name:'أريشا كرستال تحديث', stock:777, buyPrice:100, price1:999
    }, 'product upsert must update catalog fields while preserving live stock and its current cost basis');

  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});


test('inventory product cards remain isolated and readable at narrow mobile widths', async () => {
  const server = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 320, height: 900 }, deviceScaleFactor: 1 });
    await page.route('https://**/*', route => route.abort());
    await page.goto('http://127.0.0.1:' + PORT, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.AppData && typeof window.renderInventoryList === 'function', { timeout: 15000 });

    await page.evaluate(() => {
      const longName = 'شاي أخضر ممتاز فاخر مستورد عبوة اقتصادية كبيرة جداً للاستخدام التجاري والمنزلي 500 غرام';
      window.AppData.products = [
        { id:'UI-001', name:longName, barcode:'611000000001', buyPrice:1420, price1:1470, stock:24, unit:'كغ', supplierId:'S-1' },
        { id:'UI-002', name:'قهوة ممتازة محمصة ومطحونة بدرجة ناعمة جداً للاستخدام اليومي', barcode:'611000000002', buyPrice:1170, price1:1270, stock:12, unit:'علبة' },
        { id:'UI-003', name:'منتج عربي طويل الاسم مع وصف إضافي لاختبار التفاف النص دون تداخل', barcode:'611000000003', buyPrice:1590, price1:1650, stock:3, unit:'كغ' },
        { id:'UI-004', name:'سكر أبيض', barcode:'611000000004', buyPrice:1570, price1:1650, stock:0, unit:'كغ' },
        { id:'UI-005', name:'منتج خامس', barcode:'611000000005', buyPrice:1400, price1:1500, stock:18, unit:'كغ' }
      ];
      window.AppData.suppliers = [{ id:'S-1', name:'مورد تجريبي طويل الاسم للتأكد من التفاف بيانات المورد بشكل سليم' }];
      window.renderInventoryList();
    });
    await page.locator('#inventoryItemsContainer .anas-inventory-product-card').first().waitFor({ state:'attached' });

    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.evaluate(() => {
        const root = document.getElementById('inventoryItemsContainer');
        const cards = [...root.querySelectorAll(':scope > .anas-inventory-product-card')];
        const rect = el => {
          const r = el.getBoundingClientRect();
          return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height };
        };
        const overlaps = (a,b) => a.left < b.right - 1 && a.right > b.left + 1 &&
          a.top < b.bottom - 1 && a.bottom > b.top + 1;
        return {
          viewport:innerWidth,
          documentWidth:document.documentElement.scrollWidth,
          count:cards.length,
          cards:cards.map(card => {
            const main=card.querySelector('.anas-inventory-card-main');
            const actions=card.querySelector('.anas-inventory-card-actions');
            const info=card.querySelector('.anas-inventory-card-info');
            const name=card.querySelector('.anas-inventory-product-name');
            const meta=card.querySelector('.anas-inventory-product-meta');
            const stock=card.querySelector('.anas-inventory-product-stock');
            const buttons=[...actions.querySelectorAll('button')];
            const cr=rect(card), mr=rect(main), ar=rect(actions), ir=rect(info);
            return {
              card:cr, main:mr, actions:ar, info:ir,
              mainActionsOverlap:overlaps(mr,ar),
              cardOverflow:card.scrollWidth > card.clientWidth + 1,
              nameInsideInfo:rect(name).left >= ir.left - 1 && rect(name).right <= ir.right + 1,
              metaInsideInfo:rect(meta).left >= ir.left - 1 && rect(meta).right <= ir.right + 1,
              stockInsideInfo:rect(stock).left >= ir.left - 1 && rect(stock).right <= ir.right + 1,
              buttons:buttons.map(rect),
              buttonOverlap:buttons.length > 1 && overlaps(rect(buttons[0]),rect(buttons[1])),
              editLabel:buttons[0]?.getAttribute('aria-label'),
              deleteLabel:buttons[1]?.getAttribute('aria-label')
            };
          })
        };
      });
      assert.equal(layout.count, 5, 'all five inventory cards must be rendered at ' + width + 'px');
      assert.ok(layout.documentWidth <= width + 1, 'inventory must not create horizontal page overflow: ' + JSON.stringify(layout));
      for (const card of layout.cards) {
        assert.equal(card.cardOverflow, false, 'card content must stay inside its own bounds: ' + JSON.stringify(card));
        assert.equal(card.mainActionsOverlap, false, 'product details and action buttons must not overlap: ' + JSON.stringify(card));
        assert.equal(card.nameInsideInfo, true, 'product name must remain inside the information column');
        assert.equal(card.metaInsideInfo, true, 'barcode/prices/supplier must remain inside the information column');
        assert.equal(card.stockInsideInfo, true, 'stock quantity must remain inside the information column');
        assert.equal(card.buttonOverlap, false, 'edit and delete controls must not overlap');
        assert.match(card.editLabel || '', /^تعديل /);
        assert.match(card.deleteLabel || '', /^حذف /);
      }
      for (let i=1;i<layout.cards.length;i++) {
        assert.ok(layout.cards[i].card.top >= layout.cards[i-1].card.bottom - 1,
          'neighboring inventory product cards must not overlap vertically');
      }
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});


test('report tables and warehouse transfer controls retain mobile-safe RTL and destination guards', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /\.anas-report-table-scroll[\s\S]*?overflow-x:auto/);
  assert.match(html, /\.anas-report-table th[\s\S]*?position:sticky/);
  assert.match(html, /class="anas-report-ltr"/);
  assert.match(html, /function wtSyncTransferDestinations\([\s\S]*?filter\(name=>String\(name\)!==source\)/);
  assert.match(html, /wtSyncTransferDestinations\(\);wtUpdateAvailability\(\)/);
  assert.match(html, /latestAvailable=wtBalance\(p,from\)/);
  assert.doesNotMatch(html, /Promise\.resolve\(\)\.then\(\(\)=>saveDBDurably\(\)\)/, 'fallback transfer must start durable acknowledgement synchronously so it can join saveDB snapshot');
  assert.match(html, /id="wtCreateTransferBtn"/);
});


test('staging candidate integrity pin matches the reviewed HTML shell', () => {
  const blob = execFileSync('git', ['hash-object', 'index.html'], { encoding: 'utf8' }).trim();
  const audit = fs.readFileSync(path.join(ROOT, 'scripts/audit-pr263-v42-integrity.mjs'), 'utf8');
  assert.match(audit, new RegExp("EXPECTED_CANDIDATE_INDEX_BLOB = '" + blob + "'"));
});


test('ANAS mobile scroll layers keep purchase content and POS cart clear of bottom navigation', async () => {
  const server = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const runtimeErrors = [];
    page.on('pageerror', error => runtimeErrors.push('PAGEERROR: ' + String(error && error.stack || error)));
    page.on('requestfailed', request => runtimeErrors.push('REQUESTFAILED: ' + request.method() + ' ' + request.url() + ' — ' + (request.failure()?.errorText || 'unknown')));
    page.on('console', message => {
      if (message.type() === 'error') runtimeErrors.push('CONSOLE: ' + message.text());
    });
    await page.route('https://**/*', route => route.abort());
    await page.goto('http://127.0.0.1:' + PORT, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.openView === 'function' && !document.body.inert, null, { timeout: 15000 });

    await page.evaluate(() => window.openView('ai-excel-hub', true));
    await page.locator('#view-ai-excel-hub').waitFor({ state: 'visible' });
    const ai = await page.evaluate(() => {
      const hub = document.getElementById('aiHubTabContent');
      const chat = document.getElementById('anasAiChatLog');
      return {
        exists: !!hub,
        overflowY: hub ? getComputedStyle(hub).overflowY : null,
        maxHeight: hub ? getComputedStyle(hub).maxHeight : null,
        chatOverflowY: chat ? getComputedStyle(chat).overflowY : null
      };
    });
    assert.equal(ai.exists, true, 'AI workspace container must exist');
    assert.equal(ai.overflowY, 'visible', 'AI workspace must participate in document scrolling');
    assert.equal(ai.maxHeight, 'none', 'AI workspace must not be clipped to a viewport-sized panel');
    if (ai.chatOverflowY !== null) assert.equal(ai.chatOverflowY, 'auto', 'only the chat transcript may scroll locally');

    await page.evaluate(() => window.openView('purchases', true));
    await page.locator('#view-purchases').waitFor({ state: 'visible' });
    const purchases = await page.evaluate(() => {
      const ids = ['purDraftTableBody', 'purchasesTableBody'];
      const rows = ids.map(id => {
        const el = document.getElementById(id);
        return el && { id, overflowY: getComputedStyle(el).overflowY, maxHeight: getComputedStyle(el).maxHeight };
      });
      const totals = [...document.querySelectorAll('#view-purchases .bottom-totals-bar')]
        .map(el => getComputedStyle(el).position);
      return { rows, totals, pageWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
    });
    assert.equal(purchases.rows.length, 2);
    for (const row of purchases.rows) {
      assert.ok(row, 'purchase table body must exist');
      assert.equal(row.overflowY, 'visible', row.id + ' must use document scrolling');
      assert.equal(row.maxHeight, 'none', row.id + ' must not be clipped');
    }
    assert.deepEqual(purchases.totals, ['static', 'static'], 'purchase totals must remain in document flow');
    assert.ok(purchases.pageWidth <= purchases.viewportWidth + 1, 'purchase screen must not create horizontal overflow');

    await page.evaluate(() => window.openView('pos', true));
    await page.locator('#view-pos').waitFor({ state: 'visible' });
    const cart = await page.evaluate(() => {
      const el = document.getElementById('anasPosFloatingCart');
      const nav = document.getElementById('anasQuickBottomNav');
      const items = document.getElementById('anasPosFloatingCartItems') || el?.querySelector('[data-mini-cart-lines]');
      if (!el || !nav || !items) {
        const view = document.getElementById('view-pos');
        return {
          missingCart: !el, missingNav: !nav, missingItems: !items,
          posViewExists: !!view,
          posViewText: view?.innerText?.slice(0, 1200) || '',
          posAlert: view?.querySelector('[role="alert"]')?.innerText || '',
          cartMarkup: el?.outerHTML?.slice(0, 1800) || '',
          duplicateCartItemIds: document.querySelectorAll('[id="anasPosFloatingCartItems"]').length
        };
      }
      el.hidden = false;
      items.innerHTML = '<div class="anas-pos-cart-row">اختبار موضع السلة</div>'.repeat(5);
      const cr = el.getBoundingClientRect();
      const nr = nav.getBoundingClientRect();
      return {
        missingCart: false,
        missingNav: false,
        missingItems: false,
        itemsSelector: items.id ? '#' + items.id : '[data-mini-cart-lines]',
        itemsInsideCart: el.contains(items),
        initializationError: document.querySelector('#view-pos [role="alert"]')?.innerText || '',
        position: getComputedStyle(el).position,
        cartBottom: cr.bottom,
        navTop: nr.top,
        separated: cr.bottom <= nr.top - 1,
        pageWidth: document.documentElement.scrollWidth,
        viewportWidth: innerWidth
      };
    });
    assert.equal(cart.missingCart, false, 'POS floating cart must exist after opening POS');
    assert.equal(cart.missingNav, false, 'bottom navigation must exist while POS is active');
    assert.equal(cart.missingItems, false, 'POS cart must expose its current or legacy item-lines container; diagnostics: ' + JSON.stringify({initializationError:cart.initializationError, posAlert:cart.posAlert, posViewText:cart.posViewText, cartMarkup:cart.cartMarkup, duplicateCartItemIds:cart.duplicateCartItemIds, runtimeErrors}));
    assert.equal(cart.itemsInsideCart, true, 'POS cart line container must remain inside the floating cart');
    assert.ok(['#anasPosFloatingCartItems','[data-mini-cart-lines]'].includes(cart.itemsSelector), 'POS cart must expose a supported item-lines contract');
    assert.equal(cart.position, 'fixed', 'POS cart remains a floating utility panel');
    assert.equal(cart.separated, true, 'POS cart must not overlap the bottom navigation');
    assert.ok(cart.pageWidth <= cart.viewportWidth + 1, 'POS must not create horizontal overflow');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('mobile drawer entries close the drawer and navigate to the requested ERP view', async () => {
  const server = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({
      viewport: { width: 360, height: 800 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true
    });
    await page.route('https://**/*', route => route.abort());
    await page.goto('http://127.0.0.1:' + PORT, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.openDrawer === 'function' &&
      typeof window.openView === 'function' && !document.body.inert, { timeout: 15000 });

    for (const [label, view] of [
      ['دليل الموردين ومستحقاتهم', 'suppliers'],
      ['الاعدادات', 'settings'],
      ['المستخدمين والصلاحيات', 'users'],
      ['مركز الملفات الذكي', 'ai-excel-hub'],
      ['المزامنة والسحابة', 'sync']
    ]) {
      await page.evaluate(() => window.openDrawer());
      const drawer = page.locator('#drawerMenu');
      await drawer.waitFor({ state: 'visible' });
      const entry = drawer.locator('.drawer-nav-row').filter({ hasText: label }).first();
      await entry.scrollIntoViewIfNeeded();
      await entry.tap();
      await page.waitForFunction(expected => {
        const target = document.getElementById('view-' + expected);
        return !!target && target.classList.contains('active') &&
          !document.getElementById('drawerMenu')?.classList.contains('active') &&
          !document.getElementById('drawerOverlay')?.classList.contains('active');
      }, view, { timeout: 5000 });
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
