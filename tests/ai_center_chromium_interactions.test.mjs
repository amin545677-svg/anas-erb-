import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const XLSX = require('xlsx');
import { chromium } from 'playwright';
import { buildStagingHosting } from '../scripts/build-staging-hosting.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createMinimalPdf(text) {
  const escaped = String(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\\\(').replace(/\)/g, '\\\\)');
  const stream = 'BT /F1 18 Tf 72 720 Td (' + escaped + ') Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + Buffer.byteLength(stream, 'ascii') + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += (i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n';
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF';
  return Buffer.from(pdf, 'ascii');
}

async function startStaticServer(rootDir) {
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml'
  };
  const server = http.createServer(async (req, res) => {
    let pathname = String(req.url || '/');
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      pathname = decodeURIComponent(url.pathname);
      if (pathname === '/erp' || pathname === '/erp/') pathname = '/erp/index.html';
      const filePath = path.resolve(rootDir, '.' + pathname);
      if (!filePath.startsWith(path.resolve(rootDir) + path.sep)) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      const body = await fs.readFile(filePath);
      res.writeHead(200, {
        'content-type': types[path.extname(filePath)] || 'application/octet-stream',
        'cache-control': 'no-store'
      });
      res.end(body);
    } catch (_) {
      console.error('ANAS static asset 404:', pathname);
      res.writeHead(404); res.end('Not found');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}

test('built /erp/ AI Center controls respond to real Chromium DOM clicks with local fallback', async t => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'anas-ai-center-built-'));
  const siteRoot = path.join(tempRoot, 'site');
  await buildStagingHosting({
    rootDir: repoRoot,
    outDir: siteRoot,
    env: {
      FIREBASE_STAGING_WEB_API_KEY: 'STAGING_PUBLIC_API_KEY',
      FIREBASE_STAGING_WEB_APP_ID: '1:123456:web:staging'
    }
  });
  const server = await startStaticServer(siteRoot);
  const browser = await chromium.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const address = server.address();
  const context = await browser.newContext({ acceptDownloads: true });
  // Keep loopback HTTP available while presenting the browser as offline to the app.
  await context.addInitScript(() => {
    // This is a local Staging build; prevent localhost from selecting the Production Worker.
    window.__ANAS_ALLOW_V42_RUNTIME_ON_LOCALHOST__ = true;
    try { localStorage.removeItem('anasErpAiGatewayUrlV1'); } catch (_) {}
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  });
  const page = await context.newPage();
  page.on('pageerror', error => console.error('ANAS browser pageerror:', JSON.stringify({name:error?.name,message:error?.message,stack:error?.stack})));
  page.on('console', message => {
    if (message.type() === 'error') console.error('ANAS browser console error:', message.text(), JSON.stringify(message.location()));
  });
  page.on('response', response => {
    if (response.status() >= 400) console.error('ANAS browser HTTP failure:', response.status(), response.url());
  });
  page.on('dialog', dialog => dialog.accept());
  // Deliberately deny all external requests: all five controls must retain useful local behavior.
  await page.route('https://**/*', route => route.abort());
  await page.goto('http://127.0.0.1:' + address.port + '/erp/', { waitUntil: 'domcontentloaded' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    if (!window.AppData) throw new Error('hydrated AppData bridge is unavailable');
    window.AppData.products = [{ id:'AI-P-1', name:'أريشا كرستال 200غ', stock:2, buyPrice:100, price1:250 }];
    window.AppData.customers = [{ id:'AI-C-1', name:'عمر شريفي', debt:0 }];
    if (typeof openView === 'function') openView('ai-excel-hub');
  });
  await page.locator('#view-ai-excel-hub').waitFor({ state: 'visible' });
  await page.locator('[data-anas-ai-import-ui]').waitFor({ state: 'attached' });
  assert.equal(await page.locator('[data-anas-ai-import-ui]').isVisible(), true,
    'the new responsive Excel import experience must mount inside the AI hub');
  await page.locator('[data-import-type="customers"]').click();
  assert.equal(await page.evaluate(() => window.ANAS_AI_IMPORT_CONTEXT?.entityType), 'customers',
    'the selected entity type must be exposed as the active import context');
  await page.waitForFunction(() => window.__anasLastAudit &&
    window.__anasLastAudit.summary.stockCost === 200 &&
    window.__anasLastAudit.summary.stockSell === 500,
    { timeout: 5000 });
  const aiScroll = await page.locator('#aiHubTabContent').evaluate(node => ({
    overflowY: getComputedStyle(node).overflowY,
    maxHeight: getComputedStyle(node).maxHeight,
    viewportHeight: window.innerHeight
  }));
  assert.equal(aiScroll.overflowY, 'visible',
    'AI Center content must use the document scroll instead of creating a nested scroll container');
  assert.equal(aiScroll.maxHeight, 'none',
    'AI Center content must not impose an internal viewport-height cap');
  // The chat composer is intentionally hidden in the Overview workspace.
  // Navigate through the real workspace control before interacting with it.
  await page.locator('#aiHubTabContent [data-ai-workspace-tab="assistant"]').click();
  await page.locator('#aiHubTabContent [data-ai-workspace-panel="assistant"]').waitFor({ state: 'visible' });
  await page.locator('#anasAiQuickAuthPanel').waitFor({ state: 'visible' });
  await page.locator('#anasAiQuestion').waitFor({ state: 'visible' });
  const composerLayout = await page.evaluate(() => {
    const question = document.getElementById('anasAiQuestion').getBoundingClientRect();
    const ask = document.getElementById('anasAiAskBtn').getBoundingClientRect();
    return {
      horizontalGap: ask.left - question.right,
      verticalOverlap: Math.min(question.bottom, ask.bottom) - Math.max(question.top, ask.top),
      questionWidth: question.width,
      askWidth: ask.width
    };
  });
  assert.ok(composerLayout.verticalOverlap > 60,
    'the ask button must sit beside the question field, not below the options');
  assert.ok(composerLayout.horizontalGap >= -2 && composerLayout.horizontalGap < 24,
    'the ask button must remain visually attached to the question field');
  assert.ok(composerLayout.questionWidth > 160 && composerLayout.askWidth >= 88,
    'the question field and ask button must both remain usable on mobile');
  const answerCardStyle = await page.evaluate(() => {
    const card = document.createElement('div');
    card.style.cssText = 'padding:9px 10px;margin:7px 0;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;font-size:13px;background:rgba(124,58,237,.10);';
    document.getElementById('anasAiChatLog').appendChild(card);
    const style = getComputedStyle(card);
    const result = { radius: style.borderRadius, shadow: style.boxShadow, borderWidth: style.borderTopWidth };
    card.remove();
    return result;
  });
  assert.equal(answerCardStyle.radius, '15px',
    'AI answers must render as modern rounded answer cards');
  assert.notEqual(answerCardStyle.shadow, 'none',
    'AI answer cards must have visual elevation and separation');

  // Exercise the same four-column structure emitted by the local business audit.
  const auditMobile = await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'anasLocalAuditResults';
    host.innerHTML = '<table><thead><tr><th>الأولوية</th><th>الفحص</th><th>العدد</th><th>أمثلة</th></tr></thead><tbody><tr><td class="anas-ai-priority">تنبيه</td><td>منتجات رصيدها صفر</td><td>6</td><td>بنت الشام فستق 3 كغ، توارف 200غ</td></tr></tbody></table>';
    document.body.appendChild(host);
    const table = host.querySelector('table');
    const row = host.querySelector('tbody tr');
    const cells = Array.from(row.cells);
    const result = {
      tableDisplay: getComputedStyle(table).display,
      rowDisplay: getComputedStyle(row).display,
      cellDisplay: getComputedStyle(cells[0]).display,
      labels: cells.map(cell => getComputedStyle(cell, '::before').content),
      widths: cells.map(cell => Math.round(cell.getBoundingClientRect().width)),
      hostWidth: Math.round(host.getBoundingClientRect().width)
    };
    host.remove();
    return result;
  });
  assert.equal(auditMobile.tableDisplay, 'block',
    'mobile audit table must switch away from cramped desktop columns');
  assert.equal(auditMobile.rowDisplay, 'grid',
    'each audit finding must render as a readable mobile card');
  assert.equal(auditMobile.cellDisplay, 'grid',
    'audit cells must become labeled value rows on mobile');
  assert.deepEqual(auditMobile.labels, ['"الأولوية"', '"الفحص"', '"العدد"', '"أمثلة"']);
  assert.ok(auditMobile.widths.every(width => width > 200),
    'audit values must use the available mobile width without character-by-character wrapping');
  assert.equal(await page.locator('#anasAiStopBtn').count(), 1,
    'the AI assistant must expose a dedicated stop-generation button');
  assert.equal(await page.locator('#anasAiStopBtn').isVisible(), false,
    'the stop-generation button must remain hidden while no request is active');
  await page.evaluate(() => {
    window.__anasAiAbortController = { abort() { window.__anasAiAbortCalled = true; } };
    window.__anasAiStopRequested = false;
    document.getElementById('anasAiStopBtn').style.display = 'inline-flex';
  });
  await page.locator('#anasAiStopBtn').click();
  const stopState = await page.evaluate(() => ({
    requested: window.__anasAiStopRequested,
    aborted: window.__anasAiAbortCalled === true
  }));
  assert.deepEqual(stopState, { requested: true, aborted: true },
    'clicking Stop must abort the active request instead of merely hiding the loading state');
  await page.evaluate(() => {
    window.__anasAiAbortController = null;
    window.__anasAiStopRequested = false;
    window.__anasAiAbortCalled = false;
    document.getElementById('anasAiStopBtn').style.display = 'none';
  });
  assert.equal(await page.locator('#anasAiQuickEmail').isVisible(), true,
    'the assistant must expose an inline email field when Firebase has no session');
  assert.equal(await page.locator('#anasAiQuickPassword').getAttribute('type'), 'password',
    'the inline Firebase password must remain masked');
  await page.locator('#anasAiQuestion').fill('بيع 3 أريشا للعميل عمر شريفي بسعر 250');
  await page.evaluate(() => anasPrepareNaturalLanguageDraft());
  const parsedDraft = await page.evaluate(() => ({
    transaction: document.querySelector('#anasAiNaturalDraft [data-draft-field="transaction"]')?.value,
    quantity: document.querySelector('#anasAiNaturalDraft [data-draft-field="quantity"]')?.value,
    item: document.querySelector('#anasAiNaturalDraft [data-draft-field="item"]')?.value,
    customer: document.querySelector('#anasAiNaturalDraft [data-draft-field="customer"]')?.value,
    unitPrice: document.querySelector('#anasAiNaturalDraft [data-draft-field="unitPrice"]')?.value,
    convertButton: [...document.querySelectorAll('#anasAiNaturalDraft button')].some(button => button.textContent.includes('تحويل إلى فاتورة مبيعات جاهزة'))
  }));
  assert.deepEqual(parsedDraft, {
    transaction: 'بيع (مستنتج من النص)',
    quantity: '3',
    item: 'أريشا كرستال 200غ',
    customer: 'عمر شريفي',
    unitPrice: '250',
    convertButton: true
  });

  // 1) Ask Anas AI through a real browser click, then verify a local answer appears.
  await page.locator('#anasAiQuestion').fill('كيف أراجع المخزون؟');
  await page.locator('#anasAiAskBtn').click();
  await page.waitForFunction(() => {
    const log = document.querySelector('#anasAiChatLog');
    return !!log && /وضع محلي|تحليل محلي|المخزون/.test(log.textContent || '');
  });
  await page.locator('#anasAiQuestion').fill('اشرح تحليل التدفقات النقدية');
  await page.locator('#anasAiAskBtn').click();
  await page.waitForFunction(() => /ملخص محلي من AppData/.test(
    document.querySelector('#anasAiChatLog')?.textContent || ''
  ), { timeout: 5000 });
  assert.match(await page.locator('#anasAiChatLog').innerText(), /إجمالي ديون العملاء/);
  assert.match(await page.locator('#anasAiChatLog').innerText(), /مبيعات اليوم/);

  // PDF upload is owned by the Documents workspace; open it before selecting a file.
  await page.locator('#aiHubTabContent [data-ai-workspace-tab="documents"]').click();
  await page.locator('#aiHubTabContent [data-ai-workspace-panel="documents"]').waitFor({ state: 'visible' });
  // Android document providers can return a PDF without its suffix and with a generic MIME type.
  // The dedicated PDF input must still route it to PDF.js, not the Excel/CSV rejection branch.
  await page.locator('#smartAiPdfUpload').setInputFiles({
    name: 'android-provider-document',
    mimeType: 'application/octet-stream',
    buffer: createMinimalPdf('ANAS ERP PDF Smoke Test')
  });
  await page.waitForFunction(() => /اكتمل الاستخراج المحلي/.test(
    document.querySelector('#smartAiExcelStatus')?.textContent || ''
  ), { timeout: 20000 });
  await page.locator('#smartImportPreviewModal').waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await page.locator('#smartImportPreviewModal').innerText(), /هذه معاينة فقط ولم يتم تعديل بياناتك/);
  assert.match(await page.locator('#smartPdfExtractText').inputValue(), /ANAS ERP PDF Smoke Tes/,
    'PDF text must be extracted locally even when Android omits the extension and reports generic MIME');
  // The review modal blocks the OCR action panel; dismiss it before starting OCR.
  await page.locator('#smartImportCancel').click();
  await page.locator('#smartImportPreviewModal').waitFor({ state: 'hidden' });

  // Scanned-PDF OCR: exercise page rendering, local OCR handoff, page labels and review output.
  await page.evaluate(() => {
    window.pdfjsLib = {
      GlobalWorkerOptions: {},
      getDocument: () => ({ promise: Promise.resolve({
        numPages: 2,
        getPage: async pageNumber => ({
          getViewport: () => ({ width: 612, height: 792 }),
          render: () => ({ promise: Promise.resolve() }),
          cleanup() {}
        }),
        destroy: async () => {}
      }) })
    };
    window.anasGetInvoiceOcrWorker = async () => ({
      recognize: async () => ({ data: { text: 'OCR PAGE TEXT VERIFIED' } })
    });
  });
  await page.locator('#smartPdfOcrButton').click();
  await page.waitForFunction(() => /اكتمل OCR محلياً/.test(
    document.querySelector('#smartAiExcelStatus')?.textContent || ''
  ));
  const scannedPdfText = await page.locator('#smartPdfExtractText').inputValue();
  assert.match(scannedPdfText, /الصفحة 1 \(OCR\)/);
  assert.match(scannedPdfText, /الصفحة 2 \(OCR\)/);
  assert.equal(await page.locator('#smartPdfExtractText').isEditable(), true,
    'OCR output must be editable for human correction before export or AI analysis');
  await page.locator('#smartPdfOcrButton').click();
  await page.waitForFunction(() => /اكتمل OCR محلياً/.test(
    document.querySelector('#smartAiExcelStatus')?.textContent || ''
  ));
  const repeatedOcrText = await page.locator('#smartPdfExtractText').inputValue();
  assert.equal((repeatedOcrText.match(/الصفحة 1 \(OCR\)/g)||[]).length,1,
    're-running OCR must replace the previous OCR segment instead of duplicating it');

  // The PDF preview was closed before OCR above; keep the workspace unobstructed
  // before starting the next CSV import flow.
  assert.equal(await page.locator('#smartImportTarget').count(), 1,
    'the stable import target must remain after preview dismissal');

  // Select the target while the smart-import panel is mounted. The legacy
  // target select is created inside the preview modal, so it must not be
  // queried after that modal is dismissed.
  await page.locator('[data-anas-ai-import-ui] [data-import-type="suppliers"]').click();
  await page.waitForFunction(() => window.ANAS_AI_IMPORT_CONTEXT?.entityType === 'suppliers');
  assert.equal(await page.evaluate(() => window.ANAS_AI_IMPORT_CONTEXT?.entityType), 'suppliers',
    'the import panel must retain the chosen supplier target before a file is opened');

  // 2) Safe Excel/CSV import: click the actual action button and choose a CSV file.
  const chooserPromise = page.waitForEvent('filechooser');
  await page.locator('[data-anas-ai-import-ui] button[data-import-action="file"]').click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: 'ai-smoke.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,qty\nTest,2')
  });
  await page.waitForFunction(() => /ai-smoke|تم فتح الملف|صفوف/.test(
    document.querySelector('#smartAiExcelStatus')?.textContent || ''
  ));
  await page.locator('#smartImportPreviewModal').waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await page.locator('#smartImportTarget').count(), 1,
    'the legacy import target must exist exactly once while the preview modal is mounted');
  await page.waitForFunction(() => document.querySelector('#smartImportTarget')?.value === 'suppliers',
    { timeout: 5000 });
  assert.equal(await page.locator('#smartImportTarget').inputValue(), 'suppliers',
    'the selected supplier target must be applied to the newly created preview form');

  // Local header heuristic must still propose a category when cloud AI is unavailable.
  await page.locator('#smartImportAiAnalyze').click();
  await page.waitForFunction(() => {
    const status = document.querySelector('#smartImportAiStatus')?.textContent || '';
    return /اقتراح محلي/.test(status) && document.querySelector('#smartImportTarget')?.value === 'products';
  });

  // Close the CSV preview before opening the next import flow.
  await page.locator('#smartImportCancel').click();
  await page.locator('#smartImportPreviewModal').waitFor({ state: 'detached' });

  // Real XLSX upload path: verify the current atomic multi-sheet review UI.
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook,
    XLSX.utils.aoa_to_sheet([
      ['تقرير المنتجات'],
      ['تم التصدير قبل العناوين'],
      ['name','stock','price','barcode'],
      ['Preheader Multi XLSX',7,15,'PREHDR-001']
    ]), 'Products');
  XLSX.utils.book_append_sheet(workbook,
    XLSX.utils.aoa_to_sheet([['memo'],['not an import sheet']]), 'Notes');
  const xlsxBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  const xlsxChooserPromise = page.waitForEvent('filechooser');
  await page.locator('[data-anas-ai-import-ui] button[data-import-action="file"]').click();
  const xlsxChooser = await xlsxChooserPromise;
  await xlsxChooser.setFiles({
    name: 'multi-sheet-smoke.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: xlsxBuffer
  });
  await page.locator('#smartImportMultiSheetPreview').waitFor({ state: 'visible' });
  const multiSheetText = await page.locator('#smartImportMultiSheetPreview').innerText();
  assert.match(multiSheetText, /Products/);
  assert.match(multiSheetText, /Notes/);
  assert.equal(await page.locator('#smartImportMultiSheetPreview [data-multi-sheet-target]').count(), 2,
    'every non-empty sheet must expose an explicit target selector');
  await page.locator('#smartImportMultiSheetPreview [data-multi-sheet-target]').nth(1).selectOption('skip');
  // The global thermal diagnostics panel is intentionally removed from every ERP screen.
  assert.equal(await page.locator('#anasThermalDiagnostics').count(), 0,
    'global thermal diagnostics panel must not be rendered');
  assert.equal(await page.locator('#anasThermalRawBT').count(), 0,
    'global RawBT emergency panel action must not be rendered');
  // Removing the global panel must not remove the supported RawBT printer transport setting.
  assert.equal(await page.locator('#cfgPrinterTransport option[value="rawbt"]').count(), 1,
    'RawBT must remain available only through explicit printer configuration');
  const originalViewport = page.viewportSize();
  for (const width of [360, 412]) {
    await page.setViewportSize({ width, height: 850 });
    const hitTarget = await page.locator('#smartImportMultiApplyAll').evaluate(node => {
      const rect = node.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return !!hit && (hit === node || node.contains(hit));
    });
    assert.equal(hitTarget, true,
      'multi-sheet apply action must receive pointer input at mobile width ' + width);
  }
  await page.setViewportSize(originalViewport);
  await page.locator('#smartImportMultiApplyAll').click();
  await page.waitForFunction(() => window.ANASResilientStorage?.getCommittedSnapshot?.()
    ?.products?.some(product => product.name === 'Preheader Multi XLSX' &&
      Number(product.stock) === 7 && product.barcode === 'PREHDR-001'), { timeout: 15000 });
  await page.locator('#smartImportMultiSheetPreview').waitFor({ state: 'detached' });

  // Use a single-sheet workbook for the per-record review and backup proof.
  const singleWorkbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(singleWorkbook,
    XLSX.utils.aoa_to_sheet([['name','stock','price'],['Widget XLSX',5,12],['Rejected Negative Stock',-1,4]]), 'Products');
  const singleBuffer = XLSX.write(singleWorkbook, { type: 'buffer', bookType: 'xlsx' });
  const singleChooserPromise = page.waitForEvent('filechooser');
  await page.locator('[data-anas-ai-import-ui] button[data-import-action="file"]').click();
  const singleChooser = await singleChooserPromise;
  await singleChooser.setFiles({
    name: 'single-sheet-smoke.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: singleBuffer
  });
  await page.locator('#smartImportPreviewModal').waitFor({ state: 'visible' });
  assert.match(await page.locator('#smartImportPreviewModal').innerText(), /Widget XLSX/);

  // Commit the reviewed XLSX preview through the real import confirmation path.
  // This proves the AI Center does more than parse and display a spreadsheet:
  // the row must enter AppData, be acknowledged by durable storage, and have a
  // verified pre-import snapshot before the modal reports success.
  await page.locator('#smartImportTargetSelect').selectOption('products');
  await page.locator('#smartImportConfirm').click();
  await page.locator('#smartImportReview').getByText('Widget XLSX').waitFor({ state: 'visible' });
  assert.match(await page.locator('#smartImportReview').innerText(), /مطابقة كل البنود تلقائياً/);
  assert.match(await page.locator('#smartImportValidation').innerText(), /الصفوف المستبعدة \(1\)/,
    'one invalid spreadsheet row must be reported without discarding the valid row');
  const preImportProductCount = await page.evaluate(() => window.ANASResilientStorage.getCommittedSnapshot().products.length);
  assert.equal(await page.locator('#smartImportReview .anas-import-review-card').count(), 1,
    'review must render a dedicated card for every staged record');
  assert.equal(await page.locator('#smartImportReview .anas-import-review-card-actions button').count(), 3,
    'each staged record must expose match/insert, ignore and delete actions');
  await page.locator('#smartImportAutoMatch').click();
  assert.equal(await page.locator('#smartImportReview [data-import-decision]').inputValue(), 'insert',
    'automatic matching must choose a safe insert decision for a new record');

  await page.locator('#smartImportConfirm').click();
  await page.waitForFunction(() => /اكتمل الاستيراد المحلي/.test(
    document.querySelector('#smartAiExcelStatus')?.textContent || ''
  ), { timeout: 15000 });
  assert.match(await page.locator('#smartAiExcelStatus').innerText(), /رُفض 1/,
    'the final import report must include the rejected row');
  await page.waitForFunction(() => {
    const snapshot = window.ANASResilientStorage?.getCommittedSnapshot?.();
    return Array.isArray(snapshot?.products) &&
      snapshot.products.some(product => product.name === 'Widget XLSX' &&
        Number(product.stock) === 5 && Number(product.price1) === 12);
  }, { timeout: 15000 });
  const importProof = await page.evaluate(async () => {
    const snapshot = window.ANASResilientStorage.getCommittedSnapshot();
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('anas_erp_v42_resilient_db', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const backup = await new Promise((resolve, reject) => {
      const tx = db.transaction('snapshots', 'readonly');
      const request = tx.objectStore('snapshots').get('ANAS_ERP_PRE_IMPORT_BACKUP_V1');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const payload = backup?.payload ? JSON.parse(backup.payload) : null;
    return {
      imported: snapshot.products.filter(product => product.name === 'Widget XLSX').length,
      stock: snapshot.products.find(product => product.name === 'Widget XLSX')?.stock,
      price1: snapshot.products.find(product => product.name === 'Widget XLSX')?.price1,
      backupExists: !!payload,
      backupTarget: payload?.target,
      backupRecordCount: payload?.recordCount,
      backupDidNotContainNewRow: !payload?.data?.products?.some(product => product.name === 'Widget XLSX'),
      rejectedRowNotImported: !snapshot.products.some(product => product.name === 'Rejected Negative Stock')
    };
  });
  assert.deepEqual(importProof, {
    imported: 1, stock: 5, price1: 12,
    backupExists: true, backupTarget: 'products',
    backupRecordCount: preImportProductCount, backupDidNotContainNewRow: true,
    rejectedRowNotImported: true
  }, 'XLSX import must persist exactly once and retain a verified pre-import backup');
  await page.locator('#smartImportPreviewModal').waitFor({ state: 'detached' });

  // 3) Generate a blank, safe template and assert the browser download.
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#aiHubTabContent [data-anas-ai-action="generate"]').click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), 'ANAS_ERP_Templates.xlsx', 'the all-templates action must download one combined workbook');

  // 4) Invoice OCR: clicking the action must open the actual OCR modal.
  await page.locator('#aiHubTabContent [data-anas-ai-action="ocr"]').click();
  await page.locator('#invoiceOcrModal').waitFor({ state: 'visible' });
  const ocrFocusCss = await page.locator('style').evaluateAll(nodes => nodes.map(node => node.textContent || '').join('\n'));
  assert.match(ocrFocusCss, /#invoiceOcrModal button:focus-visible[^}]*#1e3a8a/);
  assert.doesNotMatch(ocrFocusCss, /#invoiceOcrModal button:focus-visible[^}]*#38bdf8/);

  // 5) Floating contextual assistant must not cover the ERP work surface.
  const assistantState = await page.evaluate(() => ({
    fabDisplay: getComputedStyle(document.getElementById('anasContextAiFab')).display,
    panelDisplay: getComputedStyle(document.getElementById('anasContextAiPanel')).display
  }));
  assert.equal(assistantState.fabDisplay, 'none');
  assert.equal(assistantState.panelDisplay, 'none');

  // Verify both parsers are present in the built /erp/ bundle and usable with external network denied.
  await page.evaluate(async () => {
    if (!window.XLSX || typeof window.XLSX.read !== 'function') throw new Error('Local SheetJS did not initialize');
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.aoa_to_sheet([['name'], ['Local']]), 'Smoke');
    const bytes = window.XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
    const parsed = window.XLSX.read(bytes, { type: 'array' });
    if (parsed.SheetNames[0] !== 'Smoke') throw new Error('Local XLSX round-trip failed');
    if (!window.pdfjsLib || typeof window.pdfjsLib.getDocument !== 'function') throw new Error('Local PDF.js did not initialize');
    const worker = new URL('./vendor/pdfjs/pdf.worker.min.js', document.baseURI);
    if (!worker.pathname.endsWith('/erp/vendor/pdfjs/pdf.worker.min.js')) throw new Error('PDF worker path escaped /erp/');
  });
  await fs.access(path.join(siteRoot, 'erp/vendor/xlsx/xlsx.full.min.js'));
  await fs.access(path.join(siteRoot, 'erp/vendor/pdfjs/pdf.min.js'));
  await fs.access(path.join(siteRoot, 'erp/vendor/pdfjs/pdf.worker.min.js'));

  const builtConfig = await fs.readFile(path.join(siteRoot, 'erp/index.html'), 'utf8');
  assert.match(builtConfig, /"projectId":"anas-erp-staging-a25e1"/);
  await fs.access(path.join(siteRoot, 'erp/sync/mutation_queue_orchestrator.mjs'));

  // Close the image-OCR modal opened by the preceding invoice workflow before
  // switching workspaces; the modal correctly owns pointer events while open.
  const invoiceOcrModal = page.locator('#invoiceOcrModal');
  if (await invoiceOcrModal.isVisible().catch(() => false)) {
    await invoiceOcrModal.locator('button').filter({ hasText: 'إغلاق' }).click();
    await invoiceOcrModal.waitFor({ state: 'hidden' });
  }
  await page.locator('#aiHubTabContent [data-ai-workspace-tab="assistant"]').click();
  await page.locator('#aiHubTabContent [data-ai-workspace-panel="assistant"]').waitFor({ state: 'visible' });

  // Real browser persistence: threads are partitioned by Firebase UID, and only
  // the selected thread's previous user/assistant turns are sent to the AI gateway.
  const aiRequests = [];
  let signalDelayedRequestStarted;
  const delayedRequestStarted = new Promise(resolve => { signalDelayedRequestStarted = resolve; });
  let releaseDelayedResponse;
  const delayedResponseGate = new Promise(resolve => { releaseDelayedResponse = resolve; });
  await page.route('https://anas-erp-openai-ai-staging.amin545677.workers.dev/**', async route => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type, authorization'
      }});
      return;
    }
    const body = route.request().postDataJSON();
    aiRequests.push(body);
    if (String(body.message || '').includes('تأخر استجابة الحساب')) {
      signalDelayedRequestStarted();
      await delayedResponseGate;
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ text: 'PRIVATE_ACCOUNT_A_RESPONSE' }) });
      return;
    }
    const syntheticText = 'AI synthetic response: ' + String(body.message || '').slice(0, 80);
    if (body.stream === true) {
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'text/event-stream; charset=utf-8',
        body: 'data: ' + JSON.stringify({ delta: syntheticText }) + '\n\ndata: [DONE]\n\n'
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({ text: syntheticText })
    });
  });
  const tokenFor = uid => 'eyJhbGciOiJSUzI1NiJ9.' +
    Buffer.from(JSON.stringify({ sub: uid })).toString('base64url') + '.synthetic-signature';
  // Reinstall the synthetic Firebase identity after a hard reload; the initial
  // offline fixture clears localStorage on first navigation.
  await context.addInitScript(token => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    localStorage.setItem('anasErpAiGatewayUrlV1', 'https://anas-erp-openai-ai-staging.amin545677.workers.dev');
    window.__aiConversationToken = token;
    window.anasGetAuthenticatedAiIdToken = async () => window.__aiConversationToken;
  }, tokenFor('ai-conversation-user-a'));
  await page.evaluate(token => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    localStorage.setItem('anasErpAiGatewayUrlV1', 'https://anas-erp-openai-ai-staging.amin545677.workers.dev');
    window.__aiConversationToken = token;
    window.anasGetAuthenticatedAiIdToken = async () => window.__aiConversationToken;
  }, tokenFor('ai-conversation-user-a'));

  await page.locator('#anasAiQuestion').fill('ما الفرق بين معدل الدوران والسيولة النقدية؟');
  await page.locator('#anasAiAskBtn').click();
  await page.waitForFunction(() => /AI synthetic response: ما الفرق بين معدل الدوران/.test(document.querySelector('#anasAiChatLog')?.textContent || ''), { timeout: 10000 });
  await page.waitForFunction(() => [...(document.querySelector('#anasAiConversationSelect')?.options || [])]
    .some(option => option.textContent.includes('ما الفرق بين معدل الدوران')), { timeout: 10000 });
  assert.equal(aiRequests.length, 1);
  assert.equal(aiRequests[0].stream, true, 'ordinary text chat must exercise the streaming response path');
  assert.deepEqual(aiRequests[0].history, [], 'a new conversation must not inherit another thread');

  const firstConversationId = await page.locator('#anasAiConversationSelect').inputValue();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(token => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    window.__aiConversationToken = token;
    window.anasGetAuthenticatedAiIdToken = async () => window.__aiConversationToken;
    if (typeof openView === 'function') openView('ai-excel-hub');
  }, tokenFor('ai-conversation-user-a'));
  await page.locator('#aiHubTabContent [data-ai-workspace-tab="assistant"]').click();
  await page.locator('#aiHubTabContent [data-ai-workspace-panel="assistant"]').waitFor({ state: 'visible' });
  await page.locator('#anasAiRestoreConversationsBtn').click();
  await page.waitForFunction(firstId => {
    const select = document.querySelector('#anasAiConversationSelect');
    const log = document.querySelector('#anasAiChatLog')?.textContent || '';
    return select?.value === firstId && /AI synthetic response: ما الفرق بين معدل الدوران/.test(log);
  }, firstConversationId, { timeout: 10000 });
  assert.equal(aiRequests.length, 1, 'restoring after reload must not send another AI request');
  await page.locator('.anas-ai-conversation-tools').getByRole('button', { name: 'جديدة', exact: true }).click();
  await page.waitForFunction(firstId => {
    const select = document.querySelector('#anasAiConversationSelect');
    return select?.value && select.value !== firstId &&
      document.querySelector('#anasAiChatLog')?.textContent.includes('ابدأ بسؤال');
  }, firstConversationId, { timeout: 10000 });
  await page.locator('#anasAiQuestion').fill('اشرح هامش الربح الإجمالي.');
  await page.locator('#anasAiAskBtn').click();
  await page.waitForFunction(() => /AI synthetic response: اشرح هامش الربح الإجمالي/.test(document.querySelector('#anasAiChatLog')?.textContent || ''), { timeout: 10000 });
  await page.waitForFunction(() => [...(document.querySelector('#anasAiConversationSelect')?.options || [])]
    .some(option => option.textContent.includes('اشرح هامش الربح الإجمالي')), { timeout: 10000 });
  assert.equal(aiRequests.length, 2);
  assert.equal(aiRequests[1].stream, true, 'a new thread must also use streaming for ordinary text chat');
  assert.deepEqual(aiRequests[1].history, [], 'a newly created thread must start with empty context');

  await page.locator('#anasAiConversationSelect').selectOption(firstConversationId);
  await page.locator('#anasAiQuestion').fill('تابع المقارنة السابقة.');
  await page.locator('#anasAiAskBtn').click();
  await page.waitForFunction(() => /AI synthetic response: تابع المقارنة السابقة/.test(document.querySelector('#anasAiChatLog')?.textContent || ''), { timeout: 10000 });
  assert.equal(aiRequests.length, 3);
  assert.deepEqual(aiRequests[2].history.map(message => message.role), ['user', 'assistant'],
    'a selected thread must restore its prior turn pair into the model request');

  await page.evaluate(token => {
    window.__aiConversationToken = token;
    window.anasGetAuthenticatedAiIdToken = async () => window.__aiConversationToken;
  }, tokenFor('ai-conversation-user-b'));
  await page.locator('#anasAiRestoreConversationsBtn').click();
  await page.waitForFunction(() => window.ANASAIConversations?.uid === 'ai-conversation-user-b', null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector('#anasAiChatLog')?.textContent.includes('ابدأ بسؤال'), null, { timeout: 10000 });
  assert.doesNotMatch(await page.locator('#anasAiChatLog').innerText(), /معدل الدوران|AI synthetic response/,
    'a different Firebase UID must not see the first account conversation');

  await page.evaluate(token => {
    window.__aiConversationToken = token;
    window.anasGetAuthenticatedAiIdToken = async () => window.__aiConversationToken;
  }, tokenFor('ai-conversation-user-a'));
  await page.locator('#anasAiRestoreConversationsBtn').click();
  await page.waitForFunction(() => window.ANASAIConversations?.uid === 'ai-conversation-user-a', null, { timeout: 10000 });
  await page.waitForFunction(firstId => {
    const select = document.querySelector('#anasAiConversationSelect');
    return Array.from(select?.options || []).some(option => option.value === firstId);
  }, firstConversationId, { timeout: 10000 });
  const restoredConversationIds = await page.locator('#anasAiConversationSelect').locator('option').evaluateAll(options => options.map(option => option.value));
  assert.ok(restoredConversationIds.length >= 2, 'both user A conversations must be restored after switching accounts');
  await page.locator('#anasAiConversationSelect').selectOption(firstConversationId);
  await page.waitForFunction(firstId => {
    const api=window.ANASAIConversations;
    return api?.currentId === firstId &&
      api.history().some(message => /ما الفرق بين معدل الدوران/.test(message.content));
  }, firstConversationId, { timeout: 10000 });
  const accountSwitchDiagnostics = await page.evaluate(async id => {
    const api=window.ANASAIConversations;
    const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('anas_erp_ai_conversations_v1',1);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
    const records=await new Promise((resolve,reject)=>{const tx=db.transaction('conversations','readonly');const request=tx.objectStore('conversations').index('uid').getAll('ai-conversation-user-a');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
    return {uid:api?.uid,currentId:api?.currentId,currentHistory:api?.history?.(),selectedId:document.querySelector('#anasAiConversationSelect')?.value,expectedId:id,log:document.querySelector('#anasAiChatLog')?.textContent,records:records.map(row=>({id:row.id,title:row.title,messages:row.messages}))};
  }, firstConversationId);
  console.log('[ai-conversation-switch-diagnostics]', JSON.stringify(accountSwitchDiagnostics));
  await page.waitForFunction(() => /معدل الدوران/.test(document.querySelector('#anasAiChatLog')?.textContent || ''), null, { timeout: 10000 });

  // A delayed response from account A must not render or persist after account B is restored.
  await page.locator('#anasAiQuestion').fill('اختبار تأخر استجابة الحساب أثناء تبديل الحساب');
  await page.locator('#anasAiAskBtn').click();
  await delayedRequestStarted;
  await page.evaluate(token => {
    window.__aiConversationToken = token;
    window.anasGetAuthenticatedAiIdToken = async () => window.__aiConversationToken;
  }, tokenFor('ai-conversation-user-b'));
  await page.locator('#anasAiRestoreConversationsBtn').click();
  await page.waitForFunction(() => window.ANASAIConversations?.uid === 'ai-conversation-user-b', null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector('#anasAiChatLog')?.textContent.includes('ابدأ بسؤال'), null, { timeout: 10000 });
  releaseDelayedResponse();
  await page.waitForFunction(() => document.querySelector('#anasAiAskBtn')?.disabled === false, null, { timeout: 10000 });
  await page.waitForTimeout(100);
  assert.doesNotMatch(await page.locator('#anasAiChatLog').innerText(), /PRIVATE_ACCOUNT_A_RESPONSE|تأخر استجابة الحساب/,
    'a stale response from account A must not appear in account B chat UI');
  const accountBHistory = await page.evaluate(() => window.ANASAIConversations.history());
  assert.deepEqual(accountBHistory, [], 'account B must not inherit the stale response or question');
  const accountARecords = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('anas_erp_ai_conversations_v1', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    return await new Promise((resolve, reject) => { const tx = db.transaction('conversations', 'readonly'); const request = tx.objectStore('conversations').index('uid').getAll('ai-conversation-user-a'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  });
  const delayedConversationMessages = accountARecords.flatMap(row => row.messages || []);
  assert.ok(delayedConversationMessages.some(message => message.role === 'user' && /تأخر استجابة الحساب/.test(message.content)), 'the original question must remain attached to account A');
  assert.ok(!delayedConversationMessages.some(message => message.role === 'assistant' && /PRIVATE_ACCOUNT_A_RESPONSE/.test(message.content)), 'the late response must not be committed after account switch');
});


test('AI conversations persist across reloads and remain isolated by Firebase UID in IndexedDB', async t => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'anas-ai-conversation-persistence-'));
  const siteRoot = path.join(tempRoot, 'site');
  await buildStagingHosting({
    rootDir: repoRoot,
    outDir: siteRoot,
    env: {
      FIREBASE_STAGING_WEB_API_KEY: 'STAGING_PUBLIC_API_KEY',
      FIREBASE_STAGING_WEB_APP_ID: '1:123456:web:staging'
    }
  });
  const server = await startStaticServer(siteRoot);
  const browser = await chromium.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(tempRoot, { recursive: true, force: true });
  });
  const address = server.address();
  const context = await browser.newContext();
  await context.route('https://**/*', route => route.abort());
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:' + address.port + '/erp/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.ANASAIConversations);
  await page.evaluate(() => openView('ai-excel-hub'));
  await page.locator('#aiHubTabContent [data-ai-workspace-tab="assistant"]').click();
  await page.locator('#aiHubTabContent [data-ai-workspace-panel="assistant"]').waitFor({ state: 'visible' });
  await page.waitForSelector('#anasAiConversationSelect', { state: 'visible' });
  const first = await page.evaluate(async () => {
    const api = window.ANASAIConversations;
    await api.ensure('uid-alpha');
    await api.record('حلل مبيعات هذا الشهر', 'المبيعات بلغت 100000 دج.');
    const firstId = api.currentId;
    const renameResult = await api.rename(firstId, 'تحليل المبيعات');
    const alphaHistory = api.history();
    await api.ensure('uid-beta');
    const betaHistory = api.history();
    await api.ensure('uid-alpha');
    return {
      renameResult,
      alphaHistory,
      betaHistory,
      restoredHistory: api.history(),
      options: Array.from(document.querySelector('#anasAiConversationSelect')?.options || []).map(option => option.textContent)
    };
  });
  assert.equal(first.alphaHistory.length, 2);
  assert.equal(first.alphaHistory[0].role, 'user');
  assert.equal(first.alphaHistory[1].role, 'assistant');
  assert.equal(first.betaHistory.length, 0, 'a different Firebase UID must never see another account conversation');
  assert.equal(first.restoredHistory.length, 2);
  assert.equal(first.renameResult, true, 'rename must persist for the active UID');
  assert.ok(first.options.includes('تحليل المبيعات'), 'renaming must update the saved conversation label');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.ANASAIConversations);
  await page.evaluate(() => openView('ai-excel-hub'));
  await page.locator('#aiHubTabContent [data-ai-workspace-tab="assistant"]').click();
  await page.locator('#aiHubTabContent [data-ai-workspace-panel="assistant"]').waitFor({ state: 'visible' });
  await page.waitForSelector('#anasAiConversationSelect', { state: 'visible' });
  await page.waitForTimeout(300);
  const afterReload = await page.evaluate(async () => {
    const api = window.ANASAIConversations;
    await api.ensure('uid-alpha');
    return { history: api.history(), uid: api.uid, count: document.querySelector('#anasAiConversationSelect')?.options?.length || 0 };
  });
  assert.equal(afterReload.uid, 'uid-alpha');
  assert.equal(afterReload.history.length, 2, 'conversation messages must survive a hard page reload');
  assert.equal(afterReload.history[1].content, 'المبيعات بلغت 100000 دج.');
  assert.ok(afterReload.count >= 1);
});

