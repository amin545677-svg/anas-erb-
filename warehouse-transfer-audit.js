(function (root) {
  'use strict';

  function auditWarehouseTransfers(transfers, movements) {
    if (!Array.isArray(transfers) || !Array.isArray(movements)) {
      throw new TypeError('سجلات التحويلات أو حركات المخزون ليست قوائم صالحة.');
    }

    const issues = [];
    const transferIds = new Set();
    const movementIds = new Set();
    const movementsByReference = new Map();
    let checked = 0;

    // Build one index in O(M); avoid rescanning the complete ledger for every transfer.
    for (const movement of movements) {
      if (!movement || typeof movement !== 'object' || Array.isArray(movement)) {
        issues.push({ code: 'INVALID_MOVEMENT', message: 'يوجد سجل حركة مخزون غير صالح.' });
        continue;
      }
      if (movement.id != null && String(movement.id).trim()) {
        const id = String(movement.id).trim();
        if (movementIds.has(id)) issues.push({ code: 'DUPLICATE_MOVEMENT_ID', id, message: 'معرّف حركة مخزون مكرر: ' + id });
        movementIds.add(id);
      }
      if (movement.referenceType === 'warehouse_transfer') {
        const referenceId = String(movement.referenceId || '').trim();
        if (!movementsByReference.has(referenceId)) movementsByReference.set(referenceId, []);
        movementsByReference.get(referenceId).push(movement);
      }
    }

    for (const transfer of transfers) {
      if (!transfer || typeof transfer !== 'object' || Array.isArray(transfer)) {
        issues.push({ code: 'INVALID_TRANSFER', message: 'يوجد سند تحويل غير صالح.' });
        continue;
      }
      const id = transfer.id == null ? '' : String(transfer.id).trim();
      if (!id) {
        issues.push({ code: 'MISSING_TRANSFER_ID', message: 'يوجد سند تحويل بلا معرّف.' });
        continue;
      }
      if (transferIds.has(id)) {
        issues.push({ code: 'DUPLICATE_TRANSFER_ID', id, message: 'معرّف سند تحويل مكرر: ' + id });
        continue;
      }
      transferIds.add(id);
      checked += 1;

      const qty = transfer.quantity;
      const validQty = (typeof qty === 'number' || typeof qty === 'string') &&
        String(qty).trim() !== '' && Number.isFinite(Number(qty)) && Number(qty) > 0;
      if (!validQty) issues.push({ code: 'INVALID_TRANSFER_QUANTITY', id, message: 'كمية غير صالحة في سند التحويل ' + id });
      if (!transfer.from || !transfer.to || String(transfer.from) === String(transfer.to)) {
        issues.push({ code: 'INVALID_TRANSFER_ROUTE', id, message: 'مخزن المصدر والوجهة غير صالحين في السند ' + id });
      }
      if (transfer.productId == null || String(transfer.productId).trim() === '') {
        issues.push({ code: 'MISSING_PRODUCT_ID', id, message: 'السند ' + id + ' لا يحتوي معرّف منتج.' });
      }

      const related = movementsByReference.get(id) || [];
      const out = related.filter(m => m.type === 'WAREHOUSE_TRANSFER_OUT');
      const incoming = related.filter(m => m.type === 'WAREHOUSE_TRANSFER_IN');
      if (related.length !== 2) issues.push({ code: 'UNEXPECTED_TRANSFER_LEG_COUNT', id, message: 'السند ' + id + ': يجب أن يرتبط بحركتي مخزون فقط.' });
      if (out.length !== 1) issues.push({ code: 'OUT_LEG_COUNT', id, message: 'السند ' + id + ': يجب وجود حركة خروج واحدة فقط.' });
      if (incoming.length !== 1) issues.push({ code: 'IN_LEG_COUNT', id, message: 'السند ' + id + ': يجب وجود حركة دخول واحدة فقط.' });

      const expectedQty = validQty ? Number(qty) : NaN;
      const matches = (m, direction) => {
        if (!m) return false;
        const expectedWarehouse = direction === 'out' ? transfer.from : transfer.to;
        const expectedDelta = direction === 'out' ? -expectedQty : expectedQty;
        return String(m.productId) === String(transfer.productId) &&
          String(m.warehouse || '') === String(expectedWarehouse) &&
          Number.isFinite(Number(m.qty)) && Number(m.qty) === expectedDelta &&
          String(m.fromWarehouse || '') === String(transfer.from) &&
          String(m.toWarehouse || '') === String(transfer.to);
      };
      if (out.length === 1 && !matches(out[0], 'out')) issues.push({ code: 'OUT_LEG_MISMATCH', id, message: 'بيانات حركة الخروج لا تطابق سند التحويل ' + id });
      if (incoming.length === 1 && !matches(incoming[0], 'in')) issues.push({ code: 'IN_LEG_MISMATCH', id, message: 'بيانات حركة الدخول لا تطابق سند التحويل ' + id });
    }

    for (const [referenceId, related] of movementsByReference) {
      if (!transferIds.has(referenceId)) {
        for (const movement of related) {
          issues.push({ code: 'ORPHAN_TRANSFER_MOVEMENT', id: movement.id == null ? '' : String(movement.id), message: 'حركة تحويل بلا سند مرجعي: ' + (movement.id || referenceId || 'غير معروف') });
        }
      }
    }

    return { ok: issues.length === 0, checked, issueCount: issues.length, issues };
  }

  root.anasAuditWarehouseTransfers = auditWarehouseTransfers;
  if (typeof module !== 'undefined' && module.exports) module.exports = { auditWarehouseTransfers };
})(typeof window !== 'undefined' ? window : globalThis);


