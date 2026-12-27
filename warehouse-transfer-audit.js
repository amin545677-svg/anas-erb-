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
      var main=document.querySelector('main.main-container'),dashboardGrid=document.querySelector('#view-dashboard .dashboard-grid-8');if(!main||!dashboardGrid)return;
      var view=document.getElementById('view-printer');
      if(!view){
        view=document.createElement('section');view.id='view-printer';view.className='page-view';
        view.innerHTML='<div class="sub-header-bar"><button class="btn-arrow-back" type="button" data-printer-back>‹</button><div class="sub-header-title">الطابعة</div><button class="btn-header-action" type="button" data-printer-settings>⚙️</button></div>';
        view.querySelector('[data-printer-back]').addEventListener('click',function(){if(typeof window.openView==='function')window.openView('dashboard');});
        view.querySelector('[data-printer-settings]').addEventListener('click',function(){if(typeof window.openView==='function')window.openView('settings');});
        main.appendChild(view);
      }
      if(!dashboardGrid.querySelector('[data-erp-module="printer"]')){
        var entry=document.createElement('button');entry.type='button';entry.className='grid-card-item';entry.setAttribute('data-erp-module','printer');entry.setAttribute('aria-label','إعدادات الطابعة وحالة الاتصال');
        entry.innerHTML='<span class="card-icon-box" aria-hidden="true">🖨️</span><span class="card-title-text">الطابعة</span>';
        entry.addEventListener('click',function(){if(typeof window.openView==='function')window.openView('printer');});
        dashboardGrid.appendChild(entry);
      }
      var engine=window.ANASArabicEscPos,panel=document.createElement('section');
      panel.id='anasThermalPrinterPanel';panel.style.cssText='margin:12px;padding:16px;border:1px solid var(--border-color,#d7dce3);border-radius:16px;background:var(--card-bg,#fff);color:var(--text-color,inherit);';
      panel.innerHTML='<h3 style="margin:0 0 8px">الطباعة الحرارية العربية</h3><p style="margin:0 0 12px;font-size:13px;opacity:.78">اختيار مقاس الورق ومسار الاتصال، مع حفظ الطباعة المتعثرة محلياً لإعادة المحاولة.</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px"><label>مقاس الورق<select id="anasThermalPaper" style="display:block;width:100%;padding:9px;border-radius:9px"><option value="58mm">58mm — 384px</option><option value="80mm">80mm — 576px</option></select></label><label>مسار الطباعة<select id="anasThermalTransport" style="display:block;width:100%;padding:9px;border-radius:9px"><option value="auto">تلقائي (Bluetooth / Android)</option><option value="android">Android Bluetooth SPP</option><option value="bluetooth">Bluetooth BLE</option><option value="rawbt">RawBT</option></select></label></div><div style="display:grid;grid-template-columns:1fr auto;gap:8px;margin-top:10px"><label>طابعة Android المقترنة<select id="anasThermalAndroidPrinter" style="display:block;width:100%;padding:9px;border-radius:9px"><option value="">لم يتم اختيار طابعة</option></select></label><button type="button" id="anasThermalRefreshPrinters" style="padding:9px 12px">إعادة البحث</button></div><button type="button" id="anasThermalSelectPrinter" style="padding:9px 12px;margin-top:8px">اعتماد الطابعة المحددة</button><label style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="anasThermalRawbtFallback"> السماح بالتحويل إلى RawBT عند تعذر المسارات الأخرى</label><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="anasThermalSave" style="padding:10px 14px;border:0;border-radius:9px">حفظ الإعدادات</button><button type="button" id="anasThermalTest" style="padding:10px 14px;border:0;border-radius:9px">طباعة وصل اختبار</button><button type="button" id="anasThermalRetry" style="padding:10px 14px;border:0;border-radius:9px">إعادة محاولة الطباعة</button><button type="button" id="anasThermalShare" style="padding:10px 14px;border:0;border-radius:9px">مشاركة صورة الاختبار</button></div><p id="anasThermalStatus" role="status" aria-live="polite" style="margin:12px 0 0;font-size:13px">جاهز للإعداد</p>';
      view.appendChild(panel);
      var paper=panel.querySelector('#anasThermalPaper'),transport=panel.querySelector('#anasThermalTransport'),fallback=panel.querySelector('#anasThermalRawbtFallback'),status=panel.querySelector('#anasThermalStatus'),androidPrinter=panel.querySelector('#anasThermalAndroidPrinter'),bridge=window.AnasPrinterBridge||window.AnasPrintBridge;
      var saved=engine.getSettings();paper.value=saved.paper||'58mm';transport.value=saved.transport||'auto';fallback.checked=saved.allowRawBTFallback!==false;
      function refreshAndroidPrinters(){if(!bridge||typeof bridge.getPairedPrinters!=='function'){status.textContent='اختيار طابعة Android متاح داخل تطبيق ANAS ERP المثبت فقط.';return;}try{var list=JSON.parse(bridge.getPairedPrinters()||'[]');androidPrinter.innerHTML='<option value="">اختر طابعة مقترنة…</option>';list.forEach(function(p){var o=document.createElement('option');o.value=p.address;o.textContent=(p.name||'Bluetooth printer')+' — '+p.address;androidPrinter.appendChild(o);});if(saved.androidPrinterAddress)androidPrinter.value=saved.androidPrinterAddress;if(!list.length)status.textContent='لم تظهر أجهزة. إذا طلب Android إذن الأجهزة القريبة، وافق ثم اضغط إعادة البحث.';}catch(e){status.textContent='تعذر قراءة الطابعات المقترنة: '+String(e.message||e);}}
      function settings(){return{...engine.getSettings(),paper:paper.value,transport:transport.value,allowRawBTFallback:fallback.checked};}
      function save(){engine.saveSettings(settings());status.textContent='تم حفظ إعدادات الطابعة على هذا الجهاز.';return settings();}
      panel.querySelector('#anasThermalRefreshPrinters').addEventListener('click',refreshAndroidPrinters);
      panel.querySelector('#anasThermalSelectPrinter').addEventListener('click',function(){try{var address=androidPrinter.value;if(!address)throw Error('اختر طابعة مقترنة أولاً');if(!bridge||typeof bridge.setDefaultPrinter!=='function')throw Error('ميزة اختيار الطابعة تتطلب تطبيق Android');if(bridge.setDefaultPrinter(address)!==true)throw Error('تعذر اعتماد الطابعة. تحقق من إذن Bluetooth ثم أعد البحث.');var chosen=androidPrinter.options[androidPrinter.selectedIndex];engine.saveSettings({...engine.getSettings(),androidPrinterAddress:address,androidPrinterName:chosen?chosen.textContent:'Bluetooth printer',transport:'android'});transport.value='android';status.textContent='تم اعتماد الطابعة على هذا الجهاز: '+(chosen?chosen.textContent:address);}catch(e){status.textContent='تعذر اعتماد الطابعة: '+String(e.message||e);}});
      refreshAndroidPrinters();
      function testDocument(){return engine.buildInvoiceReceipt({businessName:'ANAS ERP',invoiceNumber:'THERMAL-TEST',date:new Date().toLocaleString('ar-DZ'),customerName:'اختبار الطابعة',oldDebtMinor:0n,invoiceTotalMinor:0n,paidMinor:0n,footer:'اختبار وضوح العربية والأرقام'});}
      panel.querySelector('#anasThermalSave').addEventListener('click',function(){try{save();}catch(e){status.textContent='تعذر الحفظ: '+String(e.message||e);}});
      panel.querySelector('#anasThermalTest').addEventListener('click',async function(){try{var s=save();status.textContent='جارٍ تجهيز الإيصال والاتصال بالطابعة…';var result=await engine.printDocument(testDocument(),{printer:s,idempotencyKey:'THERMAL-TEST-'+Date.now()});status.textContent=result.status==='QUEUED_FOR_RETRY'?'حُفظ الإيصال في طابور الطباعة. أعد المحاولة بعد فحص الطابعة.':'تم تسليم بيانات الإيصال إلى مقبس Bluetooth؛ تحقق من خروج الورقة.';}catch(e){status.textContent='تعذرت الطباعة: '+String(e.message||e);}});
      panel.querySelector('#anasThermalRetry').addEventListener('click',async function(){try{var s=save(),storage=window.ANASResilientStorage;if(!storage)throw Error('التخزين المحلي غير جاهز');var q=engine.createPrintQueue({storage:storage,send:function(bytes,meta){return engine.sendPreferred(bytes,{...s,...meta});}}),items=await q.list(),pending=items.filter(x=>x.status==='PENDING');if(!pending.length){status.textContent='لا توجد مهام طباعة معلقة.';return;}var count=0;for(var item of pending){await q.retry(item.id);count++;}status.textContent='تم تسليم '+count+' مهمة إلى مسار الطباعة. تحقق من خروج كل إيصال قبل اعتباره مطبوعاً.';}catch(e){status.textContent='بقيت مهمة الطباعة محفوظة: '+String(e.message||e);}});
      panel.querySelector('#anasThermalShare').addEventListener('click',async function(){try{var s=save(),canvas=engine.renderReceiptCanvas(testDocument(),{paper:s.paper});await engine.shareImage(canvas);status.textContent='تم فتح مشاركة صورة الإيصال.';}catch(e){status.textContent='تعذرت مشاركة الصورة: '+String(e.message||e);}});
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installThermalPrinterPanel,{once:true});else installThermalPrinterPanel();
  }).catch(function(e){console.error('[ANAS] Arabic ESC/POS engine failed to load',e);});
}
