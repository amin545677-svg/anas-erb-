'use strict';

const { PERMISSIONS } = require('./lib/authorization.js');
const { authorizeFinancialScope } = require('./lib/user-rbac-bridge.js');
const SharedApplicationCore = require('./shared-application-core.js');

const MAX_SNAPSHOT_BYTES = 700 * 1024;
const MAX_LINES = 200;
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function requiredText(value, label, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(label + ' is invalid');
  return value.trim();
}
function safeCentimes(value, label, allowZero = true) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && (allowZero ? value >= 0 : value > 0)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const n = BigInt(value.trim());
    if (n <= BigInt(Number.MAX_SAFE_INTEGER) && (allowZero ? n >= 0n : n > 0n)) return Number(n);
  }
  throw new Error(label + ' must be a safe integer number of centimes');
}
function decimalMicroUnits(value, label) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !String(value).trim()) throw new Error(label + ' is invalid');
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]{1,6}))?$/.exec(String(value).trim());
  if (!match) throw new Error(label + ' must have at most six decimal places');
  const units = BigInt(match[1]) * 1000000n + BigInt((match[2] || '').padEnd(6, '0'));
  if (units < 0n || units > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(label + ' is outside the safe positive range');
  return Number(units);
}
function moneyToCentimes(value, label) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !String(value).trim()) throw new Error(label + ' is invalid');
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]{1,2}))?$/.exec(String(value).trim());
  if (!match) throw new Error(label + ' must have at most two decimal places');
  const amount = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(label + ' exceeds the safe range');
  return Number(amount);
}
function normalizeSaleRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('sale request is required');
  const allowed = new Set(['operationId','periodId','warehouseId','priceTier','customerId','paidCentimes','paymentChannel','discountCentimes','lines']);
  const unknown = Object.keys(input).filter(k => !allowed.has(k));
  if (unknown.length) throw new Error('unsupported sale request fields: ' + unknown.join(', '));
  const operationId = requiredText(input.operationId, 'operationId');
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,159}$/.test(operationId)) throw new Error('operationId format is invalid');
  const periodId = requiredText(input.periodId, 'periodId', 128);
  const warehouseId = requiredText(input.warehouseId, 'warehouseId');
  const priceTier = Number(input.priceTier);
  if (![1,2,3].includes(priceTier)) throw new Error('priceTier must be 1, 2 or 3');
  const customerId = input.customerId == null || input.customerId === '' ? null : requiredText(input.customerId, 'customerId');
  const paidCentimes = safeCentimes(input.paidCentimes ?? 0, 'paidCentimes');
  const discountCentimes = safeCentimes(input.discountCentimes ?? 0, 'discountCentimes');
  const paymentChannel = input.paymentChannel ?? 'cash';
  if (!['cash','cheque','transfer','card','other'].includes(paymentChannel)) throw new Error('paymentChannel is invalid');
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > MAX_LINES) throw new Error('sale must contain 1 to ' + MAX_LINES + ' lines');
  const seen = new Set();
  const lines = input.lines.map((line, i) => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) throw new Error('sale line ' + i + ' is invalid');
    const keys = Object.keys(line).filter(k => !['productId','quantityMicroUnits'].includes(k));
    if (keys.length) throw new Error('client-supplied prices or unsupported sale line fields are forbidden');
    const productId = requiredText(line.productId, 'productId');
    if (seen.has(productId)) throw new Error('duplicate product lines must be consolidated before posting');
    seen.add(productId);
    const quantityMicroUnits = safeCentimes(line.quantityMicroUnits, 'quantityMicroUnits', false);
    return Object.freeze({ productId, quantityMicroUnits });
  });
  if (!customerId && paidCentimes === 0) throw new Error('credit sales require a registered customer');
  return Object.freeze({ operationId, periodId, warehouseId, priceTier, customerId, paidCentimes, paymentChannel, discountCentimes, lines: Object.freeze(lines) });
}
function resolveUnitPrice(product, tier) {
  const field = 'price' + tier;
  let raw = product[field];
  // Existing POS semantics: tier 2 value 0 falls back to retail; other missing tiers fall back to retail.
  if (raw === undefined || raw === null || raw === '' || (tier > 1 && Number(raw) === 0)) raw = product.price1;
  return moneyToCentimes(raw, 'trusted product ' + field);
}
function allocateDiscount(lines, discountCentimes, subtotalCentimes) {
  if (discountCentimes < 0 || discountCentimes >= subtotalCentimes) throw new Error('discount must be lower than the subtotal');
  if (discountCentimes === 0) return lines.map(line => ({ ...line, discountCentimes: 0, netLineTotalCentimes: line.lineTotalCentimes }));
  const total = BigInt(subtotalCentimes);
  const discount = BigInt(discountCentimes);
  const rows = lines.map((line, index) => {
    const numerator = BigInt(line.lineTotalCentimes) * discount;
    return { index, base: numerator / total, remainder: numerator % total };
  });
  let remaining = discount - rows.reduce((sum, row) => sum + row.base, 0n);
  rows.sort((a,b) => a.remainder === b.remainder ? a.index-b.index : (a.remainder > b.remainder ? -1 : 1));
  for (let i=0; remaining>0n; i++,remaining--) rows[i].base++;
  const byIndex = new Map(rows.map(row => [row.index, Number(row.base)]));
  return lines.map((line,index) => {
    const lineDiscount = byIndex.get(index);
    if (!Number.isSafeInteger(lineDiscount) || lineDiscount > line.lineTotalCentimes) throw new Error('discount allocation is invalid');
    return { ...line, discountCentimes: lineDiscount, netLineTotalCentimes: line.lineTotalCentimes-lineDiscount };
  });
}
function buildSalePosting(state, request, ids, createdAt) {
  const warehouseMatches = (state.warehouses || []).filter(row => row && String(row.id) === request.warehouseId);
  if (warehouseMatches.length !== 1) throw new Error('warehouse is missing or ambiguous');
  const warehouse = warehouseMatches[0];
  const isMain = warehouse.kind === 'MAIN' || warehouse.type === 'MAIN' || warehouse.isMain === true;
  const grantScope = { tenantId: warehouse.tenantId || state.tenantId, storeId: warehouse.storeId || state.storeId || warehouse.id, warehouseId: warehouse.id };
  if (!grantScope.storeId) throw new Error('warehouse store scope is unresolved');
  const products = new Map();
  const lines = [];
  for (const inputLine of request.lines) {
    const matches = (state.products || []).filter(p => p && String(p.id) === inputLine.productId);
    if (matches.length !== 1) throw new Error('product is missing or ambiguous: ' + inputLine.productId);
    const product = matches[0];
    if (product.tenantId && product.tenantId !== grantScope.tenantId) throw new Error('product belongs to another tenant');
    if (product.storeId && product.storeId !== grantScope.storeId) throw new Error('product belongs to another store');
    const rawStock = isMain ? product.stock : product.warehouseStock && product.warehouseStock[request.warehouseId];
    const available = decimalMicroUnits(rawStock, 'available stock for ' + inputLine.productId);
    if (available < inputLine.quantityMicroUnits) throw new Error('insufficient stock for product ' + inputLine.productId);
    const unitPriceCentimes = resolveUnitPrice(product, request.priceTier);
    const lineNumerator = BigInt(unitPriceCentimes) * BigInt(inputLine.quantityMicroUnits);
    const lineTotalCentimes = Number((lineNumerator + 500000n) / 1000000n);
    if (!Number.isSafeInteger(lineTotalCentimes)) throw new Error('line total exceeds safe centime range');
    lines.push({ productId: inputLine.productId, productName: String(product.name || product.title || inputLine.productId), quantityMicroUnits: inputLine.quantityMicroUnits, unitPriceCentimes, lineTotalCentimes });
    products.set(inputLine.productId, { product, available, isMain });
  }
  const subtotalBig = lines.reduce((sum,line)=>sum+BigInt(line.lineTotalCentimes),0n);
  if (subtotalBig > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('subtotal exceeds safe centime range');
  const subtotalCentimes = Number(subtotalBig);
  const discountedLines = allocateDiscount(lines, request.discountCentimes, subtotalCentimes);
  const totalCentimes = subtotalCentimes-request.discountCentimes;
  if (!Number.isSafeInteger(totalCentimes) || totalCentimes <= 0) throw new Error('invoice total must be positive');
  if (request.paidCentimes > totalCentimes) throw new Error('paid amount exceeds invoice total');
  const remainingCentimes = totalCentimes-request.paidCentimes;
  if (remainingCentimes > 0 && !request.customerId) throw new Error('credit sales require a registered customer');
  const invoiceItems = discountedLines.map(line => ({ ...line, quantity: line.quantityMicroUnits/1000000, qty: line.quantityMicroUnits/1000000, unitPrice: line.unitPriceCentimes/100, price: line.unitPriceCentimes/100, total: line.netLineTotalCentimes/100 }));
  const invoice = {
    id: ids.invoiceId, status: 'POSTED', invoiceType: 'SALE_INVOICE',
    invoiceLedgerVersion: 2, customerId: request.customerId,
    warehouseId: request.warehouseId, warehouse: String(warehouse.name || warehouse.label || warehouse.id),
    tenantId: grantScope.tenantId, storeId: grantScope.storeId,
    priceTier: request.priceTier, items: invoiceItems,
    subtotalCentimes, discountCentimes: request.discountCentimes,
    totalCentimes, paidCentimes: request.paidCentimes, remainingCentimes,
    subtotal: subtotalCentimes/100, discount: request.discountCentimes/100,
    total: totalCentimes/100, paid: request.paidCentimes/100, remaining: remainingCentimes/100,
    paymentChannel: request.paymentChannel, createdAt, operationId: request.operationId
  };
  if ((state.invoices || []).some(row=>row && String(row.id)===ids.invoiceId) ||
      (state.stockMovements || []).some(row=>row && Object.values(ids.stockMovementIds).includes(String(row.id)))) {
    throw new Error('deterministic sale identifiers already exist');
  }
  if (request.paidCentimes > 0) {
    const paymentRows = [...(state.cashMovements || []), ...(state.bankMovements || [])];
    if (paymentRows.some(row=>row && String(row.id)===ids.paymentMovementId)) throw new Error('duplicate deterministic payment movement ID');
  }
  const stockMovements = [];
  for (const line of discountedLines) {
    const { product, available, isMain } = products.get(line.productId);
    const next = available-line.quantityMicroUnits;
    if (!Number.isSafeInteger(next) || next < 0) throw new Error('stock underflow');
    if (isMain) product.stock = next/1000000;
    else {
      if (!product.warehouseStock || typeof product.warehouseStock !== 'object' || Array.isArray(product.warehouseStock)) throw new Error('warehouseStock is malformed');
      product.warehouseStock[request.warehouseId] = next/1000000;
    }
    let originalSaleCostCentimes = null;
    let valuationStatus = 'MISSING';
    try {
      const unitCost = moneyToCentimes(product.buyPrice, 'historical buyPrice');
      const cost = (BigInt(unitCost)*BigInt(line.quantityMicroUnits)+500000n)/1000000n;
      if (cost <= BigInt(Number.MAX_SAFE_INTEGER)) { originalSaleCostCentimes = Number(cost); valuationStatus = 'VALUED'; }
    } catch (_) { /* Missing or malformed cost is explicit; never coerce to zero. */ }
    stockMovements.push({
      id: ids.stockMovementIds[line.productId], productId: line.productId, productName: line.productName,
      qty: -line.quantityMicroUnits/1000000, type: 'SALE_OUT',
      referenceType: 'sales_invoice', referenceId: ids.invoiceId,
      originalSaleQuantityMicroUnits: line.quantityMicroUnits,
      originalSaleCostCentimes, valuationStatus, warehouse: invoice.warehouse,
      warehouseId: request.warehouseId, date: createdAt
    });
  }
  if (!Array.isArray(state.invoices)) state.invoices = [];
  if (!Array.isArray(state.stockMovements)) state.stockMovements = [];
  state.invoices.push(invoice);
  state.stockMovements.push(...stockMovements);
  let financialMovement = null;
  if (request.paidCentimes > 0) {
    const movement = {
      id: ids.paymentMovementId, type: 'add', amount: request.paidCentimes/100,
      amountCentimes: request.paidCentimes, referenceType: 'sales_invoice', referenceId: ids.invoiceId,
      paymentChannel: request.paymentChannel, date: createdAt,
      tenantId: grantScope.tenantId, storeId: grantScope.storeId
    };
    if (request.paymentChannel === 'cash') {
      const current = moneyToCentimes(state.caisseBalance ?? 0, 'cash balance');
      const next = BigInt(current)+BigInt(request.paidCentimes);
      if (next > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('cash balance exceeds safe centime range');
      state.caisseBalance = Number(next)/100;
      if (!Array.isArray(state.cashMovements)) state.cashMovements=[];
      if (state.cashMovements.some(row=>row && String(row.id)===ids.paymentMovementId)) throw new Error('duplicate deterministic payment movement ID');
      state.cashMovements.push(movement);
    } else {
      if (!Array.isArray(state.bankMovements)) state.bankMovements=[];
      if (state.bankMovements.some(row=>row && String(row.id)===ids.paymentMovementId)) throw new Error('duplicate deterministic payment movement ID');
      movement.cashImpact = false;
      state.bankMovements.push(movement);
    }
    financialMovement = movement;
  }
  if (request.customerId) {
    const customers = (state.customers || []).filter(c=>c && String(c.id)===request.customerId);
    if (customers.length!==1) throw new Error('customer is missing or ambiguous');
    const customer=customers[0];
    // A legacy customer may be referenced on a fully paid sale, but must never
    // receive credit or be mutated until its ledger has been reconciled to V2.
    if (customer.ledgerVersion!==2 && remainingCentimes>0) {
      throw new Error('Customer credit sale blocked: customer ledger must be reconciled to ledgerVersion 2 before posting.');
    }
    if (customer.ledgerVersion===2) {
      if (!Array.isArray(state.clientMovements)) state.clientMovements=[];
      if (!Array.isArray(state.settlementAllocations)) state.settlementAllocations=[];
      const debit = ReverseLedgerSafeSealClient(state, {
        movementId: ids.clientDebitId, clientId:request.customerId, type:'invoice_debit',
        amountCentimes:totalCentimes, direction:'debit', referenceType:'sales_invoice',
        referenceId:ids.invoiceId, createdAt
      });
      state.clientMovements.push(debit);
      const previousDebt = moneyToCentimes(customer.debt ?? 0, 'customer debt');
      const nextDebt = BigInt(previousDebt) + BigInt(remainingCentimes);
      if (nextDebt > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('customer debt exceeds safe centime range');
      customer.debt = Number(nextDebt)/100;
      if (request.paidCentimes>0) {
        const receipt = ReverseLedgerSafeSealClient(state, {
          movementId: ids.clientReceiptId, clientId:request.customerId, type:'receipt',
          amountCentimes:request.paidCentimes, direction:'credit', referenceType:'customer_debt',
          referenceId:request.customerId, createdAt
        });
        state.clientMovements.push(receipt);
        const allocation = ReverseLedgerSafeSealAllocation(state, {
          allocationId:ids.allocationId, partyType:'customer', partyId:request.customerId,
          invoiceType:'sales_invoice', invoiceId:ids.invoiceId,
          sourceMovementId:ids.paymentMovementId, sourceMovementType:'sales_invoice',
          amountCentimes:request.paidCentimes, createdAt
        });
        state.settlementAllocations.push(allocation);
      }
    }
  }
  return { invoice, stockMovements, financialMovement, totalCentimes, remainingCentimes };
}
function ReverseLedgerSafeSealClient(state,input) {
  if (!state || !Array.isArray(state.clientMovements)) throw new Error('client ledger collection is required');
  const { makeClientMovement } = require('./lib/reverse-ledger.js');
  return Object.freeze({ ...makeClientMovement(input), ledgerVersion:2 });
}
function ReverseLedgerSafeSealAllocation(state,input) {
  const { makeSettlementAllocation } = require('./lib/reverse-ledger.js');
  return Object.freeze({ ...makeSettlementAllocation(input), ledgerVersion:2 });
}
function calculateSaleLineProfit(lineRevenueCentimes, stockMovement) {
  if (!Number.isSafeInteger(lineRevenueCentimes) || lineRevenueCentimes < 0) throw new Error('line revenue must be a non-negative safe integer number of centimes');
  if (!stockMovement || stockMovement.type !== 'SALE_OUT') throw new Error('a SALE_OUT stock movement is required');
  if (stockMovement.valuationStatus !== 'VALUED' || !Number.isSafeInteger(stockMovement.originalSaleCostCentimes) || stockMovement.originalSaleCostCentimes < 0) {
    return Object.freeze({ valuationStatus:'MISSING', revenueCentimes:lineRevenueCentimes, costCentimes:null, profitCentimes:null, profitReportable:false });
  }
  return Object.freeze({ valuationStatus:'VALUED', revenueCentimes:lineRevenueCentimes, costCentimes:stockMovement.originalSaleCostCentimes, profitCentimes:lineRevenueCentimes-stockMovement.originalSaleCostCentimes, profitReportable:true });
}
function buildSaleProfitReport(invoice, stockMovements) {
  if (!invoice || typeof invoice !== 'object' || !Array.isArray(invoice.items)) throw new Error('a posted sales invoice with items is required');
  if (!Array.isArray(stockMovements)) throw new Error('stock movements must be an array');
  const rows = invoice.items.map(item => {
    const productId = String(item.productId ?? '');
    if (!productId) throw new Error('invoice item productId is missing');
    const matches = stockMovements.filter(m => m && m.type === 'SALE_OUT' && String(m.referenceId) === String(invoice.id) && String(m.productId) === productId);
    if (matches.length > 1) throw new Error('sale cost movement is ambiguous for product ' + productId);
    const movement = matches[0] || { type:'SALE_OUT', valuationStatus:'MISSING', originalSaleCostCentimes:null };
    const revenue = Number.isSafeInteger(item.netLineTotalCentimes) ? item.netLineTotalCentimes : moneyToCentimes(item.total, 'invoice line revenue');
    return { productId, ...calculateSaleLineProfit(revenue, movement) };
  });
  const complete = rows.every(row => row.valuationStatus === 'VALUED');
  const revenueCentimes = rows.reduce((sum,row)=>sum+row.revenueCentimes,0);
  const knownCostCentimes = rows.reduce((sum,row)=>sum+(row.costCentimes ?? 0),0);
  const knownProfitCentimes = rows.filter(row=>row.profitCentimes!==null).reduce((sum,row)=>sum+row.profitCentimes,0);
  return Object.freeze({ invoiceId:String(invoice.id), lineCount:rows.length, valuationComplete:complete, revenueCentimes, knownCostCentimes, knownProfitCentimes, profitCentimes:complete?knownProfitCentimes:null, unvaluedLineCount:rows.filter(row=>!row.profitReportable).length, lines:rows });
}
function createSaleInvoiceHandler({ db, getUser, FieldValue, HttpsError, ReverseLedger, now = Date.now }) {
  const fail=(code,message)=>{ throw new HttpsError(code,message); };
  const mapError=error=>{
    if(error instanceof HttpsError)return error;
    const message=String(error&&error.message||'Sale invoice posting failed');
    const code=/permission|grant|disabled|scope/i.test(message)?'permission-denied':
      /duplicate|already|operationId/i.test(message)?'already-exists':
      /missing|required|invalid|exceed|underflow|insufficient|malformed|ambiguous|reconciled|not OPEN|customer|warehouse|product|stock|discount|invoice/i.test(message)?'failed-precondition':'internal';
    return new HttpsError(code,message.slice(0,400));
  };
  return async request=>{
    if(!request.auth||!request.auth.uid)fail('unauthenticated','A verified Firebase user session is required.');
    if(!request.app)fail('failed-precondition','A valid Firebase App Check token is required.');
    if(request.data&&typeof request.data==='object'&&(own(request.data,'tenantId')||own(request.data,'storeId')))fail('permission-denied','Client-supplied tenant/store scope is not trusted.');
    let normalized;
    try{normalized=SharedApplicationCore.normalizeRequest(request.data,normalizeSaleRequest);}
    catch(error){fail('invalid-argument',String(error.message||error).slice(0,300));}
    const uid=request.auth.uid;
    const authUser=await getUser(uid);
    if(authUser.disabled)fail('permission-denied','Firebase account is disabled.');
    const digest=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
    const hash=SharedApplicationCore.requestHash(normalized,digest);
    // Deterministic identifiers are derived before runTransaction, so SDK retries cannot create new IDs.
    const idFor=(kind,extra='')=>kind+'-'+digest(uid+':'+normalized.operationId+':'+extra).slice(0,28);
    const ids={
      invoiceId:idFor('INV'), paymentMovementId:idFor('SALE-PAY'),
      clientDebitId:idFor('CL-DEBIT'),clientReceiptId:idFor('CL-RECEIPT'),
      allocationId:idFor('ALLOC'),
      stockMovementIds:Object.fromEntries(normalized.lines.map(line=>[line.productId,idFor('SALE-STOCK',line.productId)]))
    };
    const grantRef=db.collection('reverseLedgerGrants').doc(uid);
    const periodRef=db.collection('financialPeriods').doc(normalized.periodId);
    const snapshotRef=db.collection('users').doc(uid).collection('snapshots').doc('latest');
    const operationRef=db.collection('reverseLedgerOperations').doc(normalized.operationId);
    try{
      return await db.runTransaction(async transaction=>{
        const [snapshotSnap,grantSnap,periodSnap,operationSnap]=await transaction.getAll(snapshotRef,grantRef,periodRef,operationRef);
        const nowMs=Number(await now());
        if(!Number.isSafeInteger(nowMs)||nowMs<=0)fail('internal','INVALID_RETRY_CLOCK_READING');
        const prior=operationSnap.exists?operationSnap.data():null;
        let idem;
        try{idem=SharedApplicationCore.resolveIdempotency(prior,{uid,requestHash:hash,operationType:'SALE_INVOICE'});}
        catch(error){fail('already-exists',String(error.message||error));}
        if(idem.replay)return idem.result;
        if(idem.previous)fail('already-exists','operationId is already reserved by another operation.');
        if(!snapshotSnap.exists||typeof snapshotSnap.get('payload')!=='string')fail('failed-precondition','A valid cloud snapshot is required before sale posting.');
        if(!grantSnap.exists)fail('permission-denied','No trusted financial authorization grant exists.');
        if(!periodSnap.exists||periodSnap.get('status')!=='OPEN')fail('failed-precondition','The requested financial period is not OPEN.');
        const grant=grantSnap.data();
        if(grant.uid!==uid||String(grant.status||(grant.active===true?'active':'')).toLowerCase()!=='active'||grant.schemaVersion!==1||
          !Array.isArray(grant.permissions)||!grant.permissions.includes(PERMISSIONS.SALE_INVOICE_POST))fail('permission-denied','An active sale-invoice posting grant is required.');
        if(normalized.discountCentimes>0&&!grant.permissions.includes(PERMISSIONS.SALE_DISCOUNT_APPROVE))fail('permission-denied','An explicit sale-discount approval permission is required.');
        const payload=snapshotSnap.get('payload');
        if(Buffer.byteLength(payload,'utf8')>MAX_SNAPSHOT_BYTES)fail('resource-exhausted','Cloud snapshot exceeds the 700 KiB transaction safety limit.');
        let state;try{state=JSON.parse(payload);}catch(_){fail('failed-precondition','Cloud snapshot payload is not valid JSON.');}
        if(!state||typeof state!=='object'||Array.isArray(state))fail('failed-precondition','Cloud snapshot payload is malformed.');
        for(const name of ['products','invoices','warehouses'])if(!Array.isArray(state[name]))fail('failed-precondition',name+' collection is missing or malformed.');
        for(const name of ['products','invoices','warehouses','customers','clientMovements','settlementAllocations','stockMovements','cashMovements','bankMovements'])
          if(state[name]!==undefined&&!Array.isArray(state[name]))fail('failed-precondition',name+' collection is malformed.');
        state.currentUser={id:uid,name:authUser.displayName||uid};
        const warehouse=(state.warehouses||[]).find(row=>row&&String(row.id)===normalized.warehouseId);
        if(!warehouse)fail('failed-precondition','Warehouse is missing from trusted snapshot.');
        try{SharedApplicationCore.authorizeFinancialScope({uid,grant,action:PERMISSIONS.SALE_INVOICE_POST,resource:{...warehouse,storeId:warehouse.storeId||state.storeId||warehouse.id},state},authorizeFinancialScope);}
        catch(error){fail('permission-denied',String(error.message||error));}
        if(normalized.customerId){
          const customer=(state.customers||[]).find(row=>row&&String(row.id)===normalized.customerId);
          if(!customer)fail('failed-precondition','Customer is missing from trusted snapshot.');
          try{SharedApplicationCore.authorizeFinancialScope({uid,grant,action:PERMISSIONS.SALE_INVOICE_POST,resource:customer,state},authorizeFinancialScope);}
          catch(error){fail('permission-denied',String(error.message||error));}
        }
        const nextState=JSON.parse(JSON.stringify(state));
        let posted;
        try{
          posted=buildSalePosting(nextState,normalized,ids,new Date(nowMs).toISOString());
          if(normalized.customerId)ReverseLedger.validateReverseLedgerParity(nextState);
        }catch(error){throw error;}
        const nextPayload=JSON.stringify(nextState);
        if(Buffer.byteLength(nextPayload,'utf8')>MAX_SNAPSHOT_BYTES)fail('resource-exhausted','Updated snapshot exceeds the 700 KiB transaction safety limit.');
        const result={ok:true,operationId:normalized.operationId,status:'POSTED',invoice:posted.invoice,stockMovementCount:posted.stockMovements.length};
        transaction.update(snapshotRef,{payload:nextPayload,updatedAt:FieldValue.serverTimestamp(),lastSaleInvoiceOperationId:normalized.operationId});
        transaction.create(operationRef,SharedApplicationCore.buildOperationRecord({
          ownerUid:uid,operationId:normalized.operationId,operationType:'SALE_INVOICE',requestHash:hash,
          status:'POSTED',result,periodId:normalized.periodId,invoiceId:ids.invoiceId,
          stockMovementIds:posted.stockMovements.map(row=>row.id),schemaVersion:1,
          postedAt:FieldValue.serverTimestamp(),createdAt:FieldValue.serverTimestamp()
        }));
        return result;
      },{maxAttempts:5});
    }catch(error){throw mapError(error);}
  };
}
module.exports=Object.freeze({moneyToCentimes,decimalMicroUnits,normalizeSaleRequest,resolveUnitPrice,allocateDiscount,buildSalePosting,calculateSaleLineProfit,buildSaleProfitReport,createSaleInvoiceHandler});
