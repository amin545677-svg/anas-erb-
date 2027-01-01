import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import { execFileSync } from 'node:child_process';

const PROJECT_ID = 'anas-erp-staging-a25e1';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ERP_FILES = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'anas-erp-ui-safe-enhancements.css',
  'ai-excel-import-ui.js',
  'ai-excel-import-ui.css',
  'anas-pos-floating-cart.js',
  'anas-live-status.js',
  'anas-pos-floating-cart.css',
  'arabic-query-engine.js',
  'expense-ledger-runtime.js',
  'cashbox-readonly-ledger.js',
  'customer-debt-protection.js',
  'customer-directory-ui.js',
  'supplier-account-statement.js',
  'warehouse-transfer-audit.js',
  'truck-warehouse-reconciliation.js',
  'fleet/truck-settlement-engine.mjs',
  'fleet/truck-runtime.mjs',
  'printing/arabic-escpos-engine.js',
  'icons/icon.svg',
  'reverse-ledger/reverse-ledger.js',
  'reverse-ledger/reverse-ledger-modal.js',
  'reverse-ledger/settlement-allocation-modal.js',
  'storage/android-resilient-storage.js',
  'core/ai-operations-engine.js',
  'core/ai-hybrid-engine.js',
  'core/ai-conversations.js',
  'core/i18n.js',
  'core/pos-quick-sale-transaction-bridge.js',
  'sales-report-engine.js',
  'micro-pos-core.js',
  'pos/micro-pos-engine.mjs',
  'pos/micro-pos-deep-core.mjs',
  'pos/advanced-financial-engine.mjs',
  'sync/mutation_queue_orchestrator.mjs',
  'sync/mutation_reconciliation.mjs',
  'sync/mutation_capture.mjs',
  'sync/mutation_keys.mjs',
  'sync/firebase_snapshot_transport.mjs',
  'sync/v42_runtime_installer.mjs',
  'sync/v42_runtime_bootstrap.mjs',
  'sync/v42_transactional_bridge.mjs',
  'sync/v42-prepared-recovery-runtime.mjs',
  'core/sovereign-kernel.mjs',
  'safe-update-ui.js'
];

function assertInlineClassicScriptsParse(html) {
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let scriptIndex = 0;
  for (const match of html.matchAll(scriptPattern)) {
    const attributes = match[1] || '';
    if (/\bsrc\s*=/i.test(attributes)) continue;
    const typeMatch = attributes.match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
    const type = (typeMatch?.[1] || '').toLowerCase();
    if (type && type !== 'text/javascript' && type !== 'application/javascript') continue;
    const source = match[2] || '';
    try {
      new vm.Script(source, { filename: 'erp/index.html:inline-script-' + scriptIndex });
    } catch (error) {
      const detail = error?.stack || error?.message || String(error);
      throw new Error('Staging ERP inline classic script #' + scriptIndex +
        ' has invalid JavaScript. Parser detail: ' + detail);
    }
    scriptIndex++;
  }
  if (scriptIndex === 0) throw new Error('Staging ERP shell contains no inline classic scripts to validate');
}

function insertBeforeDocumentHeadClose(html, markup) {
  const headClose = html.indexOf('</head>');
  const bodyOpen = html.indexOf('<body');
  if (headClose < 0 || bodyOpen < 0 || headClose > bodyOpen) {
    throw new Error('Could not locate the actual document head boundary');
  }
  return html.slice(0, headClose) + markup + html.slice(headClose);
}

function insertBeforeLastDocumentTag(html, closingTag, markup) {
  const index = html.lastIndexOf(closingTag);
  const bodyOpen = html.indexOf('<body');
  if (index < 0 || (closingTag === '</body>' && (bodyOpen < 0 || index < bodyOpen))) {
    throw new Error('Could not find the actual document closing tag: ' + closingTag);
  }
  return html.slice(0, index) + markup + html.slice(index);
}

async function copyRelative(rootDir, outDir, relativePath) {
  const source = path.join(rootDir, relativePath);
  const destination = path.join(outDir, relativePath);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.copyFile(source, destination);
}

function requirePublicValue(env, name) {
  const value = typeof env[name] === 'string' ? env[name].trim() : '';
  if (!value || value.length > 512) throw new Error('Missing or invalid staging web config: ' + name);
  return value;
}

