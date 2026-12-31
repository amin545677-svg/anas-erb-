#!/usr/bin/env node
'use strict';
// Read-only, fail-closed reconciliation against the live ANAS customer/cash ledger schemas.
const fs=require('node:fs');
const NAMES=['customers','invoices','clientMovements','cashMovements','bankMovements','settlementAllocations','returns','stockMovements','products'];
const TARGET=19467000;
function rows(s,n){const v=s[n]??[];if(!Array.isArray(v))throw new Error(n+' must be an array');return v;}
function id(r){return String(r?.id??r?.movementId??r?.invoiceId??'');}
function cents(r,cf,fields,label){
 if(Number.isSafeInteger(r?.[cf])&&r[cf]>=0)return r[cf];
 for(const f of fields){const v=r?.[f];if(typeof v==='number'&&Number.isFinite(v)&&v>=0&&Number.isSafeInteger(v*100))return Math.round(v*100);
  if(typeof v==='string'&&/^(0|[1-9]\d*)(?:\.\d{1,2})?$/.test(v.trim())){const p=v.trim().split('.');const n=BigInt(p[0])*100n+BigInt((p[1]||'').padEnd(2,'0'));if(n<=BigInt(Number.MAX_SAFE_INTEGER))return Number(n);}}
 throw new Error(label+' has no exact centime amount');
}
function centField(r,fields,label){for(const f of fields){if(r?.[f]!=null){const v=r[f];if(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)return v;if(typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v.trim())){const n=BigInt(v.trim());if(n<=BigInt(Number.MAX_SAFE_INTEGER))return Number(n);}throw new Error(label+' has invalid integer-centime field '+f);}}return cents(r,'__none',['amount'],'');}
function movementAmount(m){
 const n=m?.amountCentimes!=null?centField(m,['amountCentimes'],'client movement'):
  m?.amount_cents!=null?centField(m,['amount_cents'],'client movement'):cents(m,'__none',['amount','amt'],'client movement');
 const direction=m.direction||(m.type==='receipt'||m.type==='return_credit'?'credit':'debit');
 if(direction==='debit')return n;if(direction==='credit')return -n;throw new Error('direction must be debit or credit');
}
const invoiceId=x=>String(x?.id??x?.invoiceId??'');
const invoiceCustomerId=x=>String(x?.customerId??x?.clientId??x?.customerObj?.id??x?.customer?.id??x?.client?.id??'');
const allocationInvoiceId=x=>String(x?.invoiceId??x?.refId??x?.referenceId??x?.invoice_id??'');
function invoiceDue(inv,alloc){
 if(Number.isSafeInteger(inv.remainingCentimes)&&inv.remainingCentimes>=0)return inv.remainingCentimes;
 if(inv.remaining!=null)return cents({remaining:inv.remaining},'x',['remaining'],'invoice remaining');
 const total=inv.totalCentimes!=null?centField(inv,['totalCentimes'],'invoice total'):inv.total_cents!=null?centField(inv,['total_cents'],'invoice total'):cents(inv,'__none',['total'],'invoice total');
 const paid=inv.paidCentimes!=null?centField(inv,['paidCentimes'],'invoice paid'):inv.paid_cents!=null?centField(inv,['paid_cents'],'invoice paid'):inv.paid!=null?cents({paid:inv.paid},'x',['paid'],'invoice paid'):(alloc.get(invoiceId(inv))||0);
 if(paid>total)throw new Error('paid exceeds total');return total-paid;
}
function classifyCash(m,i,seen,identityCounts){
 const mid=id(m)||'(missing-'+i+')';
 if(!m||typeof m!=='object'||Array.isArray(m))return {id:mid,status:'EXCLUDED',reason:'malformed movement'};
 if(!m.id&&!m.movementId)return {id:mid,status:'EXCLUDED',reason:'missing stable movement ID'};
 if(seen.has(mid)||(identityCounts&&identityCounts.get(mid)>1))return {id:mid,status:'EXCLUDED',reason:'duplicate movement ID'};seen.add(mid);
 if(m.cashImpact===false)return {id:mid,status:'EXCLUDED',reason:'cashImpact=false'};
 const ch=String(m.paymentChannel??'').toLowerCase();
 if(ch&&ch!=='cash')return {id:mid,status:'EXCLUDED',reason:'non-cash channel: '+ch};
 let cashAmount;try{cashAmount=cents(m,'__none',['amount','amt'],'cash movement');}catch(e){return {id:mid,status:'EXCLUDED',reason:'invalid amount: '+e.message};}if(cashAmount<=0)return {id:mid,status:'EXCLUDED',reason:'cash amount must be positive'};
 if(m.type!=='add'&&m.type!=='subtract')return {id:mid,status:'EXCLUDED',reason:'unsupported cash movement type'};
 return {id:mid,status:'INCLUDED',reason:'valid cash-impacting movement'};
}
function audit(s){
 for(const n of NAMES)rows(s,n);
 const customers=rows(s,'customers');
 const invoices=rows(s,'invoices').filter(x=>x&&!['cancelled','canceled','void','voided','draft','pending','rejected','awaiting_approval','unconfirmed'].includes(String(x.status||'').toLowerCase())&&x.cancelled!==true&&x.isCancelled!==true&&x.reversed!==true&&x.approved!==false&&x.isApproved!==false&&x.posted!==false&&x.financiallyPosted!==false);
 const moves=rows(s,'clientMovements'),cashRows=rows(s,'cashMovements'),bankRows=rows(s,'bankMovements');
 const invoiceById=new Map(invoices.map(x=>[invoiceId(x),x]).filter(([k])=>k));
 const cashById=new Map(cashRows.map(x=>[String(x?.id??x?.movementId??''),x]).filter(([k])=>k));
 const bankById=new Map(bankRows.map(x=>[String(x?.id??x?.movementId??''),x]).filter(([k])=>k));
 const allocationErrors=[],allocByInvoice=new Map();
 for(const a of rows(s,'settlementAllocations')){
  if(!a||a.partyType!=='customer'||a.invoiceType!=='sales_invoice')continue;
  const ref=allocationInvoiceId(a),cid=String(a.partyId??''),sourceId=String(a.sourceMovementId??'');
  if(a.sourceMovementType!=='sales_invoice'||!ref||!cid||!sourceId){allocationErrors.push({id:id(a),reason:'missing/unsupported allocation source or invoice identity'});continue;}
  const inv=invoiceById.get(ref);
  const cash=cashById.get(sourceId),bank=bankById.get(sourceId);
  const sourceMatches=[cash,bank].filter(Boolean);
  const source=sourceMatches.length===1?sourceMatches[0]:null;
  let amount,sourceAmount;try{amount=a.amountCentimes!=null?centField(a,['amountCentimes'],'allocation'):a.amount_cents!=null?centField(a,['amount_cents'],'allocation'):cents(a,'__none',['amount'],'allocation');sourceAmount=source?cents(source,'__none',['amount'],'source payment'):null;}catch(e){allocationErrors.push({id:id(a),reason:e.message});continue;}
  const channel=String(source?.paymentChannel??'cash').toLowerCase();
  const expectedCollection=channel==='cash'?'cash':(['cheque','transfer','card','other'].includes(channel)?'bank':null);
  const actualCollection=cash?'cash':(bank?'bank':null);
  const validSource=source&&expectedCollection===actualCollection&&source.type==='add'&&
    (actualCollection==='cash'?source.cashImpact!==false:source.cashImpact===false)&&
    source.referenceType==='sales_invoice'&&String(source.referenceId??'')===ref;
  if(!inv||invoiceCustomerId(inv)!==cid||sourceMatches.length!==1||!validSource||amount<=0||sourceAmount!==amount){allocationErrors.push({id:id(a),reason:'allocation does not match posted invoice, customer, payment channel, source movement and amount'});continue;}
  allocByInvoice.set(ref,(allocByInvoice.get(ref)||0)+amount);
 }
 const postedReturns=rows(s,'returns').filter(r=>r&&r.status==='POSTED'&&r.originalInvoiceType==='sales_invoice'&&['SALE_RETURN','INVOICE_CANCEL'].includes(r.returnType));
 const validReturnMovements=new Set(),returnErrors=[];
 for(const r of postedReturns){
  const inv=invoiceById.get(String(r.originalInvoiceId??'')),linked=Array.isArray(r.financialMovementIds)?r.financialMovementIds.map(String):[];
  const rid=String(r.returnId??r.id??'');
  const matched=moves.filter(m=>m&&m.type==='return_credit'&&String(m.referenceId??m.refId??'')===rid&&linked.includes(String(m.id??m.movementId??''))&&String(m.clientId??m.customerId??'')===invoiceCustomerId(inv));
  if(!inv||!rid||!linked.length||!matched.length){returnErrors.push({id:rid,reason:'return lacks valid original sales invoice or linked return_credit movement'});continue;}
  for(const m of matched)validReturnMovements.add(String(m.id??m.movementId));
 }
 const alloc=new Map(allocByInvoice);
 const customersReport=customers.map(c=>{
  const cid=String(c.id??c.customerId??'');if(!cid)return null;
  let ledger=0;const movementErrors=[];
  for(const m of moves.filter(x=>x&&String(x.clientId??x.customerId??'')===cid)){
   if(m.type==='return_credit'&&!validReturnMovements.has(String(m.id??m.movementId??'')))continue;
   try{ledger+=movementAmount(m);}catch(e){movementErrors.push({id:id(m),reason:e.message});}
  }
  let due=0;const invoiceErrors=[];
  for(const inv of invoices.filter(x=>invoiceCustomerId(x)===cid)){
   try{due+=invoiceDue(inv,alloc);}catch(e){invoiceErrors.push({id:id(inv),reason:e.message});}
  }
  const credits=postedReturns.filter(r=>String(r.customerId??r.clientId??r.partyId??invoiceCustomerId(invoiceById.get(String(r.originalInvoiceId??''))))===cid&&
    !returnErrors.some(e=>e.id===String(r.returnId??r.id??''))).reduce((n,r)=>n+(Number.isSafeInteger(r.debtReductionCentimes)?r.debtReductionCentimes:0),0);
  due=Math.max(0,due-credits);
  return {customerId:cid,name:String(c.name??c.fullName??cid),ledgerVersion:c.ledgerVersion??null,clientMovementBalanceCentimes:ledger,invoiceOutstandingLessReturnCreditsCentimes:due,differenceCentimes:ledger-due,movementErrors,invoiceErrors};
 }).filter(Boolean);
 const difference=customersReport.reduce((n,c)=>n+c.differenceCentimes,0),seen=new Set();
 const identityCounts=new Map();for(const m of cashRows){const key=String(m?.id??m?.movementId??'').trim();if(key)identityCounts.set(key,(identityCounts.get(key)||0)+1);}const cash=cashRows.map((m,i)=>classifyCash(m,i,seen,identityCounts));
 return {mode:'READ_ONLY_DRY_RUN',collections:Object.fromEntries(NAMES.map(n=>[n,rows(s,n).length])),customerReconciliation:{customers:customersReport,calculatedDifferenceCentimes:difference,calculatedDifferenceDZD:difference/100,referenceDifferenceCentimes:TARGET,referenceDifferenceDZD:TARGET/100,matchesReference:difference===TARGET},settlementAllocationAudit:{valid:allocByInvoice.size,invalid:allocationErrors.length,errors:allocationErrors},returnAudit:{posted:postedReturns.length,invalid:returnErrors.length,errors:returnErrors},cashMovementAudit:{expectedCount:29,actualCount:cash.length,included:cash.filter(x=>x.status==='INCLUDED').length,excluded:cash.filter(x=>x.status==='EXCLUDED').length,movements:cash},warnings:['Diagnostic only; never posts, adjusts, or persists data.','Invalid settlement allocations and unlinked returns are excluded and reported.','Only POSTED SALE_RETURN/INVOICE_CANCEL rows linked to the original sales invoice and financial return_credit movement are considered.','Cash movements include cash-impacting add/subtract rows only; non-cash sale payments are reconciled from bankMovements.']};
}
if(require.main===module){const p=process.argv[2];if(!p||p==='--write'||p==='--post'){process.stderr.write('Usage: node scripts/audit-financial-snapshot.js <snapshot.json>\nWrite/post modes are not supported.\n');process.exitCode=2;}else{const s=JSON.parse(fs.readFileSync(p,'utf8'));process.stdout.write(JSON.stringify(audit(s),null,2)+'\n');}}
module.exports={audit,classifyCash,movementAmount,invoiceCustomerId};