/* Load isolated P0/P1 fleet and thermal engines only in the browser runtime. */
if (typeof window !== 'undefined') {
  import('./fleet/truck-settlement-engine.mjs').then(function(m){window.ANASTruckFleetEngine=m;window.dispatchEvent(new CustomEvent('anas:fleet-engine-ready'));}).catch(function(e){console.error('[ANAS] fleet engine failed to load',e);});
  import('./printing/arabic-escpos-engine.js').then(function(){
    function installThermalPrinterPanel(){
      if(!document||!window.ANASArabicEscPos||document.getElementById('anasThermalPrinterPanel'))return;
      var view=document.getElementById('view-settings');
      if(!view)return;
      var settingsHeader=view.querySelector('.sub-header-bar');
      if(!settingsHeader)return;
      ['cfgPrinterWidth','cfgPrinterTransport','cfgPrinterBleServiceUuid','cfgPrinterBleCharacteristicUuid','cfgPrinterBleChunkSize','cfgPrinterRightMarginPx','cfgPrinterFontSizePx','cfgPrinterCutPaperMode','cfgPrinterOpenDrawerMode','cfgPrinterAutoPrintAfterSave','cfgPrinterGatewayUrl','cfgReceiptFooter'].forEach(function(id){var field=document.getElementById(id);if(field){var group=field.closest('.field-group');if(group)group.hidden=true;}});
      var engine=window.ANASArabicEscPos,panel=document.createElement('section');
      panel.id='anasThermalPrinterPanel';panel.dir='rtl';panel.setAttribute('aria-label','إعدادات الطابعة');
      var style=document.createElement('style');
      style.textContent='#anasThermalPrinterPanel{--pt-border:var(--mp-border,#d8dee8);--pt-muted:var(--mp-text-muted,#64748b);--pt-card:var(--mp-card,#fff);--pt-ink:var(--mp-navy,#172554);margin:12px 0 calc(92px + env(safe-area-inset-bottom));color:var(--text-main,var(--pt-ink));direction:rtl;min-width:0}#anasThermalPrinterPanel *{box-sizing:border-box}#anasThermalPrinterPanel .pt-card{background:var(--pt-card);border:1px solid var(--pt-border);border-radius:14px;padding:15px;margin:12px 0;display:flex;flex-direction:column;gap:12px;min-width:0}#anasThermalPrinterPanel h3{font-size:15px;line-height:1.5;margin:0;color:var(--pt-ink)}#anasThermalPrinterPanel .pt-help{font-size:12px;line-height:1.7;color:var(--pt-muted);overflow-wrap:anywhere}#anasThermalPrinterPanel label{display:block;width:100%;font-size:13px;font-weight:800;line-height:1.55;margin:0 0 5px}#anasThermalPrinterPanel .pt-field{display:flex;flex-direction:column;gap:5px;min-width:0;width:100%}#anasThermalPrinterPanel input:not([type=checkbox]),#anasThermalPrinterPanel select{display:block;width:100%;min-width:0;min-height:46px;box-sizing:border-box;padding:10px 12px;border:1px solid var(--pt-border);border-radius:10px;background:var(--input-bg,var(--pt-card));color:var(--text-main,var(--pt-ink));font:inherit;line-height:1.4}#anasThermalPrinterPanel input[type=number]{direction:ltr;text-align:left;font-variant-numeric:tabular-nums}#anasThermalPrinterPanel input[dir=ltr]{direction:ltr;text-align:left;font-variant-numeric:tabular-nums}#anasThermalPrinterPanel .pt-paper{display:grid;grid-template-columns:1fr 1fr;gap:10px}#anasThermalPrinterPanel .pt-choice{min-height:48px;padding:10px 6px;border:1.5px solid var(--pt-border);border-radius:11px;background:var(--pt-card);color:var(--pt-ink);font-weight:900;line-height:1.4;white-space:normal}#anasThermalPrinterPanel .pt-choice[aria-pressed=true]{border-color:#2563eb;background:#2563eb12}#anasThermalPrinterPanel .pt-row{display:flex;align-items:center;gap:9px;min-height:44px}#anasThermalPrinterPanel .pt-row input[type=checkbox]{width:20px;height:20px;flex:0 0 20px;margin:0}#anasThermalPrinterPanel .pt-printer-select{display:flex;flex-direction:column;gap:9px;min-width:0}#anasThermalPrinterPanel .pt-btn{min-height:46px;padding:10px 12px;border:0;border-radius:10px;font:inherit;font-weight:900;line-height:1.4;white-space:normal;background:#e2e8f0;color:#172554}#anasThermalPrinterPanel .pt-primary{background:#2563eb;color:#fff}#anasThermalPrinterPanel .pt-status{padding:10px 12px;border-radius:10px;background:var(--mp-bg,#f1f5f9);font-size:12px;line-height:1.8;overflow-wrap:anywhere}#anasThermalPrinterPanel .pt-actions{position:sticky;bottom:env(safe-area-inset-bottom,0);z-index:5;display:grid;grid-template-columns:1fr 1fr;gap:9px;padding:10px;margin-top:12px;background:var(--mp-bg,#f8fafc);border:1px solid var(--pt-border);border-radius:13px;box-shadow:0 -5px 16px #0f172a12}#anasThermalPrinterPanel .pt-actions .pt-btn{min-height:48px}#anasThermalPrinterPanel .pt-advanced{border:1px solid var(--pt-border);border-radius:14px;background:var(--pt-card);overflow:hidden;padding:0}#anasThermalPrinterPanel .pt-advanced>summary{list-style:none;padding:16px;font-weight:900;font-size:15px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px}#anasThermalPrinterPanel .pt-advanced>summary::-webkit-details-marker{display:none}#anasThermalPrinterPanel .pt-advanced>summary:after{content:"＋";font-size:19px;color:#2563eb}#anasThermalPrinterPanel .pt-advanced[open]>summary:after{content:"−"}#anasThermalPrinterPanel .pt-advanced-body{border-top:1px solid var(--pt-border);padding:14px;display:flex;flex-direction:column;gap:12px}#anasThermalPrinterPanel .pt-subdetails{border:1px solid var(--pt-border);border-radius:11px;padding:0 11px}#anasThermalPrinterPanel .pt-subdetails>summary{padding:12px 0;font-weight:800;cursor:pointer}#anasThermalPrinterPanel .pt-diagnostic{font-size:12px;line-height:1.8;overflow-wrap:anywhere}#anasThermalPrinterPanel [hidden]{display:none!important}@media(max-width:420px){#anasThermalPrinterPanel .pt-card{padding:14px;gap:12px}#anasThermalPrinterPanel .pt-printer-select{display:flex;flex-direction:column}#anasThermalPrinterPanel .pt-actions{padding:8px;gap:8px}}';
      panel.appendChild(style);
      panel.innerHTML=
        '<div class="pt-card"><h3>1. الاتصال والورق</h3>'+
          '<div class="pt-field"><label>مقاس الورق</label><div class="pt-paper" id="anasThermalPaper" role="group" aria-label="مقاس الورق"><button type="button" class="pt-choice" data-paper="80mm" aria-pressed="false">80mm — 576px</button><button type="button" class="pt-choice" data-paper="58mm" aria-pressed="false">58mm — 384px</button></div></div>'+
          '<div class="pt-field"><label for="anasThermalTransport">مسار الاتصال</label><select id="anasThermalTransport"><option value="auto">تلقائي</option><option value="android">Bluetooth Classic — Android</option><option value="bluetooth">BLE</option><option value="network">شبكة</option><option value="usb">USB</option><option value="rawbt">RawBT</option></select></div>'+
          '<div class="pt-printer-select"><div class="pt-field"><label for="anasThermalAndroidPrinter">الطابعة المقترنة</label><select id="anasThermalAndroidPrinter"><option value="">اختر طابعة مقترنة…</option></select></div><button type="button" class="pt-btn" id="anasThermalRefreshPrinters">إعادة البحث</button><button type="button" class="pt-btn" id="anasThermalSelectPrinter">اعتماد الطابعة المحددة</button><p class="pt-help" id="anasThermalPrinterInfo">اختر طابعة مقترنة ثم اعتمدها صراحةً.</p></div>'+
          '<div id="anasThermalStatus" class="pt-status" role="status" aria-live="polite">لم يتم إجراء اختبار بعد.</div>'+
        '</div>'+
        '<div class="pt-card"><h3>2. إعدادات الإيصال</h3>'+
          '<div class="pt-field"><label for="anasThermalFont">حجم الخط</label><input id="anasThermalFont" type="number" inputmode="numeric" min="14" max="32" value="20" dir="ltr"></div>'+
          '<div class="pt-field"><label for="anasThermalMargin">الهامش الأيمن (px)</label><input id="anasThermalMargin" type="number" inputmode="numeric" min="0" max="64" value="0" dir="ltr"></div>'+
          '<div class="pt-field"><label for="anasThermalCopies">عدد النسخ</label><select id="anasThermalCopies"><option value="1">1</option><option value="2">2</option><option value="3">3</option></select></div>'+
          '<div class="pt-field"><label for="anasThermalCut">قص الورق</label><select id="anasThermalCut"><option value="0">بدون قص</option><option value="1">جزئي</option><option value="2">كامل</option></select></div>'+
          '<div class="pt-field"><label for="anasThermalDrawer">فتح درج النقود</label><select id="anasThermalDrawer"><option value="0">معطّل</option><option value="1">نبضة 1</option><option value="2">نبضة 2</option></select></div>'+
          '<label class="pt-row" for="anasThermalAuto"><input type="checkbox" id="anasThermalAuto"> الطباعة التلقائية بعد الحفظ</label>'+
          '<div class="pt-field"><label for="anasThermalFooter">نص أسفل الفاتورة</label><input id="anasThermalFooter" type="text" value="شكراً لتعاملكم معنا"></div>'+
        '</div>'+
        '<details class="pt-card pt-advanced" id="anasThermalAdvanced"><summary>3. إعدادات متقدمة وسجل التشخيص</summary><div class="pt-advanced-body">'+
          '<p class="pt-help">تظهر إعدادات الشبكة وBLE عند اختيار مسارها أو فتح هذا القسم.</p>'+
          '<div class="pt-field" id="anasThermalNetworkFields" hidden><label for="anasThermalGateway">رابط بوابة الطابعة</label><input id="anasThermalGateway" type="url" dir="ltr" placeholder="https://print-gateway.local/print"></div>'+
          '<div id="anasThermalBleFields" hidden><div class="pt-field"><label for="anasThermalService">BLE Service UUID</label><input id="anasThermalService" dir="ltr"></div><div class="pt-field"><label for="anasThermalCharacteristic">BLE Write UUID</label><input id="anasThermalCharacteristic" dir="ltr"></div><div class="pt-field"><label for="anasThermalChunk">حجم حزمة BLE</label><input id="anasThermalChunk" type="number" min="20" max="180" step="1" value="20" dir="ltr"></div></div>'+
          '<label class="pt-row" for="anasThermalRawbtFallback"><input type="checkbox" id="anasThermalRawbtFallback"> السماح بالتحويل إلى RawBT عند تعذر الاتصال</label>'+
          '<details class="pt-subdetails"><summary>سجل التشخيص</summary><div class="pt-diagnostic" id="anasThermalDiagnostic" aria-live="polite">Chunks: 0 — Bytes: 0</div><button type="button" class="pt-btn" id="anasThermalRetry">إعادة محاولة المهام المعلقة</button><button type="button" class="pt-btn" id="anasThermalConfirm" hidden>تأكيد خروج الورقة</button><div id="anasThermalPreview" class="pt-diagnostic">معاينة اختبار الطابعة — لا تنشئ فاتورة أو حركة مالية.</div></details>'+
        '</div></details>'+
        '<div class="pt-actions"><button type="button" class="pt-btn pt-primary" id="anasThermalSave">حفظ الإعدادات</button><button type="button" class="pt-btn" id="anasThermalTest">اختبار الطباعة</button></div>'+
        '<div id="anasThermalToast" class="pt-status" role="status" aria-live="polite" hidden></div>';
      settingsHeader.insertAdjacentElement('afterend',panel);
      var $=function(id){return panel.querySelector('#'+id);},status=$('anasThermalStatus'),bridge=window.AnasPrinterBridge||window.AnasPrintBridge||window.Android;
      var saved=engine.getSettings(),appConfig=(window.AppData&&window.AppData.storeConfig)||{},selectedPaper=saved.paper||appConfig.printerWidth||'58mm',lastQueuedId=null;
      $('anasThermalTransport').value=saved.transport||appConfig.printerTransport||'auto';
      $('anasThermalGateway').value=saved.networkUrl||appConfig.printerGatewayUrl||'';
      $('anasThermalService').value=saved.serviceUuid||appConfig.printerBleServiceUuid||'';
      $('anasThermalCharacteristic').value=saved.characteristicUuid||appConfig.printerBleCharacteristicUuid||'';
      $('anasThermalChunk').value=saved.chunkSize||appConfig.printerBleChunkSize||20;
      $('anasThermalFont').value=saved.fontSizePx??appConfig.fontSizePx??20;
      $('anasThermalMargin').value=saved.rightMarginPx??appConfig.rightMarginPx??0;
      $('anasThermalCut').value=String(saved.cutPaperMode??appConfig.cutPaperMode??0);
      $('anasThermalDrawer').value=String(saved.openDrawerMode??appConfig.openDrawerMode??0);
      $('anasThermalAuto').checked=saved.autoPrintAfterSave===true||appConfig.autoPrintAfterSave===true;
      $('anasThermalFooter').value=saved.footer||appConfig.footer||'شكراً لتعاملكم معنا';
      $('anasThermalCopies').value=String(saved.copies||appConfig.printerCopies||1);
      $('anasThermalRawbtFallback').checked=saved.allowRawBTFallback===true;
      $('anasThermalAndroidPrinter').dataset.savedAddress=saved.androidPrinterAddress||'';
      function choosePaper(p){selectedPaper=p;panel.querySelectorAll('[data-paper]').forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-paper')===p));});}
      panel.querySelectorAll('[data-paper]').forEach(function(b){b.addEventListener('click',function(){choosePaper(b.getAttribute('data-paper'));});});choosePaper(selectedPaper);
      function updateAdvancedVisibility(){
        var mode=$('anasThermalTransport').value,advanced=$('anasThermalAdvanced').open;
        $('anasThermalNetworkFields').hidden=!(advanced||mode==='network');
        $('anasThermalBleFields').hidden=!(advanced||mode==='bluetooth');
        if(mode==='network'||mode==='bluetooth')$('anasThermalAdvanced').open=true;
      }
      $('anasThermalTransport').addEventListener('change',updateAdvancedVisibility);
      $('anasThermalAdvanced').addEventListener('toggle',updateAdvancedVisibility);
      updateAdvancedVisibility();
      function current(){return{...engine.getSettings(),paper:selectedPaper,transport:$('anasThermalTransport').value,allowRawBTFallback:$('anasThermalRawbtFallback').checked,networkUrl:$('anasThermalGateway').value.trim(),serviceUuid:$('anasThermalService').value.trim(),characteristicUuid:$('anasThermalCharacteristic').value.trim(),chunkSize:Number($('anasThermalChunk').value),fontSizePx:Number($('anasThermalFont').value),rightMarginPx:Number($('anasThermalMargin').value),cutPaperMode:Number($('anasThermalCut').value),openDrawerMode:Number($('anasThermalDrawer').value),autoPrintAfterSave:$('anasThermalAuto').checked,footer:$('anasThermalFooter').value,copies:Number($('anasThermalCopies').value)};}
      function showToast(message,error){var toast=$('anasThermalToast');toast.textContent=message;toast.hidden=false;toast.style.border=error?'1px solid #dc2626':'1px solid #16a34a';if(window.__anasPrinterToastTimer)clearTimeout(window.__anasPrinterToastTimer);window.__anasPrinterToastTimer=setTimeout(function(){toast.hidden=true;},3200);}
      function syncLegacy(s){var mapping={cfgPrinterWidth:s.paper,cfgPrinterTransport:s.transport,cfgPrinterGatewayUrl:s.networkUrl,cfgPrinterBleServiceUuid:s.serviceUuid,cfgPrinterBleCharacteristicUuid:s.characteristicUuid,cfgPrinterBleChunkSize:s.chunkSize,cfgPrinterRightMarginPx:s.rightMarginPx,cfgPrinterFontSizePx:s.fontSizePx,cfgPrinterCutPaperMode:s.cutPaperMode,cfgPrinterOpenDrawerMode:s.openDrawerMode,cfgPrinterAutoPrintAfterSave:s.autoPrintAfterSave,cfgReceiptFooter:s.footer};Object.keys(mapping).forEach(function(id){var node=document.getElementById(id);if(node){if(node.type==='checkbox')node.checked=!!mapping[id];else node.value=String(mapping[id]??'');}});}
      function save(){
        var s=current(),app=window.AppData,previousConfig=app&&app.storeConfig?{...app.storeConfig}:undefined,previousEngine=engine.getSettings();
        if(!app||typeof window.saveDB!=='function')throw Error('خدمة حفظ بيانات ANAS ERP غير متاحة');
        engine.saveSettings(s);
        app.storeConfig={...(app.storeConfig||{}),printerWidth:s.paper,printerTransport:s.transport,printerGatewayUrl:s.networkUrl,printerBleServiceUuid:s.serviceUuid,printerBleCharacteristicUuid:s.characteristicUuid,printerBleChunkSize:s.chunkSize,printerCopies:s.copies,rightMarginPx:s.rightMarginPx,fontSizePx:s.fontSizePx,cutPaperMode:s.cutPaperMode,openDrawerMode:s.openDrawerMode,autoPrintAfterSave:s.autoPrintAfterSave,footer:s.footer};
        syncLegacy(s);
        var originalAlert=window.alert,blockedAlertMessage='',databaseSaved=false;try{window.alert=function(message){blockedAlertMessage=String(message||'');};databaseSaved=window.saveDB()===true;}finally{window.alert=originalAlert;}if(!databaseSaved){if(previousConfig===undefined)delete app.storeConfig;else app.storeConfig=previousConfig;engine.saveSettings(previousEngine);throw Error(blockedAlertMessage||'لم يؤكد النظام حفظ إعدادات الطابعة في التخزين الدائم');}
        saved={...s};showToast('تم حفظ إعدادات الطابعة بنجاح',false);return s;
      }
      function refreshPrinters(){
        if(!bridge||typeof bridge.getPairedPrinters!=='function'){$('anasThermalPrinterInfo').textContent='قائمة Bluetooth المقترنة متاحة داخل تطبيق ANAS ERP المثبت فقط.';return;}
        try{var list=JSON.parse(bridge.getPairedPrinters()||'[]');$('anasThermalAndroidPrinter').innerHTML='<option value="">اختر طابعة مقترنة…</option>';list.forEach(function(p){var o=document.createElement('option');o.value=p.address;o.textContent=(p.name||'Bluetooth printer')+' — '+p.address;$('anasThermalAndroidPrinter').appendChild(o);});var savedAddress=$('anasThermalAndroidPrinter').dataset.savedAddress;if(savedAddress)$('anasThermalAndroidPrinter').value=savedAddress;if(!list.length)$('anasThermalPrinterInfo').textContent='لا توجد طابعات مقترنة. اقترن بالطابعة من إعدادات Bluetooth في Android ثم أعد البحث.';}catch(e){$('anasThermalPrinterInfo').textContent='تعذر قراءة الأجهزة المقترنة: '+String(e.message||e);}
      }
      $('anasThermalRefreshPrinters').addEventListener('click',refreshPrinters);
      $('anasThermalSelectPrinter').addEventListener('click',function(){try{var address=$('anasThermalAndroidPrinter').value;if(!address)throw Error('اختر طابعة مقترنة أولاً');if(!bridge||typeof bridge.setDefaultPrinter!=='function')throw Error('اعتماد الطابعة يتطلب تطبيق ANAS ERP على Android');if(bridge.setDefaultPrinter(address)!==true)throw Error(typeof bridge.getLastPrintError==='function'?bridge.getLastPrintError():'تعذر اعتماد الطابعة. تحقق من إذن Bluetooth.');var opt=$('anasThermalAndroidPrinter').options[$('anasThermalAndroidPrinter').selectedIndex];engine.saveSettings({...current(),androidPrinterAddress:address,androidPrinterName:opt?opt.textContent:address,transport:'android'});$('anasThermalTransport').value='android';status.textContent='تم اعتماد الطابعة: '+(opt?opt.textContent:address);updateAdvancedVisibility();}catch(e){status.textContent='تعذر اعتماد الطابعة: '+String(e.message||e);}});
      function testDoc(){return engine.buildInvoiceReceipt({businessName:'ANAS ERP',invoiceNumber:'TEST-PRINTER',date:new Date().toLocaleString('ar-DZ'),customerName:'اختبار الطابعة',oldDebtMinor:0n,invoiceTotalMinor:0n,paidMinor:0n,footer:$('anasThermalFooter').value||'اختبار الطابعة'});}
      $('anasThermalSave').addEventListener('click',function(){try{save();}catch(e){showToast('تعذر حفظ إعدادات الطابعة: '+String(e.message||e),true);}});
      $('anasThermalTest').addEventListener('click',async function(){
        var button=$('anasThermalTest');button.disabled=true;
        try{
          var s=save();status.textContent='جارٍ إرسال وصل الاختبار…';
          var result=await engine.printDocument(testDoc(),{printer:s,idempotencyKey:'ANAS-PRINTER-TEST-'+Date.now()});
          lastQueuedId=result.queuedId||null;
          $('anasThermalDiagnostic').textContent='Chunks: '+String(result.chunks??0)+' — Bytes: '+String(result.bytesSent??result.bytes??0)+' — Transport: '+String(result.transport||s.transport);
          $('anasThermalConfirm').hidden=!lastQueuedId;
          if(result.status==='HANDED_OFF'){status.textContent='تم تسليم البيانات إلى الطابعة. تحقق من خروج الورقة فعلياً؛ ثم افتح سجل التشخيص لتأكيدها.';}
          else if(result.status==='QUEUED_FOR_RETRY'){status.textContent='تعذر الاتصال. حُفظت المهمة لإعادة المحاولة: '+String(result.error||'');}
          else{status.textContent='نتيجة الطباعة: '+String(result.status||'غير معروفة');}
        }catch(e){status.textContent='فشل الاختبار: '+(engine.printerErrorMessage?engine.printerErrorMessage(e):String(e.message||e));}
        finally{button.disabled=false;}
      });
      $('anasThermalConfirm').addEventListener('click',async function(){if(!lastQueuedId){status.textContent='لا توجد مهمة اختبار تنتظر تأكيد خروج الورقة.';return;}try{await engine.confirmPrinted(lastQueuedId);status.textContent='تم تأكيد خروج ورقة الاختبار.';lastQueuedId=null;$('anasThermalConfirm').hidden=true;}catch(e){status.textContent='تعذر تأكيد الطباعة: '+String(e.message||e);}});
      $('anasThermalRetry').addEventListener('click',async function(){try{var s=current(),storage=window.ANASResilientStorage;if(!storage)throw Error('التخزين المحلي غير جاهز');var q=engine.createPrintQueue({storage:storage,send:function(bytes,meta){return engine.sendPreferred(bytes,{...s,...meta});}}),items=await q.list(),pending=items.filter(function(x){return x.status==='PENDING';});if(!pending.length){status.textContent='لا توجد مهام طباعة معلقة.';return;}var count=0;for(var item of pending){await q.retry(item.id);count++;lastQueuedId=item.id;}$('anasThermalConfirm').hidden=!lastQueuedId;status.textContent='أعيد إرسال '+count+' مهمة. تحقق من خروج الأوراق قبل تأكيدها.';}catch(e){status.textContent='تعذرت إعادة المحاولة: '+String(e.message||e);}});
      refreshPrinters();
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installThermalPrinterPanel,{once:true});else installThermalPrinterPanel();
  }).catch(function(e){console.error('[ANAS] Arabic ESC/POS engine failed to load',e);});
}
