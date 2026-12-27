(function(){
"use strict";
function mount(){
 const w=document.getElementById("cfgPrinterWidth");if(!w||document.getElementById("anasPrinterStudio"))return;
 const legacy=w.closest(".field-group");if(!legacy)return;
 const footer=document.getElementById("cfgReceiptFooter")?.closest(".field-group");
 legacy.hidden=true;if(footer)footer.hidden=true;
 const panel=document.createElement("section");panel.id="anasPrinterStudio";panel.dir="rtl";panel.setAttribute("aria-label","مركز الطباعة");
 panel.innerHTML=\`
 <style>
 #anasPrinterStudio{--pi:var(--mp-navy,#172554);--pm:var(--mp-text-muted,#64748b);--pl:var(--mp-border,#dbe3ef);color:var(--text-main,var(--pi));margin:12px 0}
 #anasPrinterStudio .pc{background:var(--mp-card,#fff);border:1px solid var(--pl);border-radius:15px;padding:13px;margin:10px 0;box-shadow:0 3px 12px #0f172a0a}
 #anasPrinterStudio .pt{font-size:17px;font-weight:900;color:var(--pi)}#anasPrinterStudio .pm{font-size:12px;color:var(--pm);line-height:1.7}
 #anasPrinterStudio .pg{display:grid;grid-template-columns:1fr 1fr;gap:8px}
 #anasPrinterStudio button,#anasPrinterStudio input,#anasPrinterStudio select{font:inherit}
 #anasPrinterStudio .choice{border:1.5px solid var(--pl);border-radius:11px;padding:11px 6px;background:var(--mp-card,#fff);color:var(--pi);font-weight:900}
 #anasPrinterStudio .choice[aria-pressed=true]{border-color:#2563eb;background:#2563eb12}
 #anasPrinterStudio label{display:block;font-size:13px;font-weight:800;margin:9px 0 4px}
 #anasPrinterStudio input,#anasPrinterStudio select{width:100%;box-sizing:border-box;border:1.5px solid var(--pl);border-radius:10px;padding:10px;background:var(--input-bg,var(--mp-card,#fff));color:var(--text-main,var(--pi))}
 #anasPrinterStudio .preview{background:#fff;color:#111827;border:1px dashed #94a3b8;border-radius:9px;padding:13px;max-width:320px;margin:10px auto;font-family:Tahoma,Arial,sans-serif}
 #anasPrinterStudio .line{display:flex;justify-content:space-between;gap:8px;font-size:12px;margin:8px 0}
 #anasPrinterStudio .actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
 #anasPrinterStudio .btn{border:0;border-radius:10px;padding:12px 7px;font-weight:900;background:#e2e8f0;color:#172554}
 #anasPrinterStudio .primary{background:#2563eb;color:#fff}
 #anasPrinterStudio .status{font-size:12px;line-height:1.7;padding:9px;border-radius:9px;background:var(--mp-bg,#f1f5f9);margin-top:8px}
 #anasPrinterStudio details summary{font-weight:900;padding:8px 0}
 @media(max-width:380px){#anasPrinterStudio .pc{padding:10px}}
 </style>
 <div class="pc"><div class="pt">🖨️ مركز الطباعة</div><div class="pm">واجهة تشغيل موحدة بأسلوب Micro POS</div><div id="apsStatus" class="status" role="status">جاهز لضبط الطابعة.</div></div>
 <div class="pc"><div class="pt">1 · مقاس الورق</div><div class="pg" style="margin-top:10px"><button class="choice" data-paper="58mm" aria-pressed="true">58 mm<small>رول صغير</small></button><button class="choice" data-paper="80mm" aria-pressed="false">80 mm<small>رول عريض</small></button></div></div>
 <div class="pc"><div class="pt">2 · الاتصال بالطابعة</div><label>طريقة الاتصال</label><select id="apsTransport"><option value="auto">تلقائي</option><option value="android">جسر Android</option><option value="bluetooth">Bluetooth LE</option><option value="rawbt">RawBT — Bluetooth Classic</option><option value="usb">USB</option><option value="network">بوابة الشبكة</option><option value="system">طباعة النظام</option></select><label>رابط بوابة الشبكة</label><input id="apsGateway" type="url" dir="ltr" placeholder="https://print-gateway.local/print"><div class="pm">Bluetooth Classic يحتاج RawBT أو جسر Android؛ BLE اتصال مختلف.</div></div>
 <div class="pc"><div class="pt">3 · معاينة الإيصال</div><div class="preview" id="apsPreview"><div style="text-align:center;font-size:17px;font-weight:900">ANAS ERP</div><div style="text-align:center">اختبار الطباعة</div><hr><div class="line"><span>الإيصال</span><b>TEST-001</b></div><div class="line"><span>منتج تجريبي × 2</span><b>1,000 دج</b></div><hr><div style="text-align:center;font-size:11px">شكراً لثقتكم</div></div><div class="actions"><button class="btn" id="apsRefresh">تحديث المعاينة</button><button class="btn primary" id="apsTest">اختبار الطباعة</button></div><div class="status" id="apsTestStatus" aria-live="polite">الاختبار لا ينشئ فاتورة أو حركة مالية.</div></div>
 <div class="pc"><div class="pt">4 · تخصيص الإيصال</div><div class="pg"><div><label>الهامش (px)</label><input id="apsMargin" type="number" min="0" max="64" value="0"></div><div><label>حجم الخط</label><input id="apsFont" type="number" min="14" max="32" value="20"></div></div><label>تذييل الفاتورة</label><input id="apsFooter" value="شكراً لتعاملكم مع Anas ERP! مرحبا بكم دائماً."><label><input id="apsAuto" type="checkbox" style="width:auto"> طباعة تلقائية بعد حفظ الفاتورة</label></div>
 <div class="pc"><details><summary>⚙️ إعدادات متقدمة</summary><label>BLE Service UUID</label><input id="apsService" dir="ltr"><label>BLE Characteristic UUID</label><input id="apsCharacteristic" dir="ltr"><label>حجم حزمة BLE</label><input id="apsChunk" type="number" min="20" max="180" value="20"><div class="pg"><div><label>قص الورق</label><select id="apsCut"><option value="0">معطل</option><option value="1">جزئي</option><option value="2">كامل</option></select></div><div><label>فتح درج النقود</label><select id="apsDrawer"><option value="0">معطل</option><option value="1">نبضة 1</option><option value="2">نبضة 2</option></select></div></div></details></div>
 <div class="actions"><button class="btn primary" id="apsSave">💾 حفظ إعدادات الطابعة</button><button class="btn" id="apsSaveAll">حفظ جميع الإعدادات</button></div>\`;
 legacy.parentNode.insertBefore(panel,legacy);
 const engine=window.ANASArabicEscPos,app=window.AppData?.storeConfig||{},saved=engine?.getSettings?.()||{};
 const el=id=>document.getElementById(id),put=(id,v)=>{if(v!==undefined&&v!==null)el(id).value=String(v);};
 put("apsTransport",saved.transport||app.printerTransport||"auto");put("apsGateway",saved.networkUrl||app.printerGatewayUrl||"");
 put("apsService",saved.serviceUuid||app.printerBleServiceUuid||"");put("apsCharacteristic",saved.characteristicUuid||app.printerBleCharacteristicUuid||"");
 put("apsChunk",saved.chunkSize||app.printerBleChunkSize||20);put("apsMargin",saved.rightMarginPx??app.rightMarginPx??0);put("apsFont",saved.fontSizePx??app.fontSizePx??20);
 put("apsCut",saved.cutPaperMode??app.cutPaperMode??0);put("apsDrawer",saved.openDrawerMode??app.openDrawerMode??0);put("apsFooter",app.footer||"شكراً لتعاملكم مع Anas ERP! مرحبا بكم دائماً.");
 el("apsAuto").checked=saved.autoPrintAfterSave===true||app.autoPrintAfterSave===true;
 function choose(p){w.value=p;panel.querySelectorAll("[data-paper]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.paper===p)));el("apsPreview").style.maxWidth=p==="80mm"?"390px":"320px";}
 choose(saved.paper||app.printerWidth||"58mm");
 panel.querySelectorAll("[data-paper]").forEach(b=>b.addEventListener("click",()=>choose(b.dataset.paper)));
 function sync(){const map={cfgPrinterWidth:w.value,cfgPrinterTransport:el("apsTransport").value,cfgPrinterGatewayUrl:el("apsGateway").value,cfgPrinterBleServiceUuid:el("apsService").value,cfgPrinterBleCharacteristicUuid:el("apsCharacteristic").value,cfgPrinterBleChunkSize:el("apsChunk").value,cfgPrinterRightMarginPx:el("apsMargin").value,cfgPrinterFontSizePx:el("apsFont").value,cfgPrinterCutPaperMode:el("apsCut").value,cfgPrinterOpenDrawerMode:el("apsDrawer").value,cfgReceiptFooter:el("apsFooter").value};for(const [id,v] of Object.entries(map))if(document.getElementById(id))document.getElementById(id).value=v;const a=document.getElementById("cfgPrinterAutoPrintAfterSave");if(a)a.checked=el("apsAuto").checked;}
 function save(){try{sync();if(typeof window.saveAppSettings!=="function")throw Error("وظيفة الحفظ غير متاحة");window.saveAppSettings();if(engine.getSettings().paper!==w.value)throw Error("لم يتم تأكيد حفظ إعدادات المحرك");el("apsTestStatus").textContent="تم حفظ إعدادات الطابعة.";return true;}catch(e){el("apsTestStatus").textContent="فشل الحفظ: "+(e.message||e);return false;}}
 el("apsSave").addEventListener("click",save);el("apsSaveAll").addEventListener("click",()=>{sync();window.saveAppSettings?.();});
 el("apsRefresh").addEventListener("click",()=>{choose(w.value);el("apsTestStatus").textContent="تم تحديث المعاينة.";});
 el("apsTest").addEventListener("click",async()=>{const b=el("apsTest"),out=el("apsTestStatus");b.disabled=true;try{if(!save())throw Error("تعذر حفظ الإعدادات");if(!engine?.buildTestPrint||!engine?.printDocument)throw Error("محرك الطباعة غير جاهز");const result=await engine.printDocument(engine.buildTestPrint(w.value),{printer:{...engine.getSettings(),paper:w.value},idempotencyKey:"ANAS-PRINTER-TEST-"+w.value+"-"+Date.now().toString(36)});if(result.status==="PRINTED")out.textContent="تم إرسال الاختبار؛ تحقق من خروج الورقة فعلياً.";else if(result.status==="HANDED_OFF"){if(confirm("هل خرجت ورقة الاختبار فعلياً؟")){await engine.confirmPrinted(result.queuedId);out.textContent="تم تأكيد خروج ورقة الاختبار.";}else out.textContent="لم يتم تأكيد خروج الورقة؛ بقيت المهمة معلّقة.";}else out.textContent="تعذر إكمال الطباعة: "+String(result.error||result.status||"");}catch(e){out.textContent="فشل الاختبار: "+(e.message||e);}finally{b.disabled=false;}});
 el("apsTransport").addEventListener("change",()=>{el("apsStatus").textContent="وسيلة الاتصال: "+el("apsTransport").selectedOptions[0].text;});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();