(function(root){
'use strict';
function parseCashCentimes(value){
 if((typeof value!=='number'&&typeof value!=='string')||String(value).trim()==='')return null;
 const raw=String(value).trim();
 if((raw.match(/,/g)||[]).length>1||raw.includes('.')&&raw.includes(','))return null;
 const normalized=raw.replace(',','.');
 const match=/^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(normalized);
 if(!match)return null;
 const cents=BigInt(match[1])*100n+BigInt((match[2]||'').padEnd(2,'0')||'0');
 return cents<=BigInt(Number.MAX_SAFE_INTEGER)?Number(cents):null;
}
function isValidCashDay(value){
 const day=String(value||'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
 const date=new Date(day+'T00:00:00.000Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;
}
function buildCashLedger(movements,query='',filter='all'){
 if(!Array.isArray(movements))throw new TypeError('سجل الحركات النقدية غير صالح');
 const cashOnly=movements.filter(m=>!(m&&typeof m==='object'&&(m.cashImpact===false||(m.paymentChannel&&m.paymentChannel!=='cash'))));
 const identityOf=m=>{
  if(!m||typeof m!=='object'||Array.isArray(m))return '';
  const value=m.id??m.movementId;
  return value==null?'':String(value).trim();
 };
 const identityCounts=new Map();
 for(const movement of cashOnly){const identity=identityOf(movement);if(identity)identityCounts.set(identity,(identityCounts.get(identity)||0)+1);}
 const all=cashOnly.map((m,index)=>{
  const object=!!m&&typeof m==='object'&&!Array.isArray(m),type=object?m.type:'';
  const cents=object?parseCashCentimes(m.amount):null,identity=identityOf(m);
  const duplicate=!!identity&&identityCounts.get(identity)>1;
  const valid=object&&(type==='add'||type==='subtract')&&cents!==null&&cents>0&&!duplicate;
  const reference=object?[m.referenceType,m.referenceId].filter(v=>v!=null&&String(v).trim()).join(' / '):'';
  const date=object&&m.date?new Date(m.date):null,time=date&&Number.isFinite(date.getTime())?date.getTime():-1;
  return {index,valid,duplicate,identity,type,cents,time,date:time>=0?date.toISOString():'',description:object?String(m.description||m.desc||'—'):'سجل غير صالح',user:object?String(m.userName||m.userId||'غير محدد'):'—',reference:reference||'—',searchable:object?[m.id,m.movementId,m.description,m.desc,m.userName,m.userId,reference].join(' ').toLocaleLowerCase():''};
 });
 const q=String(query||'').trim().toLocaleLowerCase(),valid=all.filter(x=>x.valid);
 const filtered=all.filter(x=>(filter==='all'||(filter==='duplicate'?x.duplicate:filter==='invalid'?!x.valid:x.valid&&x.type===filter))&&(!q||x.searchable.includes(q))).sort((a,b)=>b.time-a.time||b.index-a.index);
 const sumCents=rows=>{let total=0n;for(const row of rows){total+=BigInt(row.cents);if(total>BigInt(Number.MAX_SAFE_INTEGER))return null;}return Number(total);};
 const incoming=sumCents(valid.filter(x=>x.type==='add')),outgoing=sumCents(valid.filter(x=>x.type==='subtract'));
 return {rows:filtered,total:all.length,invalid:all.length-valid.length,duplicateCount:all.filter(x=>x.duplicate).length,incoming,outgoing};
}

function renderCashLedgerUI(){
 const host=document.querySelector('#view-cash > .panel-card-form');if(!host)return;
 let panel=document.getElementById('anasCashReadonlyLedger');
 if(!panel){
  panel=document.createElement('section');panel.id='anasCashReadonlyLedger';panel.className='anas-cash-ledger';
  const style=document.createElement('style');style.id='anasCashLedgerStyles';style.textContent='\
#anasCashReadonlyLedger{display:block;width:100%;min-width:0;box-sizing:border-box;margin-top:16px;padding:14px;border:1px solid #dbe4ef;border-radius:18px;background:#f8fafc;color:#0f172a;overflow:hidden}\
#anasCashReadonlyLedger *{box-sizing:border-box}\
#anasCashReadonlyLedger .acl-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:12px}\
#anasCashReadonlyLedger .acl-title{margin:0;font-size:17px;font-weight:900;line-height:1.5;color:#10233f}\
#anasCashReadonlyLedger .acl-subtitle{margin:3px 0 0;color:#64748b;font-size:11px;line-height:1.6}\
#anasCashReadonlyLedger .acl-readonly{flex:0 0 auto;padding:5px 9px;border:1px solid #c7d2fe;border-radius:999px;background:#eef2ff;color:#3730a3;font-size:10px;font-weight:800}\
#anasCashReadonlyLedger .acl-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0 12px}\
#anasCashReadonlyLedger .acl-stat{min-width:0;padding:10px;border:1px solid #e2e8f0;border-radius:13px;background:#fff}\
#anasCashReadonlyLedger .acl-stat-label{display:block;color:#64748b;font-size:10px;font-weight:700;line-height:1.5}\
#anasCashReadonlyLedger .acl-stat-value{display:block;margin-top:4px;color:#0f172a;font-size:clamp(12px,3.2vw,16px);font-weight:900;line-height:1.4;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}\
#anasCashReadonlyLedger .acl-stat.in .acl-stat-value{color:#047857}\
#anasCashReadonlyLedger .acl-stat.out .acl-stat-value{color:#b45309}\
#anasCashReadonlyLedger .acl-tools{display:grid;grid-template-columns:minmax(0,1fr) minmax(115px,.7fr);gap:8px;margin:12px 0}\
#anasCashReadonlyLedger .acl-search,#anasCashReadonlyLedger .acl-filter{display:block;width:100%;min-width:0;min-height:42px;margin:0;padding:9px 11px;border:1px solid #cbd5e1;border-radius:11px;background:#fff;color:#0f172a;font:inherit;font-size:12px}\
#anasCashReadonlyLedger .acl-results{margin:4px 0 10px;color:#64748b;font-size:11px;font-weight:700}\
#anasCashReadonlyLedger .acl-day{margin:14px 0 8px;padding:7px 10px;border-inline-start:3px solid #2563eb;border-radius:7px;background:#eaf1fb;color:#1e3a8a;font-size:12px;font-weight:900}\
#anasCashReadonlyLedger .acl-list{display:grid;gap:8px}\
#anasCashReadonlyLedger .acl-item{display:grid;grid-template-columns:34px minmax(0,1fr) auto;align-items:start;gap:9px;min-width:0;padding:11px;border:1px solid #e2e8f0;border-radius:13px;background:#fff;box-shadow:0 2px 7px rgba(15,23,42,.035)}\
#anasCashReadonlyLedger .acl-icon{display:grid;place-items:center;width:34px;height:34px;border-radius:11px;background:#dcfce7;color:#047857;font-size:16px;font-weight:900}\
#anasCashReadonlyLedger .acl-item.out .acl-icon{background:#ffedd5;color:#c2410c}\
#anasCashReadonlyLedger .acl-item.invalid .acl-icon{background:#fee2e2;color:#b91c1c}\
#anasCashReadonlyLedger .acl-main{min-width:0}\
#anasCashReadonlyLedger .acl-desc{display:block;color:#172554;font-size:12px;font-weight:850;line-height:1.6;overflow-wrap:anywhere}\
#anasCashReadonlyLedger .acl-meta{display:flex;flex-wrap:wrap;gap:3px 9px;margin-top:4px;color:#64748b;font-size:10px;line-height:1.6}\
#anasCashReadonlyLedger .acl-meta span{min-width:0;overflow-wrap:anywhere}\
#anasCashReadonlyLedger .acl-amount{min-width:82px;text-align:left;direction:ltr;color:#047857;font-size:12px;font-weight:900;line-height:1.6;font-variant-numeric:tabular-nums;white-space:nowrap}\
#anasCashReadonlyLedger .acl-item.out .acl-amount{color:#b45309}\
#anasCashReadonlyLedger .acl-item.invalid .acl-amount{color:#b91c1c}\
#anasCashReadonlyLedger .acl-empty{padding:22px 12px;border:1px dashed #cbd5e1;border-radius:13px;background:#fff;color:#64748b;text-align:center;font-size:12px}\
#anasCashReadonlyLedger .acl-note{margin:12px 0 0;color:#64748b;font-size:10px;line-height:1.7}\
:root[data-anas-theme="dark"] #anasCashReadonlyLedger{border-color:#334155;background:#111d30;color:#e2e8f0}\
:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-title{color:#f8fafc}\
:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-subtitle,:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-results,:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-note{color:#aab8ca}\
:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-stat,:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-item,:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-empty{border-color:#334155;background:#1b2a40}\
:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-stat-value,:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-desc{color:#f1f5f9}\
:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-day{background:#1e3557;color:#bfdbfe}\
:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-search,:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-filter{border-color:#475569;background:#172338;color:#f8fafc}\
:root[data-anas-theme="dark"] #anasCashReadonlyLedger .acl-readonly{border-color:#384b78;background:#202e50;color:#c7d2fe}\
@media(max-width:420px){#anasCashReadonlyLedger{padding:10px;border-radius:14px}#anasCashReadonlyLedger .acl-stats{gap:5px}#anasCashReadonlyLedger .acl-stat{padding:8px 6px}#anasCashReadonlyLedger .acl-tools{grid-template-columns:minmax(0,1fr)}#anasCashReadonlyLedger .acl-item{grid-template-columns:30px minmax(0,1fr);gap:8px;padding:9px}#anasCashReadonlyLedger .acl-icon{width:30px;height:30px}#anasCashReadonlyLedger .acl-amount{grid-column:2;justify-self:start;text-align:right;margin-top:2px}}\
@media(prefers-reduced-motion:reduce){#anasCashReadonlyLedger *{scroll-behavior:auto!important;transition:none!important}}';
  if(!document.getElementById('anasCashLedgerStyles'))document.head.appendChild(style);
  const head=document.createElement('div');head.className='acl-head';
  const heading=document.createElement('div'),title=document.createElement('h3');title.className='acl-title';title.textContent='📒 سجل حركات الصندوق';
  const subtitle=document.createElement('p');subtitle.className='acl-subtitle';subtitle.textContent='حركات مرتبة زمنياً حسب اليوم والساعة';
  heading.append(title,subtitle);const readonly=document.createElement('span');readonly.className='acl-readonly';readonly.textContent='قراءة فقط';head.append(heading,readonly);
  const stats=document.createElement('div');stats.className='acl-stats';stats.id='anasCashLedgerStats';
  [['in','المقبوضات','—'],['out','المدفوعات','—'],['all','عدد الحركات','—']].forEach(([kind,label,value])=>{const card=document.createElement('div');card.className='acl-stat '+kind;const l=document.createElement('span');l.className='acl-stat-label';l.textContent=label;const v=document.createElement('strong');v.className='acl-stat-value';v.dataset.stat=kind;v.textContent=value;card.append(l,v);stats.appendChild(card);});
  const tools=document.createElement('div');tools.className='acl-tools';
  const search=document.createElement('input');search.id='anasCashLedgerSearch';search.type='search';search.className='acl-search';search.placeholder='ابحث في البيان أو المستخدم أو المرجع';
  const filter=document.createElement('select');filter.id='anasCashLedgerType';filter.className='acl-filter';
  [['all','كل الحركات'],['add','المقبوضات فقط'],['subtract','المدفوعات فقط'],['invalid','السجلات غير الصالحة'],['duplicate','المعرّفات المكررة']].forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;filter.appendChild(o);});
  tools.append(search,filter);
  const summary=document.createElement('p');summary.id='anasCashLedgerSummary';summary.className='acl-results';
  const body=document.createElement('div');body.id='anasCashLedgerRows';
  const note=document.createElement('p');note.className='acl-note';note.textContent='يعرض السجل النقد الفعلي فقط من cashMovements، ويستبعد التحويلات والشيكات والبطاقات من رصيد الصندوق النقدي. لا يتم تعديل أي حركة من هذه الشاشة.';
  panel.append(head,stats,tools,summary,body,note);host.appendChild(panel);
  search.addEventListener('input',renderCashLedgerUI);filter.addEventListener('change',renderCashLedgerUI);
 }
 const summary=document.getElementById('anasCashLedgerSummary'),body=document.getElementById('anasCashLedgerRows');if(!summary||!body)return;
 let result;try{result=buildCashLedger(AppData.cashMovements,document.getElementById('anasCashLedgerSearch').value,document.getElementById('anasCashLedgerType').value);}catch(e){summary.textContent='سجل الحركات غير متاح أو تالف: '+(e.message||e);body.replaceChildren();return;}
 const money=n=>Number.isSafeInteger(n)?(n/100).toLocaleString('fr-DZ',{minimumFractionDigits:2,maximumFractionDigits:2})+' د.ج':'غير متاح';
 const stat=(key,value)=>{const node=panel.querySelector('[data-stat="'+key+'"]');if(node)node.textContent=value;};
 stat('in',money(result.incoming));stat('out',money(result.outgoing));stat('all',String(result.total));
 summary.textContent='عرض '+result.rows.length+' من '+result.total+' حركة • '+result.invalid+' تحتاج مراجعة • '+result.duplicateCount+' معرّف مكرر';
 body.replaceChildren();
 const groups=new Map();
 result.rows.forEach(row=>{
  const date=row.time>=0?new Date(row.time):null;
  const key=date?String(date.getFullYear())+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0'):'undated';
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);
 });
 const dateLabel=key=>{if(key==='undated')return 'تاريخ غير محدد';const [y,m,d]=key.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString('ar-DZ',{weekday:'long',year:'numeric',month:'long',day:'numeric'});};
 for(const [day,rows] of groups){
  const label=document.createElement('div');label.className='acl-day';label.textContent=dateLabel(day);body.appendChild(label);
  const list=document.createElement('div');list.className='acl-list';
  rows.forEach(row=>{
   const kind=row.valid?(row.type==='add'?'in':'out'):'invalid',card=document.createElement('article');card.className='acl-item '+(kind==='in'?'in':kind==='out'?'out':'invalid');
   const icon=document.createElement('span');icon.className='acl-icon';icon.textContent=kind==='in'?'↙':kind==='out'?'↗':'!';
   const main=document.createElement('div');main.className='acl-main';
   const desc=document.createElement('strong');desc.className='acl-desc';desc.textContent=row.description;
   const meta=document.createElement('div');meta.className='acl-meta';
   const addMeta=value=>{if(value&&value!=='—'){const span=document.createElement('span');span.textContent=value;meta.appendChild(span);}};
   const time=row.time>=0?new Date(row.time).toLocaleTimeString('ar-DZ',{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'وقت غير محدد';
   addMeta('🕒 '+time);addMeta('👤 '+row.user);addMeta('مرجع: '+row.reference);if(row.duplicate)addMeta('⚠ معرّف مكرر');else if(!row.valid)addMeta('⚠ سجل يحتاج مراجعة');
   main.append(desc,meta);
   const amount=document.createElement('strong');amount.className='acl-amount';amount.textContent=row.valid?((row.type==='add'?'+':'−')+' '+money(row.cents)):'قيمة غير صالحة';
   card.append(icon,main,amount);list.appendChild(card);
  });
  body.appendChild(list);
 }
 if(!result.rows.length){const empty=document.createElement('div');empty.className='acl-empty';empty.textContent='لا توجد حركات مطابقة لخيارات البحث والتصفية.';body.appendChild(empty);}
}
const originalUpdateCashUI=root.updateCashUI;
if(typeof originalUpdateCashUI==='function')root.updateCashUI=function(){
 originalUpdateCashUI.apply(this,arguments);
 const display=root.document&&root.document.getElementById('cashCurrentBalanceDisplay');
 const balanceCents=parseCashCentimes(root.AppData?.caisseBalance);
 if(display){
  display.textContent=Number.isSafeInteger(balanceCents)
   ?(balanceCents/100).toLocaleString('fr-DZ',{minimumFractionDigits:2,maximumFractionDigits:2})+' د.ج'
   :'رصيد غير صالح';
 }
 renderCashLedgerUI();
};
root.anasRenderCashLedger=renderCashLedgerUI;

function expectedClosingCash(openingCash, cashMovements, bankMovements = []) {
 if (!Array.isArray(cashMovements)) throw new TypeError('سجل الحركات النقدية غير صالح');
 const toCents = value => {
  const cents=parseCashCentimes(value);
  if(cents===null)throw new TypeError('قيمة نقدية مفقودة أو غير صالحة');
  return BigInt(cents);
 };
 let total=toCents(openingCash);
 const seenIds=new Set();
 for(let index=0;index<cashMovements.length;index++){
  const movement=cashMovements[index];
  if(!movement||typeof movement!=='object'||Array.isArray(movement))throw new TypeError('سجل حركة نقدية غير صالح عند السطر '+(index+1));
  if(movement.cashImpact===false||(movement.paymentChannel&&movement.paymentChannel!=='cash'))continue;
  const identity=movement.id??movement.movementId;
  if(identity!=null&&String(identity).trim()){
   const key=String(identity).trim();
   if(seenIds.has(key))throw new Error('معرّف حركة نقدية مكرر عند السطر '+(index+1));
   seenIds.add(key);
  }
  if(movement.type!=='add'&&movement.type!=='subtract')throw new TypeError('نوع حركة نقدية غير معروف عند السطر '+(index+1));
  const amount=toCents(movement.amount);
  if(amount<=0n)throw new RangeError('حركة الصندوق يجب أن تكون أكبر من صفر');
  total+=movement.type==='add'?amount:-amount;
  if(total<0n)throw new RangeError('حركة الصرف تتجاوز رصيد الصندوق عند السطر '+(index+1));
  if(total>BigInt(Number.MAX_SAFE_INTEGER))throw new RangeError('رصيد الصندوق خارج المجال الآمن');
 }
 // Bank, cheque, card and transfer movements are intentionally excluded from physical cash.
 void bankMovements;
 return Number(total);
}
function buildDailyCashClosing(cashMovements,day,actualClosingCash){
 if(!Array.isArray(cashMovements))throw new TypeError('سجل الحركات النقدية غير صالح');
 if(!isValidCashDay(day))throw new TypeError('تاريخ الإغلاق اليومي غير صالح');
 const storedCents=value=>{
  if(typeof value==='bigint')return value>=0n&&value<=BigInt(Number.MAX_SAFE_INTEGER)?Number(value):null;
  if(typeof value==='number')return Number.isSafeInteger(value)&&value>=0?value:null;
  if(typeof value!=='string'||!/^\d+$/.test(value.trim()))return null;
  try{const n=BigInt(value.trim());return n<=BigInt(Number.MAX_SAFE_INTEGER)?Number(n):null;}catch(_){return null;}
 };
 const seen=new Set(),rows=[];
 for(let index=0;index<cashMovements.length;index++){
  const row=cashMovements[index];
  if(!row||typeof row!=='object'||Array.isArray(row))throw new TypeError('سجل حركة نقدية غير صالح');
  if(row.cashImpact===false||(row.paymentChannel&&row.paymentChannel!=='cash'))continue;
  const id=String(row.id??row.movementId??'');
  if(!id||seen.has(id))throw new Error('معرّف حركة نقدية مفقود أو مكرر');
  seen.add(id);
  const rawDate=String(row.date||'').trim(),date=rawDate.slice(0,10);
  if(!isValidCashDay(date)||!(rawDate===date||/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/.test(rawDate))||!Number.isFinite(Date.parse(rawDate)))throw new Error('تاريخ حركة نقدية غير صالح');
  if(date<=day)rows.push({row,date,id,index});
 }
 rows.sort((a,b)=>Date.parse(a.row.date)-Date.parse(b.row.date)||a.index-b.index);
 const todayRows=rows.filter(x=>x.date===day);let opening=null,closing=null,incoming=0n,outgoing=0n,previous=null;
 const prior=rows.filter(x=>x.date<day).at(-1),priorBalance=prior?storedCents(prior.row.balanceAfterCentimes):null;
 if(prior&&priorBalance===null)throw new Error('إغلاق اليوم السابق يفتقد رصيداً موثقاً');
 if(todayRows.length){
  for(const entry of todayRows){
   const before=storedCents(entry.row.balanceBeforeCentimes),after=storedCents(entry.row.balanceAfterCentimes),amount=parseCashCentimes(entry.row.amount);
   if(before===null||after===null||amount===null||amount<=0||!['add','subtract'].includes(entry.row.type))throw new Error('حركة اليوم تفتقد رصيداً موثقاً أو مبلغاً صالحاً');
   const beforeBig=BigInt(before),amountBig=BigInt(amount);
   if(previous!==null&&beforeBig!==previous)throw new Error('تسلسل أرصدة حركات اليوم غير متطابق');
   if(opening===null)opening=before;
   const expected=beforeBig+(entry.row.type==='add'?amountBig:-amountBig);
   if(expected<0n||expected>BigInt(Number.MAX_SAFE_INTEGER)||BigInt(after)!==expected)throw new Error('رصيد ما بعد الحركة لا يطابق أثرها بالسنتيم');
   if(entry.row.type==='add')incoming+=amountBig;else outgoing+=amountBig;
   previous=expected;closing=after;
  }
  if(priorBalance!==null&&priorBalance!==opening)throw new Error('رصيد افتتاح اليوم لا يطابق إغلاق اليوم السابق');
 }else{
  if(priorBalance!==null)opening=closing=priorBalance;
  else if(actualClosingCash!=null&&rows.length===0){
   const supplied=parseCashCentimes(actualClosingCash);
   if(supplied===null)throw new TypeError('الرصيد الفعلي للإغلاق غير صالح');
   opening=closing=supplied;
  }else throw new Error('لا يوجد رصيد افتتاحي/ختامي موثق لهذا اليوم');
 }
 if(opening===null||closing===null)throw new Error('رصيد افتتاح أو إغلاق اليوم غير موثق');
 const expected=BigInt(opening)+incoming-outgoing;
 if(expected<0n||expected>BigInt(Number.MAX_SAFE_INTEGER))throw new RangeError('رصيد الإغلاق خارج المجال الآمن');
 const expectedClosingCentimes=Number(expected),actual=actualClosingCash==null?closing:parseCashCentimes(actualClosingCash);
 if(actualClosingCash!=null&&actual===null)throw new TypeError('الرصيد الفعلي للإغلاق غير صالح');
 return{day,openingBalanceCentimes:opening,incomingCentimes:Number(incoming),outgoingCentimes:Number(outgoing),expectedClosingCentimes,
  actualClosingCentimes:actual,varianceCentimes:actual===null?null:actual-expectedClosingCentimes,matches:actual!==null&&actual===expectedClosingCentimes,movementCount:todayRows.length};
}
const originalSubmitCashOperation=root.submitCashOperation;
if(typeof originalSubmitCashOperation==='function'){
 const storageKey='ANAS_CASH_OPERATION_REQUEST_V1',clear=()=>{try{root.localStorage?.removeItem(storageKey);}catch(_){}};
 ['cashAmountInput','cashDescInput','optAddCash','optSubCash'].forEach(id=>{const el=root.document&&root.document.getElementById(id);if(el)el.addEventListener(id.startsWith('opt')?'click':'input',clear);});
 root.submitCashOperation=async function(){
  const amount=root.document?.getElementById('cashAmountInput'),desc=root.document?.getElementById('cashDescInput'),add=root.document?.getElementById('optAddCash')?.classList?.contains('active');
  const cents=parseCashCentimes(String(amount?.value??'').trim().replace(',','.'));if(cents===null||cents<=0){root.alert?.('المبلغ غير صالح: أدخل قيمة نقدية بدقة لا تتجاوز منزلتين عشريتين.');return false;}
  const fingerprint=JSON.stringify([add?'add':'subtract',cents,String(desc?.value||'').trim()||'حركة نقدية',String(root.AppData?.currentUser?.id??'')]);
  try{
   const saved=JSON.parse(root.localStorage?.getItem(storageKey)||'null');
   const request=saved&&saved.fingerprint===fingerprint&&saved.key?saved:{fingerprint,key:'CASH-REQ-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10)};
   if(!root.localStorage)throw new Error('localStorage unavailable');
   root.localStorage.setItem(storageKey,JSON.stringify(request));root.__ANAS_CASH_OPERATION_IDEMPOTENCY_KEY__=request.key;
  }catch(_){root.alert?.('تعذر تأمين مفتاح منع تكرار حركة الصندوق؛ لم يتم إرسال العملية.');return false;}
  try{return await originalSubmitCashOperation.apply(this,arguments);}finally{delete root.__ANAS_CASH_OPERATION_IDEMPOTENCY_KEY__;}
 };
}
const originalSubmitExpenseOperation=root.submitExpenseOperation;
if(typeof originalSubmitExpenseOperation==='function'){
 root.submitExpenseOperation=async function(){
  const input=root.document?.getElementById('expAmountInput');
  const expenseCents=parseCashCentimes(String(input?.value??'').trim().replace(',','.'));
  if(expenseCents===null||expenseCents<=0){
   root.alert?.('مبلغ المصروف غير صالح: أدخل قيمة نقدية بدقة لا تتجاوز منزلتين عشريتين.');
   return false;
  }
  return originalSubmitExpenseOperation.apply(this,arguments);
 };
}
root.anasParseCashCentimes=parseCashCentimes;
root.expectedClosingCash=expectedClosingCash;
root.anasBuildCashDailyClosing=buildDailyCashClosing;
root.anasBuildCashLedger=buildCashLedger;
if(typeof module!=='undefined'&&module.exports)module.exports={buildCashLedger,expectedClosingCash,buildDailyCashClosing,parseCashCentimes};
})(typeof window!=='undefined'?window:globalThis);
