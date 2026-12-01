(function(root){
'use strict';
function parseCurrencyCentimes(value){
 if(typeof value!=='number'&&typeof value!=='string')return null;
 const raw=String(value).trim();
 if(raw.length>18||!/^\d+(?:\.\d{1,2})?$/.test(raw))return null;
 const parts=raw.split('.');
 const whole=BigInt(parts[0]);
 const fraction=BigInt((parts[1]||'').padEnd(2,'0')||'0');
 const cents=whole*100n+fraction;
 return cents<=BigInt(Number.MAX_SAFE_INTEGER)?Number(cents):null;
}
function buildSupplierStatement(supplierId,suppliers,movements){
 if(!Array.isArray(suppliers)||!Array.isArray(movements)) throw new TypeError('دفتر الموردين غير صالح');
 const matches=suppliers.filter(s=>s&&typeof s==='object'&&!Array.isArray(s)&&String(s.id??'')===String(supplierId));
 if(matches.length!==1) throw new Error(matches.length?'معرّف المورد مكرر':'المورد غير موجود');
 const rows=movements.filter(m=>m&&typeof m==='object'&&!Array.isArray(m)&&String(m.supplierId??'')===String(matches[0].id)).slice().sort((a,b)=>{
  const x=Date.parse(a.date||''),y=Date.parse(b.date||'');
  if(!Number.isFinite(x)&&!Number.isFinite(y))return String(a.id??a.movementId??'').localeCompare(String(b.id??b.movementId??''));
  if(!Number.isFinite(x))return 1;if(!Number.isFinite(y))return -1;
  return x-y||String(a.id??a.movementId??'').localeCompare(String(b.id??b.movementId??''));
 });
 const totals={opening_balance:0,purchase:0,payment:0,return_credit:0},valid={opening_balance:true,purchase:true,payment:true,return_credit:true};
 const balanceCentimes=parseCurrencyCentimes(matches[0].balance??0);valid.balance=balanceCentimes!==null;
 const movementIds=new Set();
 for(const row of rows){
  const id=String(row.id??row.movementId??'');
  if(!id||movementIds.has(id)){valid.ledger=false;continue;}
  movementIds.add(id);
  if(!Object.prototype.hasOwnProperty.call(totals,row.type)){valid.ledger=false;continue;}
  const cents=parseCurrencyCentimes(row.amount);
  if(cents===null||!Number.isSafeInteger(totals[row.type]+cents))valid[row.type]=false;else totals[row.type]+=cents;
 }
 if(valid.ledger===undefined)valid.ledger=true;
 const expectedBalanceCentimes=totals.opening_balance+totals.purchase-totals.payment-totals.return_credit;
 valid.reconciliation=valid.ledger&&Object.keys(totals).every(type=>valid[type])&&valid.balance&&Number.isSafeInteger(expectedBalanceCentimes)&&expectedBalanceCentimes>=0&&expectedBalanceCentimes===balanceCentimes;
 const varianceCentimes=valid.balance&&Number.isSafeInteger(expectedBalanceCentimes)?balanceCentimes-expectedBalanceCentimes:null;
 return {supplier:matches[0],rows,totals,valid,balanceCentimes,expectedBalanceCentimes,varianceCentimes};
}

function showSupplierStatement(supplierId){
 const result=buildSupplierStatement(supplierId,AppData.suppliers,AppData.supplierMovements);
 const overlay=document.createElement('div');overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','كشف حساب المورد');
 overlay.style.cssText='position:fixed;inset:0;z-index:100000;background:#0f172a99;display:flex;align-items:center;justify-content:center;padding:12px;';
 const panel=document.createElement('section');panel.style.cssText='width:min(900px,100%);max-height:90vh;overflow:auto;background:var(--card-bg,#fff);color:var(--text-color,#111827);border:1px solid var(--border-color,#e2e8f0);border-radius:14px;padding:16px;';
 const title=document.createElement('h2');title.textContent='كشف حساب المورد: '+String(result.supplier.name||'مورد بلا اسم');
 const close=document.createElement('button');close.type='button';close.textContent='إغلاق';close.setAttribute('aria-label','إغلاق كشف حساب المورد');close.onclick=()=>overlay.remove();panel.append(title,close);
 const money=n=>Number.isSafeInteger(n)?(n/100).toLocaleString('fr-DZ',{minimumFractionDigits:2,maximumFractionDigits:2})+' د.ج':'غير صالح';
 const status=document.createElement('p');
 const totalTypes=Object.keys(result.totals);
 const incompleteTypes=totalTypes.filter(type=>!result.valid[type]);
 const reasons=[];
 if(!result.valid.ledger)reasons.push('معرّفات حركات مكررة أو أنواع حركات غير معروفة');
 if(incompleteTypes.length)reasons.push('مبالغ غير صالحة في: '+incompleteTypes.join('، '));
 if(!result.valid.balance)reasons.push('رصيد المورد الحالي غير صالح');
 if(!reasons.length&&!result.valid.reconciliation)reasons.push('الرصيد الحالي لا يطابق مجموع الحركات');
 status.textContent=result.valid.reconciliation?'حالة المطابقة: مطابق ✓':(reasons.some(reason=>reason!=='الرصيد الحالي لا يطابق مجموع الحركات')?'حالة المطابقة: غير مكتملة ⚠ — ':'حالة المطابقة: غير مطابق ⚠ — ')+reasons.join('؛ ');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 status.setAttribute('data-supplier-reconciliation',result.valid.reconciliation?'matched':(reasons.some(reason=>reason!=='الرصيد الحالي لا يطابق مجموع الحركات')?'incomplete':'mismatch'));
 status.style.cssText='padding:10px 12px;border-radius:10px;border:1px solid var(--border-color,#e2e8f0);font-weight:700;';
 panel.appendChild(status);
 const completeTotals=result.valid.ledger&&totalTypes.every(type=>result.valid[type]);
 const totalText=type=>result.valid[type]?money(result.totals[type]):'غير مكتمل';
 const summary=document.createElement('p');summary.textContent='الرصيد الحالي: '+(result.valid.balance?money(result.balanceCentimes):'غير صالح')+' | الرصيد المحسوب: '+(completeTotals?money(result.expectedBalanceCentimes):'غير مكتمل')+' | الرصيد الافتتاحي: '+totalText('opening_balance')+' | المشتريات: '+totalText('purchase')+' | التسديدات: '+totalText('payment')+' | مرتجعات الشراء: '+totalText('return_credit')+' | فرق المطابقة: '+(result.valid.balance&&completeTotals?money(result.varianceCentimes):'غير متاح');panel.appendChild(summary);
 const table=document.createElement('table');table.style.cssText='width:100%;border-collapse:collapse;margin-top:12px;';
 const headings=['التاريخ','نوع الحركة','المرجع','المبلغ','ملاحظات'];const trh=document.createElement('tr');headings.forEach(v=>{const th=document.createElement('th');th.textContent=v;trh.appendChild(th);});table.appendChild(trh);
 result.rows.forEach(m=>{const tr=document.createElement('tr');[m.date||'—',m.type||'غير مصنف',m.referenceId||'—',money(parseCurrencyCentimes(m.amount)),m.note||'—'].forEach(v=>{const td=document.createElement('td');td.textContent=String(v);td.style.cssText='padding:8px;border-top:1px solid var(--border-color,#e2e8f0);';tr.appendChild(td);});table.appendChild(tr);});
 panel.appendChild(table);overlay.appendChild(panel);overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove();});document.body.appendChild(overlay);close.focus();
}
function decorateSupplierStatementActions(){
 if(typeof document.getElementById!=='function')return false;
  const container=document.getElementById('suppDebtsContainer');
 if(!container||!Array.isArray(AppData.suppliers))return;
 Array.from(container.children).forEach(card=>{
  const supplierId=card&&typeof card.getAttribute==='function'?card.getAttribute('data-supplier-id'):null;
  if(supplierId==null||supplierId===''||card.querySelector('[data-supplier-statement]'))return;
  // Replace the legacy inline action rather than rendering a duplicate.
  const legacyAction=Array.from(card.children||[]).find(child=>String(child&&child.textContent||'').replace(/^📄\s*/,'').trim()==='كشف الحساب الكامل');
  if(legacyAction&&typeof legacyAction.remove==='function')legacyAction.remove();
  const button=document.createElement('button');
  button.type='button';button.className='btn-pos-hasib';button.textContent='📄 كشف الحساب الكامل';
  button.setAttribute('data-supplier-statement','true');
  button.onclick=()=>{try{showSupplierStatement(supplierId);}catch(e){alert('تعذر فتح كشف الحساب: '+(e.message||e));}};
  card.appendChild(button);
 });
}
const originalRenderSuppliersDebts=root.renderSuppliersDebts;
if(typeof originalRenderSuppliersDebts==='function'){
 root.renderSuppliersDebts=function(){
  const result=originalRenderSuppliersDebts.apply(this,arguments);
  decorateSupplierStatementActions();
  return result;
 };
}
root.showSupplierStatement=showSupplierStatement;
root.anasBuildSupplierStatement=buildSupplierStatement;
// The renderer can be scoped inside the main application script and therefore
// unavailable as window.renderSuppliersDebts. Observe the actual list instead.
if(typeof document!=='undefined'){
 const installObserver=()=>{
  if(typeof document.getElementById!=='function')return false;
  const container=document.getElementById('suppDebtsContainer');
  if(!container)return false;
  decorateSupplierStatementActions();
  if(typeof root.MutationObserver==='function'&&!root.__ANAS_SUPPLIER_STATEMENT_OBSERVER__){
   const observer=new root.MutationObserver(()=>decorateSupplierStatementActions());
   observer.observe(container,{childList:true,subtree:true});
   root.__ANAS_SUPPLIER_STATEMENT_OBSERVER__=observer;
  }
  return true;
 };
 if(!installObserver()&&document.readyState==='loading'&&typeof document.addEventListener==='function'){
  document.addEventListener('DOMContentLoaded',installObserver,{once:true});
 }
}
if(typeof module!=='undefined'&&module.exports)module.exports={buildSupplierStatement};
})(typeof window!=='undefined'?window:globalThis);
