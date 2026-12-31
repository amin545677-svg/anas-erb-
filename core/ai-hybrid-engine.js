(function(root){
'use strict';
function norm(v){return String(v==null?'':v).normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[\u200e\u200f\u061c]/g,'').replace(/\s+/g,' ').trim();}
function cents(v){if(v===null||v===undefined||v==='')return null;if(typeof root.anasToCents==='function'){const n=root.anasToCents(v);return Number.isSafeInteger(n)?n:null;}if(typeof v!=='number'&&typeof v!=='string')return null;const s=String(v).trim().replace(/,/g,'.');if(!/^[+-]?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(s))return null;const n=Math.round(Number(s)*100);return Number.isSafeInteger(n)?n:null;}
function money(n){if(!Number.isSafeInteger(n))return 'غير متاح';return n.toLocaleString('fr-DZ')+' سنتيم ('+(n/100).toLocaleString('fr-DZ',{minimumFractionDigits:2,maximumFractionDigits:2})+' دج)';}
function dateOf(v){
 if(v instanceof Date)return Number.isNaN(v.getTime())?null:v;
 if(typeof v==='number'&&Number.isFinite(v)){const ms=v>1e12?v:v>1e9?v*1000:NaN;return Number.isFinite(ms)?new Date(ms):null;}
 const s=String(v??'').trim().replace(/[٠-٩]/g,ch=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch))).replace(/[۰-۹]/g,ch=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)));
 if(!s)return null;
 const localDate=(y,m,d)=>{if(y<1000||m<1||m>12||d<1||d>31)return null;const date=new Date(0);date.setHours(0,0,0,0);date.setFullYear(y,m-1,d);return date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d?date:null;};
 let m=s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T،,\s].*)?$/);
 if(m)return localDate(+m[1],+m[2],+m[3]);
 m=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[T،,\s].*)?$/);
 if(m)return localDate(+m[3],+m[2],+m[1]);
 const parsed=new Date(s);return Number.isNaN(parsed.getTime())?null:parsed;
}
function invoiceDateOf(inv){
 if(!inv||typeof inv!=='object')return null;
 for(const key of ['date','invoiceDate','createdAt','created_at','timestamp','updatedAt','updated_at']){
  if(inv[key]===null||inv[key]===undefined||inv[key]==='')continue;
  const parsed=dateOf(inv[key]);if(parsed)return parsed;
 }
 return null;
}
function dayKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function warehouses(data){data=data&&typeof data==='object'?data:{};const names=['المخزن الرئيسي'];const add=value=>{const name=String(value||'').trim();if(name&&!names.includes(name))names.push(name);};try{if(typeof root.wtWarehouses==='function')root.wtWarehouses().forEach(add);}catch(_){}if(Array.isArray(data.warehouses))data.warehouses.forEach(w=>add(typeof w==='string'?w:w&&w.name));(Array.isArray(data.products)?data.products:[]).forEach(p=>{const map=p&&p.warehouseStock;if(map&&typeof map==='object'&&!Array.isArray(map))Object.keys(map).forEach(add);});return names;}
function stock(p,w){let value;if(typeof root.wtReadStockBalance==='function'){try{value=root.wtReadStockBalance(p,w);}catch(_){return null;}}else if(!w||w==='المخزن الرئيسي'){if(!p||p.stock===null||p.stock===undefined||p.stock==='')return null;value=p.stock;}else{const map=p&&p.warehouseStock&&typeof p.warehouseStock==='object'&&!Array.isArray(p.warehouseStock)?p.warehouseStock:{};if(!Object.prototype.hasOwnProperty.call(map,w)||map[w]===null||map[w]===undefined||map[w]==='')return null;value=map[w];}const quantity=typeof value==='number'?value:(typeof value==='string'&&value.trim()!==''?Number(value):NaN);return Number.isFinite(quantity)&&quantity>=0?quantity:null;}
function insight(data){
 data=data&&typeof data==='object'?data:{};
 const customers=Array.isArray(data.customers)?data.customers:[],products=Array.isArray(data.products)?data.products:[],invoices=Array.isArray(data.invoices)?data.invoices:[];
 const debtValues=customers.map(c=>cents(c&&(c.debt??c.balance)));
 const validDebt=debtValues.filter(v=>v!==null);
 const debtors=customers.map((c,i)=>({name:String(c&&c.name||'عميل غير مسمى'),amount:debtValues[i]})).filter(x=>x.amount!==null&&x.amount>0).sort((a,b)=>b.amount-a.amount);
 const totalDebt=debtors.reduce((a,x)=>a+x.amount,0);
 const ws=warehouses(data),lowStock=[];
 for(const p of products){
  const min=Number(p.minStock??p.min_stock??p.reorderLevel??p.alertQty??10);
  if(!Number.isFinite(min)||min<0)continue;
  const balances=ws.map(w=>({warehouse:w,qty:stock(p,w)}));
  // Never infer a product-wide low-stock alert from a partial warehouse snapshot.
  if(!balances.length||balances.some(x=>!Number.isFinite(x.qty)||x.qty<0))continue;
  const total=balances.reduce((a,x)=>a+x.qty,0);
  if(total<=min)lowStock.push({name:p.name||p.sku||'صنف',total,balances,min});
 }
 const now=new Date(),today=dayKey(now),todayRows=invoices.filter(inv=>{
  if(!inv||inv.cancelled||inv.isCancelled||inv.reversed||inv.isReversed||/void|cancel|revers|ملغ/i.test(String(inv.status||inv.state||'')))return false;
  const d=invoiceDateOf(inv);
  return d&&dayKey(d)===today;
 });
 let sales=0,profit=0,validSales=0,invalidSales=0,profitCount=0,invalidProfit=0;
 for(const inv of todayRows){
  const totalValue=cents(inv.total);
  if(totalValue!==null){sales+=totalValue;validSales++;}else invalidSales++;
  const profitValue=cents(inv.profit??inv.netProfit??inv.net_profit);
  if(profitValue!==null){profit+=profitValue;profitCount++;}else invalidProfit++;
 }
 return{debtors,totalDebt,debtCoverage:{totalRecords:customers.length,validRecords:validDebt.length,invalidRecords:customers.length-validDebt.length,complete:customers.length===validDebt.length},
  lowStock,todayRows,sales,salesCoverage:{totalRecords:todayRows.length,validRecords:validSales,invalidRecords:invalidSales,complete:invalidSales===0},
  profit,profitCount,profitCoverage:{totalRecords:todayRows.length,validRecords:profitCount,invalidRecords:invalidProfit,complete:invalidProfit===0},cash:cents(data.caisseBalance)};
}
function isMutationRequest(value){const q=norm(value).replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();if(!q)return false;const direct=/(?:^|\s)(?:احذف|امسح|حذف|مسح|تعديل|عدل|اعدل|تغيير|حدث|احدث|خفض|اخفض|ارفع|استورد|استيراد|اضف|اضيف|انشئ|نفذ|تنفيذ|رحل|ارحل|ترحيل|اعتمد|اعتماد|سدد|اسدد|تسديد|ادفع|ادخل|استبدل|الغي|الغ|انقل|اصرف|اقبض)(?=\s|$)/u;const targeted=/(?:^|\s)(?:غير|اغير)\s+(?:السعر|سعر|الكمية|كمية|الرصيد|رصيد|الدين|دين|المخزون|مخزون|المنتج|منتج|العميل|عميل|الفاتورة|فاتورة|البيانات|بيانات)(?=\s|$)/u;const phrases=/(?:^|\s)(?:تحديث|تغيير|الغاء|صرف|قبض|نقل)\s+(?:الرصيد|سعر|السعر|الكمية|كمية|المخزون|مخزون|المنتج|العميل|الفاتورة|البيانات|الديون|فاتورة|مبلغ|المبلغ|ملف|بيانات)|صفر الدين|اسقاط الدين|اسقط الدين|اعفاء الدين|اعف الدين|ارفع ملف|حمل ملف|تحميل ملف|ادخل ملف|ادخال ملف|سجل فاتور|سجل عملية/u;return direct.test(q)||targeted.test(q)||phrases.test(q);}
function answer(prompt,data){
 const q=norm(prompt);
 if(!q)return{handled:true,text:'اكتب سؤالك أولاً.'};
 if(isMutationRequest(q))return{handled:true,requiresConfirmation:true,text:'🛡️ هذا طلب قد يغيّر سجلات مالية أو مخزنية أو يستورد بيانات. لم يُنفّذ أي تعديل. افتح العملية الأصلية، راجع المعاينة، ثم أكّدها يدويًا بعد التحقق من الصلاحيات.'};
 data=data&&typeof data==='object'?data:{};
 const customers=Array.isArray(data.customers)?data.customers:[];
 const products=Array.isArray(data.products)?data.products:[];
 const registeredCustomers=customers.filter(c=>c&&typeof c==='object'&&!Array.isArray(c)&&c.deleted!==true&&c.isDeleted!==true&&c.archived!==true&&String(c.name||'').trim());
 if(/(?:عدد\s*العملاء|كم\s*عميل|كم\s*عدد\s*العملاء|العملاء\s*المسجلون)/u.test(q))
  return{handled:true,text:'العملاء المسجلون: '+registeredCustomers.length};
 const customer=customers.find(c=>c&&c.name&&q.includes(norm(c.name)));
 if(customer){
  const v=cents(customer.debt??customer.balance);
  return{handled:true,text:'حساب العميل '+customer.name+': '+(v===null?'تعذر قراءة الرصيد المسجل.':'الرصيد المتبقي '+money(v)+'.')};
 }
 const product=products.find(p=>p&&((p.name&&q.includes(norm(p.name)))||(p.sku&&q.includes(norm(p.sku)))));
 if(product)return{handled:true,text:'مخزون '+(product.name||product.sku)+':\n'+warehouses(data).map(w=>{const n=stock(product,w);return Number.isFinite(n)?w+': '+n:(n===null?'رصيد '+w+': غير مسجل':'رصيد '+w+': غير صالح');}).join('\n')};
 const allWarehouses=warehouses(data);
 const mentionsStock=/(مخزون|مخازن|مستودع|شاحن|truck|isuzu|npr|warehouse)/i.test(q);
 let requestedWarehouses=allWarehouses.filter(w=>q.includes(norm(w)));
 if(!requestedWarehouses.length&&mentionsStock&&/(شاحن|truck|isuzu|npr)/i.test(q)){
  const mobileWarehouses=allWarehouses.filter(w=>/(شاحن|truck|isuzu|npr)/i.test(norm(w)));
  if(/الثاني|الثانيه|\b2\b|٢|two/i.test(q))requestedWarehouses=mobileWarehouses.slice(1,2);
  else if(/الاول|الاولى|الاوليه|\b1\b|١|one/i.test(q))requestedWarehouses=mobileWarehouses.slice(0,1);
  else requestedWarehouses=mobileWarehouses;
 }
 if(mentionsStock&&requestedWarehouses.length){
  if(!products.length)return{handled:true,text:'لا توجد منتجات مسجلة لعرض أرصدة المخزن المحدد.'};
  const rows=products.map(p=>({name:String(p.name||p.sku||'صنف غير مسمى'),balances:requestedWarehouses.map(w=>({warehouse:w,qty:stock(p,w)}))}));
  const shown=rows.slice(0,30).map(row=>'- '+row.name+': '+row.balances.map(b=>b.warehouse+' = '+(Number.isFinite(b.qty)?b.qty.toLocaleString('fr-DZ')+' وحدة':(b.qty===null?'رصيد غير مسجل':'رصيد غير صالح'))).join(' | ')).join('\n');
  return{handled:true,text:'الأرصدة المسجلة حسب المخزن المطلوب:\n'+shown+(rows.length>30?'\n… ويوجد '+(rows.length-30)+' صنفاً إضافياً.':'')};
 }
 const x=insight(data);
 if(/دين|ديون|مدين|كريدي|ذمم|رصيد العملاء/.test(q))return{handled:true,text:(x.debtCoverage.complete?'إجمالي ديون العملاء: ':'إجمالي الديون المؤكدة من السجلات الصالحة (جزئي): ')+money(x.totalDebt)+(x.debtCoverage.complete?'':'\nتنبيه: تعذر قراءة رصيد '+x.debtCoverage.invalidRecords+' من أصل '+x.debtCoverage.totalRecords+' عميل؛ لا تعتبر هذه القيمة إجمالياً نهائياً.')+'\nأكبر المدينين:\n'+(x.debtors.slice(0,5).map((v,i)=>(i+1)+'. '+v.name+': '+money(v.amount)).join('\n')||'لا توجد ديون موجبة مؤكدة ضمن السجلات الصالحة.')};
 if(mentionsStock)return{handled:true,text:'الأصناف عند حد التنبيه أو دونه عبر المخازن المعروفة: '+x.lowStock.length+'\n'+(x.lowStock.slice(0,10).map(p=>'- '+p.name+': '+p.total+' ('+p.balances.map(b=>b.warehouse+' '+b.qty).join(' / ')+')').join('\n')||'لا توجد أصناف مؤكدة تحت حد التنبيه ضمن الأرصدة المقروءة.')};
 if(/مبيعات اليوم|مبيعات|ارباح|ربح اليوم|صافي الربح|الصندوق|الخزينة|caisse/.test(q))return{handled:true,text:'ملخص اليوم ('+dayKey(new Date())+'):\n- عدد الفواتير: '+x.todayRows.length+'\n- المبيعات'+(x.salesCoverage.complete?': ':' المؤكدة (جزئية): ')+money(x.sales)+(x.salesCoverage.complete?'':'\n  تنبيه: تعذر قراءة إجمالي '+x.salesCoverage.invalidRecords+' فاتورة؛ المبلغ ليس إجمالياً نهائياً.')+'\n- صافي الربح المسجل: '+(x.profitCount?money(x.profit):'غير متاح؛ لا يوجد حقل ربح صالح في فواتير اليوم')+(x.profitCoverage.complete?'':' (جزئي؛ '+x.profitCoverage.invalidRecords+' فاتورة بلا ربح صالح)')+'\n- رصيد الصندوق: '+(x.cash===null?'غير متاح':money(x.cash))};
 return{handled:false};
}
function renderMetrics(id,data){const target=root.document&&root.document.getElementById(id);if(!target)return false;const x=insight(data||root.AppData||{}),items=[[x.debtCoverage.complete?'إجمالي الديون':'الديون المؤكدة (جزئي)',money(x.totalDebt)+(x.debtCoverage.complete?'':' — تعذر قراءة '+x.debtCoverage.invalidRecords+' من أصل '+x.debtCoverage.totalRecords+' عميل')],['نواقص المخزون',String(x.lowStock.length)+' صنف'],[x.profitCoverage.complete?'صافي ربح اليوم':'صافي ربح اليوم (جزئي)',x.profitCount?money(x.profit)+(x.profitCoverage.complete?'':' — '+x.profitCoverage.invalidRecords+' فاتورة غير مكتملة'):'غير متاح'],['رصيد الصندوق',x.cash===null?'غير متاح':money(x.cash)]];target.replaceChildren();target.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0';for(const [label,value] of items){const card=root.document.createElement('article');card.style.cssText='min-width:0;padding:10px;border:1px solid var(--mp-border,#dbe3ee);border-radius:11px;background:var(--mp-card,#fff);color:var(--mp-text-dark,#172033)';const title=root.document.createElement('div');title.textContent=label;title.style.cssText='font-size:11px;color:var(--mp-text-muted,#64748b)';const val=root.document.createElement('strong');val.textContent=value;val.style.cssText='display:block;margin-top:5px;font-size:13px;overflow-wrap:anywhere';card.append(title,val);target.append(card);}return true;}
const api=Object.freeze({answer,insights:insight,renderMetrics,normalizeArabic:norm,formatMoney:money,isMutationRequest});root.ANASHybridAI=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