export async function buildStagingHosting(options = {}) {
  const rootDir = path.resolve(options.rootDir || ROOT);
  const outDir = path.resolve(options.outDir || path.join(rootDir, 'staging-site'));
  const env = options.env || process.env;
  const buildSha = String(env.ANAS_BUILD_SHA || env.GITHUB_SHA || 'local').trim().slice(0, 7);
  if (!/^(?:[0-9a-f]{7}|local)$/i.test(buildSha)) throw new Error('Staging build SHA must be seven hexadecimal characters or local');
  const apiKey = requirePublicValue(env, 'FIREBASE_STAGING_WEB_API_KEY');
  const appId = requirePublicValue(env, 'FIREBASE_STAGING_WEB_APP_ID');
  const siteKey = typeof env.FIREBASE_STAGING_APP_CHECK_SITE_KEY === 'string'
    ? env.FIREBASE_STAGING_APP_CHECK_SITE_KEY.trim()
    : '';
  if (siteKey.length > 512) throw new Error('Invalid optional staging App Check site key');

  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });

  // Bundle the pinned Firebase compat SDK locally; the ERP shell must not depend on gstatic CDN availability.
  const firebaseBundle = path.join(outDir, 'erp/vendor/firebase/firebase-compat.js');
  await fs.mkdir(path.dirname(firebaseBundle), { recursive: true });
  await esbuild({
    entryPoints: [path.join(rootDir, 'staging/firebase-compat-entry.js')],
    outfile: firebaseBundle,
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: ['es2018'],
    minify: true,
    legalComments: 'none'
  });

  // Vendor pinned parsers and OCR runtime into the ERP's local PWA scope.
  for (const [sourceRelative, destinationRelative] of [
    ['vendor/xlsx/xlsx.full.min.js', 'vendor/xlsx/xlsx.full.min.js'],
    ['node_modules/pdfjs-dist/legacy/build/pdf.min.js', 'vendor/pdfjs/pdf.min.js'],
    ['node_modules/pdfjs-dist/legacy/build/pdf.worker.min.js', 'vendor/pdfjs/pdf.worker.min.js'],
    ['node_modules/tesseract.js/dist/tesseract.min.js', 'vendor/tesseract/tesseract.min.js'],
    ['node_modules/tesseract.js/dist/worker.min.js', 'vendor/tesseract/worker.min.js']
  ]) {
    const source = path.join(rootDir, sourceRelative);
    const destination = path.join(outDir, 'erp', destinationRelative);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.copyFile(source, destination);
  }
  const coreDir = path.join(rootDir, 'node_modules/tesseract.js-core');
  const stagedCoreDir = path.join(outDir, 'erp/vendor/tesseract/core');
  await fs.mkdir(stagedCoreDir, { recursive: true });
  for (const file of ['tesseract-core.wasm.js','tesseract-core-simd.wasm.js','tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js']) {
    await fs.copyFile(path.join(coreDir,file),path.join(stagedCoreDir,file));
  }
  async function findTrainedData(dir, language) {
    for (const entry of await fs.readdir(dir,{withFileTypes:true})) {
      const candidate=path.join(dir,entry.name);
      if(entry.isDirectory()){const found=await findTrainedData(candidate,language);if(found)return found;}
      else if(entry.name===language+'.traineddata.gz')return candidate;
    }
    return null;
  }
  for (const language of ['ara','eng','fra']) {
    const trainedData=await findTrainedData(path.join(rootDir,'node_modules/@tesseract.js-data',language),language);
    if(!trainedData)throw new Error('Missing pinned Tesseract language data: '+language);
    const destination=path.join(outDir,'erp/vendor/tesseract/lang',language+'.traineddata.gz');
    await fs.mkdir(path.dirname(destination),{recursive:true});
    await fs.copyFile(trainedData,destination);
  }

  // Full ERP/POS app is isolated below /erp/, including its own PWA scope and offline assets.
  for (const relativePath of ERP_FILES) await copyRelative(rootDir, path.join(outDir, 'erp'), relativePath);
  // The inlined runtime resolves this sibling import from /erp/index.html.
  await fs.copyFile(path.join(rootDir, 'fleet/fleet-audit-bridge.mjs'),
    path.join(outDir, 'erp/fleet-audit-bridge.mjs'));

  const erpIndexPath = path.join(outDir, 'erp', 'index.html');
  // Apply the search-first POS layout to the isolated Staging copy only; never rewrite source/main HTML.
  execFileSync(process.execPath, [path.join(rootDir, 'scripts/apply-pos-reference-ui.mjs'), erpIndexPath], { cwd: rootDir, stdio: 'inherit' });
  const erpHtml = await fs.readFile(erpIndexPath, 'utf8');
  // Firebase responsive CSS must remain a live style element in the actual document head.
  const responsiveStyle = '<style id="anas-firebase-mobile-layout-v3">';
  const responsiveStyleCount = erpHtml.split(responsiveStyle).length - 1;
  const responsiveStylePosition = erpHtml.indexOf(responsiveStyle);
  const sourceHeadStart = erpHtml.indexOf('<head');
  const sourceHeadEnd = erpHtml.indexOf('</head>');
  if (responsiveStyleCount !== 1 || responsiveStylePosition <= sourceHeadStart ||
      responsiveStylePosition >= sourceHeadEnd ||
      erpHtml.includes('&lt;style id="anas-firebase-mobile-layout-v3">')) {
    throw new Error('Firebase responsive CSS must exist exactly once as a live style element in the source ERP document head');
  }
  const configPattern = /const firebaseConfig=\{[^;]*\};/g;
  const matches = erpHtml.match(configPattern) || [];
  if (matches.length !== 1 || !/projectId:"anas-erb"/.test(matches[0])) {
    throw new Error('Expected exactly one canonical production Firebase config in the ERP shell; refusing an ambiguous staging rewrite');
  }
  const firebaseConfig = {
    apiKey,
    authDomain: PROJECT_ID + '.firebaseapp.com',
    projectId: PROJECT_ID,
    appId
  };
  let stagedHtml = erpHtml.replace(configPattern, 'const firebaseConfig=' + JSON.stringify(firebaseConfig) + ';');

  // Apply reviewed staging-only runtime hotfixes to the generated shell. The
  // canonical V42 source index.html remains immutable and is audited by SHA.
  const replaceStagingOnce = (source, before, after, label, expected = 1) => {
    const count = source.split(before).length - 1;
    if (count !== expected) throw new Error('Staging hotfix anchor mismatch (' + label + '): ' + count);
    return source.split(before).join(after);
  };

  // The Staging UI must never route AI requests to the shared production Worker.
  const productionAiWorkerHost = 'anas-erp-openai-ai.amin545677.workers.dev';
  const stagingAiWorkerHost = 'anas-erp-openai-ai-staging.amin545677.workers.dev';
  stagedHtml = replaceStagingOnce(stagedHtml,
    "if(u.hostname.toLowerCase()!=='" + productionAiWorkerHost + "')",
    "if(u.hostname.toLowerCase()!=='" + stagingAiWorkerHost + "')",
    'Staging AI Worker host allowlist');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "throw new Error('يُسمح فقط ببوابة ANAS ERP AI الرسمية: " + productionAiWorkerHost + ".');",
    "throw new Error('يُسمح فقط ببوابة ANAS ERP AI الرسمية: " + stagingAiWorkerHost + ".');",
    'Staging AI Worker validation message');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "if(data.service!=='anas-erp-openai-ai'||typeof data.configured!=='boolean')",
    "if(data.service!=='anas-erp-openai-ai-staging'||typeof data.configured!=='boolean')",
    'Staging AI Worker health service identity');
  const productionAiFallbackAnchor = "const fallback='https://" + productionAiWorkerHost + "';try{const saved=(localStorage.getItem(ANAS_AI_GATEWAY_KEY)||'').trim();const url=anasNormalizeAiGatewayUrl(saved||fallback);";
  const stagingAiFallbackReplacement = "const fallback='https://" + stagingAiWorkerHost + "';try{const saved=(localStorage.getItem(ANAS_AI_GATEWAY_KEY)||'').trim();const migrated=saved.replace('" + productionAiWorkerHost + "','" + stagingAiWorkerHost + "');const url=anasNormalizeAiGatewayUrl(migrated||fallback);";
  stagedHtml = replaceStagingOnce(stagedHtml, productionAiFallbackAnchor, stagingAiFallbackReplacement, 'Staging AI Worker fallback and saved URL migration');

  // Staging AI Center: stop-generation control and accurate local sales context.
  const aiAskButtonAnchor = '<button id="anasAiAskBtn" type="button" class="anas-ai-primary-button" data-anas-ai-action="ask">إرسال السؤال إلى Anas AI</button>';
  const aiAskButtonWithStop = aiAskButtonAnchor + '<button id="anasAiStopBtn" type="button" class="anas-ai-secondary-button" style="display:none;border-color:#b91c1c;color:#b91c1c;" aria-label="إيقاف التوليد" onclick="window.__anasAiStopRequested=true;if(window.__anasAiAbortController)window.__anasAiAbortController.abort()">⏹ إيقاف التوليد</button>';
  stagedHtml = replaceStagingOnce(stagedHtml, aiAskButtonAnchor, aiAskButtonWithStop, 'AI Center stop-generation button');
  const aiRequestSetupAnchor = `let timer=null;
            try{
                const controller=new AbortController();
                timer=setTimeout(()=>controller.abort(),45000);`;
  const aiRequestSetupReplacement = `let timer=null;let activeController=null;window.__anasAiStopRequested=false;
            try{
                const controller=new AbortController();activeController=controller;window.__anasAiAbortController=controller;const stopButton=document.getElementById('anasAiStopBtn');if(stopButton)stopButton.style.display='inline-flex';
                timer=setTimeout(()=>controller.abort(),45000);`;
  stagedHtml = replaceStagingOnce(stagedHtml, aiRequestSetupAnchor, aiRequestSetupReplacement, 'AI Center stop-controller setup');
  stagedHtml = replaceStagingOnce(stagedHtml, 'window.__anasAiStopRequested=false;', "window.__anasAiStopRequested=false;window.__anasAiLastRequestId='';", 'AI request ID reset');
  stagedHtml = replaceStagingOnce(stagedHtml, "if(event&&event.error)throw new Error(String(event.error));", "if(event&&event.requestId)window.__anasAiLastRequestId=String(event.requestId).slice(0,80);\n                if(event&&event.error)throw new Error(String(event.error));", 'AI streamed request ID capture');
  stagedHtml = replaceStagingOnce(stagedHtml, "const resp=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Accept':'text/event-stream, application/json','Authorization':'Bearer '+firebaseIdToken},body:JSON.stringify(payload),signal:controller.signal,cache:'no-store'});", "const resp=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Accept':'text/event-stream, application/json','Authorization':'Bearer '+firebaseIdToken},body:JSON.stringify(payload),signal:controller.signal,cache:'no-store'});window.__anasAiLastRequestId=resp.headers.get('X-ANAS-Request-ID')||resp.headers.get('X-Request-ID')||window.__anasAiLastRequestId||'';", 'AI response request ID capture');
  stagedHtml = replaceStagingOnce(stagedHtml, "}finally{if(timer!==null)clearTimeout(timer);if(btn){btn.disabled=false;btn.textContent='✨ اسأل Anas AI';}}", "}finally{if(timer!==null)clearTimeout(timer);if(window.__anasAiAbortController===activeController)window.__anasAiAbortController=null;const stopButton=document.getElementById('anasAiStopBtn');if(stopButton)stopButton.style.display='none';if(btn){btn.disabled=false;btn.textContent='✨ اسأل Anas AI';}}", 'AI Center stop-controller cleanup');
  stagedHtml = replaceStagingOnce(stagedHtml, 'const sales=aggregate(invoices,i=>i.total);', "const activeInvoices=invoices.filter(i=>{const status=String(i&&(i.status||i.state||i.invoiceStatus)||'').toLowerCase();return !(i&&(i.cancelled===true||i.isCancelled===true||i.voided===true))&&!/(cancel|void|revers|annul|ملغ)/.test(status);});const sales=aggregate(activeInvoices,i=>i.total);", 'Exclude cancelled invoices from AI sales summary');
  stagedHtml = replaceStagingOnce(stagedHtml, "currency:'DZD',", "currency:'DZD',source:{system:'ANAS ERP',layer:'local AppData',serverVerified:false,clientGeneratedAt:new Date().toISOString(),lastServerSyncAt:null},scope:{storeScoped:false,warehouseScoped:false,scopeVerified:false},salesBasis:'gross totals of active invoices; not cash collected and not net profit',", 'AI context provenance and scope metadata');
  stagedHtml = replaceStagingOnce(stagedHtml, 'invoices:invoices.length,purchaseRecords:purchases.length', 'invoices:invoices.length,activeInvoices:activeInvoices.length,cancelledInvoices:invoices.length-activeInvoices.length,purchaseRecords:purchases.length', 'AI context active and cancelled invoice counts');
  stagedHtml = replaceStagingOnce(stagedHtml, "dataQualityNotes:[\n                    'المجاميع تستبعد السجلات ذات القيم الرقمية المفقودة أو غير الصالحة؛ راجع تغطية كل مؤشر قبل اعتبار الإجمالي كاملاً.',\n                    'إجمالي سجل المشتريات وقيمة المخزون يحافظان على حساب السنتيم والميكرو؛ راجع جودة السجلات قبل اعتماد أي مجموع جزئي.',\n                    'تكاليف الشاحنات هي مجموع الحقل cost في سجلات الرحلات فقط، وقد لا تشمل كل مصاريف النقل.',\n                    'عدد حركات المخزون والتحويلات وصفي ولا يثبت وحده صحة أرصدة المخازن.',\n                    'لا تحسب الربح الصافي من هذه المجاميع؛ يلزم التحقق من المرتجعات والخصومات وتكلفة البضاعة المباعة والضرائب.'\n                ],", "dataQualityNotes:[\n                    'المجاميع تستبعد السجلات ذات القيم الرقمية المفقودة أو غير الصالحة؛ راجع تغطية كل مؤشر قبل اعتبار الإجمالي كاملاً.',\n                    'إجمالي سجل المشتريات وقيمة المخزون يحافظان على حساب السنتيم والميكرو؛ راجع جودة السجلات قبل اعتماد أي مجموع جزئي.',\n                    'تكاليف الشاحنات هي مجموع الحقل cost في سجلات الرحلات فقط، وقد لا تشمل كل مصاريف النقل.',\n                    'عدد حركات المخزون والتحويلات وصفي ولا يثبت وحده صحة أرصدة المخازن.',\n                    'لا تحسب الربح الصافي من هذه المجاميع؛ يلزم التحقق من المرتجعات والخصومات وتكلفة البضاعة المباعة والضرائب.',\n                    'إجمالي الفواتير النشطة ليس المقبوضات النقدية ولا يمثل صافي الربح.',\n                    'استُبعدت حالات الإلغاء والعكس المعروفة؛ وقد تتطلب الحالات غير المعيارية مراجعة.',\n                    'هذا ملخص محلي غير متحقق خادمياً ولا يحتوي على نطاق متجر أو مخزن موثق.'\n                ],", 'AI context data-quality qualifications');

  // Staging-only AI conversation controls and persistence. The canonical V42 source
  // index remains byte-identical to main; all AI conversation UX is injected here.
  const aiConversationToolbarAnchor = "                        <div class=\"anas-ai-chat-card\">\n                            <div id=\"anasAiChatLog\"";
  const aiConversationToolbarMarkup = "                        <div class=\"anas-ai-chat-card\">\n" +
    "                            <div id=\"anasAiConversationToolbar\" style=\"display:flex;gap:7px;flex-wrap:wrap;align-items:center;margin-bottom:9px\">\n" +
    "                                <select id=\"anasAiConversationSelect\" aria-label=\"المحادثات المحفوظة\" disabled style=\"flex:1;min-width:130px;max-width:100%;padding:8px;border:1px solid var(--mp-border,#cbd5e1);border-radius:8px;background:var(--mp-card,#fff);color:var(--mp-text-dark,inherit)\"><option value=\"\">سجّل الدخول لاستعادة المحادثات</option></select>\n" +
    "                                <button id=\"anasAiRestoreConversationsBtn\" type=\"button\" class=\"anas-ai-secondary-button\" onclick=\"ANASAIConversations.restore()\">استعادة</button>\n" +
    "                                <button id=\"anasAiNewConversationBtn\" type=\"button\" class=\"anas-ai-secondary-button\" onclick=\"ANASAIConversations.create()\">محادثة جديدة</button>\n" +
    "                                <button id=\"anasAiRenameConversationBtn\" type=\"button\" class=\"anas-ai-secondary-button\" onclick=\"ANASAIConversations.renameCurrent()\">إعادة تسمية</button>\n" +
    "                                <button id=\"anasAiDeleteConversationBtn\" type=\"button\" class=\"anas-ai-secondary-button\" onclick=\"ANASAIConversations.removeCurrent()\" disabled>حذف</button>\n" +
    "                            </div>\n" +
    "                            <div style=\"font-size:11px;color:var(--mp-text-muted,#64748b);margin:-3px 0 7px\">تُحفظ المحادثات محلياً على هذا الجهاز وتُفصل حسب حساب Firebase.</div>\n" +
    "                            <div id=\"anasAiChatLog\"";
  if (stagedHtml.includes('id="anasAiConversationSelect"')) {
    // The current ERP shell already owns the conversation selector and its
    // create/rename/delete controls. Add only the missing explicit restore
    // action; never inject a second toolbar or duplicate element IDs.
    const restoreButton = '                                <button id="anasAiRestoreConversationsBtn" type="button" class="anas-ai-text-button" onclick="window.ANASAIConversations?.restore()">استعادة</button>';
    const createButton = '                                <button type="button" class="anas-ai-text-button" onclick="window.ANASAIConversations?.create()">جديدة</button>';
    if (!stagedHtml.includes('id="anasAiRestoreConversationsBtn"')) {
      stagedHtml = replaceStagingOnce(stagedHtml, createButton, restoreButton + createButton, 'AI conversation restore action');
    }
  } else {
    stagedHtml = replaceStagingOnce(stagedHtml, aiConversationToolbarAnchor, aiConversationToolbarMarkup, 'AI conversation toolbar');
  }

  const aiAskUserAppend = "            anasAiAppendMessage('user',question); input.value='';\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiAskUserAppend, "            input.value='';\n", 'AI cloud user-message placement');

  const aiLocalConversationAnchor = "            if(localResult&&localResult.handled){\n";
  const aiLocalConversationReplacement =
    "            const persistLocalAiTurn=async(answer)=>{\n" +
    "                const store=window.ANASAIConversations;\n" +
    "                if(!store||typeof window.anasGetAuthenticatedAiIdToken!=='function')return false;\n" +
    "                try{const token=await window.anasGetAuthenticatedAiIdToken(12000);const uid=store.uidFromToken(token);if(!uid)return false;await store.ensure(uid);return await store.record(question,answer);}\n" +
    "                catch(storageError){console.warn('ANAS local AI conversation persistence unavailable:',storageError);return false;}\n" +
    "            };\n" +
    "            if(localResult&&localResult.handled){\n" +
    "                await persistLocalAiTurn(localResult.text);\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiLocalConversationAnchor, aiLocalConversationReplacement, 'AI local answer persistence');




  const aiTurnScopeAnchor = "            let firebaseIdToken=\"\";\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiTurnScopeAnchor, aiTurnScopeAnchor + "            let aiConversationTurn=null;\n            const aiConversationTurnIsCurrent=()=>!aiConversationTurn||!!(window.ANASAIConversations&&window.ANASAIConversations.isCurrentTurn(aiConversationTurn));\n            const aiConversationTurnIsSameAccount=()=>!aiConversationTurn||!!(window.ANASAIConversations&&window.ANASAIConversations.isCurrentAccountTurn(aiConversationTurn));\n", 'AI conversation request-scoped turn token and account/view guards');
  const aiTokenReadyAnchor = "                if(!firebaseIdToken)throw new Error('تعذر إصدار رمز جلسة Firebase.');\n";
  const aiTokenReadyReplacement = aiTokenReadyAnchor +
    "                const aiConversationStore=window.ANASAIConversations;\n" +
    "                if(aiConversationStore){\n" +
    "                    const aiConversationUid=aiConversationStore.uidFromToken(firebaseIdToken);\n" +
    "                    if(aiConversationUid){\n" +
    "                        try{await aiConversationStore.ensure(aiConversationUid);payload.history=aiConversationStore.history();aiConversationTurn=await aiConversationStore.begin(question);}\n" +
    "                        catch(storageError){payload.history=[];console.warn('ANAS AI conversation storage unavailable:',storageError);if(fallback){fallback.style.display='block';fallback.textContent='تعذر استعادة سجل المحادثات من هذا الجهاز؛ سيُرسل السؤال الحالي فقط.';}}\n" +
    "                    }\n" +
    "                }\n" +
    "                payload.stream=!webSearch&&outputFormat==='text';\n" +
    "                anasAiAppendMessage('user',question);\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiTokenReadyAnchor, aiTokenReadyReplacement, 'AI conversation history request');


  const aiStreamCreateAnchor = "                    const streamMessage=anasAiCreateStreamingMessage();\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiStreamCreateAnchor,
    "                    if(!aiConversationTurnIsCurrent()){if(fallback){fallback.style.display='block';fallback.textContent='تم تجاهل الإجابة لأن الحساب أو المحادثة تغيّرا أثناء الطلب.';}return;}\n" + aiStreamCreateAnchor,
    'AI stream account and conversation guard before rendering');
  const aiStreamUpdateAnchor = "                        if(streamMessage){streamMessage.content.textContent=current;streamMessage.log.scrollTop=streamMessage.log.scrollHeight;}\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiStreamUpdateAnchor,
    "                        if(streamMessage&&aiConversationTurnIsCurrent()){streamMessage.content.textContent=current;streamMessage.log.scrollTop=streamMessage.log.scrollHeight;}\n",
    'AI stream chunk account and conversation guard');
  // persistLocalAiTurn above is the sole persistence owner for hybrid-engine local answers.
  // The render-only wrapper below displays the user/assistant pair without a second IndexedDB write.
  if (stagedHtml.includes("record(question,localResult.text)")) {
    throw new Error('AI hybrid local answer has a duplicate conversation persistence path');
  }

  const aiNoGatewayAnchor = "            if(!url){const local=anasAiLocalFallback(question);if(fallback){fallback.style.display='block';fallback.textContent='وضع محلي — لم يتم الاتصال بأي خدمة سحابية. '+local;}anasAiAppendMessage('ai','🟢 تحليل محلي دون Cloud Functions أو بوابة خارجية:\\n'+local);return;}\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiNoGatewayAnchor,
    "            if(!url){const local=anasAiLocalFallback(question),localAnswer='🟢 تحليل محلي دون Cloud Functions أو بوابة خارجية:\\n'+local;await persistLocalAiTurn(localAnswer);if(fallback){fallback.style.display='block';fallback.textContent='وضع محلي — لم يتم الاتصال بأي خدمة سحابية. '+local;}anasAiAppendMessage('user',question);anasAiAppendMessage('ai',localAnswer);input.value='';return;}\n",
    'AI local no-gateway conversation persistence');

  const aiOfflineAnchor = "            if(!navigator.onLine){if(fallback){fallback.style.display='block';fallback.textContent=anasAiLocalFallback(question);}anasAiAppendMessage('ai',anasAiLocalFallback(question));return;}\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiOfflineAnchor,
    "            if(!navigator.onLine){const localAnswer=anasAiLocalFallback(question);await persistLocalAiTurn(localAnswer);if(fallback){fallback.style.display='block';fallback.textContent=localAnswer;}anasAiAppendMessage('user',question);anasAiAppendMessage('ai',localAnswer);input.value='';return;}\n",
    'AI offline conversation persistence');

  const aiTokenFailureAnchor = "            }catch(err){\n                const local=anasAiLocalFallback(question);\n                if(fallback){fallback.style.display='block';fallback.textContent='تعذر بدء الاتصال السحابي؛ تم التحويل إلى الوضع المحلي. '+local;}\n";
  const aiTokenFailureReplacement = "            }catch(err){\n                anasAiAppendMessage('user',question);\n                const local=anasAiLocalFallback(question);\n                if(fallback){fallback.style.display='block';fallback.textContent='تعذر بدء الاتصال السحابي؛ تم التحويل إلى الوضع المحلي. '+local;}\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiTokenFailureAnchor, aiTokenFailureReplacement, 'AI conversation token fallback');
  stagedHtml = stagedHtml.replace("                anasAiAppendMessage('ai','🟢 وضع محلي: '+local);\n", "                anasAiAppendMessage('ai','🟢 وضع محلي: '+local);\n                if(window.ANASAIConversations?.uid)await window.ANASAIConversations.record(question,'🟢 وضع محلي: '+local);\n");

  const aiCachedAnswerAnchor = "                anasAiAppendMessage('ai','📌 إجابة من الذاكرة المؤقتة لهذه الجلسة:\\n'+anasAiAnswerCache.get(cacheKey));\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiCachedAnswerAnchor,
    aiCachedAnswerAnchor + "                if(window.ANASAIConversations?.uid)void window.ANASAIConversations.record(question,anasAiAnswerCache.get(cacheKey));\n",
    'AI cached conversation turn');

  const aiNonStreamReadAnchor = "                }else{\n                    const raw=await resp.text();let data;try{data=JSON.parse(raw)}catch(_){data={text:raw}};\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiNonStreamReadAnchor,
    aiNonStreamReadAnchor + "                    if(!aiConversationTurnIsCurrent()){const staleAnswer=String(data.text||data.answer||'');if(staleAnswer&&aiConversationTurnIsSameAccount())await window.ANASAIConversations.complete(staleAnswer,aiConversationTurn);if(fallback){fallback.style.display='block';fallback.textContent='تم تجاهل الإجابة لأن الحساب أو المحادثة تغيّرا أثناء الطلب.';}return;}\n",
    'AI non-stream response account and conversation guard');
  const aiWorkbookAwaitAnchor = "                        const download=await anasDownloadAiWorkbook(data.workbook);\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiWorkbookAwaitAnchor,
    "                        answer=String(data.text||'تم تجهيز ملف Excel.');\n" + aiWorkbookAwaitAnchor + "                        if(!aiConversationTurnIsCurrent()){if(answer&&aiConversationTurnIsSameAccount())await window.ANASAIConversations.complete(answer,aiConversationTurn);if(fallback){fallback.style.display='block';fallback.textContent='تم تجاهل الملف لأن الحساب أو المحادثة تغيّرا أثناء إنشائه.';}return;}\n",
    'AI workbook account and conversation guard after generation');
  const aiResponseFinalGuardAnchor = "                if(!webSearch&&outputFormat==='text'){\n                    anasAiAnswerCache.set(cacheKey,answer);";
  stagedHtml = replaceStagingOnce(stagedHtml, aiResponseFinalGuardAnchor,
    "                if(!aiConversationTurnIsCurrent()){if(answer&&aiConversationTurnIsSameAccount())await window.ANASAIConversations.complete(answer,aiConversationTurn);if(fallback){fallback.style.display='block';fallback.textContent='تم تجاهل الإجابة لأن الحساب أو المحادثة تغيّرا أثناء الطلب.';}return;}\n" + aiResponseFinalGuardAnchor,
    'AI final response account and conversation guard');
  const aiResponseCompleteAnchor = "                if(!webSearch&&outputFormat==='text'){\n                    anasAiAnswerCache.set(cacheKey,answer);";
  stagedHtml = replaceStagingOnce(stagedHtml, aiResponseCompleteAnchor,
    "                if(answer&&window.ANASAIConversations)await window.ANASAIConversations.complete(answer,aiConversationTurn);\n" + aiResponseCompleteAnchor,
    'AI persisted conversation answer');

  const aiResponseCatchGuardAnchor = "            }catch(err){\n                const rawMessage=String(err&&err.message||err||'');";
  stagedHtml = replaceStagingOnce(stagedHtml, aiResponseCatchGuardAnchor,
    "            }catch(err){\n                if(window.__anasAiStopRequested===true){window.__anasAiStopRequested=false;anasAiAppendMessage('ai','⏹ تم إيقاف التوليد بناءً على طلبك.');return;}\n                if(!aiConversationTurnIsCurrent()){if(fallback){fallback.style.display='block';fallback.textContent='تم تجاهل خطأ الطلب لأن الحساب أو المحادثة تغيّرا.';}return;}\n                const requestIdSuffix=window.__anasAiLastRequestId?' (Request ID: '+window.__anasAiLastRequestId+')':'';\n                const rawMessage=String(err&&err.message||err||'')+requestIdSuffix;",
    'AI failure fallback account, conversation, stop, and request-ID guard');
  const aiResponseFailureAnchor = "                anasAiAppendMessage('ai','تعذر الحصول على إجابة سحابية: '+message+'\\n'+local+'\\nتحقق من الاتصال وإعدادات الخادم ثم أعد المحاولة.');\n";
  stagedHtml = replaceStagingOnce(stagedHtml, aiResponseFailureAnchor,
    aiResponseFailureAnchor + "                if(window.ANASAIConversations?.uid)await window.ANASAIConversations.complete('تعذر الحصول على إجابة سحابية: '+message+'\\n'+local+'\\nتحقق من الاتصال وإعدادات الخادم ثم أعد المحاولة.',aiConversationTurn);\n",
    'AI persisted failed response');

  // Render-only UI helper: the conversation module's begin()/complete() calls
  // are the single persistence owners for a cloud turn. Rendering must not append
  // the same user/assistant messages a second time.
  const aiRenderOnlyHelper = `function anasAiAppendMessageWithoutPersistence(role,text){
  const previous=window.__anasAiRenderingConversation;
  window.__anasAiRenderingConversation=true;
  try{anasAiAppendMessage(role,text);}finally{window.__anasAiRenderingConversation=previous;}
}
`;
  stagedHtml = replaceStagingOnce(stagedHtml, "async function askAnasBusinessAI(){",
    aiRenderOnlyHelper + "async function askAnasBusinessAI(){", 'AI conversation render-only persistence boundary');
  const aiAskStart = stagedHtml.indexOf("async function askAnasBusinessAI(){");
  if (aiAskStart < 0) throw new Error('Unable to locate AI request function for single-write persistence');
  const aiAskBoundary = /\n\s*(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\(/g;
  aiAskBoundary.lastIndex = aiAskStart + "async function askAnasBusinessAI(){".length;
  const aiAskBoundaryMatch = aiAskBoundary.exec(stagedHtml);
  const aiAskEnd = aiAskBoundaryMatch ? aiAskBoundaryMatch.index : -1;
  if (aiAskEnd <= aiAskStart) throw new Error('Unable to isolate AI request function for single-write persistence');
  let aiAskSource = stagedHtml.slice(aiAskStart, aiAskEnd);
  aiAskSource = aiAskSource.replaceAll("anasAiAppendMessage(", "anasAiAppendMessageWithoutPersistence(");
  aiAskSource = aiAskSource.replace(
    "if(window.ANASAIConversations)window.ANASAIConversations.append('assistant',answer);",
    "/* The request-scoped complete() below persists the assistant answer exactly once. */"
  );
  if (aiAskSource.includes("anasAiAppendMessage(") ||
      aiAskSource.includes("ANASAIConversations.append('assistant',answer)") ||
      !aiAskSource.includes("anasAiAppendMessageWithoutPersistence('user',question)") ||
      !aiAskSource.includes("window.ANASAIConversations.complete(answer,aiConversationTurn)")) {
    throw new Error('AI conversation request still contains a duplicate persistence path');
  }
  stagedHtml = stagedHtml.slice(0, aiAskStart) + aiAskSource + stagedHtml.slice(aiAskEnd);

  const aiConversationScriptTag = '<script src="./core/ai-conversations.js"></script>';
  if (!stagedHtml.includes(aiConversationScriptTag)) {
    stagedHtml = insertBeforeLastDocumentTag(stagedHtml, '</body>', aiConversationScriptTag + '\\n');
  }
  const aiRequestLockScript = '<script id="anas-ai-request-lock">(function(root){const original=root.askAnasBusinessAI;if(typeof original!=="function"||root.__ANAS_AI_REQUEST_LOCK_INSTALLED__)return;root.__ANAS_AI_REQUEST_LOCK_INSTALLED__=true;let inFlight=false;root.askAnasBusinessAI=async function(){if(inFlight)return;inFlight=true;try{return await original.apply(this,arguments);}finally{inFlight=false;};};})(window);</script>';
  stagedHtml = insertBeforeLastDocumentTag(stagedHtml, '</body>', aiRequestLockScript + '\n');
  if (stagedHtml.split(aiConversationScriptTag).length - 1 !== 1 ||
      !stagedHtml.includes('id="anasAiConversationSelect"') ||
      !stagedHtml.includes('payload.history=aiConversationStore.history()') ||
      !stagedHtml.includes('aiConversationTurn=await aiConversationStore.begin(question)') ||
      !stagedHtml.includes('window.ANASAIConversations.complete(answer,aiConversationTurn)') ||
      !stagedHtml.includes('aiConversationTurnIsCurrent()') ||
      !stagedHtml.includes('isCurrentTurn(aiConversationTurn)') ||
      !stagedHtml.includes('isCurrentAccountTurn(aiConversationTurn)')) {
    throw new Error('Staging AI conversation injection is incomplete or duplicated');
  }
  const customerDebtRendererBridgeAnchor = "            if (typeof updateDashboardStats === 'function') window.updateDashboardStats = updateDashboardStats;\n";
  const customerDebtRendererBridgeReplacement = customerDebtRendererBridgeAnchor +
    "            if (typeof renderCustomersDebts === 'function') window.renderCustomersDebts = renderCustomersDebts;\n" +
    "            if (typeof renderCustomerDirectory === 'function') window.renderCustomerDirectory = renderCustomerDirectory;\n";
  stagedHtml = replaceStagingOnce(stagedHtml, customerDebtRendererBridgeAnchor,
    customerDebtRendererBridgeReplacement, 'V42 post-reconciliation customer debt renderers');
  const expenseFormAnchor = "                <button class=\"btn-full-submit\" style=\"background:var(--mp-navy);\" onclick=\"submitExpenseOperation()\">حفظ</button>\n            </div>\n        </section>";
  const expensePanelMarkup = "            <div class=\"panel-card-form\" id=\"expenseLedgerPanel\" style=\"margin-top:14px;\">\n                <div style=\"display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;\"><h3 style=\"margin:0;font-size:16px;\">سجل المصروفات</h3><button type=\"button\" class=\"btn-header-action\" onclick=\"renderExpenseLedger()\">تحديث السجل ↻</button></div>\n                <div class=\"field-group\" style=\"margin-top:12px;\"><label for=\"expenseLedgerSearch\">بحث في البيان أو الحساب أو المستخدم</label><input id=\"expenseLedgerSearch\" class=\"field-input\" type=\"search\" placeholder=\"اكتب كلمة للبحث...\" oninput=\"renderExpenseLedger()\"></div>\n                <div style=\"display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px;\">\n                    <div class=\"field-group\"><label for=\"expenseLedgerMethod\">طريقة الدفع</label><select id=\"expenseLedgerMethod\" class=\"field-input\" onchange=\"renderExpenseLedger()\"><option value=\"all\">كل الطرق</option><option value=\"cash\">نقداً</option><option value=\"card\">بطاقة</option><option value=\"cheque\">شيك</option><option value=\"driver_advance\">عهدة / على الحساب</option></select></div>\n                    <div class=\"field-group\"><label for=\"expenseLedgerStatus\">حالة التسوية</label><select id=\"expenseLedgerStatus\" class=\"field-input\" onchange=\"renderExpenseLedger()\"><option value=\"all\">كل الحالات</option><option value=\"settled\">مسدد</option><option value=\"pending\">قيد التسوية</option></select></div>\n                    <div class=\"field-group\"><label for=\"expenseLedgerFrom\">من تاريخ</label><input id=\"expenseLedgerFrom\" class=\"field-input\" type=\"date\" onchange=\"renderExpenseLedger()\"></div>\n                    <div class=\"field-group\"><label for=\"expenseLedgerTo\">إلى تاريخ</label><input id=\"expenseLedgerTo\" class=\"field-input\" type=\"date\" onchange=\"renderExpenseLedger()\"></div>\n                </div>\n                <div id=\"expenseLedgerSummary\" style=\"display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px;margin:12px 0;\" aria-live=\"polite\"></div>\n                <div id=\"expenseLedgerRows\" role=\"list\" aria-live=\"polite\"><p style=\"text-align:center;color:var(--mp-text-muted);\">جارٍ تحميل سجل المصروفات...</p></div>\n                <p style=\"font-size:11px;color:var(--mp-text-muted);margin:10px 0 0;\">السجل للقراءة والتدقيق؛ لا يُحذف قيد مالي معتمد مباشرةً. استخدم قيداً عكسياً موثقاً عند التصحيح.</p>\n            </div>";
  stagedHtml = replaceStagingOnce(stagedHtml, expenseFormAnchor,
    expenseFormAnchor.replace('\n        </section>', '\n' + expensePanelMarkup + '\n        </section>'),
    'V42 expense ledger panel');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "            if(viewName === 'cash') updateCashUI();",
    "            if(viewName === 'cash') updateCashUI();\n            if(viewName === 'expenses') renderExpenseLedger();",
    'expense ledger view refresh');
  stagedHtml = replaceStagingOnce(stagedHtml,
    '    <script src="./cashbox-readonly-ledger.js"></script>',
    '    <script src="./expense-ledger-runtime.js"></script>\n    <script src="./cashbox-readonly-ledger.js"></script>',
    'expense ledger runtime load order');

  const previousPosScreenSwitch = `        function switchPosScreen(scrNum) {
            const previousTab = AppData.activePosScreenTab;
            const previousCart = posCart;
            const previousCarts = AppData.posScreensCarts;
            const previousCartsSnapshot = previousCarts && typeof previousCarts === 'object' && !Array.isArray(previousCarts)
                ? Object.assign({}, previousCarts) : previousCarts;
            if (String(scrNum) === String(previousTab)) {
                closeModal('multiScreenModal');
                renderPosTable();
                return;
            }
            AppData.posScreensCarts = Object.assign({}, previousCartsSnapshot || {});
            AppData.posScreensCarts[previousTab] = previousCart;
            AppData.activePosScreenTab = scrNum;
            posCart = Array.isArray(AppData.posScreensCarts[scrNum]) ? AppData.posScreensCarts[scrNum] : [];
            let saved = false;
            try { saved = saveDB() === true; } catch (err) { console.error('ANAS POS screen switch save failed:', err); }
            if (!saved) {
                AppData.posScreensCarts = previousCarts;
                AppData.activePosScreenTab = previousTab;
                posCart = previousCart;
                renderPosTable();
                alert('تعذر حفظ تبديل شاشة البيع؛ بقيت الشاشة والسلة السابقتان كما هما.');
                return;
            }
            closeModal('multiScreenModal');
            renderPosTable();
            alert('تم الانتقال إلى شاشة البيع: ' + (scrNum === 'quote' ? 'عرض سعر' : 'رقم ' + scrNum));
        }`;
  const durablePosScreenSwitch = `        async function switchPosScreen(scrNum) {
            const previousTab = AppData.activePosScreenTab;
            const previousCart = posCart;
            const previousCarts = AppData.posScreensCarts;
            const previousCartsSnapshot = previousCarts && typeof previousCarts === 'object' && !Array.isArray(previousCarts)
                ? Object.assign({}, previousCarts) : previousCarts;
            if (String(scrNum) === String(previousTab)) {
                closeModal('multiScreenModal');
                renderPosTable();
                return;
            }
            AppData.posScreensCarts = Object.assign({}, previousCartsSnapshot || {});
            AppData.posScreensCarts[previousTab] = previousCart;
            AppData.activePosScreenTab = scrNum;
            posCart = Array.isArray(AppData.posScreensCarts[scrNum]) ? AppData.posScreensCarts[scrNum] : [];
            let saved = false;
            try { saved = await saveDBDurably() === true; }
            catch (err) { console.error('ANAS POS screen switch durable save failed:', err); }
            if (!saved) {
                AppData.posScreensCarts = previousCarts;
                AppData.activePosScreenTab = previousTab;
                posCart = previousCart;
                renderPosTable();
                alert('تعذر تأكيد الحفظ الدائم عند تبديل شاشة البيع؛ أُعيدت الشاشة والسلة السابقتان.');
                return;
            }
            closeModal('multiScreenModal');
            renderPosTable();
            alert('تم الانتقال إلى شاشة البيع: ' + (scrNum === 'quote' ? 'عرض سعر' : 'رقم ' + scrNum));
        }`;
  stagedHtml = replaceStagingOnce(stagedHtml, previousPosScreenSwitch, durablePosScreenSwitch,
    'durable POS screen switch');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "dateKeys=['date','invoiceDate','createdAt','timestamp','time','day','created_at','invoice_date','dateCreated','created']",
    "dateKeys=['date','invoiceDate','createdAt','created_at','timestamp','updatedAt','updated_at','time','day','invoice_date','dateCreated','created']",
    'report date keys');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "'date','invoiceDate','createdAt','timestamp','time','day','created_at','invoice_date','dateCreated','created',...(Array.isArray(dateKeys)?dateKeys:[])",
    "'date','invoiceDate','createdAt','created_at','timestamp','updatedAt','updated_at','time','day','invoice_date','dateCreated','created',...(Array.isArray(dateKeys)?dateKeys:[])",
    'report date fallback keys');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "id: invoiceId, date: new Date().toLocaleString('ar-DZ'), createdAtISO: new Date().toISOString(), dateISO: new Date().toISOString(), customer: cust.name,",
    "id: invoiceId, date: new Date().toLocaleString('ar-DZ'), createdAt: new Date().toISOString(), createdAtISO: new Date().toISOString(), dateISO: new Date().toISOString(), customer: cust.name,",
    'canonical invoice timestamp', 2);
  stagedHtml = replaceStagingOnce(stagedHtml,
    "const paidInput = document.getElementById('hasibPaidAmount');\n            if (paidInput && anasToCents(paidInput.value) > totalCents) paidInput.value = total.toFixed(2);\n            updatePaymentMethodFromAmount();",
    "const paidInput = document.getElementById('hasibPaidAmount');\n            const paymentMode = document.getElementById('hasibPaymentMethod')?.value;\n            if (paidInput && paymentMode === 'cash') paidInput.value = total.toFixed(2);\n            else if (paidInput && anasToCents(paidInput.value) > totalCents) paidInput.value = total.toFixed(2);\n            updatePaymentMethodFromAmount();",
    'checkout full payment recalculation');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "const newBalanceCents = previousDebtValid ? previousDebtCents + invoiceRemainingCents : NaN;",
    "const newBalanceCents = selected && previousDebtValid ? previousDebtCents + invoiceRemainingCents : (invoiceRemainingCents === 0 ? 0 : NaN);",
    'passager debt suppression');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "const input=document.getElementById('anasAiQuestion'),btn=document.getElementById('anasAiAskBtn');",
    "const input=document.querySelector('#aiHubTabContent [data-ai-workspace-panel=\"assistant\"]:not([hidden]) #anasAiQuestion')||document.getElementById('anasAiQuestion'),btn=document.getElementById('anasAiAskBtn');",
    'active AI composer');
  stagedHtml = replaceStagingOnce(stagedHtml,
    '<input id="anasAiWebSearch" type="checkbox" checked>',
    '<input id="anasAiWebSearch" type="checkbox">',
    'web search opt-in');
  stagedHtml = replaceStagingOnce(stagedHtml,
    '<div class="sub-header-title">حركة الشاحنات والحمولات</div>',
    '<div class="sub-header-title">جرد الشاحنات والجولات</div>',
    'truck inventory heading');
  const supplierPredicate = "        function anasIsActiveSupplierRecord(s) {\n            return !!(s && typeof s === 'object' && !Array.isArray(s) &&\n                s.deleted !== true && s.isDeleted !== true && s.archived !== true &&\n                String(s.name || '').trim());\n        }\n\n";
  stagedHtml = replaceStagingOnce(stagedHtml,
    "        function renderSuppliersDebts() {",
    supplierPredicate + "        function renderSuppliersDebts() {",
    'shared supplier validity predicate');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "const suppliers = Array.isArray(AppData?.suppliers) ? AppData.suppliers : [];",
    "const suppliers = (Array.isArray(AppData?.suppliers) ? AppData.suppliers : []).filter(anasIsActiveSupplierRecord);",
    'supplier screen count');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "const suppliers=Array.isArray(AppData.suppliers)?AppData.suppliers:[];",
    "const suppliers=(Array.isArray(AppData.suppliers)?AppData.suppliers:[]).filter(anasIsActiveSupplierRecord);",
    'AI supplier count', 2);
  stagedHtml = replaceStagingOnce(stagedHtml,
    "['🤝','عدد الموردين',(AppData.suppliers||[]).length.toLocaleString('fr-DZ')]",
    "['🤝','عدد الموردين',(Array.isArray(AppData.suppliers)?AppData.suppliers.filter(anasIsActiveSupplierRecord).length:0).toLocaleString('fr-DZ')]",
    'AI supplier KPI count');
  stagedHtml = insertBeforeDocumentHeadClose(stagedHtml,
    '<style id="anas-cash-ledger-nowrap">#view-cash table td:nth-child(n+2),#view-cash table th:nth-child(n+2){white-space:nowrap;}</style>');

  if (!stagedHtml.includes('</head>') || !stagedHtml.includes('</body>')) {
    throw new Error('Could not locate ERP document boundaries for the AI import experience');
  }
  // Keep Firebase's responsive layout in the live document head. A CSS block
  // embedded in an HTML string is inert and must never be shipped as a substitute.
  const firebaseLayoutStyle = '<style id="anas-firebase-mobile-layout-v3">';
  const firebaseLayoutStart = stagedHtml.indexOf(firebaseLayoutStyle);
  const liveHeadStart = stagedHtml.indexOf('<head');
  const liveHeadEnd = stagedHtml.indexOf('</head>');
  if (firebaseLayoutStart < 0 || firebaseLayoutStart < liveHeadStart ||
      firebaseLayoutStart > liveHeadEnd ||
      (stagedHtml.match(/<style id="anas-firebase-mobile-layout-v3">/g) || []).length !== 1 ||
      stagedHtml.includes('&lt;style id="anas-firebase-mobile-layout-v3">')) {
    throw new Error('Firebase responsive CSS must be a single live style element inside the deployed ERP document head');
  }
  stagedHtml = insertBeforeDocumentHeadClose(stagedHtml,
    '  <link rel="stylesheet" href="./anas-erp-ui-safe-enhancements.css">\n  <link rel="stylesheet" href="./ai-excel-import-ui.css">\n  ');
  const fleetRuntimeSource = (await fs.readFile(path.join(rootDir, 'fleet/truck-runtime.mjs'), 'utf8'))
    .replace('from "./truck-settlement-engine.mjs"', 'from "./fleet/truck-settlement-engine.mjs"')
    .replace('from "../sync/mutation_keys.mjs"', 'from "./sync/mutation_keys.mjs"');
  if (!fleetRuntimeSource.includes('TRUCK_FLEET_STATE_CONFLICT') &&
      !fleetRuntimeSource.includes('ANASFleetPOS')) {
    throw new Error('Integrated fleet runtime source is incomplete');
  }
  stagedHtml = insertBeforeLastDocumentTag(stagedHtml, '</body>',
    '  <script src="./ai-excel-import-ui.js" defer></script>\n  <script src="./safe-update-ui.js" defer></script>\n  <script type="module" src="./sync/v42-prepared-recovery-runtime.mjs"></script>\n  <script type="module" src="./sync/v42_runtime_bootstrap.mjs"></script>\n  <script>window.__ANAS_GET_APP_DATA__=function(){return AppData;};window.__ANAS_SET_APP_DATA__=function(value){AppData=value;};if(typeof setPosQty==="function")window.__ANAS_SET_POS_QTY__=function(index,quantity){return setPosQty(index,quantity);};</script>\n  <script src="./core/pos-quick-sale-transaction-bridge.js" defer></script>\n  ' +
    '<script type="module" data-anas-fleet-runtime>\n' + fleetRuntimeSource + '\n</script>\n  ');
  if (stagedHtml.includes('projectId:"anas-erb"') || !stagedHtml.includes('"projectId":"' + PROJECT_ID + '"')) {
    throw new Error('Staging ERP shell did not receive the isolated Firebase project configuration');
  }

  // Route the Staging ERP shell to its dedicated snapshot Worker; never point the
  // Staging UI at the Production snapshot Worker or its Production Firebase project.
  const snapshotWorkerInput = /(id="anasWorkerUrl"[^>]*value=")[^"]*(")/;
  if (!snapshotWorkerInput.test(stagedHtml)) {
    throw new Error('Could not find the canonical Firebase snapshot Worker URL input in the ERP shell');
  }
  stagedHtml = stagedHtml.replace(
    snapshotWorkerInput,
    '$1https://anas-erp-firebase-snapshot-staging.amin545677.workers.dev$2'
  );
  if (!stagedHtml.includes('https://anas-erp-firebase-snapshot-staging.amin545677.workers.dev') ||
      stagedHtml.includes('value="https://anas-erp-firebase-snapshot.amin545677.workers.dev"')) {
    throw new Error('Staging ERP shell retained a Production Firebase snapshot Worker URL');
  }
  // The canonical source shell remains r26; this staging build emits the r50 worker generation.
  const stamp = 'Build SHA: __ANAS_BUILD_SHA__ | SW: r26 | Env: Staging';
  if (stagedHtml.split(stamp).length - 1 !== 1) {
    throw new Error('Expected exactly one canonical source staging build stamp');
  }
  stagedHtml = stagedHtml.replace(stamp, 'Build SHA: ' + buildSha + ' | SW: r50 | Env: Staging');
  // Keep the static status bar and About-app stamp on one immutable build identity.
  const statusVersionAttr = 'data-build-version="r39"';
  const statusVersionBadge = /(<span id="anas-status-version-badge">)[\s\S]*?(<\/span>)/g;
  const statusBadgeMatches = [...stagedHtml.matchAll(statusVersionBadge)];
  if (stagedHtml.split(statusVersionAttr).length - 1 !== 1 || statusBadgeMatches.length !== 1) throw new Error('Expected exactly one legacy r39 status-bar identity to upgrade in the staging shell');
  stagedHtml = stagedHtml.replace(statusVersionAttr, 'data-build-version="r50"');
  stagedHtml = stagedHtml.replace(statusVersionBadge, '$1SW: r50 | Build SHA: ' + buildSha + '$2');
  const builtStatusBar = stagedHtml.match(/<div id="anas-live-status-bar"[^>]*>[\s\S]*?<\/div>/);
  if (!builtStatusBar || !builtStatusBar[0].includes('data-build-version="r50"') || !builtStatusBar[0].includes('SW: r50 | Build SHA: ' + buildSha) || builtStatusBar[0].includes('r40')) throw new Error('Staging status bar and About-app build identity are not synchronized');
  const fleetPosRollbackAnchor = "            const rollbackSale = (e) => {";
  if (stagedHtml.split(fleetPosRollbackAnchor).length - 1 !== 1) {
    throw new Error('Expected exactly one POS rollback boundary for fleet atomic capture');
  }
  stagedHtml = stagedHtml.replace(fleetPosRollbackAnchor,
    fleetPosRollbackAnchor + "\n" +
    "                if (typeof window.__ANAS_FLEET_POS_ROLLBACK__ === 'function') {\n" +
    "                  try { window.__ANAS_FLEET_POS_ROLLBACK__(); } finally { window.__ANAS_FLEET_POS_ROLLBACK__ = null; }\n" +
    "                }");

  const fleetPosSaveAnchor = "                // The V42 capture hook must stage the sale mutation before the durable store acknowledges it.\n" +
    "                if (typeof saveDB !== 'function' || saveDB() !== true)";
  if (stagedHtml.split(fleetPosSaveAnchor).length - 1 !== 1) {
    throw new Error('Expected exactly one POS saveDB boundary for fleet atomic capture');
  }
  stagedHtml = stagedHtml.replace(fleetPosSaveAnchor,
    "                if (window.ANASFleetPOS && typeof window.ANASFleetPOS.prepareInvoiceCommit === 'function') {\n" +
    "                    window.__ANAS_FLEET_POS_ROLLBACK__ = window.ANASFleetPOS.prepareInvoiceCommit(invObj);\n" +
    "                }\n" + fleetPosSaveAnchor);

  const fleetDebtSnapshotAnchor = "            collectionLocks.add(collectionLockKey);\n            try {";
  if (stagedHtml.split(fleetDebtSnapshotAnchor).length - 1 !== 1) throw new Error('Expected one debt snapshot anchor');
  const fleetDebtSnapshotInjection = "            const debtRollbackOriginalRoot = AppData;\n            const debtRollbackAuditTrailDescriptor = Object.getOwnPropertyDescriptor(debtRollbackOriginalRoot, 'auditTrail');\n            const debtRollbackAuditTrailValue = debtRollbackOriginalRoot.auditTrail;\n            const debtRollbackAuditTrailRows = Array.isArray(debtRollbackAuditTrailValue) ? debtRollbackAuditTrailValue.slice() : null;\n            const debtRollbackSnapshot = structuredClone(debtRollbackOriginalRoot);\n            const debtPendingQueueBefore = (() => { const rows = window.ANASResilientStorage?.getItem?.('ANAS_PENDING_MUTATIONS_V1'); return Array.isArray(rows) ? rows.map(row => String(row?.opId || '')) : []; })();\n            const debtRollbackReferences = new WeakMap();\n            const captureDebtReferences = (live, saved, seen = new WeakSet()) => {\n                if (!live || typeof live !== 'object' || !saved || typeof saved !== 'object' ||\n                    Array.isArray(live) !== Array.isArray(saved)) return;\n                debtRollbackReferences.set(saved, live);\n                if (seen.has(live)) return;\n                seen.add(live);\n                if (Array.isArray(saved)) {\n                    for (let index = 0; index < saved.length && index < live.length; index++) {\n                        captureDebtReferences(live[index], saved[index], seen);\n                    }\n                    return;\n                }\n                for (const key of Object.keys(saved)) {\n                    if (Object.prototype.hasOwnProperty.call(live, key)) {\n                        captureDebtReferences(live[key], saved[key], seen);\n                    }\n                }\n            };\n            captureDebtReferences(debtRollbackOriginalRoot, debtRollbackSnapshot);\n            const restoreDebtObjectGraph = (target, snapshot) => {\n                const isGraphRecord = value => {\n                    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;\n                    if (value === debtRollbackOriginalRoot || value === debtRollbackSnapshot) return true;\n                    const prototype = Object.getPrototypeOf(value);\n                    // ERP records can carry application-defined prototypes. Preserve them\n                    // in place; only clone built-in value objects rather than traversing them.\n                    return prototype !== Date.prototype && prototype !== Map.prototype &&\n                        prototype !== Set.prototype && prototype !== RegExp.prototype &&\n                        !(value instanceof ArrayBuffer) && !ArrayBuffer.isView(value);\n                };\n                const matchesShape = (value, saved) => Array.isArray(saved)\n                    ? Array.isArray(value) : isGraphRecord(saved) && isGraphRecord(value);\n                const restored = new WeakMap();\n                const restore = (current, saved) => {\n                    if (Array.isArray(saved)) {\n                        const preferred = debtRollbackReferences.get(saved);\n                        const result = Array.isArray(preferred) ? preferred : (Array.isArray(current) ? current : []);\n                        if (restored.has(saved)) return restored.get(saved);\n                        restored.set(saved, result);\n                        const liveRows = result.slice();\n                        const used = new Set();\n                        for (let index = 0; index < saved.length; index++) {\n                            const original = saved[index];\n                            if (Array.isArray(original) || isGraphRecord(original)) {\n                                if (restored.has(original)) {\n                                    result[index] = restore(null, original);\n                                    continue;\n                                }\n                                let live = debtRollbackReferences.get(original);\n                                if (!matchesShape(live, original) || used.has(live)) {\n                                    live = matchesShape(liveRows[index], original) && !used.has(liveRows[index])\n                                        ? liveRows[index] : null;\n                                }\n                                if (!live && isGraphRecord(original) && original.id != null) {\n                                    live = liveRows.find(item => matchesShape(item, original) && !used.has(item) &&\n                                        item.id != null && String(item.id) === String(original.id)) || null;\n                                }\n                                if (!live) live = Array.isArray(original) ? [] : {};\n                                used.add(live);\n                                result[index] = restore(live, original);\n                            } else {\n                                result[index] = structuredClone(original);\n                            }\n                        }\n                        result.length = saved.length;\n                        return result;\n                    }\n                    if (isGraphRecord(saved)) {\n                        const preferred = debtRollbackReferences.get(saved);\n                        const result = isGraphRecord(preferred) ? preferred : (isGraphRecord(current) ? current : {});\n                        if (restored.has(saved)) return restored.get(saved);\n                        restored.set(saved, result);\n                        for (const key of Object.keys(result)) {\n                            if (!Object.prototype.hasOwnProperty.call(saved, key)) delete result[key];\n                        }\n                        for (const key of Object.keys(saved)) {\n                            const original = saved[key];\n                            if (Array.isArray(original) || isGraphRecord(original)) {\n                                result[key] = restore(result[key], original);\n                            } else {\n                                result[key] = structuredClone(original);\n                            }\n                        }\n                        return result;\n                    }\n                    return structuredClone(saved);\n                };\n                const restoredRoot = restore(target, snapshot);\n                if (debtRollbackAuditTrailDescriptor) {\n                    if (Array.isArray(debtRollbackAuditTrailValue) && debtRollbackAuditTrailRows) debtRollbackAuditTrailValue.splice(0, debtRollbackAuditTrailValue.length, ...debtRollbackAuditTrailRows);\n                    Object.defineProperty(debtRollbackOriginalRoot, 'auditTrail', debtRollbackAuditTrailDescriptor);\n                } else {\n                    delete debtRollbackOriginalRoot.auditTrail;\n                }\n                window.__ANAS_DEBT_ROLLBACK_TRACE__ = {\n                    rootMapped: debtRollbackReferences.get(debtRollbackSnapshot) === debtRollbackOriginalRoot,\n                    restoredOriginalRoot: restoredRoot === debtRollbackOriginalRoot,\n                    customersArrayMapped: debtRollbackReferences.get(debtRollbackSnapshot.customers) === debtRollbackOriginalRoot.customers,\n                    invoicesArrayMapped: debtRollbackReferences.get(debtRollbackSnapshot.invoices) === debtRollbackOriginalRoot.invoices,\n                    productsArrayMapped: debtRollbackReferences.get(debtRollbackSnapshot.products) === debtRollbackOriginalRoot.products\n                };\n                return restoredRoot;\n            };\n            collectionLocks.add(collectionLockKey);\n            try {";
  stagedHtml = stagedHtml.replace(fleetDebtSnapshotAnchor, fleetDebtSnapshotInjection);
  const fleetDebtShallowSnapshotAnchor = "            const hadDebt = Object.prototype.hasOwnProperty.call(customer, 'debt');\n            const oldDebtValue = customer.debt;\n            const hadCashBalance = Object.prototype.hasOwnProperty.call(AppData, 'caisseBalance');\n            const oldCashBalance = AppData.caisseBalance;\n            const hadCashMovements = Object.prototype.hasOwnProperty.call(AppData, 'cashMovements');\n            const cashMovementsBefore = hadCashMovements ? (Array.isArray(AppData.cashMovements) ? AppData.cashMovements.slice() : AppData.cashMovements) : null;\n            const hadClientMovements = Object.prototype.hasOwnProperty.call(AppData, 'clientMovements');\n            const clientMovementsBefore = hadClientMovements ? (Array.isArray(AppData.clientMovements) ? AppData.clientMovements.slice() : AppData.clientMovements) : null;\n            const hadSettlementAllocations = Object.prototype.hasOwnProperty.call(AppData, 'settlementAllocations');\n            const settlementAllocationsBefore = hadSettlementAllocations ? (Array.isArray(AppData.settlementAllocations) ? AppData.settlementAllocations.slice() : AppData.settlementAllocations) : null;\n            const hadLedgerVersion = Object.prototype.hasOwnProperty.call(customer, 'ledgerVersion');\n            const oldLedgerVersion = customer.ledgerVersion;\n            const hadAuditTrail = Object.prototype.hasOwnProperty.call(AppData, 'auditTrail');\n            const auditTrailBefore = hadAuditTrail ? (Array.isArray(AppData.auditTrail) ? AppData.auditTrail.slice() : AppData.auditTrail) : null;\n";
  if (stagedHtml.split(fleetDebtShallowSnapshotAnchor).length - 1 !== 1) throw new Error('Expected one shallow snapshot block');
  stagedHtml = stagedHtml.replace(fleetDebtShallowSnapshotAnchor, '');
  const fleetDebtShallowRollbackAnchor = "                if (hadDebt) customer.debt = oldDebtValue; else delete customer.debt;\n                if (hadLedgerVersion) customer.ledgerVersion = oldLedgerVersion; else delete customer.ledgerVersion;\n                if (hadCashBalance) AppData.caisseBalance = oldCashBalance; else delete AppData.caisseBalance;\n                if (hadCashMovements) AppData.cashMovements = cashMovementsBefore; else delete AppData.cashMovements;\n                if (hadClientMovements) AppData.clientMovements = clientMovementsBefore; else delete AppData.clientMovements;\n                if (hadSettlementAllocations) AppData.settlementAllocations = settlementAllocationsBefore; else delete AppData.settlementAllocations;\n                if (hadAuditTrail) AppData.auditTrail = auditTrailBefore; else delete AppData.auditTrail;\n";
  if (stagedHtml.split(fleetDebtShallowRollbackAnchor).length - 1 !== 1) throw new Error('Expected one in-place rollback block');
  stagedHtml = stagedHtml.replace(fleetDebtShallowRollbackAnchor, "                AppData = restoreDebtObjectGraph(debtRollbackOriginalRoot, debtRollbackSnapshot);\n                window.AppData = AppData;\n");

  const fleetDebtSaveAnchor = "                // Preserve the V42 mutation-capture hook before waiting for the authoritative durable acknowledgement.\n" +
    "                if (typeof saveDB !== 'function' || saveDB() !== true)";
  if (stagedHtml.split(fleetDebtSaveAnchor).length - 1 !== 1) {
    throw new Error('Expected exactly one customer-debt saveDB boundary for fleet atomic capture');
  }
  stagedHtml = stagedHtml.replace(fleetDebtSaveAnchor,
    "                if (window.ANASFleetPOS && typeof window.ANASFleetPOS.prepareDebtCommit === 'function') {\n" +
    "                    const debtMovement = (AppData.cashMovements || []).find(row => String(row?.id) === String(movementId));\n" +
    "                    window.__ANAS_FLEET_DEBT_ROLLBACK__ = window.ANASFleetPOS.prepareDebtCommit(debtMovement);\n" +
    "                }\n" + fleetDebtSaveAnchor);

  const fleetPosDurableAnchor = "                if (await saveDBDurably() !== true)\n" +
    "                    throw new Error('لم يؤكد التخزين الدائم اعتماد الفاتورة.');";
  if (stagedHtml.split(fleetPosDurableAnchor).length - 1 !== 1) {
    throw new Error('Expected exactly one POS durable-save boundary for fleet atomic capture');
  }
  stagedHtml = stagedHtml.replace(fleetPosDurableAnchor,
    fleetPosDurableAnchor + "\n                window.__ANAS_FLEET_POS_ROLLBACK__ = null;");

  const fleetDebtDurableAnchor = "                if (await saveDBDurably() !== true) throw new Error('لم يؤكد التخزين الدائم اعتماد سند القبض.');";
  if (stagedHtml.split(fleetDebtDurableAnchor).length - 1 !== 1) {
    throw new Error('Expected exactly one customer-debt durable-save boundary for fleet atomic capture');
  }
  stagedHtml = stagedHtml.replace(fleetDebtDurableAnchor,
    fleetDebtDurableAnchor + "\n                window.__ANAS_FLEET_DEBT_ROLLBACK__ = null;");

  const fleetDebtRollbackAnchor = "            } catch (error) {\n                collectionLocks.delete(collectionLockKey);\n                AppData = restoreDebtObjectGraph(debtRollbackOriginalRoot, debtRollbackSnapshot);\n                window.AppData = AppData;";
  if (stagedHtml.split(fleetDebtRollbackAnchor).length - 1 !== 1) {
    throw new Error('Expected exactly one customer-debt rollback catch boundary');
  }
  stagedHtml = stagedHtml.replace(fleetDebtRollbackAnchor,
    "            } catch (error) {\n" +
    "                if (typeof window.__ANAS_FLEET_DEBT_ROLLBACK__ === 'function') {\n" +
    "                    try { window.__ANAS_FLEET_DEBT_ROLLBACK__(); } finally { window.__ANAS_FLEET_DEBT_ROLLBACK__ = null; }\n" +
    "                }\n" +
    "                const debtRollbackSequenceHighWater = Math.max(Number(AppData?.anasLocalMutationSequence) || 0, Number(window.AppData?.anasLocalMutationSequence) || 0);\n" +
    "                AppData = restoreDebtObjectGraph(debtRollbackOriginalRoot, debtRollbackSnapshot);\n" +
    "                if (AppData && typeof AppData === 'object') AppData.anasLocalMutationSequence = Math.max(Number(AppData.anasLocalMutationSequence) || 0, debtRollbackSequenceHighWater);\n" +
    "                window.AppData = AppData;\n" +
    "                const debtPendingStorage = window.ANASResilientStorage;\n" +
    "                if (debtPendingStorage && typeof debtPendingStorage.getItem === 'function' && typeof debtPendingStorage.setItem === 'function') {\n" +
    "                    const debtPendingRows = debtPendingStorage.getItem('ANAS_PENDING_MUTATIONS_V1') || [];\n" +
    "                    const debtMovementId = String(movementId);\n" +
    "                    const debtAuditId = 'AUD-CUSTOMER-RECEIPT-' + debtMovementId;\n" +
    "                    const staleDebtOpIds = new Set((Array.isArray(debtPendingRows) ? debtPendingRows : []).filter(row => {\n" +
    "                        if (!row || !row.opId || debtPendingQueueBefore.includes(String(row.opId))) return false;\n" +
    "                        const deltas = row.payload?.collectionDeltas || {};\n" +
    "                        const contains = (key, id) => (deltas[key]?.after || []).some(item => String(item?.id ?? item?.movementId ?? item?.allocationId ?? '') === id);\n" +
    "                        return contains('cashMovements', debtMovementId) || contains('clientMovements', 'CL-REC-' + debtMovementId) || contains('auditTrail', debtAuditId);\n" +
    "                    }).map(row => String(row.opId)));\n" +
    "                    if (staleDebtOpIds.size) {\n" +
    "                        debtPendingStorage.setItem('ANAS_PENDING_MUTATIONS_V1', JSON.stringify((Array.isArray(debtPendingRows) ? debtPendingRows : []).filter(row => !staleDebtOpIds.has(String(row?.opId || '')))));\n" +
    "                        if (typeof debtPendingStorage.flush === 'function') await debtPendingStorage.flush();\n" +
    "                    }\n" +
    "                }\n" +
    "                window.__ANAS_DEBT_ROLLBACK_IN_PROGRESS__ = true;\n" +
    "                try {\n" +
    "                    if (typeof saveDB !== 'function' || saveDB() !== true) throw new Error('تعذر حفظ الحالة المستعادة بعد رفض القبض.');\n" +
    "                    if (typeof saveDBDurably !== 'function' || await saveDBDurably() !== true) throw new Error('لم يؤكد التخزين الدائم للحالة المستعادة بعد رفض القبض.');\n" +
    "                } finally { window.__ANAS_DEBT_ROLLBACK_IN_PROGRESS__ = false; }\n" +
    "                collectionLocks.delete(collectionLockKey);");

  const fleetDebtRollbackAlert = "alert('لم يتم اعتماد القبض: ' + (error?.message || 'فشل الحفظ') + '. أُعيدت الحالة والدفاتر إلى ما قبل العملية.');";
  if (stagedHtml.split(fleetDebtRollbackAlert).length - 1 !== 1) throw new Error('Expected one debt rollback alert to report durable outcome');
  stagedHtml = stagedHtml.replace(fleetDebtRollbackAlert, "alert('لم يتم اعتماد القبض: ' + (error?.message || 'فشل الحفظ') + '؛ أُعيدت الحالة السابقة وحُفظت دائماً.');");

  stagedHtml = replaceStagingOnce(stagedHtml,
    "Date.parse(a.invoice.date || a.invoice.createdAt || a.invoice.timestamp || a.invoice.invoiceDate || '') || 0;",
    "Date.parse(a.invoice.createdAt || a.invoice.date || a.invoice.timestamp || a.invoice.invoiceDate || '') || 0;",
    'customer debt FIFO canonical invoice timestamp (left)');
  stagedHtml = replaceStagingOnce(stagedHtml,
    "Date.parse(b.invoice.date || b.invoice.createdAt || b.invoice.timestamp || b.invoice.invoiceDate || '') || 0;",
    "Date.parse(b.invoice.createdAt || b.invoice.date || b.invoice.timestamp || b.invoice.invoiceDate || '') || 0;",
    'customer debt FIFO canonical invoice timestamp (right)');

  stagedHtml = replaceStagingOnce(stagedHtml,
    "const normalized = String(value).trim()\n                .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))",
    "const normalized = String(value).trim()\n                .split(String.fromCharCode(8206)).join('')\n                .split(String.fromCharCode(8207)).join('')\n                .split(String.fromCharCode(8234)).join('')\n                .split(String.fromCharCode(8235)).join('')\n                .split(String.fromCharCode(8236)).join('')\n                .split(String.fromCharCode(8237)).join('')\n                .split(String.fromCharCode(8238)).join('')\n                .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))",
    'Arabic report date parser strips bidirectional control marks');

  const fleetPosFinalizeAnchor = "            finalizeSale();\n            return true;";
  if (stagedHtml.split(fleetPosFinalizeAnchor).length - 1 !== 1) {
    throw new Error('Expected exactly one durable POS finalize boundary');
  }
  const salesReportTitles = ["تقرير المبيعات اليومية","تقرير المبيعات الأسبوعية","تقرير المبيعات الشهرية","تقرير المبيعات السنوية","تقرير المبيعات حسب المنتج","تقرير المبيعات حسب التصنيف","تقرير المبيعات حسب العميل","تقرير المبيعات حسب المستخدم","تقرير المبيعات حسب المخزن","تقرير المبيعات حسب طريقة الدفع","تقرير المنتجات الأكثر مبيعاً","تقرير المنتجات الأقل مبيعاً","تقرير مقارنة فترات المبيعات","تقرير أداء نقاط البيع"];
  const salesGroupStart = stagedHtml.indexOf('aria-labelledby="anasQuerySalesHeading"');
  const salesGroupEnd = salesGroupStart >= 0 ? stagedHtml.indexOf('</section>', salesGroupStart) : -1;
  if (salesGroupStart < 0 || salesGroupEnd < 0) throw new Error('Canonical sales report menu group was not found');
  if (salesReportTitles.some(title => stagedHtml.includes("showReportDetails('" + title + "')"))) {
    throw new Error('Sales report menu entries must not be duplicated in the staging shell');
  }
  const salesReportMenuEntries = salesReportTitles.map(title =>
    '<button type="button" class="anas-query-row" data-report-entry onclick="showReportDetails(\'' + title + '\')">' +
    '<span class="anas-query-arrow" aria-hidden="true">‹</span><span class="anas-query-row-label">' + title + '</span></button>'
  ).join('\n');
  stagedHtml = stagedHtml.slice(0, salesGroupEnd) + salesReportMenuEntries + stagedHtml.slice(salesGroupEnd);

  const salesReportScriptTag = '<script src="./sales-report-engine.js" defer></script>';
  if (stagedHtml.includes(salesReportScriptTag)) throw new Error('Sales report enhancement must not be duplicated in the staging shell');
  stagedHtml = insertBeforeLastDocumentTag(stagedHtml, '</body>', '  ' + salesReportScriptTag + '\n');
  if (stagedHtml.split(salesReportScriptTag).length - 1 !== 1) throw new Error('Staging sales report enhancement was not injected exactly once');

  // Parse the exact transformed staging shell before it can reach Chromium or Hosting.
  assertInlineClassicScriptsParse(stagedHtml);
  await fs.writeFile(erpIndexPath, stagedHtml, 'utf8');

  // Preserve the dedicated reverse-ledger test console at the Hosting root.
  let consoleHtml = await fs.readFile(path.join(rootDir, 'staging/index.html'), 'utf8');
  consoleHtml = consoleHtml.replaceAll('../reverse-ledger/', './reverse-ledger/');
  await fs.writeFile(path.join(outDir, 'index.html'), consoleHtml, 'utf8');
  await copyRelative(rootDir, outDir, 'staging/reverse-ledger-gateway.js');
  await fs.rename(
    path.join(outDir, 'staging/reverse-ledger-gateway.js'),
    path.join(outDir, 'reverse-ledger-gateway.js')
  );
  for (const file of [
    'reverse-ledger/reverse-ledger.js',
    'reverse-ledger/reverse-ledger-modal.js',
    'reverse-ledger/settlement-allocation-modal.js'
  ]) await copyRelative(rootDir, outDir, file);

  const consoleConfig = {
    firebaseConfig: { ...firebaseConfig },
    ...(siteKey ? { appCheckSiteKey: siteKey } : {}),
    allowedOrigins: ['https://' + PROJECT_ID + '.web.app'],
    functionsRegion: 'us-central1'
  };
  await fs.writeFile(
    path.join(outDir, 'config.js'),
    'window.ANAS_REVERSE_LEDGER_STAGING_CONFIG = ' + JSON.stringify(consoleConfig) + ';\n',
    { mode: 0o600 }
  );

  for (const relativePath of [
    'index.html', 'config.js', 'reverse-ledger-gateway.js',
    'erp/index.html', 'erp/sw.js', 'erp/manifest.webmanifest',
    'erp/anas-pos-floating-cart.js', 'erp/anas-pos-floating-cart.css',
    'erp/storage/android-resilient-storage.js',
    'erp/fleet/truck-settlement-engine.mjs',
    'erp/fleet/truck-runtime.mjs',
    'erp/fleet-audit-bridge.mjs',
    'erp/truck-warehouse-reconciliation.js',
    'erp/printing/arabic-escpos-engine.js',
    'erp/core/ai-operations-engine.js',
    'erp/core/ai-conversations.js',
    'erp/core/sovereign-kernel.mjs',
    'erp/safe-update-ui.js',
    'erp/sync/v42-prepared-recovery-runtime.mjs',
    'erp/sync/mutation_capture.mjs',
    'erp/sync/firebase_snapshot_transport.mjs',
    'erp/sync/v42_runtime_installer.mjs',
    'erp/sync/v42_runtime_bootstrap.mjs',
    'erp/core/pos-quick-sale-transaction-bridge.js',
    'erp/micro-pos-core.js', 'erp/pos/micro-pos-engine.mjs', 'erp/pos/micro-pos-deep-core.mjs', 'erp/pos/advanced-financial-engine.mjs',
    'erp/icons/icon.svg',
    'erp/vendor/firebase/firebase-compat.js',
    'erp/vendor/xlsx/xlsx.full.min.js',
    'erp/vendor/pdfjs/pdf.min.js',
    'erp/vendor/pdfjs/pdf.worker.min.js',
    'erp/vendor/tesseract/tesseract.min.js',
    'erp/vendor/tesseract/worker.min.js',
    'erp/vendor/tesseract/core/tesseract-core.wasm.js',
    'erp/vendor/tesseract/core/tesseract-core-simd.wasm.js',
    'erp/vendor/tesseract/core/tesseract-core-lstm.wasm.js',
    'erp/vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js',
    'erp/vendor/tesseract/lang/ara.traineddata.gz',
    'erp/vendor/tesseract/lang/eng.traineddata.gz',
    'erp/vendor/tesseract/lang/fra.traineddata.gz',
    'erp/reverse-ledger/reverse-ledger.js'
  ]) {
    await fs.access(path.join(outDir, relativePath));
  }
  return { outDir, projectId: PROJECT_ID, erpPath: '/erp/', consolePath: '/' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildStagingHosting();
  process.stdout.write('Built isolated ANAS ERP staging bundle: ' + result.erpPath +
    ' (full ERP/POS) and ' + result.consolePath + ' (reverse-ledger console).\n');
}
