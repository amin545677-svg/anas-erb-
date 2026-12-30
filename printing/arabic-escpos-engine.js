/* ANAS ERP Arabic ESC/POS — Arabic Canvas raster, GS v 0, printer adapters and durable retry queue. */
(function(root){"use strict";
const QUEUE="ANAS_THERMAL_PRINT_QUEUE_V1",SETTINGS="ANAS_THERMAL_PRINTER_SETTINGS_V1",WIDTHS={"58mm":384,"80mm":576};
const BLE_PRINTER_PROFILES=[
 {serviceUuid:"000018f0-0000-1000-8000-00805f9b34fb",characteristicUuid:"00002af1-0000-1000-8000-00805f9b34fb"},
 {serviceUuid:"0000ff00-0000-1000-8000-00805f9b34fb",characteristicUuid:"0000ff02-0000-1000-8000-00805f9b34fb"},
 {serviceUuid:"e7810a71-73ae-499d-8c15-faa9aef0c3f2",characteristicUuid:"bef8d6c9-9c21-4c9e-b632-bd58c1009f9f"},
 {serviceUuid:"49535343-fe7d-4ae5-8fa9-9fafd205e455",characteristicUuid:"49535343-8841-43f4-a8d4-ecbe34729bb3"},
 {serviceUuid:"0000ae30-0000-1000-8000-00805f9b34fb",characteristicUuid:"0000ae01-0000-1000-8000-00805f9b34fb"},
 {serviceUuid:"0000ffe0-0000-1000-8000-00805f9b34fb",characteristicUuid:"0000ffe1-0000-1000-8000-00805f9b34fb"},
 {serviceUuid:"6e400001-b5a3-f393-e0a9-e50e24dcca9e",characteristicUuid:"6e400002-b5a3-f393-e0a9-e50e24dcca9e"}
];
function minor(v,label){if(typeof v==="bigint")return v;if(typeof v==="number"&&Number.isSafeInteger(v))return BigInt(v);if(typeof v==="string"&&/^-?\d+$/.test(v))return BigInt(v);throw new TypeError(label+" must be integer minor units");}
function money(v){const n=minor(v,"money"),neg=n<0n,a=neg?-n:n;return(neg?"-":"")+(a/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,",")+"."+String(a%100n).padStart(2,"0");}function latinDigits(value){return String(value??"").replace(/[٠-٩۰-۹]/g,ch=>String("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹".indexOf(ch)%10)).replace(/[٫]/g,".").replace(/[٬]/g,",");}
function invoice(d){
 const old=minor(d.oldDebtMinor||0n,"old debt"),total=minor(d.invoiceTotalMinor,"invoice total"),paid=minor(d.paidMinor||0n,"paid"),balance=old+total-paid;
 const display=d.displaySettings||{},opts={...DISPLAY_DEFAULTS,...display};
 const showPreviousDebt=opts.showCustomerPreviousDebt===true;
 if(balance<0n)throw Error("PAID_EXCEEDS_BALANCE");
 const labels=resolveInvoiceLabels(d.invoiceLabels);
 const fields=[[labels.number,d.invoiceNumber||"—"],[labels.date,d.date||"—"],[labels.customer,d.customerName||"—"]];
 if(opts.showCustomerAddressPhone===true){if(d.customerAddress)fields.push([labels.address,d.customerAddress]);if(d.customerPhone)fields.push([labels.phone,d.customerPhone]);}
 if(opts.showTaxQr===true&&d.taxQr)fields.push(["QR الضريبة",String(d.taxQr)]);
 const rows=[];
 for(const x of d.items||[]){
  if(opts.printProductNameSeparateRow===true){rows.push([x.name||""]);rows.push([labels.quantity+": "+String(x.quantity??""),labels.price+": "+money(x.unitPriceMinor),"الإجمالي: "+money(x.totalMinor)]);}
  else rows.push([x.name||"",String(x.quantity??""),money(x.unitPriceMinor),money(x.totalMinor)]);
  if(opts.showProductDescription===true&&x.description)rows.push(["الوصف: "+x.description]);
 }
 const totals=[];
 if(showPreviousDebt)totals.push(["الدين السابق",money(old)]);
 totals.push(["الفاتورة الحالية",money(total)],["المدفوع",money(paid)],["الرصيد الجديد",money(balance)]);
 if(showPreviousDebt)totals.push(["المعادلة",money(old)+" + "+money(total)+" - "+money(paid)+" = "+money(balance)]);
 return{template:"invoice",business:d.businessName||"ANAS ERP",title:labels.salesInvoice,labels,fields,rows,totals,footer:d.footer||opts.footerText||"شكراً لثقتكم"};
}
function buildA4InvoiceDisplay(d={}){
 const opts={...DISPLAY_DEFAULTS,...(d.displaySettings||{})};
 const imageSource=value=>{const source=String(value||"");return /^(?:https?:\/\/|data:image\/(?:png|jpeg|webp);base64,)/i.test(source)?source:"";};
 const items=(Array.isArray(d.items)?d.items:[]).map(item=>({
  ...item,
  productCode:opts.showProductCodeInA4===true?String(item.code||item.barcode||"-"):"",
  expiry:opts.showExpiryInA4===true?String(item.expiryDate||item.expiry||"-"):"",
  description:opts.showProductDescription===true?String(item.description||""):"",
  image:opts.showProductImage===true?imageSource(item.imageUrl||item.imageDataUrl||item.image):""
 }));
 const rawMargins=d.a4Margins||opts.a4Margins||{right:10,left:10,top:30,bottom:30};
 const margins={right:Number(rawMargins.right??10),left:Number(rawMargins.left??10),top:Number(rawMargins.top??30),bottom:Number(rawMargins.bottom??30)};
 for(const value of Object.values(margins)){if(!Number.isInteger(value)||value<0||value>100)throw Error("INVALID_A4_MARGIN");}
 return{showCustomerAddressPhone:opts.showCustomerAddressPhone===true,showCustomerPreviousDebt:opts.showCustomerPreviousDebt===true,
  previousDebt:opts.showCustomerPreviousDebt===true?String(d.previousDebt??0):"",showTaxQr:opts.showTaxQr===true&&!!d.taxQr,taxQr:opts.showTaxQr===true?String(d.taxQr||""):"",
  labels:resolveInvoiceLabels(d.invoiceLabels||opts.invoiceLabels),margins,
  items,a4FooterText:String(d.a4FooterText??opts.a4FooterText??""),footerTopOffset:Number(opts.footerTopOffset??10),
  selectA4OnSend:opts.selectA4OnSend===true,autoPrintAfterSave:opts.autoPrintAfterSave===true};
}
function payment(d){const before=minor(d.debtBeforeMinor,"debt before"),amount=minor(d.amountMinor,"payment");if(amount<=0n||amount>before)throw Error("INVALID_DEBT_PAYMENT");return{template:"payment",business:d.businessName||"ANAS ERP",title:"وصل استلام دفعة مالية",fields:[["رقم السند",d.receiptNumber||"—"],["التاريخ",d.date||"—"],["العميل",d.customerName||"—"],["طريقة الدفع",d.method||"نقداً"]],totals:[["الدين السابق",money(before)],["المبلغ المستلم",money(amount)],["الرصيد المتبقي",money(before-amount)],["المعادلة",money(before)+" - "+money(amount)+" = "+money(before-amount)]],footer:d.footer||"تم استلام المبلغ بنجاح"};}
function manifest(d){return{template:"manifest",business:d.businessName||"ANAS ERP",title:"ورقة تحميل شاحنة",fields:[["رقم الجولة",d.tripId||"—"],["الشاحنة",d.truckPlate||"—"],["السائق",d.driverName||"—"],["المستودع",d.warehouseName||"—"],["التاريخ",d.date||"—"]],rows:(d.items||[]).map(x=>[x.productName||x.name||"",String(x.quantity??""),x.unit||""]),signature:d.receiverName||"توقيع المستلم",footer:d.footer||"تُراجع الكميات عند الاستلام"};}
function statement(d){const opening=minor(d.openingBalanceMinor||0n,"opening balance"),invoices=minor(d.invoiceTotalMinor||0n,"invoice total"),paid=minor(d.paidMinor||0n,"paid"),returns=minor(d.returnCreditMinor||0n,"return credits"),adjustmentDebit=minor(d.adjustmentDebitMinor||0n,"adjustment debit"),adjustmentCredit=minor(d.adjustmentCreditMinor||0n,"adjustment credit"),balance=opening+invoices+adjustmentDebit-paid-returns-adjustmentCredit;if(d.closingBalanceMinor!==undefined&&minor(d.closingBalanceMinor,"closing balance")!==balance)throw Error("STATEMENT_BALANCE_MISMATCH");return{template:"statement",business:d.businessName||"ANAS ERP",title:"كشف حساب عميل",fields:[["العميل",d.customerName||"—"],["الفترة",(d.periodFrom||"البداية")+" — "+(d.periodTo||"حتى اليوم")]],rows:(d.rows||[]).map(x=>[x.date||"—",x.description||"حركة",x.reference||"—",money(x.debitMinor||0n),money(x.creditMinor||0n),money(x.balanceMinor||0n)]),totals:[["الرصيد السابق",money(opening)],["الفواتير",money(invoices)],["المقبوض",money(paid)],["المرتجعات",money(returns)],["تسويات مدينة",money(adjustmentDebit)],["تسويات دائنة",money(adjustmentCredit)],["الرصيد المتبقي",money(balance)],["المعادلة",money(opening)+" + "+money(invoices)+" + "+money(adjustmentDebit)+" - "+money(paid)+" - "+money(returns)+" - "+money(adjustmentCredit)+" = "+money(balance)]],footer:d.footer||"ANAS ERP"};}
function settlement(d){return{template:"settlement",business:d.businessName||"ANAS ERP",title:"تسوية وجرد جولة الشاحنة",fields:[["رقم الجولة",d.tripId||"—"],["السائق",d.driverName||"—"],["الشاحنة",d.truckPlate||"—"]],rows:(d.inventory||[]).map(x=>[x.productName||x.productId,String(x.expected??""),String(x.actual??""),String(x.variance??"0")]),totals:[["تحصيل المبيعات",money(d.cashSalesMinor||0n)],["دفعات الديون القديمة",money(d.oldDebtPaymentsMinor||0n)],["المصاريف الميدانية",money(d.fieldExpensesMinor||0n)],["الصافي الواجب تسليمه",money(d.netDueMinor||0n)],["النقد الفعلي",money(d.actualCashMinor||0n)],["فرق الصندوق",money(d.cashVarianceMinor||0n)]],footer:d.varianceNote||"تم توثيق نتيجة الجرد والتسوية"};}
function wrap(ctx,text,max){const words=latinDigits(text).split(/\s+/),out=[];let line="";for(const word of words){const next=line?line+" "+word:word;if(ctx.measureText(next).width<=max){line=next;continue;}if(line){out.push(line);line="";}if(ctx.measureText(word).width<=max){line=word;continue;}let chunk="";for(const ch of Array.from(word)){if(chunk&&ctx.measureText(chunk+ch).width>max){out.push(chunk);chunk=ch;}else chunk+=ch;}line=chunk;}if(line)out.push(line);return out.length?out:[""];}
function render(doc,opts={}){
 const paper=opts.paper||"58mm",width=opts.widthDots||WIDTHS[paper];if(width!==384&&width!==576)throw Error("PAPER_WIDTH_MUST_BE_384_OR_576");
 const factory=opts.canvasFactory||(root.document&&(()=>root.document.createElement("canvas")));if(!factory)throw Error("CANVAS_UNAVAILABLE");
 const scale=opts.dpiScale||2,fontSize=Math.max(14,Math.min(32,Number(opts.fontSizePx??opts.fontSize??20)||20)),rightMargin=Math.max(0,Math.min(64,Math.round(Number(opts.rightMarginPx??opts.marginRight??0)||0))),lineH=Math.ceil(fontSize*1.55),content=width-28-rightMargin;
 const high=factory(),measure=high.getContext("2d");if(!measure)throw Error("CANVAS_2D_UNAVAILABLE");
 const blocks=[],fontFamily=opts.fontFamily||"Tahoma, Arial, sans-serif";
 const push=(txt,style={})=>{const f=style.font||((style.bold?"700 ":"400 ")+fontSize+"px "+fontFamily);measure.font=f;for(const line of wrap(measure,txt,content))blocks.push({text:line,font:f,align:style.align||"right",gap:style.gap||0});};
 push(doc.business||"ANAS ERP",{bold:true,align:"center",gap:5});push(doc.title||"",{bold:true,align:"center",gap:5});
 for(const f of doc.fields||[])push(String(f[0])+": "+String(f[1]));
 if(doc.rows&&doc.rows.length){push("--------------------------------",{align:"center"});for(const row of doc.rows)push(row.map(String).join(" | "));}
 for(const t of doc.totals||[])push(String(t[0])+": "+String(t[1]),{bold:t[0]==="الرصيد الجديد"||t[0]==="الصافي الواجب تسليمه"});
 if(doc.signature){push("--------------------------------",{align:"center"});push(doc.signature,{align:"center",gap:6});}if(doc.footer)push(doc.footer,{align:"center",gap:Math.max(0,Math.min(200,Number(opts.footerTopOffset??10))) });
 const bottomMarginLines=Math.max(0,Math.min(255,Math.trunc(Number(opts.bottomMarginLines??Math.ceil(Number(opts.bottomMarginPx??0)/lineH))||0)));const height=Math.max(120,26+blocks.reduce((a,b)=>a+lineH+b.gap,0)+bottomMarginLines*lineH);
 high.width=width*scale;high.height=height*scale;const hctx=high.getContext("2d");hctx.scale(scale,scale);hctx.fillStyle="#fff";hctx.fillRect(0,0,width,height);hctx.fillStyle="#000";hctx.textBaseline="top";if("direction"in hctx)hctx.direction="rtl";
 let y=12;for(const b of blocks){hctx.font=b.font;hctx.textAlign=b.align;hctx.fillText(b.text,b.align==="center"?(width-rightMargin)/2:width-14-rightMargin,y,content);y+=lineH+b.gap;}
 const output=factory();output.width=width;output.height=height;const octx=output.getContext("2d");octx.fillStyle="#fff";octx.fillRect(0,0,width,height);octx.drawImage(high,0,0,width,height);return output;
}
function mono(imageData,width,height,threshold=175){
 if(!imageData?.data||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||imageData.data.length<width*height*4)throw TypeError("INVALID_RGBA_IMAGE_DATA");
 const bpr=Math.ceil(width/8),bitmap=new Uint8Array(bpr*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,a=imageData.data[i+3]/255,lum=(.299*imageData.data[i]+.587*imageData.data[i+1]+.114*imageData.data[i+2])*a+255*(1-a);if(lum<threshold)bitmap[y*bpr+(x>>3)]|=0x80>>(x&7);}
 return{bitmap,bytesPerRow:bpr,width,height};
}
function gsv0(r){if(!Number.isInteger(r.bytesPerRow)||r.bytesPerRow<1||!Number.isInteger(r.height)||r.height<1||!(r.bitmap instanceof Uint8Array)||r.bitmap.length!==r.bytesPerRow*r.height)throw TypeError("INVALID_RASTER_BITMAP");const cmd=new Uint8Array(8+r.bitmap.length);cmd.set([0x1d,0x76,0x30,0,r.bytesPerRow&255,(r.bytesPerRow>>8)&255,r.height&255,(r.height>>8)&255]);cmd.set(r.bitmap,8);return cmd;}
function raster(canvas,opts={}){const ctx=canvas.getContext("2d"),r=mono(ctx.getImageData(0,0,canvas.width,canvas.height),canvas.width,canvas.height,opts.threshold||175),img=gsv0(r),tail=[0x0a,0x0a],cut=Number(opts.cutPaperMode??0),drawer=Number(opts.openDrawerMode??0),copies=Number(opts.copies??1),bottomMarginLines=Number(opts.bottomMarginLines??Math.ceil(Number(opts.bottomMarginPx??0)/Math.max(1,Number(opts.lineHeightPx)||31)));if(!Number.isInteger(copies)||copies<1||copies>3)throw Error("INVALID_PRINTER_COPIES");if(!Number.isInteger(bottomMarginLines)||bottomMarginLines<0||bottomMarginLines>255)throw Error("INVALID_BOTTOM_MARGIN");if(bottomMarginLines)tail.push(0x1b,0x64,bottomMarginLines);if(cut===1)tail.push(0x1d,0x56,0x42,0x00);else if(cut===2)tail.push(0x1d,0x56,0x41,0x00);else if(cut!==0)throw Error("INVALID_CUT_PAPER_MODE");if(drawer===1)tail.push(0x1b,0x70,0x00,0x19,0xfa);else if(drawer===2)tail.push(0x1b,0x70,0x01,0x19,0xfa);else if(drawer!==0)throw Error("INVALID_OPEN_DRAWER_MODE");const copySize=2+img.length,out=new Uint8Array(copies*copySize+tail.length);for(let i=0;i<copies;i++){const offset=i*copySize;out.set([0x1b,0x40],offset);out.set(img,offset+2);}out.set(tail,copies*copySize);return{payload:out,width:r.width,height:r.height,bytesPerRow:r.bytesPerRow,copies,bottomMarginLines};}
function b64(bytes){let s="";for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+32768));return root.btoa?root.btoa(s):Buffer.from(bytes).toString("base64");}
function un64(s){if(root.atob){const b=root.atob(s);return Uint8Array.from(b,c=>c.charCodeAt(0));}return Uint8Array.from(Buffer.from(s,"base64"));}
async function saveQueue(storage,q){if(!storage||typeof storage.setItem!=="function")throw Error("INDEXEDDB_BACKED_STORAGE_REQUIRED");await storage.setItem(QUEUE,q);if(storage.flushDurableItems)await storage.flushDurableItems();}
const activePrintJobs=new Map();
function createQueue({storage,send,now=()=>new Date().toISOString()}={}){
 if(!storage||typeof send!=="function")throw Error("STORAGE_AND_SEND_REQUIRED");
 const read=async()=>{const value=await storage.getItem(QUEUE);return Array.isArray(value)?value:[];};
 return Object.freeze({
  async enqueue(bytes,meta={}){
   const q=await read(),id=String(meta.idempotencyKey||("print-"+Date.now()+"-"+q.length));
   const existing=q.find(item=>item.id===id);
   if(existing)return{id,duplicate:true,status:existing.status};
   q.push({id,payloadBase64:b64(bytes),metadata:meta,status:"PENDING",createdAt:now(),attempts:0});
   await saveQueue(storage,q);return{id,duplicate:false,status:"PENDING"};
  },
  async retry(id){
   const key=String(id);
   if(activePrintJobs.has(key))return activePrintJobs.get(key);
   const task=(async()=>{
    const q=await read(),item=q.find(value=>value.id===key);
    if(!item)throw Error("PRINT_JOB_NOT_FOUND");
    if(item.status==="PRINTED")return{id:item.id,status:"PRINTED",duplicate:true};
    if(item.status==="SENT")return{id:item.id,status:"SENT",physicalOutputConfirmed:false,duplicate:true};
    if(item.status==="HANDED_OFF")return{id:item.id,status:"HANDED_OFF",confirmationRequired:true,duplicate:true};
    item.attempts++;
    try{
     const sent=await send(un64(item.payloadBase64),item.metadata);
     if(sent&&sent.status==="PRINT_CONFIRMED"){
      item.status="PRINTED";item.printedAt=now();await saveQueue(storage,q);
      return{id:item.id,status:item.status};
     }
     if(sent&&sent.status==="SENT_TO_BLUETOOTH_SOCKET"){
      item.status="SENT";item.sentAt=now();item.transportResult=sent.status;await saveQueue(storage,q);
      return{id:item.id,status:"SENT",transportResult:item.transportResult,physicalOutputConfirmed:false};
     }
     item.status="HANDED_OFF";item.handedOffAt=now();item.transportResult=sent?.status||"SUBMITTED_TO_TRANSPORT";await saveQueue(storage,q);
     return{id:item.id,status:item.status,confirmationRequired:true,transportResult:item.transportResult,physicalOutputConfirmed:false};
    }catch(error){
     item.status="PENDING";item.lastError=String(error?.message||error);await saveQueue(storage,q);throw error;
    }
   })();
   activePrintJobs.set(key,task);
   try{return await task;}finally{if(activePrintJobs.get(key)===task)activePrintJobs.delete(key);}
  },
  async markHandedOff(id,sent={}){const key=String(id),q=await read(),item=q.find(value=>value.id===key);if(!item)throw Error("PRINT_JOB_NOT_FOUND");if(item.status==="PRINTED")return{id:item.id,status:"PRINTED",duplicate:true};item.status="HANDED_OFF";item.handedOffAt=now();item.transportResult=sent.status||"RAWBT_HANDOFF_REQUESTED";item.transport=sent.transport||"rawbt";await saveQueue(storage,q);return{id:item.id,status:item.status,transportResult:item.transportResult};},
  async confirmPrinted(id){
   const key=String(id),q=await read(),item=q.find(value=>value.id===key);
   if(!item)throw Error("PRINT_JOB_NOT_FOUND");
   if(item.status==="PRINTED")return{id:item.id,status:"PRINTED",duplicate:true};
   // Explicit user confirmation may close a PENDING job after Android's
   // system-print fallback; this path never sends the queued payload again.
   if(!["HANDED_OFF","PENDING"].includes(item.status))throw Error("PRINT_JOB_NOT_AWAITING_CONFIRMATION");
   const confirmationSource=item.status==="HANDED_OFF"?"transport-handoff":"user-confirmed-system-dialog";
   item.status="PRINTED";item.printedAt=now();item.confirmedByUser=true;item.confirmationSource=confirmationSource;
   await saveQueue(storage,q);
   return{id:item.id,status:"PRINTED",confirmed:true,confirmationSource};
  },
  async list(){return(await read()).map(item=>({id:item.id,status:item.status,attempts:item.attempts,metadata:item.metadata,lastError:item.lastError||null}));}
 });
}
async function bluetooth(bytes,settings={}){
 const api=root.navigator?.bluetooth;if(!api)throw Error("WEB_BLUETOOTH_UNAVAILABLE");
 let device=null;
 if(settings.deviceId&&typeof api.getDevices==="function"){const devices=await api.getDevices();device=devices.find(d=>d.id===settings.deviceId)||null;}
 const optionalServices=[...new Set([...BLE_PRINTER_PROFILES.map(p=>p.serviceUuid),...(settings.optionalServices||[]),settings.serviceUuid].filter(Boolean))];
 if(!device){
  const opts=settings.filters?.length?{filters:settings.filters,optionalServices}:{acceptAllDevices:true,optionalServices};
  device=await api.requestDevice(opts);
 }
 if(!device||!device.gatt)throw Error("BLE_PRINTER_NOT_SELECTED");
 const server=await device.gatt.connect();
 let selected=null;
 const writable=ch=>!!(ch&&(ch.properties?.write||ch.properties?.writeWithoutResponse));
 if(settings.serviceUuid&&settings.characteristicUuid){
  try{const service=await server.getPrimaryService(settings.serviceUuid),characteristic=await service.getCharacteristic(settings.characteristicUuid);if(writable(characteristic))selected={service,characteristic};}catch(_){}
 }
 if(!selected){
  for(const profile of BLE_PRINTER_PROFILES){
   try{const service=await server.getPrimaryService(profile.serviceUuid),characteristic=await service.getCharacteristic(profile.characteristicUuid);if(writable(characteristic)){selected={service,characteristic};break;}}catch(_){}
  }
 }
 if(!selected&&typeof server.getPrimaryServices==="function"){
  const services=await server.getPrimaryServices();
  for(const service of services||[]){
   try{const characteristics=await service.getCharacteristics(),characteristic=(characteristics||[]).find(writable);if(characteristic){selected={service,characteristic};break;}}catch(_){}
  }
 }
 if(!selected)throw Error("BLE_PRINTER_WRITE_CHARACTERISTIC_NOT_FOUND");
 const chunkSize=20,delayMs=Math.max(0,Math.min(250,Number(settings.chunkDelayMs)||15));let chunks=0;
 for(let i=0;i<bytes.length;i+=chunkSize){
  const part=bytes.slice(i,i+chunkSize),ch=selected.characteristic;
  if(typeof ch.writeValueWithoutResponse==="function"&&ch.properties?.writeWithoutResponse)await ch.writeValueWithoutResponse(part);
  else if(typeof ch.writeValue==="function")await ch.writeValue(part);
  else throw Error("BLE_PRINTER_CHARACTERISTIC_NOT_WRITABLE");
  chunks++;if(i+chunkSize<bytes.length&&delayMs)await new Promise(resolve=>setTimeout(resolve,delayMs));
 }
 const saved={...getSettings(),...settings,deviceId:device.id,deviceName:device.name||"Bluetooth printer",serviceUuid:selected.service.uuid,characteristicUuid:selected.characteristic.uuid,chunkSize,transport:"auto"};
 try{saveSettings(saved);}catch(_){}
 return{transport:"bluetooth",deviceId:device.id,deviceName:device.name||"Bluetooth printer",serviceUuid:selected.service.uuid,characteristicUuid:selected.characteristic.uuid,bytesSent:bytes.length,chunks,chunkSize,chunkDelayMs:delayMs};
}
async function usb(bytes,settings={}){const api=root.navigator?.usb;if(!api)throw Error("WEB_USB_UNAVAILABLE");let devices=typeof api.getDevices==="function"?await api.getDevices():[];let device=devices.find(d=>(!settings.usbVendorId||d.vendorId===Number(settings.usbVendorId))&&(!settings.usbProductId||d.productId===Number(settings.usbProductId))&&(!settings.usbSerialNumber||d.serialNumber===settings.usbSerialNumber));if(!device){const filters=settings.usbVendorId?[{vendorId:Number(settings.usbVendorId),...(settings.usbProductId?{productId:Number(settings.usbProductId)}:{})}]:[];device=await api.requestDevice({filters});}if(!device)throw Error("USB_PRINTER_NOT_SELECTED");await device.open();try{if(!device.configuration){const cfg=(device.configurations||[]).find(x=>!settings.configurationValue||x.configurationValue===Number(settings.configurationValue))||(device.configurations||[])[0];if(!cfg)throw Error("USB_CONFIGURATION_NOT_FOUND");await device.selectConfiguration(cfg.configurationValue);}const interfaces=device.configuration?.interfaces||[];const candidates=[];for(const iface of interfaces){if(settings.interfaceNumber!=null&&iface.interfaceNumber!==Number(settings.interfaceNumber))continue;for(const alt of iface.alternates||[]){if(settings.alternateSetting!=null&&alt.alternateSetting!==Number(settings.alternateSetting))continue;const endpoint=(alt.endpoints||[]).find(ep=>ep.direction==="out"&&(ep.type==="bulk"||ep.type==="interrupt"));if(endpoint)candidates.push({iface,alt,endpoint});}}const selected=candidates[0];if(!selected)throw Error("USB_BULK_OUT_ENDPOINT_NOT_FOUND");await device.claimInterface(selected.iface.interfaceNumber);if(selected.alt.alternateSetting)await device.selectAlternateInterface(selected.iface.interfaceNumber,selected.alt.alternateSetting);const result=await device.transferOut(selected.endpoint.endpointNumber,bytes);if(!result||result.status!=="ok"||(result.bytesWritten!=null&&result.bytesWritten!==bytes.length))throw Error("USB_TRANSFER_INCOMPLETE");try{saveSettings({...getSettings(),...settings,usbVendorId:device.vendorId,usbProductId:device.productId,usbSerialNumber:device.serialNumber||"",transport:"auto"});}catch(_){}return{transport:"usb",vendorId:device.vendorId,productId:device.productId,bytesSent:result.bytesWritten??bytes.length};}finally{try{await device.close();}catch(_){}}}
async function network(bytes,settings={}){if(!settings.networkUrl)throw Error("NETWORK_PRINT_GATEWAY_URL_REQUIRED");if(typeof root.fetch!=="function"||typeof root.URL!=="function")throw Error("NETWORK_PRINT_UNAVAILABLE");let url;try{url=new root.URL(String(settings.networkUrl));}catch(_){throw Error("INVALID_NETWORK_PRINT_GATEWAY_URL");}if(!["https:","http:"].includes(url.protocol)||url.username||url.password||url.hash)throw Error("UNSAFE_NETWORK_PRINT_GATEWAY_URL");if(url.protocol==="http:"&&!/^(localhost|127\\.0\\.0\\.1|\\[::1\\])$/i.test(url.hostname)&&root.location?.protocol==="https:")throw Error("NETWORK_PRINT_GATEWAY_BLOCKED_AS_MIXED_CONTENT");const controller=typeof root.AbortController==="function"?new root.AbortController():null;const timeout=setTimeout(()=>controller?.abort(),Math.max(1000,Math.min(30000,Number(settings.networkTimeoutMs)||12000)));try{const response=await root.fetch(url.href,{method:"POST",mode:"cors",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/octet-stream","X-ANAS-Print-Protocol":"ESC-POS"},body:bytes,...(controller?{signal:controller.signal}:{})});if(!response.ok)throw Error("NETWORK_PRINT_GATEWAY_HTTP_"+response.status);return{transport:"network",status:"SENT_TO_GATEWAY",httpStatus:response.status,bytesSent:bytes.length};}catch(error){if(error?.name==="AbortError")throw Error("NETWORK_PRINT_GATEWAY_TIMEOUT");throw error;}finally{clearTimeout(timeout);}}
async function android(bytes){const bridge=root.Android||root.AnasPrintBridge||root.AnasPrinterBridge;if(!bridge||typeof bridge.printEscPosBase64!=="function")throw Error("ANDROID_RAW_PRINT_BRIDGE_UNAVAILABLE");const accepted=bridge.printEscPosBase64(b64(bytes));if(accepted!==true){let detail="تعذر الإرسال عبر جسر Android.",nativeCode="ANDROID_BLUETOOTH_SPP_WRITE_FAILED";try{if(typeof bridge.getLastPrintError==="function")detail=String(bridge.getLastPrintError()||detail);if(typeof bridge.getLastPrintErrorCode==="function")nativeCode=String(bridge.getLastPrintErrorCode()||nativeCode);}catch(_){}const error=Error(detail);error.code=nativeCode;error.nativeCode=nativeCode;throw error;}return{transport:"android-spp",status:"SENT_TO_BLUETOOTH_SOCKET",bytesSent:bytes.length,flushConfirmed:true};}
function rawbt(bytes){if(!root.location)throw Error("RAWBT_UNAVAILABLE");const payload=b64(bytes);root.location.href="rawbt:base64,"+payload;return{transport:"rawbt",status:"RAWBT_HANDOFF_REQUESTED",bytesSent:bytes.length};}
async function confirmPrinted(id){const storage=root.ANASResilientStorage;if(!storage)throw Error("INDEXEDDB_STORAGE_NOT_READY");return createQueue({storage,send:async()=>{throw Error("CONFIRMATION_ONLY_NO_SEND");}}).confirmPrinted(id);}
async function shareImage(canvas,name="ANAS_ERP_receipt.png"){const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("IMAGE_EXPORT_FAILED")),"image/png"));const file=typeof File==="function"?new File([blob],name,{type:"image/png"}):null;if(root.navigator?.share&&file&&(!root.navigator.canShare||root.navigator.canShare({files:[file]}))){await root.navigator.share({files:[file],title:"ANAS ERP receipt"});return{status:"SHARED"};}throw Error("IMAGE_SHARE_UNAVAILABLE");}
async function sendPreferred(bytes,settings={}){const mode=settings.transport||"auto";if(mode==="android")return android(bytes);if(mode==="rawbt")return rawbt(bytes);if(mode==="bluetooth"){if(root.__ANAS_ANDROID_NATIVE__===true)return android(bytes);if(!root.navigator?.bluetooth)throw Error("WEB_BLUETOOTH_UNAVAILABLE");return bluetooth(bytes,settings);}if(mode==="usb")return usb(bytes,settings);if(mode==="network")return network(bytes,settings);const errors=[];const nativeApp=root.__ANAS_ANDROID_NATIVE__===true;const bridge=root.Android||root.AnasPrintBridge||root.AnasPrinterBridge;if(nativeApp&&!bridge)throw Error("ANDROID_RAW_PRINT_BRIDGE_UNAVAILABLE");if(bridge&&typeof bridge.printEscPosBase64==="function"){return android(bytes);}if(settings.networkUrl){try{return await network(bytes,settings);}catch(e){errors.push(e);}}const androidBrowser=/Android/i.test(root.navigator?.userAgent||"");if(androidBrowser&&!nativeApp){throw Error("ANDROID_NATIVE_APP_REQUIRED_FOR_BLUETOOTH_SPP");}if(root.navigator?.bluetooth){try{return await bluetooth(bytes,settings);}catch(e){errors.push(e);}}if(root.navigator?.usb){try{return await usb(bytes,settings);}catch(e){errors.push(e);}}if(androidBrowser&&!nativeApp){throw Error("ANDROID_NATIVE_APP_REQUIRED_FOR_BLUETOOTH_SPP");}if(settings.allowRawBTFallback===true&&!nativeApp)return rawbt(bytes);const error=Error("NO_SUPPORTED_PRINTER_TRANSPORT");error.causes=errors.map(e=>String(e?.message||e));throw error;}
function printerErrorMessage(error){
 const raw=[error&&error.name,error&&error.code,error&&error.message,error].filter(Boolean).join(' ').toUpperCase();
 if(raw.includes("ANDROID_RAW_PRINT_BRIDGE_UNAVAILABLE"))return "جسر الطباعة الأصلي غير متاح داخل تطبيق ANAS ERP. أعد فتح التطبيق أو حدّث نسخته.";
 if(raw.includes("ANDROID_NATIVE_APP_REQUIRED_FOR_BLUETOOTH_SPP"))return "للطباعة المباشرة عبر Bluetooth SPP افتح تطبيق ANAS ERP المثبّت؛ لن يتم تحويل الطباعة تلقائياً إلى RawBT من المتصفح.";
 if(raw.includes("ANDROID_RAWBT_DISABLED_USE_APPROVED_PRINTER"))return "RawBT معطل داخل تطبيق ANAS ERP. اختر طابعة Android المقترنة واعتمدها أولاً.";
 if(raw.includes("WEB_BLUETOOTH_UNAVAILABLE"))return "هذا المتصفح لا يدعم Web Bluetooth. استخدم جسر الطباعة الأصلي في تطبيق Android.";
 if(raw.includes("WEB_USB_UNAVAILABLE"))return "هذا المتصفح لا يدعم WebUSB. استخدم RawBT أو الطباعة عبر Android.";
 if(raw.includes("NOTALLOWEDERROR")||raw.includes("PERMISSION")||raw.includes("SECURITYERROR"))return "لم يُسمح بالوصول إلى الطابعة. امنح إذن Bluetooth للطرفية ثم أعد المحاولة.";
 if(raw.includes("NOTSUPPORTEDERROR"))return "المتصفح أو الطابعة لا يدعم طريقة الاتصال المطلوبة. استخدم تطبيق RawBT أو جسر الطباعة في Android.";
 if(raw.includes("NETWORKERROR"))return "انقطع اتصال Bluetooth بالطابعة. تحقق من تشغيلها وقربها من الهاتف، ثم أعد الاقتران أو استخدم RawBT.";
 if(raw.includes("NOTFOUNDERROR")||raw.includes("BLE_PRINTER_NOT_SELECTED")||raw.includes("USB_PRINTER_NOT_SELECTED"))return "أُلغِي اختيار الطابعة أو لم يتم اختيار جهاز. أعد المحاولة واختر الطابعة، أو استخدم RawBT.";
 if(raw.includes("RAWBT_UNAVAILABLE"))return "تطبيق RawBT غير متاح على هذا الجهاز. ثبّت RawBT أو اختر الطباعة عبر Android.";
 if(raw.includes("NO_SUPPORTED_PRINTER_TRANSPORT"))return "لم تتوفر وسيلة طباعة مدعومة. استخدم RawBT أو ثبّت طابعة في نظام Android.";
 if(raw.includes("TIMEOUT")||raw.includes("GATEWAY_TIMEOUT"))return "انتهت مهلة الاتصال بالطابعة. تحقق من الاتصال ثم أعد المحاولة.";
 return root.__ANAS_ANDROID_NATIVE__===true ? String(error&&error.message||"تعذر الاتصال بالطابعة المعتمدة. تحقق من MAC Address والاقتران وإذن Bluetooth.") : "تعذر الاتصال بالطابعة. تحقق من تشغيلها وإذن الاتصال.";
}
async function printDocument(doc,options={}){const storage=root.ANASResilientStorage;if(!storage)throw Error("INDEXEDDB_STORAGE_NOT_READY");const settings={...getSettings(),...(options.printer||{})};const canvas=render(doc,{paper:settings.paper||"58mm",rightMarginPx:settings.rightMarginPx,fontSizePx:settings.fontSizePx,bottomMarginLines:settings.bottomMarginLines,footerTopOffset:settings.footerTopOffset,...options.render});const encoded=raster(canvas,{cutPaperMode:settings.cutPaperMode,openDrawerMode:settings.openDrawerMode,copies:settings.copies??1,bottomMarginLines:settings.bottomMarginLines,...options.raster});const queue=createQueue({storage,send:(bytes,meta)=>sendPreferred(bytes,{...settings,...meta})});const androidBrowser=/Android/i.test(root.navigator?.userAgent||"");const nativeApp=root.__ANAS_ANDROID_NATIVE__===true;const bridge=root.Android||root.AnasPrintBridge||root.AnasPrinterBridge;const directRawBT=!nativeApp&&settings.transport==="rawbt";if(nativeApp&&!bridge)throw Error("ANDROID_RAW_PRINT_BRIDGE_UNAVAILABLE");if(nativeApp&&settings.transport==="rawbt")throw Error("ANDROID_RAWBT_DISABLED_USE_APPROVED_PRINTER");let handoff=null;if(directRawBT){handoff=rawbt(encoded.payload);}const queued=await queue.enqueue(encoded.payload,{idempotencyKey:options.idempotencyKey,template:doc.template,paper:settings.paper||"58mm",transport:directRawBT?"rawbt":settings.transport||"auto"});if(handoff){const result=await queue.markHandedOff(queued.id,handoff);return{...result,queuedId:queued.id,width:encoded.width,height:encoded.height,transport:"rawbt",bytes:encoded.payload.length,chunks:1};}try{const result=await queue.retry(queued.id);return{...result,queuedId:queued.id,width:encoded.width,height:encoded.height,transport:result.transportResult||settings.transport||"auto",bytes:encoded.payload.length,chunks:Math.ceil(encoded.payload.length/20)};}catch(error){return{status:"QUEUED_FOR_RETRY",queuedId:queued.id,error:printerErrorMessage(error),errorCode:String(error?.nativeCode||error?.code||error?.name||"PRINTER_ERROR"),transport:settings.transport||"auto",bytes:encoded.payload.length,chunks:Math.ceil(encoded.payload.length/20)};}}
function isPhysicalPrinterConnected(){
 const settings=getSettings(),bridge=root.Android||root.AnasPrintBridge||root.AnasPrinterBridge;
 if(bridge&&typeof bridge.printEscPosBase64==="function")return true;
 if(/Android/i.test(root.navigator?.userAgent||"")&&!root.navigator?.bluetooth&&!root.navigator?.usb)return true;
 const bluetoothApi=root.navigator?.bluetooth,usbApi=root.navigator?.usb;
 // First-time pairing must be reachable even when getDevices() returns no previously authorized devices.
 if(bluetoothApi&&typeof bluetoothApi.requestDevice==="function")return true;
 if(usbApi&&typeof usbApi.requestDevice==="function")return true;
 const probes=[];
 if(bluetoothApi&&typeof bluetoothApi.getDevices==="function")probes.push(bluetoothApi.getDevices().then(devices=>(devices||[]).some(device=>device&&device.gatt&&typeof device.gatt.connect==="function")).catch(()=>false));
 if(usbApi&&typeof usbApi.getDevices==="function")probes.push(usbApi.getDevices().then(devices=>(devices||[]).length>0).catch(()=>false));
 if(!probes.length)return false;
 return Promise.all(probes).then(values=>values.some(Boolean));
}
const DISPLAY_DEFAULTS={showCustomerAddressPhone:true,showCustomerPreviousDebt:false,printProductNameSeparateRow:false,showExpiryInA4:false,showProductCodeInA4:false,showProductDescription:false,selectA4OnSend:false,autoPrintAfterSave:false,showTaxQr:false,showProductImage:false};
const INVOICE_LABEL_DEFAULTS={salesInvoice:"فاتورة مبيعات",salesReturnInvoice:"فاتورة مرتجع مبيعات",quotation:"عرض سعر",type:"النوع:",number:"الرقم:",date:"التاريخ:",time:"الوقت:",customer:"اسم العميل",phone:"رقم الهاتف",address:"عنوان العميل",product:"المنتج",quantity:"الكمية",price:"السعر"};
function resolveInvoiceLabels(labels={}){const out={};for(const [key,value] of Object.entries(INVOICE_LABEL_DEFAULTS)){const candidate=String(labels?.[key]??"").trim();out[key]=candidate||value;}return out;}
function normalizeSettings(s={}){const paper=s.paperWidthMm==="80mm"||s.paper==="80mm"?"80mm":"58mm",rightMarginPx=Number(s.rightMarginPx??s.marginRight??0),fontSizePx=Number(s.fontSizePx??s.receiptFontScale??20),cutPaperMode=Number(s.cutPaperMode??0),openDrawerMode=Number(s.openDrawerMode??0),copies=Number(s.copies??1),bottomMarginLines=Number(s.bottomMarginLines??Math.ceil(Number(s.bottomMarginPx??0)/Math.max(1,fontSizePx*1.55))),footerTopOffset=Number(s.footerTopOffset??10);if(!Number.isInteger(rightMarginPx)||rightMarginPx<0||rightMarginPx>64)throw Error("INVALID_RIGHT_MARGIN");if(!Number.isInteger(fontSizePx)||fontSizePx<14||fontSizePx>32)throw Error("INVALID_FONT_SIZE");if(![0,1,2].includes(cutPaperMode)||![0,1,2].includes(openDrawerMode))throw Error("INVALID_PRINTER_COMMAND_MODE");if(!Number.isInteger(copies)||copies<1||copies>3)throw Error("INVALID_PRINTER_COPIES");if(!Number.isInteger(bottomMarginLines)||bottomMarginLines<0||bottomMarginLines>255)throw Error("INVALID_BOTTOM_MARGIN");if(!Number.isFinite(footerTopOffset)||footerTopOffset<0||footerTopOffset>200)throw Error("INVALID_FOOTER_OFFSET");return{...DISPLAY_DEFAULTS,...s,paper,paperWidthMm:paper,widthDots:WIDTHS[paper],rightMarginPx,fontSizePx,cutPaperMode,openDrawerMode,copies,bottomMarginLines,footerTopOffset,autoPrintAfterSave:s.autoPrintAfterSave===true,invoiceTemplate:s.invoiceTemplate||"نموذج 1",a4Template:s.a4Template||"نموذج 1",printerModel:Number(s.printerModel??1),barcodePrinterModel:Number(s.barcodePrinterModel??1),a4Margins:{right:Number(s.a4Margins?.right??10),left:Number(s.a4Margins?.left??10),top:Number(s.a4Margins?.top??30),bottom:Number(s.a4Margins?.bottom??30)},invoiceLabels:resolveInvoiceLabels(s.invoiceLabels)};}
function saveSettings(s){if(!root.localStorage)throw Error("LOCAL_SETTINGS_UNAVAILABLE");const normalized=normalizeSettings(s);root.localStorage.setItem(SETTINGS,JSON.stringify(normalized));try{const durable=root.ANASResilientStorage;if(durable&&typeof durable.setItem==="function"){const pending=durable.setItem(SETTINGS,normalized);if(pending&&typeof pending.catch==="function")pending.catch(error=>console.warn("Printer settings IndexedDB mirror failed",error));}}catch(error){console.warn("Printer settings IndexedDB mirror failed",error);}return normalized;}
function getSettings(){try{const s=root.localStorage?JSON.parse(root.localStorage.getItem(SETTINGS)||"{}"):{};return normalizeSettings(s);}catch(_){return normalizeSettings({});}}
async function discoverBluetoothPrinter(settings={}){
 const api=root.navigator?.bluetooth;if(!api||typeof api.requestDevice!=="function")throw Error("WEB_BLUETOOTH_UNAVAILABLE");
 const optionalServices=[...new Set([...BLE_PRINTER_PROFILES.map(p=>p.serviceUuid),...(settings.optionalServices||[]),settings.serviceUuid].filter(Boolean))];
 const opts=settings.filters?.length?{filters:settings.filters,optionalServices}:{acceptAllDevices:true,optionalServices};
 let device;try{device=await api.requestDevice(opts);}catch(error){const localized=Error(printerErrorMessage(error));localized.cause=error;throw localized;}if(!device)throw Error("BLE_PRINTER_NOT_SELECTED");
 saveSettings({...getSettings(),...settings,deviceId:device.id,deviceName:device.name||"Bluetooth printer",transport:settings.transport||"auto"});
 return{deviceId:device.id,deviceName:device.name||"Bluetooth printer",optionalServices};
}
async function discoverUsbPrinter(settings={}){
 const api=root.navigator?.usb;if(!api||typeof api.requestDevice!=="function")throw Error("WEB_USB_UNAVAILABLE");
 const filters=settings.usbVendorId?[{vendorId:Number(settings.usbVendorId),...(settings.usbProductId?{productId:Number(settings.usbProductId)}:{})}]:[];
 const device=await api.requestDevice({filters});if(!device)throw Error("USB_PRINTER_NOT_SELECTED");
 saveSettings({...getSettings(),...settings,usbVendorId:device.vendorId,usbProductId:device.productId,usbSerialNumber:device.serialNumber||"",transport:settings.transport||"auto"});
 return{vendorId:device.vendorId,productId:device.productId,serialNumber:device.serialNumber||""};
}
function buildTestPrint(paper="58mm",date=new Date().toISOString().slice(0,10)){if(!WIDTHS[paper])throw Error("INVALID_PAPER_SIZE");return{template:"test-print",business:"ANAS ERP",title:"اختبار الطباعة",fields:[["التاريخ",latinDigits(date)],["الأرقام","1234567890"],["عرض الورق",paper]]};}
const api=Object.freeze({PAPER_WIDTHS:WIDTHS,normalizeSettings,buildTestPrint,isPhysicalPrinterConnected,discoverBluetoothPrinter,discoverUsbPrinter,formatMinor:money,buildInvoiceReceipt:invoice,buildA4InvoiceDisplay,buildPaymentReceipt:payment,buildLoadManifest:manifest,buildTripSettlement:settlement,buildCustomerStatementReceipt:statement,renderReceiptCanvas:render,encodeMonoBitmap:mono,buildGSv0:gsv0,canvasToEscPos:raster,createPrintQueue:createQueue,sendViaBluetooth:bluetooth,sendViaUSB:usb,sendViaNetwork:network,sendViaAndroid:android,sendViaRawBT:rawbt,confirmPrinted,sendPreferred,printDocument,printerErrorMessage,shareImage,saveSettings,getSettings});
root.ANASArabicEscPos=api;
if(typeof root.printLastConfirmedInvoice==="function"&&!root.__ANAS_THERMAL_PRINT_ROUTER_INSTALLED){
 const originalPrintLastConfirmedInvoice=root.printLastConfirmedInvoice;
 root.printLastConfirmedInvoice=function(type){
  // Never gate discovery behind a pre-existing paired-device check: USB and first-time Bluetooth pairing require a user prompt.
  return originalPrintLastConfirmedInvoice(type);
 };
 root.__ANAS_THERMAL_PRINT_ROUTER_INSTALLED=true;
}
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(typeof window!=="undefined"?window:globalThis);
