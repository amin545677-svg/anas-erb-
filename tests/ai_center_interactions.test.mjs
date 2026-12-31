import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../anas-erp-ui-safe-enhancements.css', import.meta.url), 'utf8');
const stagingBuilder = fs.readFileSync(new URL('../scripts/build-staging-hosting.mjs', import.meta.url), 'utf8');

function hasFunction(name) {
  return new RegExp('function\\s+' + name + '\\s*\\(').test(html);
}

test('AI Center actions resolve to implemented handlers', () => {
  for (const name of [
    'renderAiHub', 'switchAiTab', 'anasSetAiPrompt', 'triggerAiGeneration',
    'handleSmartAiUpload', 'openInvoiceOcr', 'askAnasBusinessAI',
    'anasNormalizeAiGatewayUrl', 'anasDownloadPdfText', 'anasAskAiAboutPdf'
  ]) assert.ok(hasFunction(name), 'Missing AI Center handler: ' + name);
  assert.match(html, /<input\b[^>]*type="file"[^>]*id="smartAiExcelUpload"/);
  assert.match(html, /id="anasAiAskBtn"[^>]*data-anas-ai-action="ask"/);
  assert.match(html, /data-anas-ai-action="generate"/);
  assert.match(html, /data-anas-ai-action="import"/);
  assert.match(html, /data-anas-ai-action="ocr"/);
});

test('AI Center delegated listeners bind after DOM readiness and are idempotent', () => {
  assert.ok(html.includes("body.addEventListener('click'"), 'click events must be delegated from persistent document.body');
  assert.ok(html.includes("body.addEventListener('change'"), 'file input changes must be delegated from persistent document.body');
  assert.ok(html.includes("dataset.anasAiActionsBound === '1'"), 'binding must be idempotent');
  assert.ok(html.includes("document.addEventListener('DOMContentLoaded', bindAnasAiCenterActions"), 'binding must wait for DOM readiness if body is not yet available');
  assert.ok(!html.includes('stopImmediatePropagation()'), 'delegation must not suppress the click before the target handler can run');
});

