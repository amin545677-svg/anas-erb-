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
      /* Printer is a settings subsection, never a dashboard shortcut or a separate page. */
      var settingsHeader=view.querySelector('.sub-header-bar');
      if(!settingsHeader)return;
      if(document.getElementById('anasThermalPrinterPanel'))return;
      ['cfgPrinterWidth','cfgPrinterTransport','cfgPrinterBleServiceUuid','cfgPrinterBleCharacteristicUuid','cfgPrinterBleChunkSize','cfgPrinterRightMarginPx','cfgPrinterFontSizePx','cfgPrinterCutPaperMode','cfgPrinterOpenDrawerMode','cfgPrinterAutoPrintAfterSave','cfgPrinterGatewayUrl','cfgReceiptFooter'].forEach(function(id){var field=document.getElementById(id);if(field){var group=field.closest('.field-group');if(group)group.hidden=true;}});
      var engine=window.ANASArabicEscPos,panel=document.createElement('section');
      panel.id='anasThermalPrinterPanel';panel.dir='rtl';
      var style=document.createElement('style');
      style.textContent='#anasThermalPrinterPanel{--pt-border:var(--mp-border,#d8dee8);--pt-muted:var(--mp-text-muted,#64748b);--pt-card:var(--mp-card,#fff);--pt-ink:var(--mp-navy,#172554);margin:12px 0 88px;color:var(--text-main,var(--pt-ink))}#anasThermalPrinterPanel .pt-card{background:var(--pt-card);border:1px solid var(--pt-border);border-radius:13px;padding:13px;margin:10px 0}#anasThermalPrinterPanel h3{font-size:15px;margin:0 0 10px;color:var(--pt-ink)}#anasThermalPrinterPanel .pt-help{font-size:12px;line-height:1.7;color:var(--pt-muted)}#anasThermalPrinterPanel label{display:block;font-size:13px;font-weight:800;margin:9px 0 5px}#anasThermalPrinterPanel input,#anasThermalPrinterPanel select{width:100%;box-sizing:border-box;padding:11px;border:1px solid var(--pt-border);border-radius:9px;background:var(--input-bg,var(--pt-card));color:var(--text-main,var(--pt-ink));font:inherit}#anasThermalPrinterPanel .pt-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}#anasThermalPrinterPanel .pt-choice{padding:12px 6px;border:1.5px solid var(--pt-border);border-radius:10px;background:var(--pt-card);color:var(--pt-ink);font-weight:900}#anasThermalPrinterPanel .pt-choice[aria-pressed=true]{border-color:#2563eb;background:#2563eb12}#anasThermalPrinterPanel .pt-row{display:flex;align-items:center;gap:9px}#anasThermalPrinterPanel .pt-row input[type=checkbox]{width:19px;height:19px}#anasThermalPrinterPanel .pt-actions{position:sticky;bottom:0;z-index:5;display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px;background:var(--mp-bg,#f8fafc);border:1px solid var(--pt-border);border-radius:12px;box-shadow:0 -5px 16px #0f172a12}#anasThermalPrinterPanel .pt-btn{padding:12px 8px;border:0;border-radius:9px;font:inherit;font-weight:900;background:#e2e8f0;color:#172554}#anasThermalPrinterPanel .pt-primary{background:#2563eb;color:white}#anasThermalPrinterPanel .pt-status{padding:10px;border-radius:9px;background:var(--mp-bg,#f1f5f9);font-size:12px;line-height:1.8;overflow-wrap:anywhere}#anasThermalPrinterPanel .pt-preview{background:#fff;color:#111827;border:1px dashed #94a3b8;border-radius:9px;padding:14px;max-width:100%;margin:8px auto;font-family:Tahoma,Arial,sans-serif}#anasThermalPrinterPanel .pt-preview-line{display:flex;justify-content:space-between;font-size:12px;margin:8px 0}#anasThermalPrinterPanel .pt-inline{display:flex;gap:8px;align-items:center}#anasThermalPrinterPanel .pt-inline>*{flex:1;min-width:0}#anasThermalPrinterPanel .pt-subsection{margin:10px 0;border:1px solid var(--pt-border);border-radius:11px;background:var(--pt-card);overflow:hidden}#anasThermalPrinterPanel .pt-subsection>summary{list-style:none;padding:13px 14px;font-weight:800;font-size:14px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px}#anasThermalPrinterPanel .pt-subsection>summary::-webkit-details-marker{display:none}#anasThermalPrinterPanel .pt-subsection>summary:after{content:\'＋\';color:#2563eb;font-size:18px}#anasThermalPrinterPanel .pt-subsection[open]>summary:after{content:\'−\'}#anasThermalPrinterPanel .pt-subsection-body{padding:0 12px 12px}#anasThermalPrinterPanel .pt-subsection-body .pt-card{margin:8px 0;padding:11px}#anasThermalPrinterPanel .pt-fields{display:grid;grid-template-columns:1fr 1fr;gap:8px}#anasThermalPrinterPanel .pt-fields>div{min-width:0}#anasThermalPrinterPanel .pt-fields label{font-size:12px;line-height:1.5}#anasThermalPrinterPanel .pt-actions{grid-template-columns:1fr 1fr}#anasThermalPrinterPanel .pt-btn{min-height:44px;white-space:normal;line-height:1.4}@media(max-width:420px){#anasThermalPrinterPanel .pt-fields{grid-template-columns:1fr}#anasThermalPrinterPanel .pt-inline{align-items:stretch}#anasThermalPrinterPanel .pt-inline button{flex:0 0 108px}}#anasThermalPrinterPanel details{border:1px solid var(--pt-border);border-radius:14px;background:var(--pt-card);overflow:hidden}#anasThermalPrinterPanel .pt-disclosure{list-style:none;display:flex;flex-direction:column;gap:5px;padding:17px 15px;cursor:pointer;font-size:19px;font-weight:900;color:var(--pt-ink)}#anasThermalPrinterPanel .pt-disclosure::-webkit-details-marker{display:none}#anasThermalPrinterPanel .pt-disclosure:after{content:\"＋\";font-size:22px;color:#2563eb;align-self:flex-start}#anasThermalPrinterPanel details[open] .pt-disclosure:after{content:\"−\"}#anasThermalPrinterPanel .pt-disclosure small{font-size:12px;font-weight:500;color:var(--pt-muted)}#anasThermalPrinterPanel #anasThermalContent{padding:0 10px 10px}';
      panel.appendChild(style);
      panel.innerHTML='<details id="anasThermalDetails"><summary class="pt-disclosure" aria-controls="anasThermalContent"><span>🖨️ الطابعة</span><small>إعداد الاتصال والورق والفاتورة والاختبار — اضغط لعرض جميع معلومات وإعدادات الطباعة</small></summary><div id="anasThermalContent">';
      panel.innerHTML+='<div class="pt-card"><h3>حالة الطابعة</h3><div id="anasThermalStatus" class="pt-status" role="status" aria-live="polite">افتح إعدادات الاتصال ثم اختر الطابعة واحفظها.</div></div>'+
        '<div class="pt-card"><h3>مقاس ورق الطباعة الحرارية</h3><div class="pt-grid" id="anasThermalPaper" role="group" aria-label="مقاس ورق الطباعة"><button type="button" class="pt-choice" data-paper="58mm">58mm — 384px</button><button type="button" class="pt-choice" data-paper="80mm">80mm — 576px</button></div></div>'+
        '<div class="pt-card"><h3>نوع الطابعة ومسار الاتصال</h3><label for="anasThermalTransport">مسار الطباعة</label><select id="anasThermalTransport"><option value="auto">تلقائي — Android / Bluetooth</option><option value="android">Bluetooth Classic — Android</option><option value="rawbt">RawBT</option><option value="bluetooth">Bluetooth LE (BLE)</option><option value="usb">USB</option><option value="network">طباعة عبر الشبكة</option><option value="system">طباعة النظام</option></select><div class="pt-help">Bluetooth Classic SPP يعمل عبر جسر Android أو RawBT. أما BLE فهو مسار مختلف ويحتاج طابعة تدعم BLE.</div></div>'+
        '<div class="pt-card"><h3>الطابعة المقترنة</h3><label for="anasThermalAndroidPrinter">اختر طابعة من أجهزة Bluetooth المقترنة</label><div class="pt-inline"><select id="anasThermalAndroidPrinter"><option value="">لم يتم اختيار طابعة</option></select><button type="button" class="pt-btn" id="anasThermalRefreshPrinters">إعادة البحث</button></div><button type="button" class="pt-btn" id="anasThermalSelectPrinter" style="width:100%;margin-top:9px">اعتماد الطابعة المحددة</button><div class="pt-help" id="anasThermalPrinterInfo">لا يتم اعتماد أي جهاز تلقائياً؛ يجب اختيار الجهاز صراحةً.</div><label class="pt-row"><input type="checkbox" id="anasThermalRawbtFallback"> السماح بالتحويل إلى RawBT عند تعذر الاتصال</label></div>'+
        '<details class="pt-subsection"><summary>⚙️ إعدادات الاتصال المتقدمة</summary><div class="pt-subsection-body"><div class="pt-card"><p class="pt-help">لا تغيّر هذه القيم إلا إذا طلبها دليل الطابعة أو مسؤول النظام.</p><label for="anasThermalGateway">رابط بوابة الطباعة</label><input id="anasThermalGateway" type="url" dir="ltr" placeholder="https://print-gateway.local/print"><div class="pt-fields"><div><label for="anasThermalService">BLE Service UUID</label><input id="anasThermalService" dir="ltr"></div><div><label for="anasThermalCharacteristic">BLE Write UUID</label><input id="anasThermalCharacteristic" dir="ltr"></div></div><label for="anasThermalChunk">حجم حزمة BLE</label><input id="anasThermalChunk" type="number" min="20" max="180" step="1" value="20"></div></div></details>'+
        '<details class="pt-subsection"><summary>🧾 تنسيق الفاتورة</summary><div class="pt-subsection-body"><div class="pt-card"><div class="pt-fields"><div><label for="anasThermalFont">حجم الخط</label><input id="anasThermalFont" type="number" min="14" max="32" value="20"></div><div><label for="anasThermalMargin">الهامش الأيمن (px)</label><input id="anasThermalMargin" type="number" min="0" max="64" value="0"></div><div><label for="anasThermalCopies">عدد النسخ</label><select id="anasThermalCopies"><option value="1">1</option><option value="2">2</option><option value="3">3</option></select></div><div><label for="anasThermalCut">قص الورق</label><select id="anasThermalCut"><option value="0">بدون قص</option><option value="1">قص جزئي</option><option value="2">قص كامل</option></select></div><div><label for="anasThermalDrawer">فتح درج النقود</label><select id="anasThermalDrawer"><option value="0">معطل</option><option value="1">نبضة 1</option><option value="2">نبضة 2</option></select></div><div><label for="anasThermalAuto">الطباعة التلقائية</label><select id="anasThermalAuto"><option value="false">معطلة</option><option value="true">مفعلة</option></select></div></div></div><label for="anasThermalFooter">نص أسفل الفاتورة</label><input id="anasThermalFooter" value="شكراً لتعاملكم معنا"></div></div></details>'+
        '<details class="pt-subsection"><summary>👁️ معاينة وصل الاختبار</summary><div class="pt-subsection-body"><div class="pt-card"><div id="anasThermalPreview" class="pt-preview"><div style="text-align:center;font-weight:900;font-size:17px">ANAS ERP</div><div style="text-align:center">اختبار الطابعة</div><hr><div class="pt-preview-line"><span>رقم الوصل</span><b>TEST-001</b></div><div class="pt-preview-line"><span>الإجمالي</span><b>0.00 دج</b></div><hr><div style="text-align:center;font-size:11px">شكراً لتعاملكم معنا</div></div><div class="pt-grid"><button type="button" class="pt-btn" id="anasThermalPreviewRefresh">تحديث المعاينة</button><button type="button" class="pt-btn" id="anasThermalShare">مشاركة صورة الاختبار</button></div></div></div></details>'+
        '<div class="pt-actions"><button type="button" class="pt-btn pt-primary" id="anasThermalSave">حفظ الإعدادات</button><button type="button" class="pt-btn" id="anasThermalTest">اختبار الطباعة</button><button type="button" class="pt-btn" id="anasThermalRetry">إعادة محاولة المهام</button><button type="button" class="pt-btn" id="anasThermalConfirm">تأكيد خروج الورقة</button></div>';
      panel.innerHTML+='</div></details>';
      settingsHeader.insertAdjacentElement('afterend',panel);
      var $=function(id){return panel.querySelector('#'+id);},status=$('anasThermalStatus'),bridge=window.AnasPrinterBridge||window.AnasPrintBridge||window.Android;
      var saved=engine.getSettings(),selectedPaper=saved.paper||'58mm',lastQueuedId=null;
      $('anasThermalTransport').value=saved.transport||'auto';$('anasThermalRawbtFallback').checked=saved.allowRawBTFallback===true;
      $('anasThermalGateway').value=saved.networkUrl||'';$('anasThermalService').value=saved.serviceUuid||'';$('anasThermalCharacteristic').value=saved.characteristicUuid||'';
      $('anasThermalChunk').value=saved.chunkSize||20;$('anasThermalFont').value=saved.fontSizePx||20;$('anasThermalMargin').value=saved.rightMarginPx||0;
      $('anasThermalCut').value=String(saved.cutPaperMode||0);$('anasThermalDrawer').value=String(saved.openDrawerMode||0);
      $('anasThermalAuto').value=String(saved.autoPrintAfterSave===true);$('anasThermalFooter').value=saved.footer||'شكراً لتعاملكم معنا';
      $('anasThermalCopies').value=String(saved.copies||1);
      function choosePaper(p){selectedPaper=p;panel.querySelectorAll('[data-paper]').forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-paper')===p));});$('anasThermalPreview').style.maxWidth=p==='80mm'?'100%':'320px';}
      panel.querySelectorAll('[data-paper]').forEach(function(b){b.addEventListener('click',function(){choosePaper(b.getAttribute('data-paper'));});});choosePaper(selectedPaper);
      function current(){return{...engine.getSettings(),paper:selectedPaper,transport:$('anasThermalTransport').value,allowRawBTFallback:$('anasThermalRawbtFallback').checked,networkUrl:$('anasThermalGateway').value.trim(),serviceUuid:$('anasThermalService').value.trim(),characteristicUuid:$('anasThermalCharacteristic').value.trim(),chunkSize:Number($('anasThermalChunk').value),fontSizePx:Number($('anasThermalFont').value),rightMarginPx:Number($('anasThermalMargin').value),cutPaperMode:Number($('anasThermalCut').value),openDrawerMode:Number($('anasThermalDrawer').value),autoPrintAfterSave:$('anasThermalAuto').value==='true',footer:$('anasThermalFooter').value,copies:Number($('anasThermalCopies').value)};}
      function save(){var s=current();engine.saveSettings(s);var mapping={cfgPrinterWidth:s.paper,cfgPrinterTransport:s.transport,cfgPrinterGatewayUrl:s.networkUrl,cfgPrinterBleServiceUuid:s.serviceUuid,cfgPrinterBleCharacteristicUuid:s.characteristicUuid,cfgPrinterBleChunkSize:s.chunkSize,cfgPrinterRightMarginPx:s.rightMarginPx,cfgPrinterFontSizePx:s.fontSizePx,cfgPrinterCutPaperMode:s.cutPaperMode,cfgPrinterOpenDrawerMode:s.openDrawerMode,cfgPrinterAutoPrintAfterSave:s.autoPrintAfterSave,cfgReceiptFooter:s.footer};Object.keys(mapping).forEach(function(id){var node=document.getElementById(id);if(node){if(node.type==='checkbox')node.checked=!!mapping[id];else node.value=String(mapping[id]??'');}});if(typeof window.saveAppSettings==='function')window.saveAppSettings();status.textContent='تم حفظ إعدادات الطابعة على هذا الجهاز.';return s;}
      function refreshPrinters(){if(!bridge||typeof bridge.getPairedPrinters!=='function'){$('anasThermalPrinterInfo').textContent='قائمة Bluetooth المقترنة تتوفر داخل تطبيق ANAS ERP المثبت فقط.';return;}try{var list=JSON.parse(bridge.getPairedPrinters()||'[]');$('anasThermalAndroidPrinter').innerHTML='<option value="">اختر طابعة مقترنة…</option>';list.forEach(function(p){var o=document.createElement('option');o.value=p.address;o.textContent=(p.name||'Bluetooth printer')+' — '+p.address;$('anasThermalAndroidPrinter').appendChild(o);});if(saved.androidPrinterAddress)$('anasThermalAndroidPrinter').value=saved.androidPrinterAddress;if(!list.length)$('anasThermalPrinterInfo').textContent='لا توجد طابعات مقترنة. اقترن بالطابعة من إعدادات Bluetooth في Android ثم أعد البحث.';}catch(e){$('anasThermalPrinterInfo').textContent='تعذر قراءة الأجهزة المقترنة: '+String(e.message||e);}}
      $('anasThermalRefreshPrinters').addEventListener('click',refreshPrinters);
      $('anasThermalSelectPrinter').addEventListener('click',function(){try{var address=$('anasThermalAndroidPrinter').value;if(!address)throw Error('اختر طابعة مقترنة أولاً');if(!bridge||typeof bridge.setDefaultPrinter!=='function')throw Error('ميزة اعتماد الطابعة تتطلب تطبيق ANAS ERP على Android');if(bridge.setDefaultPrinter(address)!==true)throw Error(typeof bridge.getLastPrintError==='function'?bridge.getLastPrintError():'تعذر اعتماد الطابعة. تحقق من إذن Bluetooth.');var opt=$('anasThermalAndroidPrinter').options[$('anasThermalAndroidPrinter').selectedIndex];engine.saveSettings({...current(),androidPrinterAddress:address,androidPrinterName:opt?opt.textContent:address,transport:'android'});$('anasThermalTransport').value='android';status.textContent='تم اعتماد الطابعة: '+(opt?opt.textContent:address);}catch(e){status.textContent='تعذر اعتماد الطابعة: '+String(e.message||e);}});
      function testDoc(){return engine.buildInvoiceReceipt({businessName:'ANAS ERP',invoiceNumber:'TEST-PRINTER',date:new Date().toLocaleString('ar-DZ'),customerName:'اختبار الطابعة',oldDebtMinor:0n,invoiceTotalMinor:0n,paidMinor:0n,footer:$('anasThermalFooter').value||'اختبار الطابعة'});}
      $('anasThermalSave').addEventListener('click',function(){try{save();}catch(e){status.textContent='تعذر الحفظ: '+String(e.message||e);}});
      $('anasThermalTest').addEventListener('click',async function(){try{var s=save();status.textContent='جارٍ إرسال وصل الاختبار…';var result=await engine.printDocument(testDoc(),{printer:s,idempotencyKey:'ANAS-PRINTER-TEST-'+Date.now()});lastQueuedId=result.queuedId||null;if(result.status==='HANDED_OFF'){status.textContent='تم تسليم البيانات إلى الطابعة. تحقق من خروج الورقة ثم اضغط «تأكيد خروج الورقة».';}else if(result.status==='QUEUED_FOR_RETRY'){status.textContent='تعذر الاتصال. حُفظت المهمة لإعادة المحاولة: '+String(result.error||'');}else{status.textContent='نتيجة الطباعة: '+String(result.status||'غير معروفة');}}catch(e){status.textContent='فشل الاختبار: '+(engine.printerErrorMessage?engine.printerErrorMessage(e):String(e.message||e));}});
      $('anasThermalConfirm').addEventListener('click',async function(){if(!lastQueuedId){status.textContent='لا توجد مهمة اختبار تنتظر تأكيد خروج الورقة.';return;}try{await engine.confirmPrinted(lastQueuedId);status.textContent='تم تأكيد خروج ورقة الاختبار.';lastQueuedId=null;}catch(e){status.textContent='تعذر تأكيد الطباعة: '+String(e.message||e);}});
      $('anasThermalRetry').addEventListener('click',async function(){try{var s=save(),storage=window.ANASResilientStorage;if(!storage)throw Error('التخزين المحلي غير جاهز');var q=engine.createPrintQueue({storage:storage,send:function(bytes,meta){return engine.sendPreferred(bytes,{...s,...meta});}}),items=await q.list(),pending=items.filter(function(x){return x.status==='PENDING';});if(!pending.length){status.textContent='لا توجد مهام طباعة معلقة.';return;}var count=0;for(var item of pending){await q.retry(item.id);count++;lastQueuedId=item.id;}status.textContent='أعيد إرسال '+count+' مهمة. تحقق من خروج الأوراق قبل تأكيدها.';}catch(e){status.textContent='تعذرت إعادة المحاولة: '+String(e.message||e);}});
      $('anasThermalPreviewRefresh').addEventListener('click',function(){$('anasThermalPreview').querySelector('div:last-child').textContent=$('anasThermalFooter').value||'شكراً لتعاملكم معنا';status.textContent='تم تحديث المعاينة.';});
      $('anasThermalShare').addEventListener('click',async function(){try{var s=save(),canvas=engine.renderReceiptCanvas(testDoc(),{paper:s.paper});await engine.shareImage(canvas);status.textContent='تم فتح مشاركة صورة الاختبار.';}catch(e){status.textContent='تعذرت مشاركة صورة الاختبار: '+String(e.message||e);}});
      refreshPrinters();
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installThermalPrinterPanel,{once:true});else installThermalPrinterPanel();
  }).catch(function(e){console.error('[ANAS] Arabic ESC/POS engine failed to load',e);});
}
