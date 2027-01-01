(function (g) {
  'use strict';
  if (g.__ANAS_LIVE_DURABILITY_STATUS_R46__) return;
  g.__ANAS_LIVE_DURABILITY_STATUS_R46__ = true;
  function bar() { return g.document && g.document.getElementById('anas-live-status-bar'); }
  function syncBuildIdentity() {
    const b = bar(); if (!b) return false;
    const stamp = g.document.getElementById('anasBuildStamp');
    const badge = g.document.getElementById('anas-status-version-badge');
    const raw = stamp && typeof stamp.textContent === 'string' ? stamp.textContent.trim() : '';
    const match = /^Build SHA:\s*([0-9a-f]{7,40}|local)\s*\|\s*SW:\s*(r(?:42|43|44|45|46|47|48|49|50))\s*\|\s*Env:\s*Staging$/i.exec(raw);
    if (!match) { b.dataset.buildIdentityState = 'unverified'; if (badge) badge.textContent = '⚠ إصدار غير متحقق'; return false; }
    const sha = match[1].toLowerCase(), version = match[2].toLowerCase();
    b.dataset.buildSha = sha; b.dataset.buildVersion = version; b.dataset.buildIdentityState = 'verified';
    if (badge) badge.textContent = 'SW: ' + version + ' | Build SHA: ' + sha;
    return true;
  }
  function emit(type, detail) {
    if (!g.document || typeof g.CustomEvent !== 'function') return;
    try { g.document.dispatchEvent(new g.CustomEvent(type, { detail: detail || {} })); } catch (_) {}
  }
  function network(forced) {
    const b = bar(); if (!b) return;
    const online = typeof forced === 'boolean' ? forced : (!g.navigator || g.navigator.onLine !== false);
    b.dataset.networkState = online ? 'online' : 'offline';
    const badge = g.document.getElementById('anas-status-network-badge');
    if (badge) badge.textContent = online ? '● متصل' : '● غير متصل';
  }
  let durableWriteFailed = false;
  let durableWritesInFlight = 0;
  let appDataMutationSeq = 0;
  let latestDurableWriteSeq = 0;
  let durableRetryScheduled = false;
  const pendingSaveDBAckTokens = [];
  function markAppDataMutated() {
    appDataMutationSeq += 1;
    if (durableWritesInFlight > 0) durability('saving', '… جارٍ حفظ التعديلات الأحدث');
    return appDataMutationSeq;
  }
  function hasUncommittedAppDataChanges() {
    const storage = g.ANASResilientStorage, data = g.AppData;
    if (!storage || typeof storage.getCommittedSnapshot !== 'function' ||
        typeof storage.canonicalizeJson !== 'function' || !data ||
        (typeof storage.ready === 'function' && !storage.ready())) return false;
    try {
      const committed = storage.getCommittedSnapshot();
      return !!committed && storage.canonicalizeJson(committed) !== storage.canonicalizeJson(data);
    } catch (_) { return false; }
  }
  function scheduleDurableSaveRetry() {
    if (durableRetryScheduled || typeof g.saveDBDurably !== 'function') return;
    durableRetryScheduled = true;
    durability('saving', '… جارٍ حفظ التعديلات الأحدث');
    Promise.resolve().then(async () => {
      durableRetryScheduled = false;
      // Another in-flight writer will perform the final snapshot comparison.
      if (durableWritesInFlight > 0) return;
      try { await g.saveDBDurably(); } catch (_) { /* the wrapper publishes the durable failure */ }
    });
  }
  async function awaitDurableSaveQuiescence(timeoutMs = 15000) {
    const timeout = Number.isFinite(Number(timeoutMs)) ? Math.max(1000, Math.min(30000, Number(timeoutMs))) : 15000;
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (durableWritesInFlight > 0 || durableRetryScheduled) {
        await new Promise(resolve => setTimeout(resolve, 10));
        continue;
      }
      if (hasUncommittedAppDataChanges()) {
        if (typeof g.saveDBDurably !== 'function') {
          throw Object.assign(new Error('ANAS_DURABLE_SAVE_UNAVAILABLE'), { code: 'ANAS_DURABLE_SAVE_UNAVAILABLE' });
        }
        if (await g.saveDBDurably() !== true) {
          throw Object.assign(new Error('ANAS_DURABLE_SAVE_NOT_ACKNOWLEDGED'), { code: 'ANAS_DURABLE_SAVE_NOT_ACKNOWLEDGED' });
        }
        continue;
      }
      await Promise.resolve();
      if (durableWritesInFlight === 0 && !durableRetryScheduled && !hasUncommittedAppDataChanges()) return true;
    }
    throw Object.assign(new Error('ANAS_DURABLE_SAVE_NOT_QUIESCENT'), { code: 'ANAS_DURABLE_SAVE_NOT_QUIESCENT' });
  }

  function beginDurableWrite() {
    durableWritesInFlight += 1;
    durability('saving', '… جارٍ الحفظ');
    emit('anas:durability-saving');
  }
  function finishDurableWrite(result, writeSeq = appDataMutationSeq) {
    durableWritesInFlight = Math.max(0, durableWritesInFlight - 1);
    // Temporary, value-free diagnostic: record only top-level keys that differ.
    const storage = g.ANASResilientStorage;
    const seqAtFinish = appDataMutationSeq;
    const currentAppData = g.AppData;
    let committedSnap = null;
    let hasUncommitted = false;
    try {
      committedSnap = storage && typeof storage.getCommittedSnapshot === 'function'
        ? storage.getCommittedSnapshot() : null;
    } catch (_) {}
    try { hasUncommitted = hasUncommittedAppDataChanges(); } catch (_) {}
    const diffKeys = [];
    if (committedSnap && currentAppData && typeof committedSnap === 'object' &&
        typeof currentAppData === 'object' && storage &&
        typeof storage.canonicalizeJson === 'function') {
      const keys = new Set([...Object.keys(committedSnap), ...Object.keys(currentAppData)]);
      for (const key of keys) {
        try {
          if (storage.canonicalizeJson(committedSnap[key]) !==
              storage.canonicalizeJson(currentAppData[key])) diffKeys.push(key);
        } catch (_) { diffKeys.push(key); }
      }
    }
    try {
      if (g.console && typeof g.console.info === 'function') {
        g.console.info('[DIAG-DURABLE]', {
          writeSeq,
          appDataMutationSeq: seqAtFinish,
          hasUncommitted,
          diffKeys
        });
      }
    } catch (_) {}
    if (result === false) {
      if (durableWritesInFlight > 0) {
        durableWriteFailed = true;
        durability('saving', '… جارٍ الحفظ');
      } else {
        markDurabilityFailure('⚠ فشل الحفظ المحلي');
      }
      return result;
    }
    if (durableWritesInFlight > 0) {
      durability('saving', '… جارٍ الحفظ');
      return result;
    }
    // A successful older snapshot is not a failed write when AppData changed
    // while it was being persisted. Queue one guaranteed follow-up durable save.
    if (seqAtFinish > writeSeq || hasUncommitted) {
      durableWriteFailed = false;
      scheduleDurableSaveRetry();
      return result;
    }
    durableWriteFailed = false;
    const committed = syncLiveDurabilityStatusBar();
    if (committed) emit('anas:durability-committed');
    else markDurabilityFailure('⚠ فشل تأكيد الحفظ المحلي');
    return result;
  }
  function failDurableWrite() {
    durableWritesInFlight = Math.max(0, durableWritesInFlight - 1);
    if (durableWritesInFlight > 0) {
      durableWriteFailed = true;
      durability('saving', '… جارٍ الحفظ');
      return;
    }
    markDurabilityFailure('⚠ فشل الحفظ المحلي');
  }
  function durability(state, label) {
    const b = bar(); if (!b) return;
    b.dataset.durabilityState = state;
    const badge = g.document.getElementById('anas-status-durability-badge');
    if (badge) badge.textContent = label;
  }
  function markDurabilityFailure(message) {
    durableWriteFailed = true;
    durability('error', message || '⚠ فشل الحفظ المحلي');
    emit('anas:durability-failed', { message: message || 'local durable write failed' });
  }
  function syncLiveDurabilityStatusBar() {
    if (!bar()) return false;
    if (durableWritesInFlight > 0) {
      durability('saving', appDataMutationSeq > latestDurableWriteSeq
        ? '… جارٍ حفظ التعديلات الأحدث' : '… جارٍ الحفظ');
      return false;
    }
    if (durableWriteFailed) {
      durability('error', '⚠ فشل الحفظ المحلي'); return false;
    }
    const storage = g.ANASResilientStorage, data = g.AppData;
    if (!storage || typeof storage.getCommittedSnapshot !== 'function' ||
        typeof storage.canonicalizeJson !== 'function' || !data ||
        (typeof storage.ready === 'function' && !storage.ready())) {
      durability('uncommitted', '⚠ غير محفوظ'); return false;
    }
    try {
      const committed = storage.getCommittedSnapshot();
      const matches = !!committed &&
        storage.canonicalizeJson(committed) === storage.canonicalizeJson(data);
      durability(matches ? 'committed' : 'uncommitted',
        matches ? '✓ محفوظ بأمان' : '⚠ توجد تغييرات غير محفوظة');
      return matches;
    } catch (_) {
      durability('uncommitted', '⚠ تعذر التحقق من الحفظ'); return false;
    }
  }
  g.syncLiveDurabilityStatusBar = syncLiveDurabilityStatusBar;
  function hookDurableSave() {
    if (typeof g.saveDBDurably !== 'function' || g.saveDBDurably.__anasR40Wrapped) return false;
    const original = g.saveDBDurably;
    const wrapped = async function () {
      pendingSaveDBAckTokens.forEach(token => { token.joined = true; });
      const writeSeq = appDataMutationSeq;
      latestDurableWriteSeq = writeSeq;
      beginDurableWrite();
      try {
        const result = await original.apply(this, arguments);
        return finishDurableWrite(result, writeSeq);
      } catch (error) {
        failDurableWrite();
        throw error;
      }
    };
    wrapped.__anasR40Wrapped = true; g.saveDBDurably = wrapped; return true;
  }
  syncBuildIdentity();
  if (g.document && g.document.addEventListener) g.document.addEventListener('DOMContentLoaded', syncBuildIdentity);
  network();
  g.addEventListener('online', function () { network(true); });
  g.addEventListener('offline', function () { network(false); });
  // The resilient-storage engine dispatches hydration on window, not document.
  // Listen on the same target so the badge and compatibility hooks refresh after READY.
  g.addEventListener('anas:storage-hydrated', function () {
    hookDurableSave(); hookV42InvoiceMetadataSave(); syncLiveDurabilityStatusBar();
  });
  g.document.addEventListener('anas:storage-committed', syncLiveDurabilityStatusBar);
  ['anas:storage-restore-failed','anas:storage-rollback-failed','anas:durability-restore-failed'].forEach(type=>{
    g.document.addEventListener(type,()=>markDurabilityFailure('⚠ فشل استرجاع الحالة السابقة'));
  });
  g.document.addEventListener('anas:appdata-updated', markAppDataMutated);
  g.document.addEventListener('anas:appdata-updated', syncLiveDurabilityStatusBar);
  g.document.addEventListener('anas:pos-cart-updated', markAppDataMutated);
  g.document.addEventListener('anas:pos-cart-updated', syncLiveDurabilityStatusBar);
  g.markAppDataMutated = markAppDataMutated;
  g.__ANAS_AWAIT_DURABLE_SAVE_QUIESCENCE__ = awaitDurableSaveQuiescence;
  hookDurableSave(); syncLiveDurabilityStatusBar();

  // Customer reconciliation: clientMovements is canonical. Invoices fill legacy missing
  // invoice_debit rows; only POSTED sale returns with linked financial movements count.
  function buildCustomerReconciliationRows(data,range,parseDate){
    const state=data&&typeof data==='object'?data:{};
    const customers=Array.isArray(state.customers)?state.customers:[];
    const invoices=Array.isArray(state.invoices)?state.invoices:[];
    const movements=Array.isArray(state.clientMovements)?state.clientMovements:[];
    const returns=Array.isArray(state.returns)?state.returns:[];
    const from=String(range&&range.from||''),to=String(range&&range.to||'');
    const centsField=value=>{
      if(typeof value==='bigint')return value;
      if(typeof value==='number'&&Number.isSafeInteger(value))return BigInt(value);
      const raw=String(value==null?'':value).trim();
      if(!/^[+-]?\d+$/.test(raw))return null;
      try{return BigInt(raw);}catch(_){return null;}
    };
    const moneyCents=value=>{
      const raw=String(value==null?'':value).trim().replace(',','.');
      const match=/^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
      if(!match)return null;
      const cents=BigInt(match[2])*100n+BigInt(((match[3]||'')+'00').slice(0,2));
      return match[1]==='-'?-cents:cents;
    };
    const dateOf=row=>reportRecordDate(row);
    const dayOf=row=>{
      const raw=dateOf(row),parsed=typeof parseDate==='function'?parseDate(raw):(raw?new Date(raw):null);
      if(!parsed||Number.isNaN(parsed.getTime()))return null;
      return parsed.getFullYear()+'-'+String(parsed.getMonth()+1).padStart(2,'0')+'-'+String(parsed.getDate()).padStart(2,'0');
    };
    const inRange=row=>{const day=dayOf(row);if(!day)return !from&&!to;return(!from||day>=from)&&(!to||day<=to);};
    const cancelled=invoice=>!!(invoice&&(invoice.cancelled||invoice.isCancelled||invoice.reversed||invoice.approved===false||
      invoice.isApproved===false||invoice.posted===false||invoice.financiallyPosted===false||
      ['cancelled','canceled','void','voided','draft','pending','awaiting_approval','unconfirmed'].includes(String(invoice.status||'').toLowerCase())));
    const invoiceId=invoice=>String((invoice&&(invoice.id??invoice.invoiceId))??'');
    const invoiceClientId=invoice=>String((invoice&&(invoice.customerId??invoice.clientId??invoice.customerObj?.id??invoice.customer?.id??invoice.client?.id))??'');
    const invoiceById=new Map(invoices.map(invoice=>[invoiceId(invoice),invoice]).filter(([id])=>id));
    const postedReturns=returns.filter(row=>row&&row.status==='POSTED'&&row.originalInvoiceType==='sales_invoice'&&
      ['SALE_RETURN','INVOICE_CANCEL'].includes(row.returnType));
    const returnById=new Map(postedReturns.map(row=>[String(row.returnId??row.id??''),row]).filter(([id])=>id));
    const customerById=new Map(customers.map(customer=>[String((customer&&customer.id)??''),customer]));
    const ids=new Set(customers.map(customer=>String((customer&&customer.id)??'')).filter(Boolean));
    movements.forEach(row=>{if(row&&row.clientId!=null)ids.add(String(row.clientId));});
    invoices.forEach(row=>{const id=invoiceClientId(row);if(id)ids.add(id);});
    const totals=new Map(),ensure=id=>{if(!totals.has(id))totals.set(id,{opening:0n,debit:0n,credit:0n,invalid:0,missingDate:0});return totals.get(id);};
    const rejectedRecords=[];
    const rejectRecord=(clientId,sourceCollection,record,reasonCode,reason,kind='invalid')=>{
      const customerId=clientId==null?'':String(clientId);
      if(customerId){const target=ensure(customerId);if(kind==='missing_date')target.missingDate++;else target.invalid++;}
      rejectedRecords.push({customerId,sourceCollection,recordId:String((record&&(record.id??record.movementId??record.allocationId??record.returnId))??''),
        referenceId:String((record&&(record.referenceId??record.invoiceId??record.refId))??''),reasonCode,reason});
    };
    const invoiceDebitIds=new Set();
    // A V42 opening_balance is the aggregate receivable snapshot used when a
    // legacy customer is first migrated. Legacy invoices without invoice_debit
    // rows are already represented by that snapshot and must not be added again.
    const openingBalanceCustomerIds=new Set();
    const movementCents=row=>{
      if(row&&row.amountCentimes!=null)return centsField(row.amountCentimes);
      if(row&&row.amount_cents!=null)return centsField(row.amount_cents);
      return moneyCents(row&&row.amount);
    };
    const signedAmount=row=>{
      const amount=movementCents(row);if(amount===null)return null;
      const direction=row&&row.direction||(row&&['receipt','return_credit'].includes(row.type)?'credit':'debit');
      if(direction!=='debit'&&direction!=='credit')return null;
      return direction==='credit'?-amount:amount;
    };
    const allocationInvoiceId=allocation=>String((allocation&&
      (allocation.invoiceId??allocation.refId??allocation.referenceId??allocation.invoice_id))??'');
    const allocationAmount=allocation=>{
      if(!allocation||typeof allocation!=='object')return null;
      if(allocation.amountCentimes!=null)return centsField(allocation.amountCentimes);
      if(allocation.amount_cents!=null)return centsField(allocation.amount_cents);
      if(allocation.amountCents!=null)return centsField(allocation.amountCents);
      return moneyCents(allocation.amount);
    };
    const invoiceTotalCentsOf=invoice=>invoice&&invoice.totalCentimes!=null?centsField(invoice.totalCentimes):
      invoice&&invoice.total_cents!=null?centsField(invoice.total_cents):moneyCents(invoice&&invoice.total);
    const invoicePaidCentsOf=invoice=>invoice&&invoice.paidCentimes!=null?centsField(invoice.paidCentimes):
      invoice&&invoice.paid_cents!=null?centsField(invoice.paid_cents):moneyCents(invoice?(invoice.paid??0):0);
    const cashMovements=Array.isArray(state.cashMovements)?state.cashMovements:[];
    const cashById=new Map();
    for(const row of cashMovements){
      const cashId=row&&(row.id??row.movementId);
      if(cashId!=null&&String(cashId))cashById.set(String(cashId),row);
    }
    const saleAllocationsByInvoice=new Map(),seenSaleAllocationIds=new Set();
    for(const allocation of (Array.isArray(state.settlementAllocations)?state.settlementAllocations:[])){
      if(!allocation||allocation.partyType!=='customer'||allocation.invoiceType!=='sales_invoice'||
        allocation.sourceMovementType!=='sales_invoice')continue;
      const ref=allocationInvoiceId(allocation),clientId=String(allocation.partyId??'');
      if(!ref||!clientId)continue;
      const invoice=invoiceById.get(ref),sourceId=String(allocation.sourceMovementId??'');
      const sourceCash=cashById.get(sourceId),amount=allocationAmount(allocation);
      const sourceAmount=sourceCash?moneyCents(sourceCash.amount):null;
      if(!invoice||cancelled(invoice)||invoiceClientId(invoice)!==clientId||
        !sourceId||!sourceCash||sourceCash.type!=='add'||
        String(sourceCash.referenceType||'')!=='sales_invoice'||String(sourceCash.referenceId||'')!==ref||
        amount===null||amount<=0n||sourceAmount===null||sourceAmount!==amount){
        const reasonCode=!invoice?'INVOICE_NOT_FOUND':cancelled(invoice)?'INVOICE_NOT_POSTED':invoiceClientId(invoice)!==clientId?'CLIENT_MISMATCH':
          !sourceId?'SOURCE_MOVEMENT_ID_MISSING':!sourceCash?'SOURCE_CASH_MOVEMENT_NOT_FOUND':sourceCash.type!=='add'?'SOURCE_CASH_NOT_RECEIPT':
          String(sourceCash.referenceType||'')!=='sales_invoice'||String(sourceCash.referenceId||'')!==ref?'SOURCE_CASH_REFERENCE_MISMATCH':
          amount===null?'INVALID_ALLOCATION_AMOUNT':amount<=0n?'NON_POSITIVE_ALLOCATION_AMOUNT':sourceAmount===null?'INVALID_SOURCE_AMOUNT':'ALLOCATION_AMOUNT_MISMATCH';
        rejectRecord(clientId,'settlementAllocations',allocation,reasonCode,'تخصيص التسديد لا يطابق الفاتورة أو حركة القبض أو المبلغ.');continue;
      }
      const key=String(allocation.allocationId??'')||
        [sourceId,ref,String(allocation.amountCentimes??allocation.amount_cents??allocation.amount??'')].join('|');
      if(seenSaleAllocationIds.has(key))continue;
      seenSaleAllocationIds.add(key);
      const entry=saleAllocationsByInvoice.get(ref)||{clientId,totalCents:0n,rows:[],valid:false};
      entry.totalCents+=amount;entry.rows.push({allocation,amount,sourceId,sourceCash});
      saleAllocationsByInvoice.set(ref,entry);
    }
    for(const [ref,entry] of saleAllocationsByInvoice){
      const invoice=invoiceById.get(ref),total=invoiceTotalCentsOf(invoice),paid=invoicePaidCentsOf(invoice);
      if(!invoice||total===null||total<=0n||paid===null||entry.totalCents!==paid||entry.totalCents>total){
        const reasonCode=!invoice?'INVOICE_NOT_FOUND':total===null?'INVALID_INVOICE_TOTAL':total<=0n?'NON_POSITIVE_INVOICE_TOTAL':
          paid===null?'INVALID_INVOICE_PAID_AMOUNT':entry.totalCents>total?'ALLOCATIONS_EXCEED_INVOICE_TOTAL':'ALLOCATION_TOTAL_DOES_NOT_MATCH_PAID';
        rejectRecord(entry.clientId,'settlementAllocations',entry.rows[0]?.allocation||{invoiceId:ref},reasonCode,'مجموع تخصيصات التسديد لا يطابق المدفوع الموثق في الفاتورة.');
        entry.valid=false;continue;
      }
      entry.valid=true;
    }
    for(const movement of movements){
      if(!movement||movement.clientId==null)continue;
      const id=String(movement.clientId),type=String(movement.type||'');
      if(type==='opening_balance')openingBalanceCustomerIds.add(id);
      if(!['opening_balance','invoice_debit','receipt','return_credit','adjustment'].includes(type))continue;
      if(type==='invoice_debit'){
        const linkedInvoice=invoiceById.get(String(movement.referenceId||movement.invoiceId||movement.refId||''));
        if(linkedInvoice&&cancelled(linkedInvoice))continue;
        const debitRef=movement.referenceId??movement.invoiceId??movement.refId;if(debitRef!=null)invoiceDebitIds.add(String(debitRef));
      }
      if(type==='return_credit'){
        const posted=returnById.get(String(movement.referenceId||movement.refId||''));if(!posted)continue;
        const linkedInvoice=invoiceById.get(String(posted.originalInvoiceId||''));
        if(!linkedInvoice||cancelled(linkedInvoice)||invoiceClientId(linkedInvoice)!==id)continue;
        const linkedIds=Array.isArray(posted.financialMovementIds)?posted.financialMovementIds.map(String):[];
        const movementId=String(movement.movementId||movement.id||'');
        if(!movementId||!linkedIds.includes(movementId))continue;
      }
      let amount=signedAmount(movement);
      const target=ensure(id);
      if(type==='invoice_debit'){
        const ref=String(movement.referenceId||movement.invoiceId||movement.refId||'');
        const saleInfo=saleAllocationsByInvoice.get(ref);
        if(saleInfo&&saleInfo.valid){
          const gross=invoiceTotalCentsOf(invoiceById.get(ref));
          if(gross===null||gross<=0n){rejectRecord(id,'invoices',linkedInvoice||{id:ref},gross===null?'INVALID_INVOICE_TOTAL':'NON_POSITIVE_INVOICE_TOTAL','إجمالي الفاتورة المرتبطة غير صالح.');continue;}
          amount=gross;
        }
      }
      if(amount===null){rejectRecord(id,'clientMovements',movement,'INVALID_MOVEMENT_AMOUNT','مبلغ حركة دفتر العميل غير صالح.');continue;}
      const day=dayOf(movement);if(!day&&(from||to)){rejectRecord(id,'clientMovements',movement,'MISSING_MOVEMENT_DATE','تاريخ حركة دفتر العميل مفقود أو غير صالح.','missing_date');continue;}
      if(from&&day&&day<from){target.opening+=amount;continue;}
      if(inRange(movement)){if(amount>0n)target.debit+=amount;else if(amount<0n)target.credit+=-amount;}
    }
    for(const [ref,entry] of saleAllocationsByInvoice){
      if(!entry.valid)continue;
      const target=ensure(entry.clientId);
      for(const row of entry.rows){
        const alreadyInClientLedger=movements.some(movement=>{
          if(!movement||movement.type!=='receipt')return false;
          const movementId=String(movement.movementId||movement.id||'');
          return movementId===row.sourceId||movementId==='CL-REC-'+row.sourceId;
        });
        if(alreadyInClientLedger)continue;
        const dateRecord={date:row.sourceCash.date,createdAt:row.allocation.createdAt};
        const day=dayOf(dateRecord);
        if(!day&&(from||to)){rejectRecord(entry.clientId,'settlementAllocations',row.allocation,'MISSING_SOURCE_CASH_DATE','تاريخ حركة القبض المرتبطة بالتخصيص مفقود أو غير صالح.','missing_date');continue;}
        if(from&&day&&day<from){target.opening-=row.amount;continue;}
        if(inRange(dateRecord))target.credit+=row.amount;
      }
    }
    // Legacy invoice fallback: reconstruct only the original receivable, never the mutable
    // remaining balance. Subsequent credits stay in clientMovements at their real dates.
    const linkedCreditsForInvoice=(invoice,clientId)=>{
      const ref=invoiceId(invoice),seen=new Set();let sum=0n;
      // ANAS customer-debt receipts are stored once in clientMovements and apportioned
      // per invoice in settlementAllocations. Match the allocation to its real receipt.
      const settlementAllocations=Array.isArray(state.settlementAllocations)?state.settlementAllocations:[];
      const seenAllocations=new Set();
      for(const allocation of settlementAllocations){
        if(!allocation||allocation.partyType!=='customer'||String(allocation.partyId??'')!==clientId||
          allocation.invoiceType!=='sales_invoice'||String(allocation.invoiceId??'')!==ref||
          allocation.sourceMovementType!=='customer_debt')continue;
        const sourceId=String(allocation.sourceMovementId??'');
        if(!sourceId)continue;
        const source=movements.find(movement=>{
          if(!movement||String(movement.clientId??'')!==clientId||movement.type!=='receipt')return false;
          const movementId=String(movement.movementId||movement.id||'');
          return movementId===sourceId||movementId==='CL-REC-'+sourceId||String(movement.id??'')===sourceId;
        });
        if(!source)continue;
        const allocationKey=String(allocation.allocationId??'')||
          [sourceId,ref,String(allocation.amountCentimes??allocation.amount_cents??allocation.amount??'')].join('|');
        if(seenAllocations.has(allocationKey))continue;
        const allocated=allocationAmount(allocation);
        if(allocated===null||allocated<=0n)continue;
        seenAllocations.add(allocationKey);
        const sourceKey=String(source.movementId||source.id||'');
        if(sourceKey)seen.add(sourceKey);
        sum+=allocated;
      }
      for(const movement of movements){
        if(!movement||String(movement.clientId??'')!==clientId)continue;
        const signed=signedAmount(movement);if(signed===null||signed>=0n)continue;
        const type=String(movement.type||'');
        if(!['receipt','return_credit','adjustment'].includes(type))continue;
        if(type==='return_credit'){
          const posted=returnById.get(String(movement.referenceId||movement.refId||''));
          if(!posted||String(posted.originalInvoiceId||'')!==ref)continue;
          const linkedIds=Array.isArray(posted.financialMovementIds)?posted.financialMovementIds.map(String):[];
          const movementId=String(movement.movementId||movement.id||'');
          if(!movementId||!linkedIds.includes(movementId))continue;
          if(seen.has(movementId))continue;
          // A validated POSTED return links through its return record, not through
          // movement.referenceId (which is the return ID rather than the invoice ID).
          sum+=-signed;seen.add(movementId);continue;
        }
        const movementKey=String(movement.movementId||movement.id||'');
        if(movementKey&&seen.has(movementKey))continue;
        const allocations=Array.isArray(movement.allocations)?movement.allocations:null;
        let linked=0n;
        if(allocations&&allocations.length){
          for(const allocation of allocations){
            if(allocationInvoiceId(allocation)!==ref)continue;
            const allocated=allocationAmount(allocation);
            if(allocated!==null&&allocated>0n)linked+=allocated;
          }
        }else{
          const direct=[movement.invoiceId,movement.invoice_id,movement.refId].some(value=>value!=null&&String(value)===ref)||
            (String(movement.referenceType||'').toLowerCase().includes('invoice')&&
              movement.referenceId!=null&&String(movement.referenceId)===ref);
          if(direct)linked=-signed;
        }
        if(linked>0n){sum+=linked;if(movementKey)seen.add(movementKey);}
      }
      return sum;
    };
    for(const invoice of invoices){
      if(!invoice||cancelled(invoice))continue;
      const id=invoiceClientId(invoice),ref=invoiceId(invoice);
      if(!id||!ref||invoiceDebitIds.has(ref)||openingBalanceCustomerIds.has(id))continue;
      const invoiceTotalCents=invoiceTotalCentsOf(invoice);
      const invoicePaidCents=invoicePaidCentsOf(invoice);
      if(invoiceTotalCents===null||invoiceTotalCents<=0n){rejectRecord(id,'invoices',invoice,invoiceTotalCents===null?'INVALID_INVOICE_TOTAL':'NON_POSITIVE_INVOICE_TOTAL','إجمالي الفاتورة القديمة غير صالح للمصادقة.');continue;}
      if(invoicePaidCents===null){rejectRecord(id,'invoices',invoice,'INVALID_INVOICE_PAID_AMOUNT','مبلغ المدفوع في الفاتورة غير صالح للمصادقة.');continue;}
      const paid=invoicePaidCents!==null&&invoicePaidCents>0n?invoicePaidCents:0n;
      const linkedMovementCreditsCents=linkedCreditsForInvoice(invoice,id);
      // Verified immediate sale allocations are gross-invoice credits. Legacy invoices
      // without a linked source cash movement retain the conservative net fallback.
      const saleInfo=saleAllocationsByInvoice.get(ref);
      const explicitInitialPaid=saleInfo&&saleInfo.valid?saleInfo.totalCents:null;
      const untrackedInitialPaidCents=explicitInitialPaid!==null?explicitInitialPaid:
        (paid>linkedMovementCreditsCents?paid-linkedMovementCreditsCents:0n);
      const initialPaidCents=untrackedInitialPaidCents>invoiceTotalCents?
        invoiceTotalCents:untrackedInitialPaidCents;
      const originalReceivableCents=explicitInitialPaid!==null?
        invoiceTotalCents:invoiceTotalCents-initialPaidCents;
      if(originalReceivableCents<=0n)continue;
      const target=ensure(id),day=dayOf(invoice);
      if(!day&&(from||to)){rejectRecord(id,'invoices',invoice,'MISSING_INVOICE_DATE','تاريخ الفاتورة مفقود أو غير صالح ضمن الفترة.','missing_date');continue;}
      if(from&&day&&day<from){target.opening+=originalReceivableCents;continue;}
      if(inRange(invoice))target.debit+=originalReceivableCents;
    }
    const format=cents=>{
      const abs=cents<0n?-cents:cents;
      return(cents<0n?'−':'')+(abs/100n).toLocaleString('fr-DZ')+','+(abs%100n).toString().padStart(2,'0')+' د.ج';
    };
    const rows=[...ids].sort((a,b)=>a.localeCompare(b)).map(id=>{
      const customer=customerById.get(id),target=ensure(id);
      const name=String(customer&&customer.name||movements.find(m=>String(m.clientId)===id)?.clientName||'عميل غير مسمى');
      const closing=target.opening+target.debit-target.credit;
      return{customerId:id,openingBalanceCents:target.opening,periodDebitCents:target.debit,periodCreditCents:target.credit,
        closingBalanceCents:closing,invalidRows:target.invalid,missingDateRows:target.missingDate,
        rejectedRecords:rejectedRecords.filter(record=>record.customerId===id),
        cells:[name,String(customer&&(customer.phone||customer.mobile)||id),format(target.opening),format(target.debit),
          format(target.credit),format(closing),'بانتظار المطابقة — توقيع/ختم العميل: __________________']};
    });
    rows.rejectedRecords=rejectedRecords;
    return rows;
  }
  function buildReportExportCsv(headers,rows){
    const cell=value=>'"'+String(value??'').replace(/"/g,'""')+'"';
    return '\uFEFF'+[headers,...rows].map(row=>row.map(cell).join(',')).join('\r\n');
  }
  g.anasBuildReportExportCsv=buildReportExportCsv;
  function installReportExportActions(content){
    // CSV, XLSX, PDF and print actions are centralized in the report modal toolbar.
    // Keep compatibility for specialized renderers without injecting duplicate controls.
    return !!content;
  }
  function reportPeriodCaption(range){
    const from=reportDayKey(range&&range.from),to=reportDayKey(range&&range.to);
    if(!from&&!to)return 'الفترة: جميع الفترات';
    return 'الفترة: '+(from?'من '+from:'من البداية')+' — '+(to?'إلى '+to:'حتى الآن');
  }
  g.anasReportPeriodCaption=reportPeriodCaption;

  function renderCustomerReconciliationReport(title){
    if(typeof g.applyReportDateRange==='function'&&!g.applyReportDateRange())return;
    const data=g.AppData||{},range=typeof g.getReportRange==='function'?g.getReportRange():{from:'',to:''};
    const rows=buildCustomerReconciliationRows(data,range,g.reportParseDate);
    const escape=value=>String(value==null?'':value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const headers=['اسم العميل','الهاتف/المعرف','رصيد أول الفترة','إجمالي المسحوبات (مدين)',
      'إجمالي المدفوعات والمرتجعات (دائن)','الرصيد الختامي المستحق للمصادقة','حالة المطابقة وإقرار المصادقة'];
    const body=rows.map(row=>'<tr data-customer-id="'+escape(row.customerId)+'">'+row.cells.map(cell=>'<td>'+escape(cell)+'</td>').join('')+'</tr>').join('');
    const totals=rows.reduce((sum,row)=>({opening:sum.opening+row.openingBalanceCents,debit:sum.debit+row.periodDebitCents,credit:sum.credit+row.periodCreditCents,closing:sum.closing+row.closingBalanceCents}),{opening:0n,debit:0n,credit:0n,closing:0n});
    const money=cents=>{const n=cents<0n?-cents:cents;return(cents<0n?'−':'')+(n/100n).toLocaleString('fr-DZ')+','+(n%100n).toString().padStart(2,'0')+' د.ج';};
    const period=reportPeriodCaption(range);
    const content=g.document&&g.document.getElementById('customReportContent');
    const titleNode=g.document&&g.document.getElementById('customReportTitle');
    const modal=g.document&&g.document.getElementById('customReportModal');
    if(!content||!titleNode||!modal)return;
    titleNode.textContent=title;
    content.innerHTML='<div class="anas-customer-reconciliation-report">'+
      '<p class="anas-report-period" role="note">'+escape(period)+'</p>'+
      '<p class="anas-report-source-note">مصدر البيانات: AppData.customers + AppData.invoices + AppData.clientMovements + AppData.cashMovements + AppData.settlementAllocations + AppData.returns</p>'+
      '<div class="anas-report-summary" aria-label="إجماليات التقرير"><span>عدد العملاء: <strong>'+rows.length+'</strong></span><span>رصيد أول الفترة: <strong>'+escape(money(totals.opening))+'</strong></span><span>إجمالي المدين: <strong>'+escape(money(totals.debit))+'</strong></span><span>إجمالي الدائن: <strong>'+escape(money(totals.credit))+'</strong></span><span>إجمالي الرصيد الختامي: <strong>'+escape(money(totals.closing))+'</strong></span></div>'+
      '<div style="overflow:auto;max-width:100%"><table><thead><tr>'+headers.map(header=>'<th>'+escape(header)+'</th>').join('')+
      '</tr></thead><tbody>'+body+'</tbody></table></div>'+
      '<p class="anas-report-integrity-note">الحساب بالسنتيم باستخدام BigInt. لا تُدرج المرتجعات إلا إذا كانت POSTED ومرتبطة بحركة دفتر العميل. الإجماليات في هذا الملخص محسوبة من صفوف التقرير نفسها.</p></div>';
    const invalid=rows.reduce((sum,row)=>sum+row.invalidRows+row.missingDateRows,0);
    const rejected=Array.isArray(rows.rejectedRecords)?rows.rejectedRecords:[];
    if(invalid&&typeof content.insertAdjacentHTML==='function')content.insertAdjacentHTML('afterbegin',
      '<div class="anas-report-integrity-warning"><p>سجلات مستبعدة للمراجعة: '+invalid+' (تفاصيل المصدر والمعرف والسبب أدناه).</p><ul>'+rejected.map(record=>
        '<li>'+escape(record.sourceCollection)+' — '+escape(record.recordId||'بلا معرّف')+' — '+escape(record.referenceId||'بلا مرجع')+' — '+escape(record.reasonCode)+': '+escape(record.reason)+'</li>').join('')+
      '</ul></div>');
    installReportExportActions(content,title,headers,rows.map(row=>row.cells),'customer-reconciliation-report.csv');
    modal.classList.add('active');
    const search=g.document.getElementById('anasReportSearch');if(search)search.value='';
    if(typeof g.anasFilterCurrentReport==='function')g.anasFilterCurrentReport('');
    return rows;
  }
  g.anasBuildCustomerReconciliationRows=buildCustomerReconciliationRows;
  // Report handlers are composed once below, after both report renderers exist.



  // r46: normalized report date extraction and store movement report modal.
  function normalizeReportDateValue(value) {
    if(value==null||value==='')return null;
    if(value instanceof Date)return Number.isNaN(value.getTime())?null:value;
    if(typeof value==='number'&&Number.isFinite(value)){const d=new Date(value);return Number.isNaN(d.getTime())?null:d;}
    const raw=String(value).trim().replace(/[٠-٩]/g,ch=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch))).replace(/[۰-۹]/g,ch=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)));
    if(/^\d{12,}$/.test(raw)){const d=new Date(Number(raw));return Number.isNaN(d.getTime())?null:d;}
    const part=raw.replace(/[,،].*$/,'').replace(/[T\s].*$/,'').trim();
    let m=/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(part),y,mo,day;
    if(m){y=+m[1];mo=+m[2];day=+m[3];}else{m=/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(part);if(!m)return null;day=+m[1];mo=+m[2];y=+m[3];}
    const d=new Date(y,mo-1,day);return y>=1000&&d.getFullYear()===y&&d.getMonth()===mo-1&&d.getDate()===day?d:null;
  }
  function reportRecordDate(row){
    if(!row||typeof row!=='object')return null;
    // Skip malformed preferred fields instead of hiding a valid invoiceDate/createdAt.
    // Every candidate is validated by the same strict parser used by the report filters.
    for(const k of ['date','invoiceDate','createdAt','timestamp','time','day','created_at','invoice_date','updatedAt','updated_at']){
      const candidate=row[k];
      if(candidate===undefined||candidate===null||candidate==='')continue;
      const normalized=reportDayKey(candidate);if(normalized)return normalized;
    }
    const m=/(?:^|\D)(20\d{2})[-_/]?(\d{2})[-_/]?(\d{2})(?:\D|$)/.exec(String(row.id||row.invoiceId||''));
    if(!m)return null;
    const fromId=m[1]+'-'+m[2]+'-'+m[3];
    return normalizeReportDateValue(fromId)?fromId:null;
  }
  g.anasNormalizeReportDateValue=normalizeReportDateValue;g.anasGetReportRecordDate=reportRecordDate;
  function reportDayKey(value){
    const parsed=normalizeReportDateValue(value);
    return parsed?parsed.getFullYear()+'-'+String(parsed.getMonth()+1).padStart(2,'0')+'-'+String(parsed.getDate()).padStart(2,'0'):null;
  }
  function normalizeReportInvoiceRows(rows){
    return(Array.isArray(rows)?rows:[]).map(row=>{
      if(!row||typeof row!=='object')return row;
      const day=reportDayKey(reportRecordDate(row));
      if(!day)return row;
      const copy={...row};
      const dateKeys=['date','invoiceDate','createdAt','timestamp','time','day','created_at','invoice_date','updatedAt','updated_at'];
      let normalized=false;
      for(const key of dateKeys)if(copy[key]!==undefined&&copy[key]!==null&&copy[key]!==''){
        if(reportDayKey(copy[key])){copy[key]=day;normalized=true;break;}
      }
      if(!normalized||copy.date!==day)copy.date=day;
      return copy;
    });
  }
  function withNormalizedReportInvoices(callback,receiver,args){
    const originalData=g.AppData;
    if(!originalData||!Array.isArray(originalData.invoices))return callback.apply(receiver,args||[]);
    const originalRange=g.getReportRange;
    const reportData={...originalData,invoices:normalizeReportInvoiceRows(originalData.invoices)};
    try{
      g.AppData=reportData;
      if(typeof originalRange==='function')g.getReportRange=function(){
        const range=originalRange.apply(this,arguments)||{};
        return{...range,from:reportDayKey(range.from)||range.from||'',to:reportDayKey(range.to)||range.to||''};
      };
      return callback.apply(receiver,args||[]);
    }finally{
      g.AppData=originalData;
      if(typeof originalRange==='function')g.getReportRange=originalRange;
    }
  }
  g.anasNormalizeReportInvoiceRows=normalizeReportInvoiceRows;
  function reportRowInRange(row,range){
    const bounds=range&&typeof range==='object'?range:(typeof g.getReportRange==='function'?g.getReportRange():{});
    const day=reportDayKey(reportRecordDate(row));
    if(!day)return !bounds.from&&!bounds.to;
    const from=reportDayKey(bounds.from),to=reportDayKey(bounds.to);
    return(!from||day>=from)&&(!to||day<=to);
  }
  function filterReportRowsInRange(rows,range){return(Array.isArray(rows)?rows:[]).filter(row=>reportRowInRange(row,range));}
  function buildStoreMovementMetrics(data,range){
    const state=data&&typeof data==='object'?data:{},arr=key=>Array.isArray(state[key])?state[key]:[];
    const approved=typeof g.anasIsApprovedReportInvoice==='function'?g.anasIsApprovedReportInvoice:row=>{
      if(!row||typeof row!=='object'||Array.isArray(row))return false;
      const status=String(row.status||'').trim().toUpperCase();
      return row.cancelled!==true&&row.isCancelled!==true&&row.reversed!==true&&row.approved!==false&&row.isApproved!==false&&row.posted!==false&&
        !['CANCELLED','CANCELED','VOID','VOIDED','DRAFT','PENDING','AWAITING_APPROVAL','UNCONFIRMED','REJECTED','REVERSED','DELETED','PENDING_APPROVAL','UNAPPROVED'].includes(status);
    };
    const amountCents=(row,keys)=>{
      for(const key of keys){
        if(!row||!Object.prototype.hasOwnProperty.call(row,key)||row[key]===undefined||row[key]===null||row[key]==='')continue;
        if(typeof g.anasProfitMoneyToCents==='function'){
          const parsed=g.anasProfitMoneyToCents(row[key]);
          return typeof parsed==='bigint'?parsed:null;
        }
        if(typeof row[key]!=='number'&&typeof row[key]!=='string')return null;
        const match=/^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(row[key]).trim().replace(',','.'));
        if(!match)return null;
        const value=BigInt(match[2])*100n+BigInt((match[3]||'').padEnd(2,'0'));
        return match[1]==='-'?-value:value;
      }
      return undefined;
    };
    const sumCents=(rows,keys,{missingAsZero=false,positiveOnly=false}={})=>{
      let total=0n;
      for(const row of rows){
        const amount=amountCents(row,keys);
        if(amount===undefined){if(missingAsZero)continue;return null;}
        if(amount===null)return null;
        total+=positiveOnly&&amount<0n?0n:amount;
        if(total>BigInt(Number.MAX_SAFE_INTEGER)||total<BigInt(Number.MIN_SAFE_INTEGER))return null;
      }
      return total;
    };
    const currency=cents=>cents===null?NaN:Number(cents)/100;
    const sales=filterReportRowsInRange(arr('invoices'),range).filter(approved);
    const purchases=filterReportRowsInRange(arr('purchases'),range).filter(approved),expenses=filterReportRowsInRange(arr('expenses'),range);
    const returns=filterReportRowsInRange(arr('returns'),range).filter(row=>row&&String(row.status||'').toUpperCase()==='POSTED'&&(!row.returnType||String(row.returnType).toUpperCase()==='SALE_RETURN')&&row.originalInvoiceType==='sales_invoice');
    const salesCents=sumCents(sales,['total','grandTotal','amount']);
    const returnCents=sumCents(returns,['total','returnTotal','refundAmount','amount']);
    const cashCents=sumCents(sales,['cashPaid','cash','paid','paidAmount'],{missingAsZero:true});
    const creditCents=sumCents(sales,['debt','remaining','remainingAmount','due'],{missingAsZero:true,positiveOnly:true});
    const purchaseCents=sumCents(purchases,['total','grandTotal','amount']);
    const expenseCents=sumCents(expenses,['amt','amount','total','value']);
    const netSalesCents=salesCents===null||returnCents===null?null:salesCents-returnCents;
    const explicitBalance=state.caisseBalance??state.cashBalance??state.cashboxBalance??state.cash;
    const balanceCents=explicitBalance!==undefined
      ? amountCents({value:explicitBalance},['value'])
      : null;
    const recordDate=row=>{
      if(typeof g.anasGetReportRecordDate==='function')return g.anasGetReportRecordDate(row)||'';
      if(!row||typeof row!=='object')return'';
      for(const key of ['date','invoiceDate','createdAt','timestamp','time','day','created_at','invoice_date','updatedAt','updated_at']){
        const value=row[key];if(value===undefined||value===null||value==='')continue;
        if(value instanceof Date&&!Number.isNaN(value.getTime()))return value.getFullYear()+'-'+String(value.getMonth()+1).padStart(2,'0')+'-'+String(value.getDate()).padStart(2,'0');
        const match=/^(\d{4}-\d{2}-\d{2})/.exec(String(value).trim());if(match)return match[1];
      }
      return'';
    };
    const makeMovement=(row,type,flow,amountKeys,referenceKeys,descriptionKeys)=>{
      const cents=amountCents(row,amountKeys);
      const reference=referenceKeys.map(key=>row&&row[key]).find(value=>value!==undefined&&value!==null&&String(value).trim()!=='');
      const description=descriptionKeys.map(key=>row&&row[key]).find(value=>value!==undefined&&value!==null&&String(value).trim()!=='');
      return{date:recordDate(row),type,flow,reference:reference==null?'':String(reference),description:description==null?'':String(description),amount:cents===undefined||cents===null?null:currency(cents)};
    };
    const movements=[
      ...sales.map(row=>makeMovement(row,'مبيعات','داخل',['total','grandTotal','amount'],['id','invoiceId','number'],['customerName','customer','clientName'])),
      ...purchases.map(row=>makeMovement(row,'مشتريات','خارج',['total','grandTotal','amount'],['id','invoiceId','number'],['supplierName','supplier','vendorName'])),
      ...expenses.map(row=>makeMovement(row,'مصروفات','خارج',['amt','amount','total','value'],['id','expenseId','movementId'],['desc','description','account','accountName'])),
      ...returns.map(row=>makeMovement(row,'مرتجعات مبيعات','خارج',['total','returnTotal','refundAmount','amount'],['returnId','id','referenceId'],['customerName','customer','reason','description']))
    ].sort((a,b)=>a.date&&b.date?a.date.localeCompare(b.date):a.date?-1:b.date?1:0);
    return{sales,purchases,expenses,returns,movements,amountCents,currency,metrics:[
      ['صافي المبيعات',currency(netSalesCents)],['المدفوع عند البيع',currency(cashCents)],['المتبقي حالياً على فواتير الفترة',currency(creditCents)],
      ['المشتريات',currency(purchaseCents)],['المصروفات',currency(expenseCents)],['الرصيد الحالي للصندوق',currency(balanceCents)]
    ]};
  }
  g.anasFilterReportRowsByRange=filterReportRowsInRange;
  g.anasBuildStoreMovementMetrics=buildStoreMovementMetrics;
  function hookReportItemInRange(){
    const current=g.reportItemInRange;
    if(typeof current!=='function'||current.__anasInclusiveDateRange)return false;
    const wrapped=function(row,range){if(current.apply(this,arguments))return true;return reportRowInRange(row,range);};
    wrapped.__anasInclusiveDateRange=true;g.reportItemInRange=wrapped;return true;
  }
  function stableJson(value){
    if(value===null||typeof value!=='object')return JSON.stringify(value);
    if(Array.isArray(value))return'['+value.map(stableJson).join(',')+']';
    return'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stableJson(value[key])).join(',')+'}';
  }
  function persistedAppData(){
    const keys=g.ANASMutationQueue&&g.ANASMutationQueue.keys,storage=g.ANASResilientStorage;
    if(!keys||!keys.appData||!storage||typeof storage.getItem!=='function')return null;
    try{const raw=storage.getItem(keys.appData);return typeof raw==='string'?JSON.parse(raw):raw;}catch(_){return null;}
  }
  function normalizeCommittedLedgerMetadata(collection){
    const getData=typeof g.__ANAS_GET_APP_DATA__==='function'?g.__ANAS_GET_APP_DATA__:()=>g.AppData;
    const current=getData(),persisted=persistedAppData();
    if(!current||!Array.isArray(current[collection])||!persisted||!Array.isArray(persisted[collection]))return false;
    const identity=row=>row&&(row.id??row.movementId);
    const persistedById=new Map(persisted[collection].filter(row=>row&&identity(row)!=null).map(row=>[String(identity(row)),row]));
    let changed=false;
    for(const row of current[collection]){
      if(!row||identity(row)==null)continue;
      const committed=persistedById.get(String(identity(row)));if(!committed)continue;
      const strip=value=>{const copy={...value};delete copy.syncOpId;delete copy.syncCreatedAt;return copy;};
      if(stableJson(strip(row))!==stableJson(strip(committed)))continue;
      for(const key of ['syncOpId','syncCreatedAt'])if(!Object.prototype.hasOwnProperty.call(row,key)&&Object.prototype.hasOwnProperty.call(committed,key)){row[key]=committed[key];changed=true;}
    }
    return changed;
  }
  function normalizeCommittedInvoiceMetadata(){
    const getData=typeof g.__ANAS_GET_APP_DATA__==='function'?g.__ANAS_GET_APP_DATA__:()=>g.AppData;
    const current=getData(),persisted=persistedAppData();
    if(!current||!Array.isArray(current.invoices)||!persisted||!Array.isArray(persisted.invoices))return false;
    const rows=current.invoices,committedRows=persisted.invoices,byId=new Map();
    for(let index=0;index<rows.length;index++){
      const row=rows[index],id=row&&row.id;
      if(id==null)continue;
      const key=String(id),positions=byId.get(key)||[];
      positions.push(index);byId.set(key,positions);
    }
    const comparable=value=>{
      const copy={...value};
      for(const key of ['syncOpId','syncCreatedAt','synced','syncStatus'])delete copy[key];
      if(Object.prototype.hasOwnProperty.call(copy,'date')){
        const day=reportDayKey(copy.date);
        if(day)copy.date=day;
      }
      return copy;
    };
    const restoreCollection=()=>rows.splice(0,rows.length,...committedRows.map(row=>row&&typeof row==='object'?{...row}:row));
    const reject=(row,committed,index,fields)=>{
      const id=String((committed&&committed.id)??(row&&row.id)??index);
      restoreCollection();
      throw new Error('Existing invoices ledger row was modified during a new operation (row='+id+', fields='+fields.join(',')+')');
    };
    for(let index=0;index<committedRows.length;index++){
      const committed=committedRows[index];
      if(!committed||typeof committed!=='object')continue;
      if(committed.id==null)reject(null,committed,index,['id']);
      const matches=byId.get(String(committed.id))||[];
      if(matches.length!==1)reject(matches.length?rows[matches[0]]:null,committed,index,['id']);
      const row=rows[matches[0]],left=comparable(row),right=comparable(committed);
      const keys=new Set([...Object.keys(left),...Object.keys(right)]);
      const differences=[...keys].filter(key=>stableJson(left[key])!==stableJson(right[key]));
      if(differences.length)reject(row,committed,index,differences);
      for(const key of ['syncOpId','syncCreatedAt','synced','syncStatus']){
        if(!Object.prototype.hasOwnProperty.call(row,key)&&Object.prototype.hasOwnProperty.call(committed,key))row[key]=committed[key];
      }
    }
    return true;
  }
  function normalizeCommittedCashMovementMetadata(){
    const getData=typeof g.__ANAS_GET_APP_DATA__==='function'?g.__ANAS_GET_APP_DATA__:()=>g.AppData;
    const current=getData(),persisted=persistedAppData();
    if(!current||!Array.isArray(current.cashMovements)||!persisted||!Array.isArray(persisted.cashMovements))return false;
    const rows=current.cashMovements,committedRows=persisted.cashMovements;
    const identity=row=>row&&(row.id??row.movementId);
    const byId=new Map();
    for(let index=0;index<rows.length;index++){
      const row=rows[index],id=identity(row);
      if(id==null)continue;
      const key=String(id),positions=byId.get(key)||[];
      positions.push(index);byId.set(key,positions);
    }
    const comparable=value=>{
      const copy={...value};
      for(const key of ['syncOpId','syncCreatedAt','synced','syncStatus'])delete copy[key];
      if(Object.prototype.hasOwnProperty.call(copy,'date')){
        const day=reportDayKey(copy.date);
        if(day)copy.date=day;
      }
      return copy;
    };
    const restore=(target,previous)=>{
      Object.keys(target).forEach(key=>{if(!Object.prototype.hasOwnProperty.call(previous,key))delete target[key];});
      Object.assign(target,previous);
    };
    const restoreCollection=()=>{
      rows.splice(0,rows.length,...committedRows.map(row=>row&&typeof row==='object'?{...row}:row));
    };
    const changedFields=(row,previous)=>{
      const currentValue=comparable(row),original=comparable(previous);
      const keys=new Set([...Object.keys(currentValue),...Object.keys(original)]);
      return [...keys].filter(key=>stableJson(currentValue[key])!==stableJson(original[key]));
    };
    const rejection=(row,previous,index,fields)=>{
      const rowId=String((previous&&(previous.id??previous.movementId))??(row&&(row.id??row.movementId))??index);
      return new Error('Existing cashMovements ledger row was modified during a new operation' +
        ' (row='+rowId+', fields='+fields.join(',')+')');
    };
    for(let index=0;index<committedRows.length;index++){
      const committed=committedRows[index];
      if(!committed||typeof committed!=='object')continue;
      const committedId=identity(committed);
      let row=null;
      if(committedId!=null){
        const matches=byId.get(String(committedId))||[];
        if(matches.length>1){
          const duplicate=rows[matches[0]];
          restoreCollection();
          throw rejection(duplicate,committed,index,['id']);
        }
        if(matches.length===1)row=rows[matches[0]];
        else{
          const positional=rows[index];
          restoreCollection();
          throw rejection(positional&&typeof positional==='object'?positional:null,committed,index,['id']);
        }
      }else{
        row=rows[index];
        if(!row||typeof row!=='object'){
          restoreCollection();
          throw rejection(null,committed,index,['id']);
        }
      }
      const differences=changedFields(row,committed);
      if(differences.length){
        restore(row,committed);
        throw rejection(row,committed,index,differences);
      }
      for(const key of ['syncOpId','syncCreatedAt','synced','syncStatus']){
        if(!Object.prototype.hasOwnProperty.call(row,key)&&Object.prototype.hasOwnProperty.call(committed,key))row[key]=committed[key];
      }
    }
    return true;
  }
  function hookV42InvoiceMetadataSave(){
    const original=g.saveDB;
    if(typeof original!=='function'||original.__anasInvoiceMetadataCompat)return false;
    const wrapped=function(){
      // A newer save supersedes any older non-durable snapshot still in flight.
      pendingSaveDBAckTokens.forEach(token=>{token.joined=true;});
      const storage=g.ANASResilientStorage;
      const originalSetSync=storage&&storage.setSync;
      const token={writeSeq:appDataMutationSeq,joined:false,promise:null};
      let patchedSetSync=false,result;
      if(typeof originalSetSync==='function'){
        try{
          storage.setSync=function(){
            const writeResult=originalSetSync.apply(this,arguments);
            token.promise=Promise.resolve(writeResult);
            return writeResult;
          };
          patchedSetSync=true;
        }catch(_){}
      }
      try{
        normalizeCommittedInvoiceMetadata();
        normalizeCommittedCashMovementMetadata();
        result=original.apply(this,arguments);
      }catch(error){
        if(patchedSetSync)storage.setSync=originalSetSync;
        failDurableWrite();
        throw error;
      }finally{
        if(patchedSetSync)storage.setSync=originalSetSync;
      }
      if(result===false)failDurableWrite();
      if(token.promise){
        pendingSaveDBAckTokens.push(token);
        Promise.all([token.promise,Promise.resolve(result)]).then(([storageAck,saveResult])=>{
          Promise.resolve().then(()=>{
            if(!token.joined){
              beginDurableWrite();
              finishDurableWrite(storageAck!==false&&saveResult!==false,token.writeSeq);
            }
            const index=pendingSaveDBAckTokens.indexOf(token);
            if(index>=0)pendingSaveDBAckTokens.splice(index,1);
          });
        },error=>{
          if(!token.joined)failDurableWrite();
          const index=pendingSaveDBAckTokens.indexOf(token);
          if(index>=0)pendingSaveDBAckTokens.splice(index,1);
        });
      }else if(result===false){
        failDurableWrite();
      }
      if(result&&typeof result.then==='function'){
        return result.then(value=>{if(value===false&&!token.promise)failDurableWrite();return value;},error=>{if(!token.promise)failDurableWrite();throw error;});
      }
      return result;
    };
    wrapped.__anasInvoiceMetadataCompat=true;
    g.saveDB=wrapped;
    return true;
  }
  function watchV42RuntimeInstall(){
    let api=g.ANASMutationSync;
    const hook=()=>{if(api&&api.status==='installed')hookV42InvoiceMetadataSave();};
    try{Object.defineProperty(g,'ANASMutationSync',{configurable:true,enumerable:true,get(){return api;},set(value){api=value;hook();}});hook();}
    catch(_){hook();}
    return true;
  }
  g.anasInstallReportAndLedgerHooks=()=>{hookReportItemInRange();hookV42InvoiceMetadataSave();hookShowReportDetails();return true;};
  watchV42RuntimeInstall();
  if(typeof g.reportParseDate==='function'&&!g.reportParseDate.__anasR46){
    const parser=value=>{const d=normalizeReportDateValue(value);return d?new Date(d.getFullYear(),d.getMonth(),d.getDate()):null;};
    parser.__anasR46=true;g.reportParseDate=parser;
  }
  function renderStoreMovementReport(chartMode){
    if(typeof g.applyReportDateRange==='function'&&!g.applyReportDateRange())return false;
    const data=g.AppData||{},range=typeof g.getReportRange==='function'?g.getReportRange():{from:'',to:''};
    const summary=buildStoreMovementMetrics(data,range);
    const {sales,metrics,movements,amountCents,currency}=summary;
    const valueOf=(row,keys)=>{const cents=amountCents(row,keys);return cents===undefined||cents===null?null:currency(cents);};
    const fmt=n=>Number.isFinite(n)?n.toLocaleString('fr-DZ',{minimumFractionDigits:2,maximumFractionDigits:2})+' د.ج':'غير صالح';
    const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    const title=g.document.getElementById('customReportTitle'),content=g.document.getElementById('customReportContent'),modal=g.document.getElementById('customReportModal');
    if(!title||!content||!modal)return false;
    const max=Math.max(1,...metrics.filter(m=>Number.isFinite(m[1])).map(m=>Math.abs(m[1])));
    const chart=chartMode?'<svg viewBox="0 0 640 220" role="img" aria-label="مخطط حركة المتجر" style="width:100%;height:auto"><line x1="18" y1="178" x2="622" y2="178" stroke="#94a3b8"/>'+metrics.map((m,i)=>{const valid=Number.isFinite(m[1]),h=valid?Math.max(3,Math.abs(m[1])/max*132):3,x=32+i*99;return '<rect x="'+x+'" y="'+(176-h)+'" width="54" height="'+h+'" rx="5" fill="'+(valid?'#1d4ed8':'#dc2626')+'"/><text x="'+(x+27)+'" y="202" text-anchor="middle" font-size="10" fill="currentColor">'+esc(valid?m[0]:m[0]+' (غير صالح)')+'</text>';}).join('')+'</svg>':'';
    const invoiceHeaders=['رقم الفاتورة','التاريخ','الإجمالي','المدفوع عند البيع','المتبقي'];
    const invoices=sales.map(row=>[row.id||row.invoiceId||'',reportRecordDate(row),valueOf(row,['total','grandTotal','amount']),valueOf(row,['cashPaid','cash','paid','paidAmount']),valueOf(row,['debt','remaining','remainingAmount','due'])]);
    const invoiceTable='<h4>تفاصيل فواتير المبيعات</h4><div style="overflow:auto"><table style="width:100%;min-width:520px;border-collapse:collapse"><thead><tr>'+invoiceHeaders.map(x=>'<th style="padding:8px;background:#e2e8f0;color:#0f172a">'+x+'</th>').join('')+'</tr></thead><tbody>'+(invoices.length?invoices.map(row=>'<tr>'+row.map((value,index)=>'<td style="padding:7px;border-bottom:1px solid #cbd5e1">'+esc(index>1&&value!==null?fmt(value):value===null?'غير صالح':value)+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="5" style="padding:16px;text-align:center;color:#64748b">لا توجد فواتير مطابقة للفترة المحددة.</td></tr>')+'</tbody></table></div>';
    const movementHeaders=['التاريخ','نوع الحركة','المرجع','الطرف / البيان','اتجاه الحركة','المبلغ'];
    const movementExportRows=movements.map(row=>[row.date,row.type,row.reference,row.description,row.flow,row.amount===null?'غير صالح':row.amount]);
    const movementTable='<h4>سجل جميع الحركات</h4><div style="overflow:auto"><table style="width:100%;min-width:680px;border-collapse:collapse"><thead><tr>'+movementHeaders.map(x=>'<th style="padding:8px;background:#e2e8f0;color:#0f172a">'+x+'</th>').join('')+'</tr></thead><tbody>'+(movementExportRows.length?movementExportRows.map(row=>'<tr>'+row.map((value,index)=>'<td style="padding:7px;border-bottom:1px solid #cbd5e1;white-space:nowrap">'+esc(index===5&&value!=='غير صالح'?fmt(value):value)+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="6" style="padding:16px;text-align:center;color:#64748b">لا توجد حركات مطابقة للفترة المحددة.</td></tr>')+'</tbody></table></div>';
    const table=invoiceTable+movementTable;
    title.textContent=chartMode?'حركة المتجر - رسم بياني':'حركة المتجر';
    content.innerHTML='<div class="anas-store-movement-report"><div class="anas-store-movement-kpis">'+metrics.map(m=>'<div class="anas-store-kpi"><span>'+m[0]+'</span><strong>'+fmt(m[1])+'</strong></div>').join('')+'</div>'+chart+table+'<div class="anas-store-report-actions"><button type="button" data-store-print>طباعة التقرير</button><button type="button" data-store-csv>تصدير CSV</button></div></div>';
    modal.classList.add('active');
    content.querySelector('[data-store-print]').addEventListener('click',()=>{const w=g.open('','_blank');if(!w)return;w.document.write('<!doctype html><html dir="rtl"><meta charset="utf-8"><body>'+content.innerHTML+'</body></html>');w.document.close();w.print();});
    content.querySelector('[data-store-csv]').addEventListener('click',()=>{
      if(typeof g.Blob!=='function'||!g.URL||typeof g.URL.createObjectURL!=='function')return;
      const csv=buildReportExportCsv(movementHeaders,movementExportRows);
      const url=g.URL.createObjectURL(new g.Blob([csv],{type:'text/csv;charset=utf-8'}));
      const a=g.document.createElement('a');a.href=url;a.download='store-movement-report.csv';a.click();
      const revoke=()=>g.URL.revokeObjectURL(url);if(typeof g.setTimeout==='function')g.setTimeout(revoke,1000);else revoke();
    });
    return true;
  }

  function reportQuantityMicroUnits(row){
    if(!row||typeof row!=='object')return null;
    const key=row.quantityMicroUnits!==undefined&&row.quantityMicroUnits!==null&&row.quantityMicroUnits!==''?'quantityMicroUnits':
      (row.qty!==undefined&&row.qty!==null&&row.qty!==''?'qty':(row.quantity!==undefined&&row.quantity!==null&&row.quantity!==''?'quantity':null));
    if(!key)return null;
    const raw=String(row[key]).trim().replace(',','.');
    if(key==='quantityMicroUnits'){
      if(!/^[+-]?\d+$/.test(raw))return null;
      try{return BigInt(raw);}catch(_){return null;}
    }
    const match=/^([+-]?)(\d+)(?:\.(\d{1,6}))?$/.exec(raw);
    if(!match)return null;
    try{
      const units=BigInt(match[2])*1000000n+BigInt((match[3]||'').padEnd(6,'0'));
      return match[1]==='-'?-units:units;
    }catch(_){return null;}
  }
  function reportQuantityText(units){
    if(typeof units!=='bigint')return 'غير صالح';
    const negative=units<0n,absolute=negative?-units:units,whole=(absolute/1000000n).toLocaleString('fr-DZ');
    const fraction=(absolute%1000000n).toString().padStart(6,'0').replace(/0+$/,'');
    return(negative?'−':'')+whole+(fraction?','+fraction:'');
  }
  function reportMovementDirection(row,quantityUnits){
    const direction=String(row&&row.direction||'').trim().toLowerCase();
    if(['out','debit','subtract','decrease'].includes(direction))return -1;
    if(['in','credit','add','increase'].includes(direction))return 1;
    const type=String(row&&(row.type||row.movementType)||'').trim().toUpperCase();
    if(/SALE_OUT|PURCHASE_RETURN|TRANSFER_OUT|DAMAGE|SCRAP|WASTE|(^|_)OUT$/.test(type))return -1;
    if(/PURCHASE_IN|SALE_RETURN|TRANSFER_IN|RETURN_IN|(^|_)IN$/.test(type))return 1;
    return quantityUnits<0n?-1:1;
  }
  function buildProductKardexRows(data,range){
    const state=data&&typeof data==='object'?data:{},arr=key=>Array.isArray(state[key])?state[key]:[];
    const products=arr('products'),stockRows=arr('stockMovements'),inventoryRows=arr('inventoryMovements');
    const canonical=[...stockRows,...inventoryRows],movements=[],seenIds=new Set(),linkedProducts=new Set();
    const refKey=(type,id)=>String(type||'').trim().toLowerCase()+'|'+String(id??'');
    const productIdOf=row=>row&&(row.productId??row.product_id??row.itemId??row.idProduct??row.product?.id);
    const linkedKey=(type,id,pid)=>refKey(type,id)+'|'+String(pid??'');
    for(const row of canonical){
      const pid=productIdOf(row);
      if(row&&row.referenceType&&row.referenceId!=null&&pid!=null)linkedProducts.add(linkedKey(row.referenceType,row.referenceId,pid));
    }
    const hasCanonicalReference=(referenceId,pid)=>referenceId!=null&&pid!=null&&canonical.some(row=>
      String((row&&row.referenceId)??'')===String(referenceId)&&String(productIdOf(row)??'')===String(pid));
    let invalidRows=0;
    const addMove=(row,kind,explicitSign=null,fallbackDay=null,dedupeIdentity=null)=>{
      if(!row||typeof row!=='object'){invalidRows++;return;}
      const pid=productIdOf(row);
      const day=reportRecordDate(row)||fallbackDay;
      const quantity=reportQuantityMicroUnits(row);
      if(pid==null||!day||quantity===null){invalidRows++;return;}
      if(dedupeIdentity!=null){const key=String(dedupeIdentity);if(seenIds.has(key))return;seenIds.add(key);}
      const sign=explicitSign===null?reportMovementDirection(row,quantity):explicitSign;
      const absolute=quantity<0n?-quantity:quantity;
      movements.push({pid:String(pid),date:day,kind,delta:BigInt(sign)*absolute,ref:row.invoiceId||row.referenceId||row.id||row.movementId||'—'});
    };
    canonical.forEach(row=>{
      const kind=row&&(row.type||row.movementType)||'حركة مخزون';
      addMove(row,kind,null,null,row&&(row.movementId??row.id));
    });
    const approved=typeof g.anasIsApprovedReportInvoice==='function'?g.anasIsApprovedReportInvoice:row=>{
      if(!row||typeof row!=='object'||Array.isArray(row))return false;
      const status=String(row.status||'').trim().toUpperCase();
      return row.cancelled!==true&&row.isCancelled!==true&&row.reversed!==true&&row.approved!==false&&row.isApproved!==false&&row.posted!==false&&
        !['CANCELLED','CANCELED','VOID','VOIDED','DRAFT','PENDING','AWAITING_APPROVAL','UNCONFIRMED','REJECTED','REVERSED','DELETED','PENDING_APPROVAL','UNAPPROVED'].includes(status);
    };
    arr('purchases').filter(approved).forEach(p=>{
      const parentDay=reportRecordDate(p),items=Array.isArray(p.items)&&p.items.length?p.items:(Array.isArray(p.products)?p.products:[]);
      items.forEach(item=>{
        const pid=item.productId??item.product_id??item.id;
        if(p.id!=null&&pid!=null&&linkedProducts.has(linkedKey('purchase_invoice',p.id,pid)))return;
        addMove({...item,productId:pid,referenceId:item.referenceId??p.id},'فاتورة شراء',1,parentDay);
      });
    });
    arr('invoices').filter(approved).forEach(p=>{
      const parentDay=reportRecordDate(p),items=Array.isArray(p.items)?p.items:[];
      items.forEach(item=>{
        const pid=item.productId??item.product_id??item.id;
        if(p.id!=null&&pid!=null&&linkedProducts.has(linkedKey('sales_invoice',p.id,pid)))return;
        addMove({...item,productId:pid,referenceId:item.referenceId??p.id},'مبيعات POS',-1,parentDay);
      });
    });
    arr('returns').filter(row=>{
      if(!row||String(row.status||'').toUpperCase()!=='POSTED')return false;
      const type=String(row.returnType||'').toUpperCase();
      if(type==='SALE_RETURN')return !row.originalInvoiceType||row.originalInvoiceType==='sales_invoice';
      if(type==='PURCHASE_RETURN')return !row.originalInvoiceType||row.originalInvoiceType==='purchase_invoice';
      return false;
    }).forEach(row=>{
      const returnId=row.returnId??row.id,type=String(row.returnType).toUpperCase(),parentDay=reportRecordDate(row);
      (Array.isArray(row.items)?row.items:[]).forEach(item=>{
        const pid=item.productId??item.product_id??item.id;
        if(hasCanonicalReference(returnId,pid))return;
        addMove({...item,productId:pid,referenceId:item.referenceId??returnId},type==='SALE_RETURN'?'مرتجع مبيعات':'مرتجع مشتريات',type==='SALE_RETURN'?1:-1,parentDay);
      });
    });
    const transferRows=arr('warehouseTransfers').length?arr('warehouseTransfers'):arr('transfers');
    transferRows.forEach(row=>{
      const id=row&&row.id,parentDay=reportRecordDate(row),sign=String(row&&row.direction||'').toLowerCase()==='out'?-1:1;
      (Array.isArray(row&&row.items)?row.items:[]).forEach(item=>{
        const pid=item.productId??item.product_id??item.id;
        if(hasCanonicalReference(id,pid))return;
        addMove({...item,productId:pid,referenceId:item.referenceId??id},sign<0?'تحويل صادر':'تحويل وارد',sign,parentDay);
      });
    });
    const adjustmentRows=arr('stockAdjustments').length?arr('stockAdjustments'):arr('damagedStock');
    adjustmentRows.forEach(row=>{
      if(row&&row.id!=null&&canonical.some(m=>String((m&&m.id)??'')===String(row.id)))return;
      addMove(row,row.type||'تالف/تسوية',String(row.direction||'').toLowerCase()==='in'?1:-1);
    });
    const from=reportDayKey(range&&range.from),to=reportDayKey(range&&range.to),rows=[];
    for(const product of products){
      const all=movements.filter(m=>m.pid===String(product.id)).sort((a,b)=>a.date.localeCompare(b.date)||String(a.ref).localeCompare(String(b.ref)));
      const before=all.filter(m=>from&&m.date<from),current=all.filter(m=>(!from||m.date>=from)&&(!to||m.date<=to));
      let balance=before.reduce((sum,m)=>sum+m.delta,0n);
      if(from&&before.length)rows.push([product.name||product.id,from,'رصيد افتتاحي قبل الفترة','—','—',reportQuantityText(balance)]);
      current.forEach(m=>{balance+=m.delta;rows.push([product.name||product.id,m.date,m.kind,m.ref,reportQuantityText(m.delta),reportQuantityText(balance)]);});
    }
    return{rows,movements,invalidRows};
  }
  g.anasBuildProductKardexRows=buildProductKardexRows;
  function renderProductKardexReport(title){
    if(typeof g.applyReportDateRange==='function'&&!g.applyReportDateRange())return false;
    const data=g.AppData||{},range=typeof g.getReportRange==='function'?g.getReportRange():{from:'',to:''};
    const result=buildProductKardexRows(data,range),escape=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const titleNode=g.document&&g.document.getElementById('customReportTitle'),content=g.document&&g.document.getElementById('customReportContent'),modal=g.document&&g.document.getElementById('customReportModal');
    if(!titleNode||!content||!modal)return false;
    titleNode.textContent=title;
    const headers=['المنتج','التاريخ','نوع الحركة','المرجع','داخل/خارج','الرصيد التراكمي'];
    const from=reportDayKey(range&&range.from),to=reportDayKey(range&&range.to);
    const inPeriod=result.movements.filter(m=>(!from||m.date>=from)&&(!to||m.date<=to));
    const productCount=new Set(inPeriod.map(m=>m.pid)).size;
    content.innerHTML='<div class="anas-product-kardex-report"><p class="anas-report-period" role="note">'+escape(reportPeriodCaption(range))+'</p><div class="anas-report-summary" aria-label="ملخص حركة المخزون"><span>الأصناف المتحركة: <strong>'+productCount+'</strong></span><span>عدد الحركات: <strong>'+inPeriod.length+'</strong></span><span>سجلات مستبعدة: <strong>'+result.invalidRows+'</strong></span></div><p class="anas-report-source-note">مصدر البيانات: دفاتر حركات المخزون، مع استكمال الفواتير القديمة غير المرتبطة بحركة مخزون موثقة. تُمنع مضاعفة الفاتورة إذا وُجد قيد مخزني مرتبط بها.</p>'+
      (result.rows.length?'<div style="overflow:auto;max-width:100%"><table><thead><tr>'+headers.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+result.rows.map(row=>'<tr>'+row.map(cell=>'<td>'+escape(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p>لا توجد حركات مخزنية موثقة مطابقة للفترة.</p>')+
      (result.invalidRows?'<p class="anas-report-integrity-warning">سجلات مخزون مستبعدة بسبب نقص الصنف أو التاريخ أو الكمية: '+result.invalidRows+'</p>':'')+'</div>';
    installReportExportActions(content,title,headers,result.rows,'product-kardex-report.csv');
    modal.classList.add('active');
    const search=g.document.getElementById('anasReportSearch');if(search)search.value='';
    if(typeof g.anasFilterCurrentReport==='function')g.anasFilterCurrentReport('');
    return result;
  }
  function buildSupplierStatementReportRows(data,range){
    const state=data&&typeof data==='object'?data:{},suppliers=Array.isArray(state.suppliers)?state.suppliers:[],movements=Array.isArray(state.supplierMovements)?state.supplierMovements:[];
    const from=reportDayKey(range&&range.from),to=reportDayKey(range&&range.to),ids=new Set([...suppliers.map(s=>String((s&&s.id)??'')),...movements.map(m=>String((m&&m.supplierId)??''))].filter(Boolean));
    const rows=[];let invalidRows=0;
    const amountOf=row=>{
      if(Number.isSafeInteger(row.amountCentimes))return row.amountCentimes>=0?BigInt(row.amountCentimes):null;
      if(typeof row.amountCentimes==='string'&&/^[0-9]+$/.test(row.amountCentimes.trim())){try{return BigInt(row.amountCentimes.trim());}catch(_){return null;}}
      if(typeof g.anasProfitMoneyToCents==='function'){const cents=g.anasProfitMoneyToCents(row.amount);return typeof cents==='bigint'&&cents>=0n?cents:null;}
      const raw=String(row.amount??'').trim().replace(',','.'),match=/^([0-9]+)(?:[.]([0-9]{1,2}))?$/.exec(raw);
      if(!match)return null;try{const cents=BigInt(match[1])*100n+BigInt((match[2]||'').padEnd(2,'0'));return cents;}catch(_){return null;}
    };
    const deltaOf=(row,amount)=>{
      const type=String(row.type||'');
      if(type==='payment'||type==='return_credit')return -amount;
      if(type==='purchase'||type==='opening_balance')return amount;
      if(type==='adjustment'&&String(row.direction||'').toLowerCase()==='credit')return -amount;
      if(type==='adjustment'&&String(row.direction||'').toLowerCase()==='debit')return amount;
      return null;
    };
    const fmt=value=>{const n=value<0n?-value:value;return(value<0n?'−':'')+(n/100n).toLocaleString('fr-DZ')+','+(n%100n).toString().padStart(2,'0')+' د.ج';};
    for(const id of ids){
      const supplier=suppliers.find(s=>String((s&&s.id)??'')===id),all=movements.filter(m=>String((m&&m.supplierId)??'')===id);
      const seen=new Set(),dated=[];
      for(const row of all){
        const identity=row.id??row.movementId;
        if(identity!=null){const key=String(identity);if(seen.has(key)){invalidRows++;continue;}seen.add(key);}
        const day=reportRecordDate(row);if(!day){invalidRows++;continue;}
        const amount=amountOf(row),delta=amount===null?null:deltaOf(row,amount);
        if(delta===null){invalidRows++;dated.push({row,day,amount:null,delta:null});}
        else dated.push({row,day,amount,delta});
      }
      const before=dated.filter(x=>from&&x.day<from),current=dated.filter(x=>(!from||x.day>=from)&&(!to||x.day<=to)).sort((a,b)=>a.day.localeCompare(b.day)||String(a.row.id||a.row.movementId||'').localeCompare(String(b.row.id||b.row.movementId||'')));
      let balance=before.reduce((sum,x)=>sum+(x.delta??0n),0n);
      if(from&&before.length)rows.push([supplier?.name||all[0]?.supplierName||'—','رصيد افتتاحي','—',from,fmt(balance),fmt(balance)]);
      current.forEach(x=>{
        const row=x.row,label=row.type==='purchase'?'فاتورة شراء':row.type==='payment'?'تسديد':row.type==='return_credit'?'مرتجع شراء / إشعار دائن':row.type==='opening_balance'?'رصيد افتتاحي':'تسوية';
        if(x.delta===null){rows.push([supplier?.name||row.supplierName||'—',label,row.referenceId||row.id||'—',x.day,'قيمة غير صالحة',fmt(balance)]);return;}
        balance+=x.delta;rows.push([supplier?.name||row.supplierName||'—',label,row.referenceId||row.id||'—',x.day,fmt(x.amount),fmt(balance)]);
      });
    }
    return{rows,invalidRows};
  }
  g.anasBuildSupplierStatementReportRows=buildSupplierStatementReportRows;
  function renderSupplierStatementReport(title){
    if(typeof g.applyReportDateRange==='function'&&!g.applyReportDateRange())return false;
    const data=g.AppData||{},range=typeof g.getReportRange==='function'?g.getReportRange():{from:'',to:''},result=buildSupplierStatementReportRows(data,range);
    const escape=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const titleNode=g.document&&g.document.getElementById('customReportTitle'),content=g.document&&g.document.getElementById('customReportContent'),modal=g.document&&g.document.getElementById('customReportModal');
    if(!titleNode||!content||!modal)return false;
    titleNode.textContent=title;
    const headers=['المورد','نوع الحركة','المرجع','التاريخ','المبلغ','الرصيد التراكمي'];
    content.innerHTML='<div class="anas-supplier-statement-report"><p class="anas-report-period" role="note">'+escape(reportPeriodCaption(range))+'</p><div class="anas-report-summary" aria-label="ملخص كشف الموردين"><span>عدد السجلات المعروضة: <strong>'+result.rows.length+'</strong></span><span>سجلات غير صالحة: <strong>'+result.invalidRows+'</strong></span></div><p class="anas-report-source-note">مصدر البيانات: AppData.supplierMovements. مرتجعات الشراء والإشعارات الدائنة تُخصم من رصيد المورد.</p>'+
      (result.rows.length?'<div style="overflow:auto;max-width:100%"><table><thead><tr>'+headers.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+result.rows.map(row=>'<tr>'+row.map(cell=>'<td>'+escape(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p>لا توجد حركات موردين موثقة مطابقة للفترة.</p>')+
      (result.invalidRows?'<p class="anas-report-integrity-warning">سجلات موردين مستبعدة أو غير صالحة للمراجعة: '+result.invalidRows+'</p>':'')+'</div>';
    installReportExportActions(content,title,headers,result.rows,'supplier-statement-report.csv');
    modal.classList.add('active');
    const search=g.document.getElementById('anasReportSearch');if(search)search.value='';
    if(typeof g.anasFilterCurrentReport==='function')g.anasFilterCurrentReport('');
    return result;
  }
  function microPosReportPeriodBounds(period, now = new Date()) {
    const valid = new Set(['today','7days','30days','all']);
    const selected = valid.has(period) ? period : 'all';
    const dayKey = date => date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
    const today = dayKey(now);
    if (selected === 'all') return { period:selected, from:'', to:'' };
    const start = new Date(now.getFullYear(),now.getMonth(),now.getDate());
    if (selected === '7days') start.setDate(start.getDate()-6);
    if (selected === '30days') start.setDate(start.getDate()-29);
    return { period:selected, from:dayKey(start), to:today };
  }
  function filterMicroPosReportRows(rows, options = {}) {
    const source = Array.isArray(rows) ? rows : [];
    const period = ['today','7days','30days','all'].includes(options.period) ? options.period : 'all';
    const suppliedNow = options.now && typeof options.now.getFullYear === 'function' && typeof options.now.getMonth === 'function' && typeof options.now.getDate === 'function' ? options.now : new Date();
    const bounds = microPosReportPeriodBounds(period, suppliedNow);
    const approvedOnly = options.approvedOnly === true;
    const isApproved = typeof options.isApproved === 'function' ? options.isApproved : (()=>false);
    const getDate = typeof options.getDate === 'function' ? options.getDate : (()=>null);
    const approved = approvedOnly ? source.filter(row=>isApproved(row)===true) : source.slice();
    let missingDate = 0, outsideRange = 0;
    const filtered = approved.filter(row=>{
      const raw = getDate(row);
      const day = typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '';
      if (!day) {
        missingDate++;
        return period === 'all';
      }
      if (period !== 'all' && (day < bounds.from || day > bounds.to)) {
        outsideRange++;
        return false;
      }
      return true;
    });
    return {
      rows:filtered,
      period,
      from:bounds.from,
      to:bounds.to,
      excludedUnapproved:source.length-approved.length,
      missingDate,
      outsideRange
    };
  }
  g.anasGetMicroPosReportPeriodBounds = microPosReportPeriodBounds;
  g.anasFilterMicroPosReportRows = filterMicroPosReportRows;

  function installMicroPosAnalyticsPeriodAdapter() {
    if (g.__ANAS_MICRO_POS_ANALYTICS_PERIOD_R1__) return true;
    const core = g.ANASMicroPOSCore;
    const originalMetrics = g.anasCalculateExecutiveAnalytics;
    if (!core || typeof core.invoiceStatus !== 'function' ||
        typeof core.invoiceAmounts !== 'function' ||
        typeof originalMetrics !== 'function') return false;
    let selectedPeriod = 'today';
    const validPeriods = new Set(['today','7days','30days','all']);
    const modal = g.document && g.document.getElementById('luminaAnalyticsModal');
    const activeButton = modal && modal.querySelector && modal.querySelector('.pills-group-row .pill-select-btn.active');
    const activeHandler = activeButton && activeButton.getAttribute && activeButton.getAttribute('onclick') || '';
    const initialMatch = /switchAnalyticsPeriod\(['"]([^'"]+)['"]/.exec(activeHandler);
    if (initialMatch && validPeriods.has(initialMatch[1])) selectedPeriod = initialMatch[1];

    const periodLabel = period => ({
      today:'اليوم',
      '7days':'آخر 7 أيام',
      '30days':'آخر 30 يوماً',
      all:'كل الفترات'
    })[period] || 'كل الفترات';

    function updatePeriodNote(details, statuses) {
      if (!modal || !g.document || typeof g.document.createElement !== 'function') return;
      const periodBar = modal.querySelector && modal.querySelector('.pills-group-row');
      if (!periodBar) return;
      let note = modal.querySelector('.anas-micro-pos-analytics-note');
      if (!note) {
        note = g.document.createElement('div');
        note.className = 'anas-micro-pos-analytics-note';
        note.setAttribute('role','status');
        note.setAttribute('aria-live','polite');
        note.style.cssText = 'margin:0 0 10px;padding:9px 11px;border:1px solid var(--mp-border,#cbd5e1);border-radius:10px;background:var(--mp-card-bg,#f8fafc);color:var(--mp-text-dark,#172033);font-size:12px;line-height:1.8;';
        periodBar.insertAdjacentElement('afterend',note);
      }
      note.textContent = 'الفترة: '+periodLabel(selectedPeriod)+
        ' · فواتير معتمدة: '+details.invoiceCount+
        ' · مسددة: '+statuses.paid+
        ' · جزئية: '+statuses.partial+
        ' · غير مسددة: '+statuses.unpaid+
        ' · بيانات مالية غير صالحة: '+statuses.invalid+
        ' · فواتير غير معتمدة مستبعدة: '+details.excludedUnapproved+
        ' · فواتير بلا تاريخ صالح: '+details.invoiceMissingDate+
        ' · مصروفات بلا تاريخ صالح: '+details.expenseMissingDate+
        (selectedPeriod==='all'?' (السجلات بلا تاريخ تبقى ضمن إجمالي كل الفترات)':'');
    }

    const wrappedMetrics = function(invoices, expenses, customers) {
      const data = g.AppData;
      const canonicalInvoices = data && Array.isArray(data.invoices) ? data.invoices : null;
      if (!canonicalInvoices || invoices !== canonicalInvoices) {
        return originalMetrics.apply(this,arguments);
      }
      const now = new Date();
      const getDate = row => typeof g.anasGetReportRecordDate === 'function' ? g.anasGetReportRecordDate(row) : null;
      const approved = typeof g.anasProfitInvoiceIsApproved === 'function'
        ? g.anasProfitInvoiceIsApproved
        : (typeof g.anasIsApprovedReportInvoice === 'function' ? g.anasIsApprovedReportInvoice : (()=>false));
      const invoiceScope = filterMicroPosReportRows(invoices,{
        period:selectedPeriod,now,getDate,approvedOnly:true,isApproved:approved
      });
      const expenseSource = Array.isArray(expenses) ? expenses : [];
      const expenseScope = filterMicroPosReportRows(expenseSource,{
        period:selectedPeriod,now,getDate,approvedOnly:false
      });
      const statuses = {paid:0,partial:0,unpaid:0,invalid:0};
      invoiceScope.rows.forEach(row=>{
        const status = core.invoiceStatus(row);
        if (Object.prototype.hasOwnProperty.call(statuses,status)) statuses[status]++;
        else statuses.invalid++;
      });
      updatePeriodNote({
        invoiceCount:invoiceScope.rows.length,
        excludedUnapproved:invoiceScope.excludedUnapproved,
        invoiceMissingDate:invoiceScope.missingDate,
        expenseMissingDate:expenseScope.missingDate
      },statuses);
      return originalMetrics.call(this,invoiceScope.rows,expenseScope.rows,customers);
    };
    wrappedMetrics.__anasMicroPosPeriodAware = true;
    g.anasCalculateExecutiveAnalytics = wrappedMetrics;

    const originalSwitch = g.switchAnalyticsPeriod;
    if (typeof originalSwitch === 'function' && !originalSwitch.__anasMicroPosPeriodAware) {
      const wrappedSwitch = function(period,btn) {
        if (validPeriods.has(period)) selectedPeriod = period;
        return originalSwitch.apply(this,arguments);
      };
      wrappedSwitch.__anasMicroPosPeriodAware = true;
      g.switchAnalyticsPeriod = wrappedSwitch;
    }
    g.__ANAS_MICRO_POS_ANALYTICS_PERIOD_R1__ = true;
    return true;
  }

  function renderCapitalReport(title){
    if(typeof g.applyReportDateRange==='function'&&!g.applyReportDateRange())return false;
    const data=g.AppData&&typeof g.AppData==='object'?g.AppData:{};
    const range=typeof g.getReportRange==='function'?g.getReportRange():{from:'',to:''};
    const escape=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const moneyCents=value=>{
      if(typeof value==='bigint')return value;
      const raw=String(value??'').trim().replace(',','.');
      const m=/^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);if(!m)return null;
      const n=BigInt(m[2])*100n+BigInt((m[3]||'').padEnd(2,'0'));
      return m[1]==='-'?-n:n;
    };
    const quantityMicro=value=>{
      const raw=String(value??'').trim().replace(',','.');
      const m=/^([+-]?)(\d+)(?:\.(\d{1,6}))?$/.exec(raw);if(!m)return null;
      const n=BigInt(m[2])*1000000n+BigInt((m[3]||'').padEnd(6,'0'));
      return m[1]==='-'?-n:n;
    };
    const fmt=n=>{if(n===null||n===undefined)return'غير متاح';const a=n<0n?-n:n;return(n<0n?'−':'')+(a/100n).toLocaleString('fr-DZ')+','+(a%100n).toString().padStart(2,'0')+' د.ج';};
    const products=Array.isArray(data.products)?data.products:[];
    let stockCents=0n,invalidStock=0;
    for(const p of products){
      const qty=quantityMicro(p&&p.stock),cost=moneyCents(p&&(p.buyPrice??p.purchasePrice??p.costPrice));
      if(qty===null||qty<0n){invalidStock++;continue;}
      if(qty===0n)continue;
      if(cost===null||cost<0n){invalidStock++;continue;}
      const value=qty*cost;
      stockCents+=(value+500000n)/1000000n;
    }
    const cash=moneyCents(data.caisseBalance);
    const customerRows=typeof g.anasBuildCustomerReconciliationRows==='function'
      ?g.anasBuildCustomerReconciliationRows(data,{from:'',to:''},g.reportParseDate):null;
    const customers=Array.isArray(data.customers)?data.customers:[];
    const customerById=new Map(customers.map(c=>[String((c&&c.id)??''),c]));
    let receivables=0n,customerAdvances=0n,invalidCustomers=0;
    let unverifiedLegacyReceivables=0n,unverifiedLegacyCredits=0n,unverifiedLegacyCustomers=0;
    for(const customer of customers){
      if(customer&&customer.ledgerVersion===2)continue;
      const debt=moneyCents(customer&&customer.debt);
      unverifiedLegacyCustomers++;
      if(debt===null){invalidCustomers++;continue;}
      if(debt>0n)unverifiedLegacyReceivables+=debt;
      else if(debt<0n)unverifiedLegacyCredits+=-debt;
    }
    if(Array.isArray(customerRows)){
      for(const row of customerRows){
        const customer=customerById.get(String(row.customerId??''));
        if(!customer||customer.ledgerVersion!==2)continue;
        if(row.invalidRows||row.missingDateRows)invalidCustomers+=(row.invalidRows||0)+(row.missingDateRows||0);
        const balance=row.closingBalanceCents;
        if(typeof balance!=='bigint'){invalidCustomers++;continue;}
        if(balance>0n)receivables+=balance;else if(balance<0n)customerAdvances+=-balance;
      }
    }else invalidCustomers++;
    const suppliers=Array.isArray(data.suppliers)?data.suppliers:[];
    let payables=0n,verifiedSuppliers=0,unverifiedSuppliers=0;
    let unverifiedSupplierPayables=0n,unverifiedSupplierAdvances=0n;
    if(typeof g.anasBuildSupplierStatement==='function'){
      for(const supplier of suppliers){
        try{
          const result=g.anasBuildSupplierStatement(supplier.id,suppliers,Array.isArray(data.supplierMovements)?data.supplierMovements:[]);
          if(result&&result.valid&&result.valid.reconciliation===true&&typeof result.balanceCentimes==='number'&&Number.isSafeInteger(result.balanceCentimes)){
            payables+=BigInt(result.balanceCentimes);verifiedSuppliers++;
          }else{
            unverifiedSuppliers++;
            if(result&&result.valid&&result.valid.balance===true&&Number.isSafeInteger(result.balanceCentimes)){
              const balance=BigInt(result.balanceCentimes);
              if(balance>0n)unverifiedSupplierPayables+=balance;
              else if(balance<0n)unverifiedSupplierAdvances+=-balance;
            }else if(result&&result.valid&&result.valid.ledger===true&&Number.isSafeInteger(result.expectedBalanceCentimes)&&result.expectedBalanceCentimes<0){
              unverifiedSupplierAdvances+=-BigInt(result.expectedBalanceCentimes);
            }
          }
        }catch(_){unverifiedSuppliers++;}
      }
    }else unverifiedSuppliers=suppliers.length||1;
    const capitalPattern=/capital|owner_contribution|owner_withdrawal|رأس المال|رأس مال|مساهمة المالك|مسحوبات المالك/i;
    const capitalMoves=[
      ...(Array.isArray(data.cashMovements)?data.cashMovements:[]).map(m=>({...m,__source:'الصندوق'})),
      ...(Array.isArray(data.bankMovements)?data.bankMovements:[]).map(m=>({...m,__source:'البنك'}))
    ].filter(m=>capitalPattern.test([m.referenceType,m.type,m.direction,m.description,m.note,m.category].filter(Boolean).join(' ')));
    const from=reportDayKey(range&&range.from),to=reportDayKey(range&&range.to);
    const undatedCapitalMoves=capitalMoves.filter(m=>!reportRecordDate(m));
    // All-time reports retain undated movements; bounded periods cannot safely assign them to a date.
    const inPeriod=capitalMoves.filter(m=>{
      const day=reportRecordDate(m);
      if(!day)return !from&&!to;
      return(!from||day>=from)&&(!to||day<=to);
    });
    const centsField=value=>{
      if(typeof value==='bigint')return value;
      const raw=String(value??'').trim();
      if(!/^[+-]?\d+$/.test(raw))return null;
      try{return BigInt(raw);}catch(_){return null;}
    };
    let contributions=0n,withdrawals=0n,invalidCapital=0;
    const movementRows=inPeriod.map(m=>{
      const amount=m.amountCentimes!==undefined&&m.amountCentimes!==null?centsField(m.amountCentimes):
        m.amount_cents!==undefined&&m.amount_cents!==null?centsField(m.amount_cents):moneyCents(m.amount);
      if(amount===null||amount<0n){invalidCapital++;return[reportRecordDate(m),m.__source,m.type||m.referenceType||'—',m.referenceId||m.id||'—','مبلغ غير صالح'];}
      const kind=[m.direction,m.type,m.referenceType,m.description,m.note].filter(Boolean).join(' ').toLowerCase();
      if(/withdraw|سحب|مسحوب|debit|subtract|expense/.test(kind))withdrawals+=amount;else contributions+=amount;
      return[reportRecordDate(m)||'تاريخ غير متاح',m.__source,m.type||m.referenceType||'—',m.referenceId||m.id||'—',fmt(amount)];
    });
    const undatedMovementRows=(from||to)?undatedCapitalMoves.map(m=>{
      const amount=m.amountCentimes!==undefined&&m.amountCentimes!==null?centsField(m.amountCentimes):
        m.amount_cents!==undefined&&m.amount_cents!==null?centsField(m.amount_cents):moneyCents(m.amount);
      if(amount===null||amount<0n)invalidCapital++;
      return['تاريخ مفقود/غير صالح',m.__source,m.type||m.referenceType||'—',m.referenceId||m.id||'—',
        amount===null||amount<0n?'مبلغ غير صالح':fmt(amount),'مستبعد من إجمالي الفترة لعدم توفر تاريخ موثوق'];
    }):[];
    const validCash=cash!==null&&cash>=0n;
    const knownAssets=(validCash?cash:0n)+stockCents+receivables;
    const knownLiabilities=payables+customerAdvances;
    const knownNet=knownAssets-knownLiabilities;
    const issues=[];
    if(!validCash)issues.push('رصيد الصندوق غير صالح أو غير مسجل');
    if(invalidStock)issues.push('تكلفة/كمية '+invalidStock+' صنف غير صالحة');
    if(invalidCustomers)issues.push('توجد '+invalidCustomers+' سجلات أو حركات عملاء تحتاج مراجعة');
    if(unverifiedLegacyCustomers)issues.push('أرصدة '+unverifiedLegacyCustomers+' عميل قديم مأخوذة من الملخص فقط وغير مدققة دفترّياً');
    if(unverifiedSupplierPayables||unverifiedSupplierAdvances)issues.push('توجد أرصدة موردين غير مطابقة مستبعدة من الإجمالي المعتمد');
    if(unverifiedSuppliers)issues.push('أرصدة '+unverifiedSuppliers+' مورد غير مطابقة لدفتر المورد');
    if(!Array.isArray(data.bankMovements))issues.push('دفتر حركات البنك غير متاح');
    if(!Array.isArray(data.bankAccounts))issues.push('أرصدة الحسابات البنكية الافتتاحية غير مثبتة');
    if(!Array.isArray(data.fixedAssets))issues.push('سجل الأصول الثابتة غير متاح');
    issues.push('قيمة الشاحنات والعهد غير مثبتة محاسبياً؛ سجل الرحلات لا يعادل سجل أصول وتقييم مستقل');
    if(undatedCapitalMoves.length)issues.push((from||to)
      ?undatedCapitalMoves.length+' حركة رأس مال بلا تاريخ موثوق؛ عُرضت منفصلة واستُبعدت من إجمالي الفترة'
      :undatedCapitalMoves.length+' حركة رأس مال بلا تاريخ موثوق؛ أُدرجت في الإجمالي التراكمي دون ترتيب زمني');
    if(invalidCapital)issues.push(invalidCapital+' حركة رأس مال ذات مبلغ غير صالح');
    const rows=[
      ['النقدية بالصندوق',validCash?fmt(cash):'غير متاح','AppData.caisseBalance'],
      ['المخزون بسعر الشراء',fmt(stockCents),invalidStock?'قيمة جزئية؛ توجد أصناف مستبعدة':'كمية المخزون × تكلفة الشراء'],
      ['ذمم العملاء المدينة المطابقة',fmt(receivables),'دفتر العملاء: الأرصدة الختامية بعد الفواتير والقبوض والمرتجعات'],
      ['سلف/أرصدة دائنة للعملاء المطابقة',fmt(customerAdvances),'من دفتر العملاء V2 فقط؛ التزام تشغيلي'],
      ['ديون العملاء القديمة غير المدققة',fmt(unverifiedLegacyReceivables),'من customers.debt فقط؛ لا تدخل في إجمالي الأصول المطابقة'],
      ['أرصدة العملاء الدائنة القديمة غير المدققة',fmt(unverifiedLegacyCredits),'من customers.debt فقط؛ لا تدخل في إجمالي الالتزامات المطابقة'],
      ['إجمالي الأصول التشغيلية المعروفة',fmt(knownAssets),'الصندوق + المخزون + الذمم المدينة المطابقة فقط'],
      ['مستحقات الموردين المطابقة',fmt(payables),'فقط الموردون الذين اجتازوا مطابقة دفتر المورد'],
      ['مستحقات موردين غير مطابقة',fmt(unverifiedSupplierPayables),'قيمة الملخص غير المطابق؛ مستبعدة من الإجمالي'],
      ['سلف موردين غير مطابقة',fmt(unverifiedSupplierAdvances),'قيمة غير مطابقة/متوقعة؛ مستبعدة من إجمالي الأصول'],
      ['صافي الالتزامات المعروفة',fmt(knownLiabilities),'مستحقات الموردين المطابقة + أرصدة العملاء الدائنة'],
      ['صافي الأصول التشغيلية المعروفة',fmt(knownNet),'الأصول التشغيلية المعروفة − الالتزامات المعروفة؛ ليس حقوق الملكية النهائية'],
      ['إضافات رأس المال الصريحة ضمن الفترة',fmt(contributions),'حركات موسومة صراحة كرأس مال/مساهمة مالك فقط'],
      ['مسحوبات رأس المال الصريحة ضمن الفترة',fmt(withdrawals),'حركات موسومة صراحة كسحب مالك فقط']
    ];
    const titleNode=g.document&&g.document.getElementById('customReportTitle'),content=g.document&&g.document.getElementById('customReportContent'),modal=g.document&&g.document.getElementById('customReportModal');
    if(!titleNode||!content||!modal)return false;
    titleNode.textContent=title;
    const headers=['المؤشر المالي','القيمة','مصدر الاحتساب / حدود البيانات'];
    const detailHeaders=['التاريخ','المصدر','نوع الحركة','المرجع','المبلغ'];
    const scopeNote='نطاق الأرقام: أرصدة الصندوق والمخزون والعملاء والموردين أرصدة حالية/ختامية تراكمية، وليست حركات الفترة المحددة؛ حركات رأس المال وحدها تُصفّى حسب الفترة المختارة.';
    content.innerHTML='<div class="anas-capital-report"><p class="anas-report-period" role="note">'+escape(reportPeriodCaption(range))+'</p>'+
      '<p class="anas-report-scope-note" role="note">'+escape(scopeNote)+'</p>'+
      '<p role="status" style="padding:10px;border:1px solid var(--mp-border,#cbd5e1);border-radius:9px;color:var(--mp-text,#172033)"><strong>تنبيه محاسبي:</strong> هذا ملخص للأصول والالتزامات التشغيلية المثبتة، وليس ميزانية عمومية مكتملة ولا رأس المال القانوني ولا حقوق الملكية النهائية. لا تُحتسب الأرصدة غير المطابقة ضمن المجاميع.</p>'+
      '<p style="padding:9px;border:1px solid var(--mp-border,#cbd5e1);border-radius:8px;color:var(--mp-text,#172033)"><strong>حالة اكتمال البيانات:</strong> '+(issues.length?'<span style="color:#b45309">غير مكتمل — '+escape(issues.join('؛ '))+'</span>':'المصادر المتاحة اجتازت الفحوص الأساسية؛ ما زالت حدود الأصول والبنوك موضحة أعلاه.')+'</p>'+
      '<div class="anas-report-summary" aria-label="ملخص رأس المال"><span>الموردون المطابقون: <strong>'+verifiedSuppliers+'</strong></span><span>الموردون غير المطابقين: <strong>'+unverifiedSuppliers+'</strong></span><span>العملاء غير المطابقين/غير المكتملين: <strong>'+invalidCustomers+'</strong></span></div>'+
      '<div style="overflow:auto"><table><thead><tr>'+headers.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+
      '<h4>حركات رأس المال الصريحة ضمن الفترة</h4><div style="overflow:auto"><table><thead><tr>'+detailHeaders.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+(movementRows.length?movementRows.map(row=>'<tr>'+row.map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="5">لا توجد حركات رأس مال موثقة صراحة ضمن الفترة.</td></tr>')+'</tbody></table></div>'+
      (undatedMovementRows.length?'<h4>حركات مستبعدة من الفترة لعدم توفر تاريخ موثوق</h4><div style="overflow:auto"><table><thead><tr>'+['التاريخ','المصدر','نوع الحركة','المرجع','المبلغ','حالة الاحتساب'].map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+undatedMovementRows.map(row=>'<tr>'+row.map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'')+'</div>';
    const exportRows=[['نطاق الأرقام',scopeNote,''],...rows,...movementRows.map(row=>['حركة رأس مال',row[4],row.slice(0,4).join(' | ')]),...undatedMovementRows.map(row=>['حركة رأس مال غير مؤرخة',row[4],row.slice(0,4).join(' | ')+' | '+row[5]])];
    installReportExportActions(content,title,headers,exportRows,'capital-report.csv');
    modal.classList.add('active');
    const search=g.document.getElementById('anasReportSearch');if(search)search.value='';
    if(typeof g.anasFilterCurrentReport==='function')g.anasFilterCurrentReport('');
    return {rows,movementRows,undatedMovementRows,undatedCapitalCount:undatedCapitalMoves.length,issues,knownAssets,knownLiabilities,knownNet,receivables,customerAdvances,unverifiedLegacyReceivables,unverifiedLegacyCredits,payables,unverifiedSupplierPayables,unverifiedSupplierAdvances,contributions,withdrawals,invalidStock,invalidCustomers,unverifiedLegacyCustomers,verifiedSuppliers,unverifiedSuppliers};
  }

  function hookShowReportDetails(){
    const current=g.showReportDetails;
    if(typeof current!=='function'||current.__anasHooked)return false;
    const original=current;
    const wrapped=function(title){
      scheduleDomRepairs();
      if(title==='تقرير رأس المال')return renderCapitalReport(title);
      if(title==='تقرير مصادقة حساب العميل'||title==='مصادقة حساب العميل')return renderCustomerReconciliationReport(title);
      if(title==='تقرير بحركة منتج'||title==='حركة منتج')return renderProductKardexReport(title);
      if(title==='كشف حساب المورد'||title==='كشف حساب مورد')return renderSupplierStatementReport(title);
      if(title==='حركة المتجر'||title==='حركة المتجر - رسم بياني')return renderStoreMovementReport(title.includes('رسم بياني'));
      const result=withNormalizedReportInvoices(()=>original.apply(this,arguments),this,arguments);
      scheduleDomRepairs();
      return result;
    };
    wrapped.__anasHooked=true;
    g.showReportDetails=wrapped;
    return true;
  }

  function installInquiryTabs(){
    const list=g.document.getElementById('anasQueriesList');if(!list||list.dataset.anasTabsReady)return;
    const groups=Array.from(list.querySelectorAll(':scope > .anas-query-group'));if(!groups.length)return;
    const tabs=[['all','الكل'],['store','المتجر'],['sales','المبيعات'],['customers','العملاء'],['purchases','المشتريات'],['suppliers','الموردون'],['cash','الصندوق'],['expenses','المصروفات'],['warehouse','المخازن']];
    const bar=g.document.createElement('div');bar.className='anas-inquiry-filter-tabs';bar.setAttribute('role','tablist');bar.setAttribute('aria-label','تصفية أقسام الاستعلامات');
    tabs.forEach(([key,label],i)=>{const b=g.document.createElement('button');b.type='button';b.textContent=label;b.dataset.filter=key;b.setAttribute('role','tab');b.setAttribute('aria-selected',i===0?'true':'false');if(i===0)b.classList.add('active');b.addEventListener('click',()=>{bar.querySelectorAll('button').forEach(x=>{const active=x===b;x.classList.toggle('active',active);x.setAttribute('aria-selected',active?'true':'false');});groups.forEach(group=>{const h=group.querySelector('.anas-query-group-heading')?.textContent.trim()||'';const wanted={store:'المتجر',sales:'المبيعات',customers:'العملاء',purchases:'المشتريات',suppliers:'الموردون',cash:'الصندوق',expenses:'المصروفات',warehouse:'المخازن'}[key];group.hidden=key!=='all'&&h!==wanted;});});bar.appendChild(b);});
    list.parentNode.insertBefore(bar,list);list.dataset.anasTabsReady='1';
  }
  function compactCustomerActions(){
    const view=g.document.getElementById('view-customers');if(!view)return;
    const cards=Array.from(view.querySelectorAll('.action-menu-list .menu-action-card'));
    cards.forEach(card=>{const t=card.textContent.replace(/\s+/g,' ').trim();if(/ذمم العملاء\s*[-—].*تقرير|العملاء المتبقي لهم أرصدة|فحص ارصدة العملاء|فحص أرصدة العملاء/i.test(t))card.hidden=true;});
    const directory=cards.find(card=>/عرض وإدارة العملاء/.test(card.textContent));
    if(directory&&!directory.dataset.anasSmoothBound){directory.addEventListener('click',()=>g.setTimeout(()=>g.document.querySelector('#customerDirectoryList')?.closest('.card')?.scrollIntoView({behavior:'smooth',block:'start'}),90));directory.dataset.anasSmoothBound='1';}
  }
  function normalizeInvoiceCurrency(){
    const root=g.document.getElementById('invoicesList')||g.document.getElementById('view-invoices-list');if(!root)return;
    root.querySelectorAll('*').forEach(el=>{
      if(el.children.length||el.dataset.anasNormalized==='1')return;
      const text=el.textContent||'';
      if(/\bDA\b/.test(text)){el.textContent=text.replace(/\bDA\b/g,'د.ج');el.dataset.anasNormalized='1';}
    });
  }
  function restoreAiPdfUploadCard(){
    const view=g.document.getElementById('view-ai-excel-hub');
    if(!view)return false;
    const card=view.querySelector('label.anas-ai-document-card[data-anas-ai-action="pdf"]');
    if(!card)return false;
    card.hidden=false;
    card.removeAttribute('hidden');
    card.style.setProperty('display','flex','important');
    card.style.setProperty('visibility','visible','important');
    card.style.setProperty('opacity','1','important');
    card.style.setProperty('pointer-events','auto','important');
    return true;
  }

  function formatReportDateCell(value) {
    const raw=String(value??'').trim();
    const match=/^([0-9]{4})-([0-9]{2})-([0-9]{2})(?:T.*)?$/.exec(raw);
    if(!match)return String(value??'');
    const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]);
    const localDate=new Date(year,month-1,day);
    if(localDate.getFullYear()!==year||localDate.getMonth()!==month-1||localDate.getDate()!==day)return raw;
    if(raw.includes('T')) {
      const timestamp=new Date(raw);
      if(!Number.isNaN(timestamp.getTime()))return timestamp.toLocaleString('ar-DZ');
    }
    return localDate.toLocaleDateString('ar-DZ');
  }
  function applyReportMobileHardening() {
    const doc=g.document;
    if(!doc)return false;
    if(!doc.getElementById('anas-report-mobile-rtl-hardening')) {
      const style=doc.createElement('style');
      style.id='anas-report-mobile-rtl-hardening';
      style.textContent='#customReportModal #customReportContent{direction:rtl;width:100%;max-width:100%;min-width:0;overflow-x:hidden}#customReportModal #customReportContent .anas-report-table-scroll{display:block;width:100%;max-width:100%;min-width:0;overflow-x:auto;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;direction:rtl}#customReportModal #customReportContent table{direction:rtl;min-width:560px;max-width:none;table-layout:fixed;font-variant-numeric:tabular-nums}#customReportModal #customReportContent th{position:sticky;top:0;z-index:2}#customReportModal #customReportContent th,#customReportModal #customReportContent td{box-sizing:border-box;max-width:240px;overflow-wrap:anywhere;word-break:normal;white-space:normal}@media(max-width:480px){#customReportModal #customReportContent .anas-report-table-scroll{max-height:65vh}#customReportModal #customReportContent table{font-size:11px}}';
      (doc.head||doc.documentElement).appendChild(style);
    }
    const root=doc.getElementById('customReportContent');
    if(!root)return false;
    root.setAttribute('dir','rtl');
    root.style.maxWidth='100%';
    root.style.minWidth='0';
    root.style.overflowX='hidden';
    root.querySelectorAll('.anas-report-table-scroll').forEach(wrapper=>{
      wrapper.setAttribute('dir','rtl');
      wrapper.style.maxWidth='100%';
      wrapper.style.minWidth='0';
      wrapper.style.overflowX='auto';
      wrapper.style.webkitOverflowScrolling='touch';
    });
    root.querySelectorAll('table').forEach(table=>{
      table.setAttribute('dir','rtl');
      table.style.tableLayout='fixed';
      table.style.minWidth='560px';
      table.style.fontVariantNumeric='tabular-nums';
      table.querySelectorAll('th').forEach(th=>{th.style.position='sticky';th.style.top='0';th.style.zIndex='2';});
      table.querySelectorAll('th,td').forEach(cell=>{cell.style.maxWidth='240px';cell.style.overflowWrap='anywhere';cell.style.whiteSpace='normal';});
      table.querySelectorAll('td').forEach(cell=>{
        const raw=String(cell.textContent||'').trim();
        if(cell.dataset.anasIsoDateSource===raw)return;
        const formatted=formatReportDateCell(raw);
        if(formatted!==raw){cell.dataset.anasIsoDateSource=raw;cell.textContent=formatted;}
      });
      if(table.parentElement&&!table.parentElement.classList.contains('anas-report-table-scroll')) {
        table.parentElement.style.maxWidth='100%';
        table.parentElement.style.overflowX='auto';
        table.parentElement.style.webkitOverflowScrolling='touch';
      }
    });
    if(!root.dataset.anasReportMobileObserver&&typeof g.MutationObserver==='function') {
      const observer=new g.MutationObserver(()=>applyReportMobileHardening());
      observer.observe(root,{childList:true,subtree:true});
      root.dataset.anasReportMobileObserver='1';
    }
    return true;
  }


  function applyWarehouseTransferDestinationGuard() {
    const from=g.document&&g.document.getElementById('wtFrom');
    const to=g.document&&g.document.getElementById('wtTo');
    if(!from||!to)return false;
    const sourceNames=Array.from(from.options||[]).map(option=>String(option.value||'')).filter(Boolean);
    const previous=String(to.value||'');
    const targets=sourceNames.filter(name=>name!==String(from.value||''));
    to.innerHTML='';
    targets.forEach(name=>{const option=g.document.createElement('option');option.value=name;option.textContent=name;to.appendChild(option);});
    to.value=targets.includes(previous)?previous:(targets[0]||'');
    const button=g.document.getElementById('wtConfirmButton')||g.document.querySelector('button[onclick*="wtCreateTransfer"]');
    if(button){button.id='wtConfirmButton';button.disabled=!targets.length||!to.value||to.value===from.value;button.setAttribute('aria-disabled',button.disabled?'true':'false');}
    if(!from.dataset.anasTransferGuardBound){from.addEventListener('change',applyWarehouseTransferDestinationGuard);from.dataset.anasTransferGuardBound='1';}
    if(!to.dataset.anasTransferGuardBound){to.addEventListener('change',applyWarehouseTransferDestinationGuard);to.dataset.anasTransferGuardBound='1';}
    return true;
  }
  function installWarehouseTransferConfirmGuard() {
    const original=g.confirm;
    if(typeof original!=='function'||original.__anasWarehouseTransferGuard)return false;
    const wrapped=function(message) {
      const accepted=original.apply(g,arguments);
      if(!accepted||!String(message||'').startsWith('تأكيد تحويل '))return accepted;
      const from=g.document&&g.document.getElementById('wtFrom');
      const to=g.document&&g.document.getElementById('wtTo');
      const productSelect=g.document&&g.document.getElementById('wtProduct');
      const quantityInput=g.document&&g.document.getElementById('wtQty');
      const data=g.AppData;
      const source=String(from&&from.value||''),destination=String(to&&to.value||'');
      const productId=String(productSelect&&productSelect.value||'');
      const qty=Number(quantityInput&&quantityInput.value);
      const products=Array.isArray(data&&data.products)?data.products:[];
      const matches=products.filter(product=>product&&String(product.id)===productId);
      const names=Array.from(from&&from.options||[]).map(option=>String(option.value||''));
      if(!from||!to||!source||!destination||source===destination||!names.includes(source)||!names.includes(destination)||matches.length!==1||!Number.isFinite(qty)||qty<=0) {
        if(typeof g.alert==='function')g.alert('تغيرت بيانات التحويل أو لم تعد الوجهة صالحة. لم يتم ترحيل أي حركة.');
        return false;
      }
      const product=matches[0];
      const available=typeof g.wtBalance==='function'?g.wtBalance(product,source):Number(source==='المخزن الرئيسي'?product.stock:product.warehouseStock&&product.warehouseStock[source]);
      const destinationBalance=typeof g.wtBalance==='function'?g.wtBalance(product,destination):Number(destination==='المخزن الرئيسي'?product.stock:product.warehouseStock&&product.warehouseStock[destination]);
      if(!Number.isFinite(available)||!Number.isFinite(destinationBalance)||qty>available||!Number.isFinite(destinationBalance+qty)||destinationBalance+qty>Number.MAX_SAFE_INTEGER) {
        if(typeof g.alert==='function')g.alert('تغير رصيد المخزن أثناء التأكيد. الكمية المتاحة الآن: '+(Number.isFinite(available)?available:'غير صالحة')+'. لم يتم ترحيل التحويل.');
        return false;
      }
      return true;
    };
    wrapped.__anasWarehouseTransferGuard=true;
    g.confirm=wrapped;
    return true;
  }
  function installWarehouseTransferGuards() {
    const wrapAfter=function(name,checkBefore) {
      const original=g[name];
      if(typeof original!=='function'||original.__anasWarehouseTransferGuard)return false;
      const wrapped=function() {
        if(checkBefore)applyWarehouseTransferDestinationGuard();
        const result=original.apply(this,arguments);
        if(result&&typeof result.then==='function')return result.finally(applyWarehouseTransferDestinationGuard);
        applyWarehouseTransferDestinationGuard();
        return result;
      };
      wrapped.__anasWarehouseTransferGuard=true;
      g[name]=wrapped;
      return true;
    };
    wrapAfter('wtInitScreen',false);
    wrapAfter('wtUpdateAvailability',false);
    wrapAfter('wtCreateTransfer',true);
    installWarehouseTransferConfirmGuard();
    applyWarehouseTransferDestinationGuard();
  }

  function applyR46DomRepairs(){
    installInquiryTabs();compactCustomerActions();normalizeInvoiceCurrency();restoreAiPdfUploadCard();applyReportMobileHardening();applyWarehouseTransferDestinationGuard();
    const badge=g.document.getElementById('anas-status-version-badge'),bar=g.document.getElementById('anas-live-status-bar');
    syncBuildIdentity();
    const trucks=g.document.getElementById('view-trucks');
    if(trucks)trucks.querySelectorAll('button').forEach(b=>{const t=b.textContent.trim();if(t==='إضافة'||t==='حفظ الرحلة')b.classList.add('anas-truck-primary-action');});
    const purchases=g.document.getElementById('view-purchases');
    if(purchases)purchases.querySelectorAll('button').forEach(b=>{if(b.textContent.trim()==='مسح الكل')b.classList.add('anas-purchase-clear-action');});
  }
  let repairTimer=null;
  function scheduleDomRepairs(){
    if(typeof g.setTimeout!=='function'){applyR46DomRepairs();return;}
    if(repairTimer!==null&&typeof g.clearTimeout==='function')g.clearTimeout(repairTimer);
    repairTimer=g.setTimeout(()=>{repairTimer=null;applyR46DomRepairs();},50);
  }
  function hookOpenView(){
    const current=g.openView;
    if(typeof current!=='function'||current.__anasHooked)return false;
    const original=current;
    const wrapped=function(){
      const result=original.apply(this,arguments);
      scheduleDomRepairs();
      return result;
    };
    wrapped.__anasHooked=true;
    g.openView=wrapped;
    return true;
  }
  function installAndroidPrintCompatibility(){
    const bridge=g.AnasPrintBridge;
    if(!bridge||typeof bridge.printHtmlDocument!=='function'||g.__ANAS_ANDROID_PRINT_ROUTER__)return false;
    const browserPrint=typeof g.print==='function'?g.print.bind(g):null;
    if(browserPrint){
      g.print=function(){
        try{
          const html=g.document&&g.document.documentElement?g.document.documentElement.outerHTML:'';
          const accepted=bridge.printHtmlDocument(html);
          if(accepted===true)return;
          if(typeof g.alert==='function')g.alert('تعذر بدء الطباعة: المستند كبير جداً أو توجد مهمة طباعة أخرى قيد التجهيز.');
          return;
        }catch(error){
          if(typeof g.console!=='undefined'&&g.console.warn)g.console.warn('ANAS native print bridge failed:',error);
          return browserPrint();
        }
      };
    }
    const browserOpen=typeof g.open==='function'?g.open.bind(g):null;
    g.open=function(url,target){
      if((url===''||url==null)&&(target==='_blank'||target==null)){
        let html='',printed=false;
        const popup={focus(){},print(){
          if(printed)return true;
          printed=true;
          const accepted=bridge.printHtmlDocument(html);
          if(accepted!==true&&typeof g.alert==='function')g.alert('تعذر إرسال المستند إلى نافذة الطباعة في Android.');
          return accepted===true;
        }};
        popup.document={
          open(){html='';},
          write(value){html+=String(value??'');},
          close(){if(html.includes('window.onload')&&html.includes('window.print()'))popup.print();}
        };
        return popup;
      }
      return browserOpen?browserOpen.apply(g,arguments):null;
    };
    g.__ANAS_ANDROID_PRINT_ROUTER__=true;
    return true;
  }
  function installSavedPrinterSettingsAdapter(){
    const original=g.printLastConfirmedInvoice;
    if(typeof original!=='function'||original.__anasSavedPrinterSettingsAdapter)return false;
    const wrapped=function(){
      const data=g.AppData;
      if(!data||typeof data!=='object')return original.apply(this,arguments);
      const previousConfig=data.storeConfig;
      const store=previousConfig&&typeof previousConfig==='object'?previousConfig:{};
      const settings=g.ANASArabicEscPos&&typeof g.ANASArabicEscPos.getSettings==='function'?g.ANASArabicEscPos.getSettings():{};
      const configured=String(store.printerTransport||'').trim().toLowerCase();
      let resolvedTransport=configured&&configured!=='auto'?configured:String(settings.transport||configured||'auto').trim().toLowerCase();
      if(resolvedTransport==='usb'&&!(g.navigator&&g.navigator.usb))resolvedTransport='system';
      if(resolvedTransport==='android'&&!((g.Android&&typeof g.Android.printEscPosBase64==='function')||(g.AnasPrinterBridge&&typeof g.AnasPrinterBridge.printEscPosBase64==='function')))resolvedTransport='system';
      const resolvedUrl=String(store.printerGatewayUrl||settings.networkUrl||'').trim();
      const oldTransport=store.printerTransport,oldUrl=store.printerGatewayUrl;
      const hadTransport=Object.prototype.hasOwnProperty.call(store,'printerTransport');
      const hadUrl=Object.prototype.hasOwnProperty.call(store,'printerGatewayUrl');
      if(!previousConfig)data.storeConfig=store;
      store.printerTransport=resolvedTransport;
      store.printerGatewayUrl=resolvedUrl;
      const restore=()=>{
        if(hadTransport)store.printerTransport=oldTransport;else delete store.printerTransport;
        if(hadUrl)store.printerGatewayUrl=oldUrl;else delete store.printerGatewayUrl;
        if(!previousConfig)data.storeConfig=previousConfig;
      };
      let result;
      try{result=original.apply(this,arguments);}
      catch(error){restore();throw error;}
      if(result&&typeof result.then==='function')return result.finally(restore);
      restore();
      return result;
    };
    wrapped.__anasSavedPrinterSettingsAdapter=true;
    g.printLastConfirmedInvoice=wrapped;
    return true;
  }
  function installCurrentReportXlsxOverride(){
    if(typeof g.anasExportCurrentReportXLSX!=='function'||g.anasExportCurrentReportXLSX.__anasSafeXlsx)return false;
    const exportSafe=async function(){
      const root=g.document&&g.document.getElementById('customReportContent');
      const title=String(g.document&&g.document.getElementById('customReportTitle')?.textContent||'ANAS_ERP_Report').trim();
      if(!root){if(typeof g.alert==='function')g.alert('لا يوجد تقرير مفتوح للتصدير.');return;}
      try{
        const loader=g.anasLoadSheetJs;
        const xlsx=g.XLSX&&g.XLSX.utils?g.XLSX:(typeof loader==='function'?await loader():null);
        if(!xlsx||!xlsx.utils||typeof xlsx.write!=='function')throw new Error('مكتبة Excel المحلية غير متاحة؛ لا يوجد تحميل من CDN.');
        const tables=Array.from(root.querySelectorAll('table'));
        if(tables.length>20)throw new Error('عدد جداول التقرير يتجاوز الحد الآمن (20 جدولاً).');
        const safeCell=value=>{
          if(value==null)return '';
          if(typeof value==='number'&&Number.isFinite(value))return value;
          if(typeof value==='boolean')return value;
          const text=String(value).slice(0,4000);
          return /^[\s\u0000-\u001f]*[=+@-]/.test(text)?("'"+text):text;
        };
        const workbook=xlsx.utils.book_new();
        if(tables.length){
          let totalRows=0;
          tables.forEach((table,index)=>{
            const rows=Array.from(table.querySelectorAll('tr')).filter(row=>!row.hidden).map(row=>Array.from(row.querySelectorAll('th,td')).map(cell=>safeCell(cell.innerText||cell.textContent)));
            totalRows+=rows.length;
            if(totalRows>10000)throw new Error('حجم التقرير يتجاوز الحد الآمن (10,000 صف).');
            if(!rows.length)return;
            const sheet=xlsx.utils.aoa_to_sheet(rows),width=Math.max(1,...rows.map(row=>row.length));
            sheet['!cols']=Array.from({length:width},(_,column)=>({wch:Math.min(36,Math.max(12,...rows.slice(0,30).map(row=>String(row[column]??'').length+2)))}));
            xlsx.utils.book_append_sheet(workbook,sheet,(tables.length===1?'التقرير':'تفاصيل '+(index+1)).slice(0,31));
          });
        }else{
          const lines=String(root.innerText||root.textContent||'').trim().split(/\r?\n/).filter(Boolean);
          if(!lines.length)throw new Error('التقرير فارغ.');
          if(lines.length>10000)throw new Error('حجم التقرير يتجاوز الحد الآمن (10,000 صف).');
          xlsx.utils.book_append_sheet(workbook,xlsx.utils.aoa_to_sheet([['التقرير'],...lines.map(line=>[safeCell(line)])]),'التقرير');
        }
        const range=typeof g.getReportRange==='function'?g.getReportRange():{};
        const store=g.AppData&&g.AppData.storeConfig||{};
        const info=xlsx.utils.aoa_to_sheet([['ANAS ERP — معلومات التقرير'],['المؤسسة',safeCell(store.name||'ANAS ERP')],['التقرير',safeCell(title)],['من',range.from||''],['إلى',range.to||''],['تاريخ الإنشاء',new Date().toISOString()],['عدد الجداول',tables.length],['العملة','DZD']]);
        xlsx.utils.book_append_sheet(workbook,info,'معلومات التقرير');
        const bytes=xlsx.write(workbook,{bookType:'xlsx',type:'array',compression:true});
        const base='ANAS_ERP_'+title.replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,70)+'.xlsx';
        if(typeof g.Blob!=='function'||!g.URL||typeof g.URL.createObjectURL!=='function')throw new Error('تنزيل Excel غير مدعوم في هذا المتصفح.');
        const url=g.URL.createObjectURL(new g.Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
        const link=g.document.createElement('a');link.href=url;link.download=base;link.style.display='none';g.document.body.appendChild(link);link.click();link.remove();
        const revoke=()=>g.URL.revokeObjectURL(url);if(typeof g.setTimeout==='function')g.setTimeout(revoke,1000);else revoke();
      }catch(error){if(typeof g.alert==='function')g.alert('تعذر تصدير Excel: '+String(error&&error.message||error));}
    };
    exportSafe.__anasSafeXlsx=true;
    g.anasExportCurrentReportXLSX=exportSafe;
    return true;
  }
  function installReportPeriodPresets(){
    const bar=g.document&&g.document.querySelector('#view-reports .anas-query-datebar');
    if(!bar||bar.querySelector('.anas-report-period-presets'))return false;
    const from=bar.querySelector('#reportDateFrom'),to=bar.querySelector('#reportDateTo');
    if(!from||!to)return false;
    const pad=n=>String(n).padStart(2,'0');
    const dayKey=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
    const today=()=>new Date();
    const group=g.document.createElement('div');
    group.className='anas-report-period-presets';
    group.setAttribute('role','group');
    group.setAttribute('aria-label','اختيار فترة التقارير');
    group.style.cssText='display:flex;flex-wrap:wrap;gap:6px;width:100%;margin:8px 0 4px;';
    const definitions=[
      ['today','اليوم',()=>{const d=today();return{from:dayKey(d),to:dayKey(d)};}],
      ['month','هذا الشهر',()=>{const d=today();return{from:dayKey(new Date(d.getFullYear(),d.getMonth(),1)),to:dayKey(d)};}],
      ['year','هذه السنة',()=>{const d=today();return{from:dayKey(new Date(d.getFullYear(),0,1)),to:dayKey(d)};}],
      ['all','كل الفترات',()=>({from:'',to:''})]
    ];
    const buttons=definitions.map(([key,label,range])=>{
      const button=g.document.createElement('button');
      button.type='button';button.className='anas-report-period-button';button.textContent=label;
      button.dataset.period=key;button.setAttribute('aria-pressed','false');
      button.style.cssText='border:1px solid var(--mp-border,#cbd5e1);border-radius:999px;padding:7px 12px;background:var(--mp-card-bg,#fff);color:var(--mp-text-dark,#172033);font:inherit;font-size:12px;font-weight:800;min-height:34px;';
      button.addEventListener('click',()=>{
        const next=range();from.value=next.from;to.value=next.to;
        if(typeof g.applyReportDateRange==='function'&&!g.applyReportDateRange())return;
        updateActive(key);
      });
      group.appendChild(button);return button;
    });
    function updateActive(key){
      buttons.forEach(button=>{
        const active=button.dataset.period===key;
        button.setAttribute('aria-pressed',active?'true':'false');
        button.style.background=active?'var(--mp-navy,#1e3a6d)':'var(--mp-card-bg,#fff)';
        button.style.color=active?'#fff':'var(--mp-text-dark,#172033)';
        button.style.borderColor=active?'var(--mp-navy,#1e3a6d)':'var(--mp-border,#cbd5e1)';
      });
    }
    function detect(){
      const a=from.value,b=to.value,d=today(),t=dayKey(d);
      if(a===t&&b===t)return'today';
      if(a===dayKey(new Date(d.getFullYear(),d.getMonth(),1))&&b===t)return'month';
      if(a===dayKey(new Date(d.getFullYear(),0,1))&&b===t)return'year';
      if(!a&&!b)return'all';
      return'custom';
    }
    bar.insertAdjacentElement('afterend',group);
    updateActive(detect());
    from.addEventListener('change',()=>updateActive(detect()));
    to.addEventListener('change',()=>updateActive(detect()));
    return true;
  }
  function installNavigationHooks(){hookOpenView();hookShowReportDetails();hookReportItemInRange();installMicroPosAnalyticsPeriodAdapter();installAndroidPrintCompatibility();installSavedPrinterSettingsAdapter();installCurrentReportXlsxOverride();installWarehouseTransferGuards();installReportPeriodPresets();}
  if(g.document.readyState==='loading'){
    g.document.addEventListener('DOMContentLoaded',function(){installNavigationHooks();scheduleDomRepairs();},{once:true});
  }else{installNavigationHooks();scheduleDomRepairs();}

})(window);