test('ChatGPT helper opens, closes, sends and has an offline local fallback', () => {
  assert.match(html, /fab\.addEventListener\('click',\s*openPanel\)/);
  assert.match(html, /close\.addEventListener\('click',\s*closePanel\)/);
  assert.match(html, /send\.addEventListener\('click',\s*async function/);
  assert.match(html, /!url\s*\|\|\s*!navigator\.onLine/);
  assert.match(html, /وضع محلي — تعذر الاتصال بالخادم/);
});

test('AI Center mobile layout hides the floating assistant while keeping the panel and navigation available', () => {
  assert.match(css, /\.sub-header-bar\s*\{[^}]*position:\s*relative\s*!important/s);
  assert.match(html, /#anasContextAiFab\{display:none!important;pointer-events:none!important\}/);
  assert.match(css, /#anasContextAiPanel\s*\{[^}]*z-index:\s*81\s*!important/s);
  assert.match(html, /onclick="openView\('ai-excel-hub'\)"/, 'home card must open AI Center');
  assert.match(html, /closeDrawer\(\); openView\('ai-excel-hub'\)/, 'sidebar item must open AI Center');
});

test('ERP script and stylesheet references are relative for the /erp/ deployment path', () => {
  const rootRelativeAssets = [...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["'](\/[^"']*)["']/gi)];
  assert.deepEqual(rootRelativeAssets.map(match => match[1]), [],
    'Found root-relative assets that can break below /erp/: ' + rootRelativeAssets.map(match => match[1]).join(', '));
});

test('Excel header analysis is local while PDF analysis retains its separate persisted-auth guard', () => {
  assert.match(html, /window\.anasGetFirebaseIdToken=async function\(timeoutMs=8000\)/);
  assert.match(html, /await firebasePersistenceReady;/, 'anonymous sign-in must wait for LOCAL persistence initialization');
  assert.match(html, /firebasePersistenceReady=auth\.setPersistence\(window\.firebase\.auth\.Auth\.Persistence\.LOCAL\)/, 'Firebase LOCAL persistence must be awaited by the AI auth helper');
  assert.match(html, /auth\.onAuthStateChanged\(u=>finish\(resolve,u\|\|null\)/);
  assert.match(html, /let resolvedUser=await new Promise/, 'Firebase auth state must remain assignable when anonymous sign-in creates the first user');
  assert.match(html, /auth\.signInAnonymously\(\)/, 'cloud AI should obtain a persisted anonymous Firebase identity when no user is signed in');
  assert.match(html, /المصادقة المجهولة غير مفعّلة في مشروع Firebase/, 'disabled anonymous provider must produce an actionable setup message');
  assert.match(html, /انتهت مهلة استعادة جلسة Firebase/);
  const start = html.indexOf('function showSmartImportPreview');
  const end = html.indexOf('function clearAllSalesInvoices', start);
  assert.ok(start >= 0 && end > start, 'smart import preview must remain available');
  const importSource = html.slice(start, end);
  assert.match(importSource, /smartImportAiAnalyze['"]\)\.click\(\)/, 'local header analysis must run automatically');
  assert.doesNotMatch(importSource, /anasGetFirebaseIdToken|Authorization:\s*['"]Bearer/);
  assert.match(html, /const firebaseIdToken=await window\.anasGetFirebaseIdToken\(\)/, 'PDF analysis may use its own persisted-auth guard');
});


test('cloud AI creates an anonymous Firebase session when ERP is used without manual sign-in', async () => {
  const start = html.indexOf('window.anasGetFirebaseIdToken=async function(timeoutMs=8000)');
  const end = html.indexOf('// Restore Firebase\'s persisted state', start);
  assert.ok(start >= 0 && end > start, 'Firebase token helper must be isolatable');
  const helper = html.slice(start, end);
  let anonymousCalls = 0;
  const user = { getIdToken: async () => 'signed-firebase-id-token' };
  const auth = {
    currentUser: null,
    onAuthStateChanged(callback) { callback(null); return () => {}; },
    signInAnonymously: async () => { anonymousCalls++; auth.currentUser = user; return { user }; }
  };
  const window = {};
  vm.runInNewContext(helper, { window, auth, anonymousSignInPromise: null, firebasePersistenceReady: Promise.resolve(), setTimeout, clearTimeout, Error, String, Number });
  assert.equal(await window.anasGetFirebaseIdToken(), 'signed-firebase-id-token');
  assert.equal(anonymousCalls, 1, 'anonymous sign-in must be attempted exactly once');
  const concurrentAuth = {
    currentUser: null,
    onAuthStateChanged(callback) { callback(null); return () => {}; },
    signInAnonymously: async () => {
      anonymousCalls++;
      await new Promise(resolve => setTimeout(resolve, 10));
      concurrentAuth.currentUser = user;
      return { user };
    }
  };
  const concurrentWindow = {};
  vm.runInNewContext(helper, { window: concurrentWindow, auth: concurrentAuth, anonymousSignInPromise: null, firebasePersistenceReady: Promise.resolve(), setTimeout, clearTimeout, Error, String, Number });
  const beforeConcurrent = anonymousCalls;
  const tokens = await Promise.all([concurrentWindow.anasGetFirebaseIdToken(), concurrentWindow.anasGetFirebaseIdToken()]);
  assert.deepEqual(tokens, ['signed-firebase-id-token', 'signed-firebase-id-token']);
  assert.equal(anonymousCalls - beforeConcurrent, 1, 'concurrent requests must share one anonymous sign-in');

  const signedInUser = { getIdToken: async () => 'existing-user-token' };
  let forbiddenAnonymousCalls = 0;
  const signedInAuth = {
    onAuthStateChanged(callback) { callback(signedInUser); return () => {}; },
    signInAnonymously: async () => { forbiddenAnonymousCalls++; throw new Error('must not replace existing user'); }
  };
  const signedInWindow = {};
  vm.runInNewContext(helper, { window: signedInWindow, auth: signedInAuth, anonymousSignInPromise: null, firebasePersistenceReady: Promise.resolve(), setTimeout, clearTimeout, Error, String, Number });
  assert.equal(await signedInWindow.anasGetFirebaseIdToken(), 'existing-user-token');
  assert.equal(forbiddenAnonymousCalls, 0, 'existing authenticated users must never be replaced by anonymous sessions');

  const disabledAuth = {
    onAuthStateChanged(callback) { callback(null); return () => {}; },
    signInAnonymously: async () => { const error = new Error('provider disabled'); error.code = 'auth/operation-not-allowed'; throw error; }
  };
  const disabledWindow = {};
  vm.runInNewContext(helper, { window: disabledWindow, auth: disabledAuth, anonymousSignInPromise: null, firebasePersistenceReady: Promise.resolve(), setTimeout, clearTimeout, Error, String, Number });
  await assert.rejects(disabledWindow.anasGetFirebaseIdToken(), /المصادقة المجهولة غير مفعّلة/);
});

test('Excel and PDF parsers are bundled locally and not loaded from runtime CDNs', () => {
  assert.match(html, /src="\.\/vendor\/xlsx\/xlsx\.full\.min\.js"/);
  assert.match(html, /src="\.\/vendor\/pdfjs\/pdf\.min\.js"/);
  assert.match(html, /new URL\('\.\/vendor\/pdfjs\/pdf\.worker\.min\.js'/);
  assert.doesNotMatch(html, /cdn\.sheetjs\.com|cdn\.jsdelivr\.net\/npm\/xlsx|cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js/);
  assert.match(html, /مطابقة الأعمدة/);
  assert.match(html, /تحليل الأعمدة محلياً دون اتصال/);
  assert.match(html, /ANAS_ERP_PRE_IMPORT_BACKUP_V1/);
});

test('store movement report toolbar wraps on mobile without vertically breaking action labels', () => {
  assert.match(css, /#anasReportToolbar\s*\{[^}]*display:\s*flex\s*!important[^}]*flex-wrap:\s*wrap\s*!important/s);
  assert.match(css, /#anasReportToolbar button\s*\{[^}]*flex:\s*0 0 auto\s*!important[^}]*white-space:\s*nowrap\s*!important/s);
});

test('AI Center auto-runs local inventory valuation and accepts unitless Arabic sale commands', () => {
  const start = html.indexOf('function anasPrepareNaturalLanguageDraft()');
  const end = html.indexOf('function anasConvertNaturalDraftToSale(form)', start);
  assert.ok(start >= 0 && end > start, 'natural-language sales parser must be present');
  const parser = html.slice(start, end);
  assert.ok(parser.includes("const qtyMatch=raw.match(new RegExp('(?:بيع|شراء|اشتر|أضف|اضف|كمية|عدد|بكمية)"), 
    'quantity extraction must accept a numeric quantity without a unit word');
  assert.ok(parser.includes('بسعر') && parser.includes('للعميل'));
  const openStart = html.indexOf('function openView(viewName');
  const openEnd = html.indexOf('function old_openQuickSale', openStart);
  assert.ok(openStart >= 0 && openEnd > openStart);
  const open = html.slice(openStart, openEnd);
  assert.ok(open.includes("if(viewName === 'ai-excel-hub')") && open.includes('anasRunLocalBusinessAudit()'));
  assert.ok(html.includes('stockCost,stockSell'));
  assert.ok(html.includes('قيمة المخزون بسعر الشراء'));
  assert.ok(html.includes('قيمة المخزون بسعر البيع'));
  assert.ok(html.includes('max-height: 85dvh') && html.includes('overflow-y: auto'));
});

test('smart uploads enforce 2MB spreadsheets, 10MB media and a 50-per-day quota before reading bytes', () => {
  const start = html.indexOf('async function handleSmartAiUpload(e)');
  const end = html.indexOf('async function anasExtractPdfText(file)', start);
  assert.ok(start >= 0 && end > start, 'smart upload handler must remain isolatable');
  const upload = html.slice(start, end);
  assert.match(upload, /file\.size > 2 \* 1024 \* 1024/);
  assert.match(upload, /file\.size > 10 \* 1024 \* 1024/);
  assert.match(upload, /createDailyImportQuota\(window\.localStorage, \{ limit: 50 \}\)/);
  assert.match(upload, /quotaState\.allowed/);
  assert.match(html, /const maxBytes=10\*1024\*1024/);
});

test('AI conversation toolbar wraps safely on narrow screens and prevents control collisions', () => {
  assert.match(html, /#aiHubTabContent \.anas-ai-conversation-tools\s*\{[^}]*display:flex\s*!important[^}]*flex-wrap:wrap\s*!important/s);
  assert.match(html, /#aiHubTabContent \.anas-ai-conversation-tools select\s*\{[^}]*min-width:0\s*!important/s);
  assert.match(html, /#aiHubTabContent \.anas-ai-conversation-tools button\s*\{[^}]*overflow-wrap:anywhere/s);
  assert.match(html, /class="anas-ai-conversation-tools"/);
});

test('AI Center is organized as one responsive workspace with four working areas', () => {
  for (const tab of ['overview', 'assistant', 'documents', 'insights']) {
    assert.match(html, new RegExp('data-ai-workspace-tab="' + tab + '"'));
    assert.match(html, new RegExp('data-ai-workspace-panel="' + tab + '"'));
  }
  assert.match(html, /function anasAiShowWorkspaceTab\(tabKey, button\)/);
  assert.match(html, /aria-pressed/);
  assert.match(html, /anasAiShowWorkspaceTab\('assistant'\);anasSetAiPrompt/);
  assert.match(html, /--mp-card/);
  assert.match(html, /prefers-reduced-motion:reduce/);
  for (const id of ['anasAiQuestion','anasAiAskBtn','anasAiShareContext','smartAiExcelUpload','smartAiPdfUpload','smartPdfExtractText','anasAiExecutiveMetrics','anasAiMorningBrief','anasAiProactiveInsights']) {
    assert.ok(html.includes('id="' + id + '"'), 'Missing preserved AI Center integration point: ' + id);
  }
});

test('AI Center workspace navigation changes panels without rebuilding or losing entered content', () => {
  const start = html.indexOf('function anasAiShowWorkspaceTab(tabKey, button)');
  const end = html.indexOf('function renderAiHub()', start);
  assert.ok(start >= 0 && end > start, 'workspace navigation function must be independently testable');
  const source = html.slice(start, end);
  assert.match(source, /panel\.hidden = panel\.getAttribute\('data-ai-workspace-panel'\) !== tabKey/);
  assert.match(source, /setAttribute\('aria-pressed'/);
  assert.doesNotMatch(source, /innerHTML|replaceChildren|renderAiHub/);
});

test('write-intent gate executes before explicit Firebase account token acquisition', () => {
  const start = html.indexOf('async function askAnasBusinessAI()');
  const end = html.indexOf('// Load the vendored SheetJS', start);
  assert.ok(start >= 0 && end > start, 'chat request path must be independently inspectable');
  const source = html.slice(start, end);
  const engineGuard = source.indexOf('const localEngine=window.ANASHybridAI');
  const localGate = source.indexOf('localEngine.answer(question,window.AppData||AppData)');
  const failClosed = source.indexOf("if(!localEngine||typeof localEngine.answer!=='function')");
  const localCatch = source.indexOf('catch(localError)');
  const cloudToken = source.indexOf('window.anasGetAuthenticatedAiIdToken(12000)');
  assert.ok(engineGuard >= 0 && failClosed > engineGuard && localGate > failClosed, 'local engine must be checked and invoked before cloud escalation');
  assert.ok(localCatch > localGate && cloudToken > localCatch, 'local engine exceptions must stop before any cloud token request');
  assert.ok(source.includes('localResult.requiresConfirmation'));
  assert.ok(!source.includes('window.anasGetFirebaseIdToken'), 'AI must not create an anonymous cloud session');
  assert.ok(html.includes('ANASHybridAI.formatMoney'));
  assert.ok(html.includes('ملخص محلي من AppData'));
});
test('AI Center quick authentication is available without making the local assistant depend on it', () => {
  for (const value of [
    'id="anasAiQuickAuthPanel"',
    'id="anasAiQuickEmail"',
    'id="anasAiQuickPassword"',
    'window.anasAiQuickEmailLogin=async function(email,password)',
    'window.anasAiGetAuthState=function()',
    'window.anasAiUpdateAuthPanel',
    'window.anasGetAuthenticatedAiIdToken=async function(timeoutMs=8000)',
    'resolvedUser.isAnonymous'
  ]) assert.ok(html.includes(value), 'Missing AI quick-auth contract: ' + value);
});
test('cloud AI fails closed when the local safety engine is unavailable or throws', () => {
  const start = html.indexOf('async function askAnasBusinessAI()');
  const end = html.indexOf('// Load the vendored SheetJS', start);
  assert.ok(start >= 0 && end > start, 'chat request path must be independently inspectable');
  const source = html.slice(start, end);
  const guard = source.indexOf("if(!localEngine||typeof localEngine.answer!=='function')");
  const catchGuard = source.indexOf('catch(localError)');
  const cloudPath = source.indexOf('anasNormalizeAiGatewayUrl(localStorage.getItem');
  const tokenPath = source.indexOf('window.anasGetAuthenticatedAiIdToken(12000)');
  assert.ok(guard >= 0 && guard < cloudPath, 'missing local engine must stop before cloud URL handling');
  assert.ok(catchGuard > guard && catchGuard < cloudPath, 'local engine exceptions must stop before cloud URL handling');
  assert.ok(tokenPath > catchGuard, 'Firebase token acquisition must remain after both fail-closed guards');
  assert.match(source, /لم يُرسل السؤال إلى أي خدمة سحابية/);
});


test('AI event stream accepts fragmented CRLF and multiline SSE data, but only completes on DONE', async () => {
  const start = html.indexOf('async function anasAiReadEventStream(response,onDelta)');
  const end = html.indexOf('\n        // Ephemeral in-memory cache', start);
  assert.ok(start >= 0 && end > start, 'stream reader must remain independently testable');
  const helper = html.slice(start, end);
  const readStream = vm.runInNewContext(helper + '\nanasAiReadEventStream', { TextDecoder });
  const payload = 'data: {"delta":"مرحبا "}\r\n\r\ndata: {"delta":\n' +
    'data: "بك"}\r\n\r\ndata: [DONE]\r\n\r\n';
  const bytes = new TextEncoder().encode(payload);
  const chunks = [bytes.slice(0, 13), bytes.slice(13, 31), bytes.slice(31, 55), bytes.slice(55)];
  let index = 0;
  const updates = [];
  const response = { body: { getReader: () => ({
    async read() { return index < chunks.length ? { done: false, value: chunks[index++] } : { done: true }; },
    releaseLock() {}, async cancel() {}
  }) } };
  const answer = await readStream(response, value => updates.push(value));
  assert.equal(answer, 'مرحبا بك');
  assert.deepEqual(updates, ['مرحبا ', 'مرحبا بك']);
});

test('AI event stream rejects a partial answer when the DONE marker is missing', async () => {
  const start = html.indexOf('async function anasAiReadEventStream(response,onDelta)');
  const end = html.indexOf('\n        // Ephemeral in-memory cache', start);
  const readStream = vm.runInNewContext(html.slice(start, end) + '\nanasAiReadEventStream', { TextDecoder });
  const bytes = new TextEncoder().encode('data: {"delta":"إجابة مبتورة"}\n\n');
  let index = 0, cancelled = false;
  const response = { body: { getReader: () => ({
    async read() { return index++ === 0 ? { done: false, value: bytes } : { done: true }; },
    releaseLock() {}, async cancel() { cancelled = true; }
  }) } };
  await assert.rejects(readStream(response), /قبل علامة الاكتمال/);
  assert.equal(cancelled, false, 'normal EOF is detected as incomplete without an active reader error');
});

test('AI event stream surfaces worker errors even after receiving a text delta', async () => {
  const start = html.indexOf('async function anasAiReadEventStream(response,onDelta)');
  const end = html.indexOf('\n        // Ephemeral in-memory cache', start);
  const readStream = vm.runInNewContext(html.slice(start, end) + '\nanasAiReadEventStream', { TextDecoder });
  const bytes = new TextEncoder().encode('data: {"delta":"جزء"}\n\ndata: {"error":"upstream failed"}\n\ndata: [DONE]\n\n');
  let index = 0, cancelled = false;
  const response = { body: { getReader: () => ({
    async read() { return index++ === 0 ? { done: false, value: bytes } : { done: true }; },
    releaseLock() {}, async cancel() { cancelled = true; }
  }) } };
  await assert.rejects(readStream(response), /upstream failed/);
  assert.equal(cancelled, true);
});

test('AI business snapshot marks missing supplier balances as incomplete instead of zero', () => {
  const start = html.indexOf('function anasBuildBusinessSnapshot(){');
  const end = html.indexOf('\n        function anasAiAppendMessage', start);
  assert.ok(start >= 0 && end > start, 'business snapshot helper must remain independently testable');
  const helper = html.slice(start, end);
  const context = {
    AppData: { suppliers: [{ name: 'مورد مكتمل', balance: 1250 }, { name: 'مورد بلا رصيد مسجل' }] },
    anasInventoryCostAggregateCents: () => ({ totalCentimes: 0, validRecords: 0, invalidRecords: 0 }),
    anasPurchaseCentsToCurrency: value => value / 100,
    anasPurchaseToCents: value => typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) : NaN,
    anasPurchaseLineTotalForRecordCents: () => 0
  };
  const buildSnapshot = vm.runInNewContext(helper + '\nanasBuildBusinessSnapshot', context);
  const snapshot = buildSnapshot();
  assert.equal(snapshot.totals.supplierDebtsDZD, null);
  assert.equal(snapshot.dataQuality.supplierDebtsDZD.validRecords, 1);
  assert.equal(snapshot.dataQuality.supplierDebtsDZD.invalidRecords, 1);
  assert.equal(snapshot.dataQuality.hasIncompleteFinancialData, true);
});

test('offline AI fallback labels partial financial summaries and reports missing records', () => {
  const start = html.indexOf('function anasAiLocalFallback(question)');
  const end = html.indexOf('\n        async function askAnasBusinessAI', start);
  assert.ok(start >= 0 && end > start, 'local fallback helper must remain independently testable');
  const helper = html.slice(start, end);
  const insights = {
    totalDebt: 1000, debtCoverage: { complete: false, invalidRecords: 2, totalRecords: 5 },
    lowStock: [], todayRows: [{}], sales: 2000, salesCoverage: { complete: false, invalidRecords: 1 },
    profit: 500, profitCount: 1, profitCoverage: { complete: false, invalidRecords: 1 }, cash: null
  };
  const data = {};
  const context = {
    window: { AppData: data, ANASHybridAI: { insights: () => insights, formatMoney: value => 'مبلغ-' + value } },
    AppData: data
  };
  const fallback = vm.runInNewContext(helper + '\nanasAiLocalFallback', context);
  const answer = fallback('ملخص مالي');
  assert.match(answer, /الديون المؤكدة \(جزئية\)/);
  assert.match(answer, /2 من أصل 5 عميل/);
  assert.match(answer, /المبيعات المؤكدة \(جزئية\)/);
  assert.match(answer, /إجمالي 1 فاتورة/);
  assert.match(answer, /صافي الربح المسجل \(جزئي\)/);
  assert.match(answer, /1 فاتورة بلا ربح صالح/);
});



test('streaming AI message factory declares and returns one mutable content node', () => {
  const start = html.indexOf('function anasAiCreateStreamingMessage()');
  const end = html.indexOf('async function anasAiReadEventStream', start);
  assert.ok(start >= 0 && end > start, 'streaming message factory must remain independently inspectable');
  const source = html.slice(start, end);
  assert.equal((source.match(/\bconst\s+content\b/g) || []).length, 1,
    'streaming message factory must not redeclare its content binding');
  assert.match(source, /item\.appendChild\(content\)/);
  assert.match(source, /return \{content,log\}/);
});

test('Staging AI streams standard text chat and keeps web research opt-in', () => {
  assert.ok(stagingBuilder.includes("payload.stream=!webSearch&&outputFormat==='text';"),
    'ordinary text chat must use the already-supported SSE transport; web research and workbooks remain non-streaming');
  assert.ok(stagingBuilder.includes("'<input id=\"anasAiWebSearch\" type=\"checkbox\">'"),
    'web search must remain an explicit opt-in rather than consuming web-search calls by default');
  assert.ok(stagingBuilder.includes("anas-erp-openai-ai-staging.amin545677.workers.dev"),
    'Staging build must use the isolated AI Worker hostname');
  assert.ok(stagingBuilder.includes("saved.replace(") && stagingBuilder.includes("productionAiWorkerHost") && stagingBuilder.includes("stagingAiWorkerHost"),
    'Staging build must migrate the previous saved production Worker URL to the isolated Worker');
  assert.ok(stagingBuilder.includes("anasAiStopBtn") && stagingBuilder.includes("window.__anasAiAbortController"),
    'Staging AI Center must expose a real stop-generation action wired to AbortController');
  assert.ok(stagingBuilder.includes("activeInvoices=invoices.filter(") && stagingBuilder.includes("serverVerified:false"),
    'Staging AI context must exclude known cancelled invoices and disclose its unverified local source');
});
