import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { buildStagingHosting } from '../scripts/build-staging-hosting.mjs';

test('builds a staging-only full ERP/POS PWA and retains the reverse-ledger console', async () => {
  const rootDir = path.resolve('.');
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anas-staging-hosting-'));
  try {
    await buildStagingHosting({
      rootDir,
      outDir,
      env: {
        FIREBASE_STAGING_WEB_API_KEY: 'STAGING_PUBLIC_API_KEY',
        FIREBASE_STAGING_WEB_APP_ID: '1:123456:web:staging',
        GITHUB_SHA: 'abcdef1234567890',
        ANAS_BUILD_SHA: '1234567890abcdef'
      }
    });
    const erp = await fs.readFile(path.join(outDir, 'erp/index.html'), 'utf8');
    assert.ok(erp.includes('id="anasAiStopBtn"'),
      'Staging AI Center must expose a dedicated stop-generation control');
    assert.ok(erp.includes('window.__anasAiAbortController'),
      'stop control must abort the active browser request');
    assert.ok(erp.includes('activeInvoices=invoices.filter('),
      'AI business context must exclude cancelled/reversed invoices from its gross active total');
    assert.ok(erp.includes('activeInvoices:activeInvoices.length,cancelledInvoices:invoices.length-activeInvoices.length'),
      'AI business context must disclose active and excluded invoice counts');
    assert.ok(erp.includes('serverVerified:false') && erp.includes('storeScoped:false') && erp.includes('warehouseScoped:false'),
      'AI business context must disclose its unverified local source and unscoped data boundary');
    const actualHeadClose = erp.indexOf('</head>');
    const actualBodyClose = erp.lastIndexOf('</body>');
    const safeCssLink = erp.lastIndexOf('<link rel="stylesheet" href="./anas-erp-ui-safe-enhancements.css">');
    const importCssLink = erp.lastIndexOf('<link rel="stylesheet" href="./ai-excel-import-ui.css">');
    const importScript = erp.lastIndexOf('<script src="./ai-excel-import-ui.js" defer></script>');
    const liveStatusScript = erp.lastIndexOf('<script src="./anas-live-status.js" defer></script>');
    const safeUpdateScript = erp.lastIndexOf('<script src="./safe-update-ui.js" defer></script>');
    const preparedRecoveryScript = erp.lastIndexOf('<script type="module" src="./sync/v42-prepared-recovery-runtime.mjs"></script>');
    const quickSaleBridgeScript = erp.lastIndexOf('<script src="./core/pos-quick-sale-transaction-bridge.js" defer></script>');
    const salesReportScript = erp.lastIndexOf('<script src="./sales-report-engine.js" defer></script>');
    const salesReportEngine = await fs.readFile(path.join(outDir, 'erp/sales-report-engine.js'), 'utf8');
    assert.ok(safeCssLink > erp.indexOf('<head') && safeCssLink < actualHeadClose,
      'safe visual stylesheet must be injected into the real document head, not a printable HTML string');
    assert.ok(importCssLink > erp.indexOf('<head') && importCssLink < actualHeadClose,
      'AI import stylesheet must be injected into the real document head');
    assert.ok(liveStatusScript > erp.indexOf('<body') && liveStatusScript < actualBodyClose, 'the single live status controller must load in the ERP document');
    assert.equal((erp.match(/anas-live-status\.js/g) || []).length, 1, 'the live status controller must load exactly once');
    assert.doesNotMatch(erp, /anas-storage-status|anasDurabilityStatus/, 'the duplicate status bar must be absent from the built ERP');
    assert.ok(importScript > erp.indexOf('<body') && importScript < actualBodyClose,
      'AI import script must be injected before the real document body close');
    assert.ok(safeUpdateScript > erp.indexOf('<body') && safeUpdateScript < actualBodyClose,
      'safe update script must be injected before the real document body close');
    assert.ok(quickSaleBridgeScript > erp.indexOf('<body') && quickSaleBridgeScript < actualBodyClose,
      'quick-sale transaction bridge must load after the legacy inline POS handlers');
    assert.ok(salesReportScript > erp.indexOf('<body') && salesReportScript < actualBodyClose,
      'sales report enhancement must load in the isolated Staging shell after the canonical V42 source scripts');
    assert.equal((erp.match(/sales-report-engine\.js/g) || []).length, 1,
      'sales report enhancement must be loaded exactly once');
    assert.doesNotThrow(() => new Function(salesReportEngine), 'sales report enhancement must parse as JavaScript');
    const dateParserStart = erp.indexOf('function reportParseDate(value) {');
    const dateParserEnd = erp.indexOf("\n        const ANAS_REPORT_RANGE_STORAGE_KEY", dateParserStart);
    assert.ok(dateParserStart >= 0 && dateParserEnd > dateParserStart, 'staging report date parser must be extractable');
    const parseStagingDate = vm.runInNewContext('(()=>{' + erp.slice(dateParserStart, dateParserEnd) + ';return reportParseDate;})()');
    assert.ok(erp.includes(".split(String.fromCharCode(8207)).join('')"), 'staging parser must strip the right-to-left mark explicitly');
    const bidiDate = parseStagingDate('17\u200f/12\u200f/2026، 1:20:00 ص');
    assert.ok(bidiDate && Number.isFinite(bidiDate.getTime()), 'Arabic locale direction marks must not invalidate historical invoice dates');
    assert.deepEqual([bidiDate.getFullYear(), bidiDate.getMonth()+1, bidiDate.getDate()], [2026,12,17]);

    assert.ok(erp.includes("showReportDetails('تقرير المبيعات اليومية')"), 'missing sales report route: تقرير المبيعات اليومية');
    assert.ok(erp.includes("showReportDetails('تقرير المبيعات الأسبوعية')"), 'missing sales report route: تقرير المبيعات الأسبوعية');
    assert.ok(erp.includes("showReportDetails('تقرير المبيعات الشهرية')"), 'missing sales report route: تقرير المبيعات الشهرية');
    assert.ok(erp.includes("showReportDetails('تقرير المبيعات السنوية')"), 'missing sales report route: تقرير المبيعات السنوية');
    assert.ok(erp.includes("showReportDetails('تقرير المبيعات حسب المنتج')"), 'missing sales report route: تقرير المبيعات حسب المنتج');
    assert.ok(erp.includes("showReportDetails('تقرير المبيعات حسب التصنيف')"), 'missing sales report route: تقرير المبيعات حسب التصنيف');
    assert.ok(erp.includes("showReportDetails('تقرير المبيعات حسب العميل')"), 'missing sales report route: تقرير المبيعات حسب العميل');
    assert.ok(erp.includes("showReportDetails('تقرير المبيعات حسب المستخدم')"), 'missing sales report route: تقرير المبيعات حسب المستخدم');
    assert.ok(erp.includes("showReportDetails('تقرير المبيعات حسب المخزن')"), 'missing sales report route: تقرير المبيعات حسب المخزن');
    assert.ok(erp.includes("showReportDetails('تقرير المبيعات حسب طريقة الدفع')"), 'missing sales report route: تقرير المبيعات حسب طريقة الدفع');
    assert.ok(erp.includes("showReportDetails('تقرير المنتجات الأكثر مبيعاً')"), 'missing sales report route: تقرير المنتجات الأكثر مبيعاً');
    assert.ok(erp.includes("showReportDetails('تقرير المنتجات الأقل مبيعاً')"), 'missing sales report route: تقرير المنتجات الأقل مبيعاً');
    assert.ok(erp.includes("showReportDetails('تقرير مقارنة فترات المبيعات')"), 'missing sales report route: تقرير مقارنة فترات المبيعات');
    assert.ok(erp.includes("showReportDetails('تقرير أداء نقاط البيع')"), 'missing sales report route: تقرير أداء نقاط البيع');
    assert.ok(erp.includes("Date.parse(a.invoice.createdAt || a.invoice.date"),
      'customer debt FIFO must prefer the canonical invoice timestamp over locale-formatted display date');
    assert.ok(erp.includes("Date.parse(b.invoice.createdAt || b.invoice.date"),
      'customer debt FIFO ordering must apply the canonical timestamp to both comparator sides');
    assert.ok(erp.includes("clone.innerHTML+'<footer>ANAS ERP — نسخة طباعة من التقرير المعروض.</footer></body></html>'"),
      'printable HTML closing tags inside JavaScript strings must remain untouched');
    await fs.access(path.join(outDir, 'erp/pos/advanced-financial-engine.mjs'));
    await fs.access(path.join(outDir, 'erp/fleet/truck-runtime.mjs'));
    await fs.access(path.join(outDir, 'erp/truck-warehouse-reconciliation.js'));
    assert.ok(erp.includes('<script src="./truck-warehouse-reconciliation.js"></script>'), 'warehouse service loads in staging ERP shell');
    assert.match(erp, /data-anas-fleet-runtime/, 'fleet runtime must be inlined into the service-worker-cached ERP shell');
    assert.match(erp, /__ANAS_GET_APP_DATA__/, 'fleet runtime must use the scoped AppData bridge');
    const posRollbackSale = erp.indexOf('const rollbackSale = (e) => {');
    const posFinalizeSale = posRollbackSale >= 0 ? erp.indexOf('finalizeSale();', posRollbackSale) : -1;
    const fleetPrepareInvoiceCommit = posRollbackSale >= 0
      ? erp.indexOf('window.ANASFleetPOS.prepareInvoiceCommit(invObj)', posRollbackSale)
      : -1;
    const fleetSaveDB = fleetPrepareInvoiceCommit >= 0
      ? erp.indexOf('saveDB() !== true', fleetPrepareInvoiceCommit)
      : -1;
    assert.ok(posRollbackSale >= 0 && posFinalizeSale > posRollbackSale &&
      fleetPrepareInvoiceCommit > posRollbackSale && fleetPrepareInvoiceCommit < posFinalizeSale &&
      fleetSaveDB > fleetPrepareInvoiceCommit && fleetSaveDB < posFinalizeSale,
      'built POS approval handler must prepare the fleet invoice before its own saveDB boundary');
    assert.match(erp, /const rollbackSale = \(e\) => \{\s*if \(typeof window\.__ANAS_FLEET_POS_ROLLBACK__ === 'function'\) \{\s*try \{ window\.__ANAS_FLEET_POS_ROLLBACK__\(\); \} finally \{ window\.__ANAS_FLEET_POS_ROLLBACK__ = null; \}/,
      'built POS rollbackSale must invoke and clear the fleet rollback handler');
    const debtCollect = erp.indexOf('async function collectCustDebt');
    const debtPrepare = debtCollect >= 0 ? erp.indexOf('window.ANASFleetPOS.prepareDebtCommit(debtMovement)', debtCollect) : -1;
    const debtSave = debtPrepare >= 0 ? erp.indexOf("saveDB() !== true", debtPrepare) : -1;
    const debtDurable = debtSave >= 0 ? erp.indexOf("saveDBDurably() !== true", debtSave) : -1;
    const debtCommitClear = debtDurable >= 0 ? erp.indexOf("window.__ANAS_FLEET_DEBT_ROLLBACK__ = null;", debtDurable) : -1;
    const debtRollback = debtCommitClear >= 0 ? erp.indexOf("window.__ANAS_FLEET_DEBT_ROLLBACK__()", debtCommitClear) : -1;
    assert.ok(debtCollect >= 0 && debtPrepare > debtCollect && debtSave > debtPrepare &&
      debtDurable > debtSave && debtCommitClear > debtDurable && debtRollback > debtCommitClear,
      'built customer-debt handler must prepare fleet custody before its single saveDB, clear rollback only after durable ACK, and rollback in its catch path');
    const debtRootCapture = debtCollect >= 0 ? erp.indexOf('const debtRollbackOriginalRoot = AppData;', debtCollect) : -1;
    const debtSnapshot = debtCollect >= 0 ? erp.indexOf('const debtRollbackSnapshot = structuredClone(debtRollbackOriginalRoot);', debtCollect) : -1;
    const debtFirstMutation = debtCollect >= 0 ? erp.indexOf('AppData.clientMovements = [];', debtCollect) : -1;
    const debtGraphRestore = debtCollect >= 0 ? erp.indexOf('AppData = restoreDebtObjectGraph(debtRollbackOriginalRoot, debtRollbackSnapshot);', debtCollect) : -1;
    assert.ok(debtRootCapture > debtCollect && debtSnapshot > debtRootCapture &&
      debtSnapshot < debtFirstMutation && debtSnapshot < debtPrepare &&
      debtGraphRestore > debtRollback && debtGraphRestore > debtCommitClear,
      'built customer-debt handler must capture the lexical root before mutation and restore the complete original graph after fleet rollback');
    assert.match(erp, /debtPendingQueueBefore = \(\(\) => \{/,
      'failed debt transactions must snapshot the pending V42 journal before mutating ledgers');
    assert.match(erp, /staleDebtOpIds[\s\S]*contains\('cashMovements', debtMovementId\)/,
      'failed debt rollback must remove only newly queued operations carrying this receipt movement');
    assert.match(erp, /debtPendingQueueBefore\.includes\(String\(row\.opId\)\)/,
      'debt rollback must preserve every pending operation that existed before the receipt attempt');
    assert.match(erp, /debtPendingStorage\.flush\(\)/,
      'debt rollback must durably flush removal of an aborted receipt operation');
    assert.match(erp, /const restoreDebtObjectGraph = \(target, snapshot\) => \{/,
      'built customer-debt handler must restore nested records in place to preserve UI references');
    assert.doesNotMatch(erp, /if \(hadDebt\) customer\.debt = oldDebtValue/,
      'built customer-debt handler must not retain the shallow field-only rollback');
    assert.match(erp, /prepareDebtCommit\(m\)/, 'fleet runtime must expose atomic debt preparation');
    const kernel = await fs.readFile(path.join(outDir, 'erp/core/sovereign-kernel.mjs'), 'utf8');
    assert.ok(kernel.startsWith('const SHA256_K = ['), 'deployed sovereign kernel must be the canonical JavaScript module, not an HTML fallback');
    assert.match(erp, /pos\/advanced-financial-engine\.mjs/, 'ERP shell must load the advanced financial domain engine');
    assert.match(erp, /ANASFinancialIntegerEngine = Object\.freeze/);
    assert.match(erp, /typeof window\.saveDBDurably === 'function'/, 'bridge readiness must require the durable persistence API');
    assert.match(erp, /anasCompareProductNames/);
    assert.match(erp, /Build SHA: 1234567 \| SW: r50 \| Env: Staging/, 'explicit ANAS_BUILD_SHA must override runner checkout metadata and match the deployment SHA');
    assert.match(erp, /data-build-version="r50"/, 'the static status bar must carry the generated r50 identity');
    assert.match(erp, /<span id="anas-status-version-badge">SW: r50 \| Build SHA: 1234567<\/span>/, 'the status bar must expose the same build SHA as the About-app stamp');
    assert.doesNotMatch(erp.match(/<div id="anas-live-status-bar"[^>]*>[\s\S]*?<\/div>/)?.[0] || '', /r39/, 'the generated status bar must not retain the old r39 identity');
    assert.match(erp, /anas-pos-floating-cart\.js/);
    assert.match(erp, /anas-pos-floating-cart\.css/);
    assert.match(erp, /createdAt: new Date\(\)\.toISOString\(\)/, 'sales invoices must carry a canonical ISO createdAt');
    assert.match(erp, /dateKeys=\['date','invoiceDate','createdAt','created_at','timestamp','updatedAt','updated_at'/, 'reports must fall back through all canonical invoice timestamp fields');
    assert.match(erp, /paymentMode === 'cash'\) paidInput\.value = total\.toFixed\(2\)/, 'full-payment amount must track cart edits');
    assert.match(erp, /async function switchPosScreen\(scrNum\)/, 'POS screen switching must await durable storage');
    assert.match(erp, /await saveDBDurably\(\) === true/, 'screen switching must wait for a durable acknowledgement');
    assert.match(erp, /selected && previousDebtValid/, 'passager sales must not create a customer debt display');
    assert.match(erp, /id="anasAiWebSearch" type="checkbox">/, 'web search must be opt-in by default');
    assert.match(erp, /anasIsActiveSupplierRecord/, 'supplier UI and AI snapshot must share supplier validity filtering');
    assert.match(erp, /عدد الموردين',\(Array\.isArray\(AppData\.suppliers\)\?AppData\.suppliers\.filter\(anasIsActiveSupplierRecord\)\.length:0\)/, 'AI supplier KPI must exclude blank and deleted supplier rows');
    assert.match(erp, /جرد الشاحنات والجولات/);
    assert.match(erp, /anas-cash-ledger-nowrap/);
    assert.match(erp, /querySelector\('#aiHubTabContent \[data-ai-workspace-panel=/, 'AI send handler must resolve the active composer');
    assert.match(erp, /anas-pos-search-first-v1/, 'the deployed ERP shell must carry the search-first POS presentation');
    assert.match(erp, /safe-update-ui\.js/, 'staging shell must load the safe update controller');
    assert.match(erp, /pos-quick-sale-transaction-bridge\.js/, 'staging shell must load the durable quick-sale bridge');
    assert.match(erp, /safeUpdateAppUI/, 'settings must expose the safe update action');
    assert.doesNotMatch(erp, /id="anasThermalDiagnostics"|id="anasThermalRawBT"/, 'global thermal diagnostics and RawBT panel must remain absent from staged build');
    assert.match(erp, /<link rel="stylesheet" href="\.\/anas-erp-ui-safe-enhancements\.css">/, 'staging ERP must load the neutral eye-comfort palette stylesheet');
    assert.match(erp, /anas-import-review-cards/);
    assert.match(erp, /anas-sheet-picker-ui/);
    assert.match(erp, /مراجعة البيانات المستخرجة/);
    assert.match(erp, /مطابقة كل البنود تلقائياً/);
    const consoleConfig = await fs.readFile(path.join(outDir, 'config.js'), 'utf8');
    const consoleHtml = await fs.readFile(path.join(outDir, 'index.html'), 'utf8');
    const serviceWorker = await fs.readFile(path.join(outDir, 'erp/sw.js'), 'utf8');
    const i18nEngine = await fs.readFile(path.join(outDir, 'erp/core/i18n.js'), 'utf8');
    assert.match(erp, /<script src="\.\/core\/i18n\.js" defer><\/script>/, 'ERP shell must load the multilingual engine');
    assert.match(serviceWorker, /\.\/core\/i18n\.js/, 'offline cache must include the multilingual engine');
    assert.match(i18nEngine, /anas\.erp\.ui\.language\.v1/, 'packaged engine must persist the selected language');
    const visualCss = await fs.readFile(path.join(outDir, 'erp/anas-erp-ui-safe-enhancements.css'), 'utf8');
    const importCss = await fs.readFile(path.join(outDir, 'erp/ai-excel-import-ui.css'), 'utf8');
    assert.match(visualCss, /--anas-accent-primary:#1e3a8a/, 'visual repair must use a calm navy accent');
    assert.match(visualCss, /\.pos-products-grid[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/,
      'mobile POS products must use a readable two-column grid');
    assert.match(visualCss, /\.inventory-item-card[\s\S]*?flex-direction:column/,
      'inventory cards must stack content without overlay positioning');
    assert.match(visualCss, /\.anas-inventory-product-card\{[^}]*display:flex!important;[^}]*flex-direction:column!important;[^}]*gap:6px!important;[^}]*height:auto!important;/,
      'mobile inventory product cards must use a six-pixel vertical flex gap and natural height');
    assert.ok(visualCss.includes('.anas-inventory-product-card *{position:static!important}'),
      'all inventory card descendants must remain in normal document flow');
    assert.doesNotMatch(erp, /#38bdf8|#29b6f6/i,
      'the deployed ERP shell must not retain the eye-straining cyan palette');
    assert.match(visualCss, /#pdfImportCard[\s\S]*?background:#1e293b/,
      'PDF import card must have a dark readable surface');
    assert.match(visualCss, /anas-ai-file-actions > label\[data-anas-ai-action="pdf"\]/,
      'PDF upload tile must use the neutral readable surface');
    assert.match(visualCss, /#anasAiExecutiveMetrics[\s\S]*?background:#f2f3f0/,
      'AI executive metrics must have a high-contrast neutral surface');
    assert.match(importCss, /\.anas-ai-import-head \{ background:linear-gradient\(115deg,#1e293b,#334155\)/,
      'AI import header must use a calm navy palette');

    assert.match(serviceWorker, /anas-erp-v54-25-r50/, 'built PWA must install the r50 cache namespace');
    assert.match(serviceWorker, /['"]\.\/sales-report-engine\.js['"]/, 'sales report engine must be included in the offline app-shell cache');
    const recoveryRuntime = await fs.readFile(path.join(outDir, 'erp/sync/v42-prepared-recovery-runtime.mjs'), 'utf8');
    assert.match(recoveryRuntime, /recoverPreparedMutationsOnBoot/);
    const syncBootstrap = await fs.readFile(path.join(outDir, 'erp/sync/v42_runtime_bootstrap.mjs'), 'utf8');
    assert.match(syncBootstrap, /installANASV42Runtime/);
    assert.match(syncBootstrap, /STAGING_WORKER/);
    const syncInstaller = await fs.readFile(path.join(outDir, 'erp/sync/v42_runtime_installer.mjs'), 'utf8');
    assert.match(syncInstaller, /wrappedSaveDBDurably/);
    assert.match(syncInstaller, /blocked-unsupported-local-mutations/);
    const syncTransport = await fs.readFile(path.join(outDir, 'erp/sync/firebase_snapshot_transport.mjs'), 'utf8');
    assert.match(syncTransport, /pushCloud/);
    assert.match(syncTransport, /pullCloud/);
    const quickSaleBridge = await fs.readFile(path.join(outDir, 'erp/core/pos-quick-sale-transaction-bridge.js'), 'utf8');
    assert.match(quickSaleBridge, /addItemToPosCart/);
    assert.match(quickSaleBridge, /changePosQty/);
    assert.match(quickSaleBridge, /removePosCartItem/);
    assert.match(quickSaleBridge, /clearPosCart/);
    assert.doesNotMatch(quickSaleBridge, /posCart\.splice/);
    const floatingCartSource = await fs.readFile(path.join(outDir, 'erp/anas-pos-floating-cart.js'), 'utf8');
    const posFloatingCss = await fs.readFile(path.join(outDir, 'erp/anas-pos-floating-cart.css'), 'utf8');
    assert.match(floatingCartSource, /anasPosFloatingCart/);
    assert.match(posFloatingCss, /position:sticky!important/, 'the floating cart must stay in document flow and not cover tablet POS controls');
    assert.match(floatingCartSource, /setPosQty/);
    assert.match(floatingCartSource, /BigInt/);
    assert.match(floatingCartSource, /0.25/);
    assert.match(posFloatingCss, /min-height:44px/);
    assert.match(posFloatingCss, /position:fixed!important/);
    assert.match(visualCss, /font-variant-numeric:tabular-nums!important/);
    const liveStatusSource = await fs.readFile(path.join(outDir, 'erp/anas-live-status.js'), 'utf8');
    assert.match(liveStatusSource, /getCommittedSnapshot/);
    assert.match(liveStatusSource, /canonicalizeJson/);
    assert.match(liveStatusSource, /saveDBDurably/);
    assert.doesNotMatch(liveStatusSource, /setInterval/);
    assert.doesNotMatch(visualCss, /#anasDurabilityStatus/);
    assert.match(visualCss, /#anas-live-status-bar/);
    assert.match(posFloatingCss, /\.anas-pos-floating-cart/);
    assert.match(serviceWorker, /anas-pos-floating-cart\.js/);
    assert.match(serviceWorker, /anas-pos-floating-cart\.css/);
    assert.match(serviceWorker, /anas-live-status\.js/);
    assert.doesNotMatch(serviceWorker, /anas-storage-status/);
    const sourceXlsx = await fs.readFile(path.join(rootDir, 'vendor/xlsx/xlsx.full.min.js'));
    const builtXlsx = await fs.readFile(path.join(outDir, 'erp/vendor/xlsx/xlsx.full.min.js'));
    assert.deepEqual(builtXlsx, sourceXlsx, 'deployed PWA must use the exact vetted offline SheetJS artifact');
    assert.match(builtXlsx.toString('utf8'), /0\.20\.3/, 'deployed PWA must retain the vetted SheetJS 0.20.3 version');

    // Validate the actual built PWA, not just the source manifest: every precached
    // asset must be present under /erp/ or the service worker install will fail.
    const coreMatch = serviceWorker.match(/const CORE = \[(.*?)\];/s);
    assert.ok(coreMatch, 'built service worker must declare a core asset list');
    const coreAssets = [...coreMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map(match => match[1]);
    assert.ok(coreAssets.length > 0, 'built service worker core list must not be empty');
    for (const syncAsset of ['./sync/mutation_queue_orchestrator.mjs', './sync/mutation_reconciliation.mjs', './sync/mutation_capture.mjs', './sync/mutation_keys.mjs', './sync/firebase_snapshot_transport.mjs', './sync/v42_runtime_installer.mjs', './sync/v42_runtime_bootstrap.mjs', './sync/v42_transactional_bridge.mjs', './sync/v42-prepared-recovery-runtime.mjs', './core/sovereign-kernel.mjs', './safe-update-ui.js', './core/pos-quick-sale-transaction-bridge.js']) {
      assert.ok(coreAssets.includes(syncAsset), 'sync module must be precached for the ERP runtime: ' + syncAsset);
    }
    for (const asset of coreAssets) {
      assert.ok(asset.startsWith('./'), 'core asset must remain relative to /erp/: ' + asset);
      const resolved = path.resolve(outDir, 'erp', asset.slice(2));
      const erpRoot = path.resolve(outDir, 'erp');
      assert.ok(resolved === erpRoot || resolved.startsWith(erpRoot + path.sep),
        'core asset must not escape the /erp/ scope: ' + asset);
      await fs.access(resolved);
    }

    // Every statically declared local script/link dependency in the generated shell
    // must also exist in the generated hosting artifact.
    const localRefs = [...erp.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=['"]([^'"]+)['"]/gi)]
      .map(match => match[1]).filter(value => value.startsWith('./'));
    assert.ok(localRefs.length > 0, 'built ERP shell must expose local runtime dependencies');
    for (const reference of localRefs) {
      const target = new URL(reference, 'https://staging.example/erp/');
      assert.equal(target.origin, 'https://staging.example');
      assert.ok(target.pathname.startsWith('/erp/'), 'local dependency must stay within /erp/: ' + reference);
      await fs.access(path.join(outDir, 'erp', target.pathname.slice('/erp/'.length)));
    }
    assert.ok(erp.includes('src="./vendor/firebase/firebase-compat.js"'));
    assert.equal(erp.includes('www.gstatic.com/firebasejs'), false);
    assert.ok(serviceWorker.includes("'./vendor/firebase/firebase-compat.js'"));
    assert.match(erp, /const firebaseConfig=\{"apiKey":"STAGING_PUBLIC_API_KEY","authDomain":"anas-erp-staging-a25e1\.firebaseapp\.com","projectId":"anas-erp-staging-a25e1","appId":"1:123456:web:staging"\};/);
    assert.equal(erp.includes('www.gstatic.com/firebasejs'), false);
    assert.match(erp, /value="https:\/\/anas-erp-firebase-snapshot-staging\.amin545677\.workers\.dev"/);
    assert.equal(erp.includes('www.gstatic.com/firebasejs'), false);
    const layoutMarker = erp.lastIndexOf('<style id="anas-firebase-mobile-layout-v3">');
    const liveHeadStart = erp.indexOf('<head');
    const liveHeadEnd = erp.indexOf('</head>');
    assert.ok(layoutMarker > liveHeadStart && layoutMarker < liveHeadEnd,
      "Firebase responsive CSS must be a live style element inside the deployed ERP document head");
    assert.equal((erp.match(/<style id="anas-firebase-mobile-layout-v3">/g) || []).length, 1,
      "Firebase responsive CSS must be emitted exactly once as a document style element");
    assert.equal(erp.includes('&lt;style id="anas-firebase-mobile-layout-v3">'), false,
      "Firebase responsive CSS must not be HTML-escaped inside a generated string");
    assert.match(erp, /auth\/api-key-not-valid/);
    assert.match(erp, /تحقق من CORS وقائمة ALLOWED_ORIGINS/);

    for (const file of [
      'erp/sw.js',
      'erp/manifest.webmanifest',
      'erp/storage/android-resilient-storage.js',
      'erp/sync/mutation_queue_orchestrator.mjs',
      'erp/sync/mutation_reconciliation.mjs',
      'erp/sync/mutation_keys.mjs',
      'erp/sync/mutation_capture.mjs',
      'erp/sync/firebase_snapshot_transport.mjs',
      'erp/sync/v42_runtime_installer.mjs',
      'erp/sync/v42_runtime_bootstrap.mjs',
      'erp/sync/v42_transactional_bridge.mjs',
      'erp/core/sovereign-kernel.mjs',
      'erp/core/pos-quick-sale-transaction-bridge.js',
      'erp/safe-update-ui.js',
      'erp/anas-live-status.js',
      'erp/icons/icon.svg',
      'erp/vendor/firebase/firebase-compat.js',
      'erp/vendor/tesseract/tesseract.min.js',
      'erp/vendor/tesseract/worker.min.js',
      'erp/vendor/tesseract/core/tesseract-core.wasm.js',
      'erp/vendor/tesseract/core/tesseract-core-simd.wasm.js',
      'erp/vendor/tesseract/core/tesseract-core-lstm.wasm.js',
      'erp/vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js',
      'erp/vendor/tesseract/lang/ara.traineddata.gz',
      'erp/vendor/tesseract/lang/eng.traineddata.gz',
      'erp/vendor/tesseract/lang/fra.traineddata.gz',
      'erp/reverse-ledger/reverse-ledger.js',
      'erp/micro-pos-core.js',
      'erp/pos/micro-pos-engine.mjs',
      'erp/pos/micro-pos-deep-core.mjs',
      'erp/supplier-account-statement.js',
      'erp/expense-ledger-runtime.js',
      'erp/cashbox-readonly-ledger.js'
    ]) await fs.access(path.join(outDir, file));
    assert.match(consoleHtml, /ANAS ERP — بيئة اختبار دفتر المرتجعات/);
    assert.match(consoleHtml, /\.\/reverse-ledger\/reverse-ledger\.js/);
    assert.match(consoleConfig, /"projectId":"anas-erp-staging-a25e1"/);
    assert.doesNotMatch(consoleConfig, /appCheckSiteKey/);
  } finally {
    await fs.rm(outDir, { recursive: true, force: true });
  }
});

test('includes App Check in the reverse-ledger console config only when a site key is supplied', async () => {
  const rootDir = path.resolve('.');
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anas-staging-hosting-appcheck-'));
  try {
    await buildStagingHosting({
      rootDir,
      outDir,
      env: {
        FIREBASE_STAGING_WEB_API_KEY: 'STAGING_PUBLIC_API_KEY',
        FIREBASE_STAGING_WEB_APP_ID: '1:123456:web:staging',
        FIREBASE_STAGING_APP_CHECK_SITE_KEY: 'STAGING_RECAPTCHA_SITE_KEY'
      }
    });
    const config = await fs.readFile(path.join(outDir, 'config.js'), 'utf8');
    assert.match(config, /"appCheckSiteKey":"STAGING_RECAPTCHA_SITE_KEY"/);
  } finally {
    await fs.rm(outDir, { recursive: true, force: true });
  }
});


test('live staging verification binds hosted ERP to the exact deployment SHA and r50 cache namespace', async () => {
  const rootDir = path.resolve('.');
  const workflow = await fs.readFile(
    path.join(rootDir, '.github/workflows/deploy-reverse-ledger-console-staging.yml'),
    'utf8'
  );
  assert.ok(workflow.includes('DEPLOY_SHA: ${{ github.sha }}'),
    'live verification must receive the exact GitHub deployment SHA');
  assert.ok(workflow.includes('short_sha="${DEPLOY_SHA:0:7}"'),
    'live verification must derive the build stamp from the deployment SHA');
  assert.ok(workflow.includes(
    'fetch_expect "/erp/" "exact deployed commit and r50 build stamp" "Build SHA: ${short_sha} | SW: r50 | Env: Staging"'
  ), 'live ERP HTML must prove the exact deployed commit and r50 build stamp');
  assert.ok(workflow.includes(
    'fetch_expect "/erp/sw.js" "r50 service-worker cache namespace" "const CACHE = \'anas-erp-v54-25-r50\';"'
  ), 'live service worker must prove the expected r50 cache namespace');
  assert.ok(workflow.includes(
    'fetch_expect "/erp/sales-report-engine.js" "sales report engine asset" "ANASSalesReports"'
  ), 'live staging verification must confirm the sales report engine is deployed');
  assert.ok(workflow.includes(
    'fetch_expect "/erp/sync/v42-prepared-recovery-runtime.mjs" "V42 PREPARED boot recovery runtime" "recoverPreparedMutationsOnBoot"'
  ), 'live ERP must prove the V42 PREPARED recovery module is served');
  assert.ok(workflow.includes(
    'fetch_expect "/erp/arabic-query-engine.js" "Arabic POS search collation" "Intl.Collator"'
  ), 'live ERP must prove the Arabic POS search engine is served');
});

test('staging-only AI conversation UI and per-account history are built without changing source index.html', async () => {
  const rootDir = path.resolve('.');
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anas-staging-ai-conversations-'));
  try {
    await buildStagingHosting({
      rootDir, outDir,
      env: {
        FIREBASE_STAGING_WEB_API_KEY: 'STAGING_PUBLIC_API_KEY',
        FIREBASE_STAGING_WEB_APP_ID: '1:123456:web:staging',
        GITHUB_SHA: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8091a'
      }
    });
    const source = await fs.readFile(path.join(rootDir, 'index.html'), 'utf8');
    const built = await fs.readFile(path.join(outDir, 'erp/index.html'), 'utf8');
    const helper = await fs.readFile(path.join(outDir, 'erp/core/ai-conversations.js'), 'utf8');
    assert.doesNotMatch(source, /anasAiConversationToolbar/,
      'canonical V42 source HTML must remain identical to the protected mainline blob');
    assert.ok(built.includes('https://anas-erp-openai-ai-staging.amin545677.workers.dev'),
      'Staging ERP must target its isolated AI Worker');
    assert.ok(built.includes("saved.replace('anas-erp-openai-ai.amin545677.workers.dev','anas-erp-openai-ai-staging.amin545677.workers.dev')"),
      'existing saved production Worker URLs must migrate to the Staging Worker');
    assert.ok(built.includes("if(data.service!=='anas-erp-openai-ai-staging'"),
      'Staging AI health validation must expect the isolated Worker service identity');
    assert.match(built, /id="anas-ai-request-lock"/, 'staging AI send handler must install a single-flight request guard');
    const lockScript = built.match(/<script id="anas-ai-request-lock">([\s\S]*?)<\/script>/)?.[1];
    assert.ok(lockScript, 'AI request lock script must be present in the built shell');
    const lockWindow = { askAnasBusinessAI: async () => { lockWindow.calls++; await Promise.resolve(); return true; }, calls: 0 };
    vm.runInNewContext(lockScript, { window: lockWindow });
    const firstLockCall = lockWindow.askAnasBusinessAI();
    const secondLockCall = lockWindow.askAnasBusinessAI();
    await Promise.all([firstLockCall, secondLockCall]);
    assert.equal(lockWindow.calls, 1, 'concurrent AI submissions must be collapsed to one active request');
    await lockWindow.askAnasBusinessAI();
    assert.equal(lockWindow.calls, 2, 'AI submission lock must release after the active request settles');
    assert.match(built, /class="anas-ai-conversation-tools"/, "built AI chat must retain the existing conversation controls container");
    assert.match(built, /id="anasAiConversationSelect"/, "saved conversation selector must remain available");
    assert.match(built, /ANASAIConversations\?\.create\(\)/, "new conversation action must remain wired");
    assert.match(built, /ANASAIConversations\?\.renameCurrent\(\)/, "rename action must remain wired");
    assert.match(built, /ANASAIConversations\?\.removeCurrent\(\)/, "delete action must remain wired");
    assert.match(built, /payload\.history=aiConversationStore\.history\(\)/);
    assert.match(built, /window\.ANASAIConversations\.complete\(answer,aiConversationTurn\)/);
    assert.ok(built.includes('const persistLocalAiTurn=async(answer)=>'), 'local AI answers must persist for authenticated users');
    assert.ok(built.includes('await persistLocalAiTurn(localResult.text)'), 'hybrid-engine answers must enter local conversation history');
    assert.doesNotMatch(built, /record\(question,localResult\.text\)/,
      'hybrid-engine local answer must be persisted exactly once by persistLocalAiTurn');
    assert.equal((built.match(/await persistLocalAiTurn\(localResult\.text\)/g) || []).length, 1,
      'hybrid-engine local turn must have one explicit persistence call');
    assert.match(built, /function anasAiAppendMessageWithoutPersistence\(/,
      'conversation UI rendering must not write messages a second time');
    assert.ok(built.includes('await persistLocalAiTurn(localAnswer)'), 'offline and no-gateway fallback answers must enter local conversation history');
    assert.match(built, /window\.renderCustomersDebts = renderCustomersDebts/);
    assert.match(built, /window\.renderCustomerDirectory = renderCustomerDirectory/);
    assert.match(built, /aiConversationStore\.uidFromToken\(firebaseIdToken\)/);
    assert.match(built, /تعذر استعادة سجل المحادثات من هذا الجهاز/,
      'local conversation storage failures must not prevent a cloud AI request');
    assert.match(built, /core\/ai-conversations\.js/);
    assert.match(helper, /index\('uid'\)\.getAll\(uidValue\)/);
    assert.doesNotMatch(helper, /conversation\.messages\s*=\s*conversation\.messages\.slice/, 'persisted conversation history must not be truncated');
    assert.match(helper, /selected=messages\.slice\(-12\)/, 'only the prompt context may be bounded independently of stored history');
    assert.match(helper, /remaining=16000/, 'prompt context must retain an explicit token-safe character budget');
    assert.match(helper, /const DB_NAME='anas_erp_ai_conversations_v1'/);
    assert.match(helper, /const stored=await list\(uidValue\)/, 'a failed IndexedDB read must not poison the active Firebase UID state');
    assert.match(helper, /uid='';items=\[\];currentId='';\s*const generation=\+\+loadGeneration;\s*const stored=await list\(uidValue\)/,
      'a failed account switch must clear the previous UID before the IndexedDB read');
    assert.match(helper, /async function begin\(question\)/);
    assert.match(helper, /async function complete\(answer,turn\)/, 'answer completion must retain its conversation-scoped turn token');
    assert.doesNotThrow(() => new Function(helper), 'conversation helper must parse as JavaScript');
  } finally {
    await fs.rm(outDir, { recursive: true, force: true });
  }
});

test('staging debt rollback preserves the monotonic local mutation sequence high-water mark', async () => {
  const builder = await fs.readFile(new URL('../scripts/build-staging-hosting.mjs', import.meta.url), 'utf8');
  assert.match(builder, /debtRollbackSequenceHighWater/);
  assert.match(builder, /anasLocalMutationSequence = Math\.max\(Number\(AppData\.anasLocalMutationSequence\) \|\| 0, debtRollbackSequenceHighWater\)/);
});


test('Staging AI snapshot excludes known cancelled invoices and labels local scope honestly', async () => {
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anas-ai-snapshot-scope-'));
  try {
    await buildStagingHosting({
      rootDir: path.resolve('.'),
      outDir,
      env: {
        FIREBASE_STAGING_WEB_API_KEY: 'STAGING_PUBLIC_API_KEY',
        FIREBASE_STAGING_WEB_APP_ID: '1:123456:web:staging'
      }
    });
    const erp = await fs.readFile(path.join(outDir, 'erp/index.html'), 'utf8');
    const start = erp.indexOf('function anasBuildBusinessSnapshot(){');
    const end = erp.indexOf('function anasAiAppendMessage', start);
    assert.ok(start >= 0 && end > start, 'built Staging snapshot builder must remain extractable');
    const helper = erp.slice(start, end) + '\nthis.buildSnapshot=anasBuildBusinessSnapshot;';
    const sandbox = {
      AppData: {
        invoices: [
          { total: 100, status: 'paid' },
          { total: 50, status: 'cancelled' },
          { total: 25, isCancelled: true },
          { total: 75, status: 'reversed' }
        ]
      },
      anasInventoryCostAggregateCents: () => ({ totalCentimes: 0, validRecords: 0, invalidRecords: 0 }),
      anasPurchaseCentsToCurrency: value => value / 100,
      anasPurchaseToCents: value => typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) : NaN,
      anasPurchaseLineTotalForRecordCents: () => 0,
      anasIsActiveSupplierRecord: supplier => !!(supplier && typeof supplier === 'object' &&
        !Array.isArray(supplier) && supplier.deleted !== true && supplier.isDeleted !== true &&
        supplier.archived !== true && String(supplier.name || '').trim())
    };
    vm.runInNewContext(helper, sandbox);
    const snapshot = sandbox.buildSnapshot();
    assert.equal(snapshot.totals.invoiceTotalsDZD, 100);
    assert.equal(snapshot.counts.invoices, 4);
    assert.equal(snapshot.counts.activeInvoices, 1);
    assert.equal(snapshot.counts.cancelledInvoices, 3);
    assert.equal(snapshot.source.serverVerified, false);
    assert.equal(snapshot.source.lastServerSyncAt, null);
    assert.equal(snapshot.scope.storeScoped, false);
    assert.equal(snapshot.scope.warehouseScoped, false);
    assert.match(snapshot.salesBasis, /not cash collected/);
  } finally {
    await fs.rm(outDir, { recursive: true, force: true });
  }
});


test('Staging response policy blocks iframe injection and embedded object execution', async () => {
  const config = JSON.parse(await fs.readFile(path.join(process.cwd(), 'firebase.staging.hosting.json'), 'utf8'));
  const allHeaders = config.hosting.headers.flatMap(row => row.headers || []);
  const csp = allHeaders.find(row => row.key.toLowerCase() === 'content-security-policy')?.value || '';
  const directives = new Map(csp.split(';').map(part => {
    const [name, ...values] = part.trim().split(/\s+/);
    return [name, values.join(' ')];
  }));
  assert.equal(directives.get('frame-src'), 'https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/', 'only the documented reCAPTCHA frames required by Firebase App Check may load');
  assert.doesNotMatch(directives.get('frame-src'), /\*/u, 'frame sources must never use wildcards');
  assert.equal(directives.get('frame-ancestors'), "'none'", 'ERP must not be embedded by another origin');
  assert.equal(directives.get('object-src'), "'none'", 'plugin/object embedding must be disabled');
  const html = await fs.readFile(path.join(process.cwd(), 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<iframe\b/i, 'canonical ERP shell must not depend on inline iframe markup');
});