test('built /erp/ scanned PDF path runs the real local Tesseract OCR engine on rendered page pixels', async t => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'anas-real-pdf-ocr-'));
  const siteRoot = path.join(tempRoot, 'site');
  await buildStagingHosting({
    rootDir: repoRoot,
    outDir: siteRoot,
    env: {
      FIREBASE_STAGING_WEB_API_KEY: 'STAGING_PUBLIC_API_KEY',
      FIREBASE_STAGING_WEB_APP_ID: '1:123456:web:staging'
    }
  });
  const server = await startStaticServer(siteRoot);
  const browser = await chromium.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('console', message => {
    if (message.type() === 'error') t.diagnostic('Browser console: ' + message.text());
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/erp/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.AppData, { timeout: 15000 });
  await page.evaluate(() => { if (typeof openView === 'function') openView('ai-excel-hub'); });
  await page.evaluate(() => {
    window.anasCurrentPdfFile = new File(['scanned-pdf-ocr-fixture'], 'scanned-fixture.pdf', { type: 'application/pdf' });
    window.anasPdfExtractedBaseText = '';
    window.anasPdfExtractedBaseMeta = 'scanned-fixture.pdf — 1 page';
    // This isolated OCR test injects an already-selected PDF fixture instead of
    // exercising the upload handler; reveal the same results panel that the
    // production PDF upload flow reveals after extraction.
    const results = document.getElementById('smartPdfExtractResults');
    if (results) { results.hidden = false; results.removeAttribute('hidden'); results.style.display = 'block'; }
    window.pdfjsLib = {
      GlobalWorkerOptions: {},
      getDocument: () => ({ promise: Promise.resolve({
        numPages: 1,
        getPage: async () => ({
          getViewport: () => ({ width: 612, height: 792 }),
          render: ({ canvasContext }) => ({
            promise: Promise.resolve().then(() => {
              canvasContext.fillStyle = '#fff';
              canvasContext.fillRect(0, 0, canvasContext.canvas.width, canvasContext.canvas.height);
              canvasContext.fillStyle = '#000';
              canvasContext.font = 'bold 64px Arial';
              canvasContext.fillText('INVOICE 12345', 60, 170);
              canvasContext.fillText('TOTAL 1250 DZD', 60, 270);
            })
          }),
          cleanup() {}
        }),
        destroy: async () => {}
      }) })
    };
  });
  // OCR controls live inside the Documents workspace; selecting the tab is
  // part of the real user flow and must precede visibility assertions.
  await page.locator('#aiHubTabContent [data-ai-workspace-tab="documents"]').click();
  await page.locator('#aiHubTabContent [data-ai-workspace-panel="documents"]').waitFor({ state: 'visible' });
  await page.locator('#smartPdfOcrButton').waitFor({ state: 'visible' });

  await page.locator('#smartPdfOcrButton').click();
  await page.waitForFunction(() => /اكتمل OCR محلياً/.test(
    document.querySelector('#smartAiExcelStatus')?.textContent || ''
  ), { timeout: 120000 });
  const recognized = await page.locator('#smartPdfExtractText').inputValue();
  assert.match(recognized, /INVOICE/i, 'real OCR must recognize the invoice heading from rendered pixels');
  assert.match(recognized, /12345/, 'real OCR must recognize the invoice number');
  assert.match(recognized, /1250/, 'real OCR must recognize the amount');
  assert.equal(await page.locator('#smartPdfExtractText').isEditable(), true);
  await context.close();
});
