(function (root) {
  'use strict';

  function parseMoneyCentimes(value) {
    if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
    const match = /^(0|[1-9][0-9]*)(?:[.,]([0-9]{1,2}))?$/.exec(String(value).trim());
    if (!match) return null;
    const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
    return cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : null;
  }

  function snapshotInvoiceSettlement(invoice, allocations, returns) {
    const invalid = reason => ({ valid: false, reason: reason });
    if (!invoice || typeof invoice !== 'object' || Array.isArray(invoice) ||
        invoice.id === undefined || invoice.id === null || String(invoice.id).trim() === '' ||
        !Array.isArray(allocations) || !Array.isArray(returns)) return invalid('INVALID_SOURCE');
    const total = parseMoneyCentimes(invoice.total);
    const paid = parseMoneyCentimes(invoice.paid);
    const originalRemaining = parseMoneyCentimes(invoice.remaining);
    if (![total, paid, originalRemaining].every(Number.isSafeInteger) ||
        total <= 0 || paid < 0 || originalRemaining < 0 ||
        BigInt(paid) + BigInt(originalRemaining) !== BigInt(total)) return invalid('INVALID_INVOICE_BALANCE');

    let laterCollected = 0n;
    for (const row of allocations) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
      if (row.partyType !== 'customer' || row.invoiceType !== 'sales_invoice' ||
          String(row.invoiceId == null ? '' : row.invoiceId) !== String(invoice.id) ||
          row.sourceMovementType !== 'customer_debt') continue;
      if (!Number.isSafeInteger(row.amountCentimes) || row.amountCentimes <= 0 ||
          row.sourceMovementId === undefined || row.sourceMovementId === null || String(row.sourceMovementId).trim() === '')
        return invalid('INVALID_SETTLEMENT_ALLOCATION');
      laterCollected += BigInt(row.amountCentimes);
      if (laterCollected > BigInt(Number.MAX_SAFE_INTEGER)) return invalid('SETTLEMENT_OVERFLOW');
    }

    let returnDebtReduction = 0n;
    let returnTotalCentimes = 0n;
    let returnCashRefund = 0n;
    let returnCustomerCredit = 0n;
    for (const row of returns) {
      if (!row || typeof row !== 'object' || Array.isArray(row) ||
          row.status !== 'POSTED' || row.returnType !== 'SALE_RETURN' ||
          row.originalInvoiceType !== 'sales_invoice' ||
          String(row.originalInvoiceId == null ? '' : row.originalInvoiceId) !== String(invoice.id)) continue;
      const returnTotal = Number.isSafeInteger(row.totalCentimes) && row.totalCentimes >= 0
        ? row.totalCentimes : parseMoneyCentimes(row.total);
      const debtReduction = row.debtReductionCentimes;
      const cashRefund = row.cashRefundCentimes;
      const customerCredit = row.customerCreditCentimes;
      const supplierCredit = row.supplierCreditCentimes;
      if (!Number.isSafeInteger(returnTotal) || returnTotal < 0 ||
          !Number.isSafeInteger(debtReduction) || debtReduction < 0 ||
          !Number.isSafeInteger(cashRefund) || cashRefund < 0 ||
          !Number.isSafeInteger(customerCredit) || customerCredit < 0 ||
          !Number.isSafeInteger(supplierCredit) || supplierCredit !== 0 ||
          BigInt(debtReduction) + BigInt(cashRefund) + BigInt(customerCredit) !== BigInt(returnTotal))
        return invalid('INVALID_RETURN_SETTLEMENT_SPLIT');
      returnTotalCentimes += BigInt(returnTotal);
      returnDebtReduction += BigInt(debtReduction);
      returnCashRefund += BigInt(cashRefund);
      returnCustomerCredit += BigInt(customerCredit);
      if ([returnTotalCentimes,returnDebtReduction,returnCashRefund,returnCustomerCredit]
        .some(value => value > BigInt(Number.MAX_SAFE_INTEGER))) return invalid('RETURN_SETTLEMENT_OVERFLOW');
    }

    const collected = BigInt(paid) + laterCollected;
    const outstanding = BigInt(originalRemaining) - laterCollected - returnDebtReduction;
    if (collected > BigInt(total) || outstanding < 0n ||
        collected + outstanding + returnDebtReduction !== BigInt(total))
      return invalid('SETTLEMENT_EXCEEDS_INVOICE_BALANCE');
    return {
      valid: true,
      totalCentimes: total,
      paidAtIssueCentimes: paid,
      laterCollectedCentimes: Number(laterCollected),
      collectedCentimes: Number(collected),
      returnCentimes: Number(returnTotalCentimes),
      returnDebtReductionCentimes: Number(returnDebtReduction),
      cashRefundCentimes: Number(returnCashRefund),
      customerCreditCentimes: Number(returnCustomerCredit),
      outstandingCentimes: Number(outstanding),
      status: outstanding === 0n
        ? (returnDebtReduction > 0n && collected < BigInt(total) ? 'مغلق بمرتجع' : 'خالص')
        : (collected > 0n ? 'جزئي' : 'آجل')
    };
  }

  function parseStoredCentimes(value) {
    if (Number.isSafeInteger(value) && value >= 0) return value;
    if (typeof value === 'string' && /^[0-9]+$/.test(value.trim())) {
      const parsed = Number(value.trim());
      return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
    }
    return null;
  }

  function optionalInvoiceAmountSummary(invoices, fields) {
    let total = 0n;
    let presentCount = 0;
    let invalidCount = 0;
    for (const invoice of invoices) {
      if (!invoice || typeof invoice !== 'object') continue;
      let selected = null;
      for (const field of fields) {
        if (!Object.prototype.hasOwnProperty.call(invoice, field) ||
            invoice[field] === undefined || invoice[field] === null || invoice[field] === '') continue;
        const cents = /Centimes$/i.test(field)
          ? parseStoredCentimes(invoice[field])
          : parseMoneyCentimes(invoice[field]);
        selected = { valid: Number.isSafeInteger(cents) && cents >= 0, centimes: cents };
        break;
      }
      if (!selected) continue;
      presentCount++;
      if (!selected.valid) invalidCount++;
      else total += BigInt(selected.centimes);
    }
    const totalCentimes = total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : null;
    if (totalCentimes === null && presentCount > 0) invalidCount++;
    return { presentCount:presentCount, invalidCount:invalidCount, totalCentimes:totalCentimes };
  }

  function buildSalesReportTotals(invoices, allocations, returns) {
    if (!Array.isArray(invoices) || !Array.isArray(allocations) || !Array.isArray(returns))
      return { valid: false, invalidInvoiceCount: 0, invalidReturnCount: 0, invalidAllocationCount: 0 };
    let invoiceTotal = 0n;
    let grossSales = 0n;
    let collected = 0n;
    let initialPaid = 0n;
    let outstanding = 0n;
    let discounts = 0n;
    let legacyInvoiceCount = 0;
    let invalidInvoiceCount = 0;
    const invalidInvoiceDetails = [];
    for (const invoice of invoices) {
      const snapshot = snapshotInvoiceSettlement(invoice, allocations, returns);
      const discount = invoice && (invoice.discount === undefined || invoice.discount === null || invoice.discount === '')
        ? 0 : parseMoneyCentimes(invoice.discount);
      const subtotal = invoice && invoice.subtotalCentimes !== undefined && invoice.subtotalCentimes !== null
        ? parseStoredCentimes(invoice.subtotalCentimes)
        : invoice && invoice.subtotal !== undefined && invoice.subtotal !== null && invoice.subtotal !== ''
          ? parseMoneyCentimes(invoice.subtotal)
          : (snapshot.valid && Number.isSafeInteger(discount) ? snapshot.totalCentimes + discount : null);
      const invalidReason = !snapshot.valid ? snapshot.reason :
        !Number.isSafeInteger(discount) || discount < 0 ||
        !Number.isSafeInteger(subtotal) || subtotal < 0
          ? 'INVALID_INVOICE_AMOUNT' :
        subtotal - discount !== snapshot.totalCentimes
          ? 'INVOICE_SUBTOTAL_DISCOUNT_MISMATCH' : null;
      if (invalidReason) {
        invalidInvoiceCount++;
        invalidInvoiceDetails.push({ id: String(invoice && invoice.id != null ? invoice.id : 'UNKNOWN'), reason: invalidReason });
        continue;
      }
      invoiceTotal += BigInt(snapshot.totalCentimes);
      grossSales += BigInt(subtotal);
      collected += BigInt(snapshot.collectedCentimes);
      initialPaid += BigInt(snapshot.paidAtIssueCentimes);
      outstanding += BigInt(snapshot.outstandingCentimes);
      discounts += BigInt(discount);
      if (Number(invoice.invoiceLedgerVersion) === 1) legacyInvoiceCount++;
    }

    let periodAllocationTotal = 0n;
    let invalidAllocationCount = 0;
    for (const row of allocations) {
      if (!row || row.partyType !== 'customer' || row.invoiceType !== 'sales_invoice' ||
          row.sourceMovementType !== 'customer_debt') continue;
      if (!Number.isSafeInteger(row.amountCentimes) || row.amountCentimes <= 0 ||
          row.sourceMovementId === undefined || row.sourceMovementId === null ||
          String(row.sourceMovementId).trim() === '') {
        invalidAllocationCount++;
        continue;
      }
      periodAllocationTotal += BigInt(row.amountCentimes);
    }

    let returnTotal = 0n;
    let cashRefundTotal = 0n;
    let customerCreditTotal = 0n;
    let invalidReturnCount = 0;
    for (const row of returns) {
      if (!row || row.status !== 'POSTED' || row.returnType !== 'SALE_RETURN' ||
          row.originalInvoiceType !== 'sales_invoice') continue;
      const cents = Number.isSafeInteger(row.totalCentimes) && row.totalCentimes >= 0
        ? row.totalCentimes : parseMoneyCentimes(row.total);
      const debtReduction = row.debtReductionCentimes;
      const cashRefund = row.cashRefundCentimes;
      const customerCredit = row.customerCreditCentimes;
      const supplierCredit = row.supplierCreditCentimes;
      if (!Number.isSafeInteger(cents) || cents < 0 ||
          !Number.isSafeInteger(debtReduction) || debtReduction < 0 ||
          !Number.isSafeInteger(cashRefund) || cashRefund < 0 ||
          !Number.isSafeInteger(customerCredit) || customerCredit < 0 ||
          !Number.isSafeInteger(supplierCredit) || supplierCredit !== 0 ||
          BigInt(debtReduction) + BigInt(cashRefund) + BigInt(customerCredit) !== BigInt(cents) ||
          row.originalInvoiceId === undefined || row.originalInvoiceId === null ||
          String(row.originalInvoiceId).trim() === '') {
        invalidReturnCount++;
        if (Number.isSafeInteger(cents) && cents >= 0) returnTotal += BigInt(cents);
        if (Number.isSafeInteger(cashRefund) && cashRefund >= 0) cashRefundTotal += BigInt(cashRefund);
        if (Number.isSafeInteger(customerCredit) && customerCredit >= 0) customerCreditTotal += BigInt(customerCredit);
        continue;
      }
      returnTotal += BigInt(cents);
      cashRefundTotal += BigInt(cashRefund);
      customerCreditTotal += BigInt(customerCredit);
    }
    const safe = value => value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= 0n ? Number(value) : null;
    const safeSigned = value => value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
    const invoiceTotalCentimes = safe(invoiceTotal);
    const grossSalesCentimes = safe(grossSales);
    const returnCentimes = safe(returnTotal);
    const netSalesCentimes = invoiceTotalCentimes === null || returnCentimes === null
      ? null : invoiceTotalCentimes - returnCentimes;
    const periodCollectionsCentimes = safe(initialPaid + periodAllocationTotal);
    const cashRefundCentimes = safe(cashRefundTotal);
    const customerCreditCentimes = safe(customerCreditTotal);
    const netCollectionsCentimes = safeSigned(initialPaid + periodAllocationTotal - cashRefundTotal);
    return {
      valid: invalidInvoiceCount === 0 && invalidReturnCount === 0 && invalidAllocationCount === 0 &&
        invoiceTotalCentimes !== null && grossSalesCentimes !== null && returnCentimes !== null &&
        periodCollectionsCentimes !== null && cashRefundCentimes !== null && customerCreditCentimes !== null &&
        netCollectionsCentimes !== null && safe(collected) !== null &&
        safe(outstanding) !== null && safe(discounts) !== null,
      invoiceCount: invoices.length,
      validInvoiceCount: invoices.length - invalidInvoiceCount,
      invalidInvoiceCount: invalidInvoiceCount,
      invalidInvoiceDetails: invalidInvoiceDetails,
      invalidReturnCount: invalidReturnCount,
      invalidAllocationCount: invalidAllocationCount,
      legacyInvoiceCount: legacyInvoiceCount,
      grossSalesCentimes: grossSalesCentimes,
      invoiceTotalCentimes: invoiceTotalCentimes,
      collectedCentimes: safe(collected),
      periodCollectionsCentimes: periodCollectionsCentimes,
      outstandingCentimes: safe(outstanding),
      discountCentimes: safe(discounts),
      returnCentimes: returnCentimes,
      cashRefundCentimes: cashRefundCentimes,
      customerCreditCentimes: customerCreditCentimes,
      netCollectionsCentimes: netCollectionsCentimes,
      netSalesCentimes: netSalesCentimes
    };
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function formatCentimes(value) {
    if (!Number.isSafeInteger(value)) return 'غير صالح';
    const cents = BigInt(value);
    const negative = cents < 0n;
    const absolute = negative ? -cents : cents;
    const whole = (absolute / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const fraction = (absolute % 100n).toString().padStart(2, '0');
    return (negative ? '−' : '') + whole + ',' + fraction + ' د.ج';
  }


  function formatBigIntCentimes(value) {
    if (typeof value !== 'bigint') return 'غير مكتمل';
    const negative = value < 0n;
    const absolute = negative ? -value : value;
    const whole = (absolute / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const fraction = (absolute % 100n).toString().padStart(2, '0');
    return (negative ? '−' : '') + whole + ',' + fraction + ' د.ج';
  }

  function getAppData() {
    if (typeof root.__ANAS_GET_APP_DATA__ === 'function') return root.__ANAS_GET_APP_DATA__();
    return root.AppData && typeof root.AppData === 'object' ? root.AppData : null;
  }

  function isInReportRange(row, keys) {
    return typeof root.reportItemInRange === 'function' ? root.reportItemInRange(row, keys) : true;
  }

  function renderSalesReport(title) {
    const data = getAppData();
    if (!data || typeof data !== 'object') return;
    const invoices = typeof root.getReportApprovedInvoices === 'function'
      ? root.getReportApprovedInvoices()
      : (Array.isArray(data.invoices) ? data.invoices.filter(invoice => invoice &&
        invoice.cancelled !== true && invoice.reversed !== true && invoice.approved !== false) : []);
    const allocations = (Array.isArray(data.settlementAllocations) ? data.settlementAllocations : [])
      .filter(row => isInReportRange(row, ['createdAt','date','timestamp']));
    const returns = (Array.isArray(data.returns) ? data.returns : [])
      .filter(row => isInReportRange(row, ['createdAt', 'date', 'timestamp']));
    const totals = buildSalesReportTotals(invoices, allocations, returns);
    const money = formatCentimes;
    const taxSummary = optionalInvoiceAmountSummary(invoices,
      ['taxAmountCentimes','taxCentimes','vatCentimes','taxAmount','vatAmount']);
    const feeSummary = optionalInvoiceAmountSummary(invoices,
      ['feeAmountCentimes','feesAmountCentimes','feesCentimes','feeCentimes','feeAmount','feesAmount']);
    const optionalAmountLabel = summary => invoices.length === 0 ? '—' :
      summary.presentCount === 0 ? 'غير مسجل' :
      summary.invalidCount > 0 || summary.totalCentimes === null ? 'يحتاج مطابقة' : money(summary.totalCentimes);
    let profit = null;
    try {
      if (typeof root.anasCalculateNetProfitCents === 'function') {
        profit = root.anasCalculateNetProfitCents({
          invoices: Array.isArray(data.invoices) ? data.invoices : [],
          returns: Array.isArray(data.returns) ? data.returns : [],
          fleetState: data.anasFleetState || null,
          expenses: Array.isArray(data.expenses) ? data.expenses : [],
          inRange: (row, keys) => isInReportRange(row, keys)
        });
      }
    } catch (_) { profit = null; }
    const profitValuesValid = profit && typeof profit.cogsCents === 'bigint' &&
      typeof profit.restoredCostCents === 'bigint' && typeof profit.confirmedSalesCents === 'bigint' &&
      typeof profit.returnsCents === 'bigint' && typeof profit.netProfitCents === 'bigint';
    const profitComplete = !!profitValuesValid && Number(profit.incompleteCostLines || 0) === 0 &&
      Number(profit.invalidRows || 0) === 0;
    const netCogs = profitValuesValid ? profit.cogsCents - profit.restoredCostCents : null;
    const grossProfit = profitComplete ? profit.confirmedSalesCents - profit.returnsCents - netCogs : null;
    const cards = [
      ['عدد الفواتير', String(totals.invoiceCount)],
      ['المبيعات قبل الخصم', money(totals.grossSalesCentimes)],
      ['إجمالي الفواتير بعد الخصم', money(totals.invoiceTotalCentimes)],
      ['الخصومات', money(totals.discountCentimes)],
      ['الضرائب المسجلة', optionalAmountLabel(taxSummary)],
      ['الرسوم المسجلة', optionalAmountLabel(feeSummary)],
      ['المرتجعات', money(totals.returnCentimes)],
      ['المبالغ المستردة نقداً', money(totals.cashRefundCentimes)],
      ['رصيد دائن للعملاء', money(totals.customerCreditCentimes)],
      ['صافي المبيعات', money(totals.netSalesCentimes)],
      ['المحصل على فواتير الفترة', money(totals.collectedCentimes)],
      ['تحصيلات الفترة من جميع الفواتير', money(totals.periodCollectionsCentimes)],
      ['صافي التحصيل بعد الاستردادات النقدية', money(totals.netCollectionsCentimes)],
      ['المتبقي على فواتير الفترة', money(totals.outstandingCentimes)],
      ['فواتير V1', String(totals.legacyInvoiceCount)],
      ['تكلفة البضاعة المباعة', profitComplete ? formatBigIntCentimes(netCogs) : 'غير مكتمل'],
      ['مجمل الربح', profitComplete ? formatBigIntCentimes(grossProfit) : 'غير مكتمل'],
      ['صافي الربح بعد مصاريف النقل', profitComplete ? formatBigIntCentimes(profit.netProfitCents) : 'غير مكتمل']
    ];
    const summary = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px;margin-bottom:12px;">' +
      cards.map(([label, value]) => '<div style="min-width:0;padding:10px;border:1px solid var(--mp-border,#cbd5e1);border-radius:9px;background:var(--mp-card-bg,#fff);color:var(--mp-text-dark,#0f172a);"><small style="color:var(--mp-text-muted,#64748b)">' +
        escapeHtml(label) + '</small><div style="font-weight:900;margin-top:4px;overflow-wrap:anywhere">' +
        escapeHtml(value) + '</div></div>').join('') + '</div>';
    const rows = invoices.map(invoice => {
      const settlement = snapshotInvoiceSettlement(invoice, allocations, returns);
      const date = invoice.date || invoice.createdAt || invoice.invoiceDate || '—';
      const customer = invoice.customer || invoice.customerObj && invoice.customerObj.name || 'عميل نقدي';
      return '<tr style="border-bottom:1px solid var(--mp-border,#e2e8f0)"><td>' + escapeHtml(invoice.id || '—') +
        '</td><td>' + escapeHtml(date) + '</td><td>' + escapeHtml(customer) +
        '</td><td>' + escapeHtml(settlement.valid ? money(settlement.totalCentimes) : 'غير صالح') +
        '</td><td>' + escapeHtml(settlement.valid ? money(settlement.collectedCentimes) : 'غير صالح') +
        '</td><td>' + escapeHtml(settlement.valid ? money(settlement.outstandingCentimes) : 'غير صالح') +
        '</td><td>' + escapeHtml(settlement.valid ? settlement.status : 'تحتاج مطابقة') + '</td></tr>';
    }).join('');
    const table = invoices.length
      ? '<div style="max-height:360px;overflow:auto;"><table style="width:100%;border-collapse:collapse;font-size:12px;text-align:center;color:var(--mp-text-dark,#0f172a);"><thead><tr style="background:var(--mp-table-head,#f1f5f9)"><th>رقم الفاتورة</th><th>التاريخ</th><th>العميل</th><th>الإجمالي</th><th>المحصل</th><th>المتبقي بعد تسويات الفترة</th><th>الحالة</th></tr></thead><tbody>' + rows +
        '</tbody></table></div>'
      : '<p style="text-align:center;color:var(--mp-text-muted,#64748b)">لا توجد فواتير ضمن الفترة المحددة.</p>';
    const integrity = !totals.valid
      ? '<p role="alert" style="color:#b91c1c;font-weight:700">تنبيه مطابقة: ' + totals.invalidInvoiceCount +
        ' فاتورة و' + totals.invalidReturnCount + ' مرتجعاً و' + totals.invalidAllocationCount +
        ' تخصيص تحصيل تحتوي على بيانات غير صالحة؛ لم تُحوّل القيم التالفة إلى أصفار.</p>'
      : '<p style="color:var(--mp-text-muted,#64748b);font-size:12px">يفصل التقرير بين التحصيل على فواتير الفترة والتحصيلات التي حدثت في الفترة على جميع الفواتير.</p>';
    const taxFeeIntegrity = invoices.length > 0 &&
      (taxSummary.presentCount < invoices.length || feeSummary.presentCount < invoices.length ||
       taxSummary.invalidCount > 0 || feeSummary.invalidCount > 0)
      ? '<p role="alert" style="color:#b45309;font-weight:700">تنبيه ضرائب ورسوم: حقول المبالغ الضريبية والرسوم غير مسجلة أو غير مكتملة لبعض الفواتير؛ لا تُعامل القيم غير المسجلة كصفر ولا تفترض أنها مشمولة في الإجمالي.</p>' : '';
    const legacyIntegrity = totals.legacyInvoiceCount > 0
      ? '<p role="alert" style="color:#b45309;font-weight:700">تنبيه مسار دفتر الأستاذ: ' + totals.legacyInvoiceCount +
        ' فاتورة تحمل invoiceLedgerVersion=1؛ يلزم تدقيقها ضمن مسار V1 وعدم افتراض أنها اجتازت مطابقة V2.</p>' : '';
    const profitIntegrity = !profitComplete
      ? '<p role="alert" style="color:#b45309;font-weight:700">تنبيه تكلفة وربحية: تعذر اعتماد تكلفة البضاعة أو الربح كاملاً؛ عدد أسطر التكلفة الناقصة: ' +
        escapeHtml(profit && Number.isSafeInteger(profit.incompleteCostLines) ? profit.incompleteCostLines : 'غير محدد') +
        '، وعدد السجلات غير الصالحة: ' + escapeHtml(profit && Number.isSafeInteger(profit.invalidRows) ? profit.invalidRows : 'غير محدد') +
        '. راجع تكاليف الشراء والمرتجعات قبل اعتماد هامش الربح.</p>' : '';
    const content = root.document && root.document.getElementById('customReportContent');
    if (content) content.innerHTML = summary + integrity + taxFeeIntegrity + legacyIntegrity + profitIntegrity + table;
  }


  const GROUPED_REPORT_TITLES = Object.freeze([
    'تقرير المبيعات اليومية','تقرير المبيعات الأسبوعية','تقرير المبيعات الشهرية','تقرير المبيعات السنوية',
    'تقرير المبيعات حسب المنتج','تقرير المبيعات حسب التصنيف','تقرير المبيعات حسب العميل',
    'تقرير المبيعات حسب المستخدم','تقرير المبيعات حسب المخزن','تقرير المبيعات حسب طريقة الدفع',
    'تقرير المنتجات الأكثر مبيعاً','تقرير المنتجات الأقل مبيعاً','تقرير مقارنة فترات المبيعات',
    'تقرير أداء نقاط البيع','تقرير بحركة سداد العملاء حسب طريقة الدفع'
  ]);

  function parseQuantityMicros(value) {
    if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
    const match = /^(0|[1-9][0-9]*)(?:[.,]([0-9]{1,6}))?$/.exec(String(value).trim());
    if (!match) return null;
    const units = BigInt(match[1]) * 1000000n + BigInt((match[2] || '').padEnd(6, '0'));
    return units <= BigInt(Number.MAX_SAFE_INTEGER) ? units : null;
  }

  function formatQuantityMicros(value) {
    if (typeof value !== 'bigint') return 'غير صالح';
    const negative = value < 0n;
    const absolute = negative ? -value : value;
    const whole = (absolute / 1000000n).toString();
    const fraction = (absolute % 1000000n).toString().padStart(6, '0').replace(/0+$/, '');
    return (negative ? '−' : '') + whole + (fraction ? ',' + fraction : '');
  }

  function parseInvoiceDate(invoice) {
    const raw = invoice && (invoice.createdAt || invoice.timestamp || invoice.date || invoice.invoiceDate);
    if (!raw) return null;
    const normalized = [8206,8207,8234,8235,8236,8237,8238].reduce(
      (text, code) => text.split(String.fromCharCode(code)).join(''), String(raw))
      .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))
      .replace(/[۰-۹]/g, ch => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)));
    let date = new Date(normalized);
    if (Number.isNaN(date.getTime()) && typeof root.reportParseDate === 'function') date = root.reportParseDate(normalized);
    return date && !Number.isNaN(date.getTime()) ? date : null;
  }

  function dateGroupKey(invoice, mode) {
    const date = parseInvoiceDate(invoice);
    if (!date) return 'تاريخ غير صالح';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    if (mode === 'day') return year + '-' + month + '-' + day;
    if (mode === 'month') return year + '-' + month;
    if (mode === 'year') return String(year);
    const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return 'أسبوع يبدأ ' + monday.getFullYear() + '-' +
      String(monday.getMonth() + 1).padStart(2, '0') + '-' +
      String(monday.getDate()).padStart(2, '0');
  }

  function paymentChannelLabel(value) {
    const key = String(value || '').trim().toLowerCase();
    const labels = {
      cash:'نقداً', bank:'بنك', bank_transfer:'تحويل بنكي', transfer:'تحويل بنكي', unknown:'طريقة غير محددة', unlinked:'تحصيل غير مربوط',
      cheque:'شيك', check:'شيك', card:'بطاقة', credit_card:'بطاقة',
      pos:'نقطة بيع', wallet:'محفظة إلكترونية', other:'أخرى'
    };
    return labels[key] || String(value || 'طريقة غير محددة');
  }

  function getProductRecord(item, data) {
    const id = item && (item.id || item.productId || item.product_id);
    return (Array.isArray(data.products) ? data.products : []).find(product =>
      product && id !== undefined && String(product.id) === String(id)) || null;
  }

  function itemLineCentimes(item, qtyUnits) {
    const direct = parseMoneyCentimes(item && (item.totalCentimes !== undefined ? item.totalCentimes : item.total));
    if (direct !== null) return BigInt(direct);
    const price = parseMoneyCentimes(item && (item.priceCentimes !== undefined ? item.priceCentimes : item.price));
    if (price === null || typeof qtyUnits !== 'bigint') return null;
    return (BigInt(price) * qtyUnits + 500000n) / 1000000n;
  }

  function buildGroupedSalesRows(title, data, invoices, allocations, returns) {
    const map = new Map();
    let invalidInvoiceCount = 0;
    let invalidItemCount = 0;
    const add = (key, label, invoiceId, amount, collected, remaining, quantity) => {
      const stableKey = String(key || 'غير محدد');
      let group = map.get(stableKey);
      if (!group) {
        group = {key:stableKey,label:String(label || 'غير محدد'),invoiceIds:new Set(),
          totalCentimes:0n,collectedCentimes:0n,outstandingCentimes:0n,quantityMicros:0n};
        map.set(stableKey,group);
      }
      if (invoiceId !== undefined && invoiceId !== null) group.invoiceIds.add(String(invoiceId));
      if (typeof amount === 'bigint') group.totalCentimes += amount;
      if (typeof collected === 'bigint') group.collectedCentimes += collected;
      if (typeof remaining === 'bigint') group.outstandingCentimes += remaining;
      if (typeof quantity === 'bigint') group.quantityMicros += quantity;
    };
    const productMode = title === 'تقرير المبيعات حسب المنتج' ||
      title === 'تقرير المبيعات حسب التصنيف' ||
      title === 'تقرير المنتجات الأكثر مبيعاً' ||
      title === 'تقرير المنتجات الأقل مبيعاً';

    if (productMode) {
      for (const invoice of invoices) {
        if (!invoice || !Array.isArray(invoice.items)) { invalidInvoiceCount++; continue; }
        for (const item of invoice.items) {
          const quantity = parseQuantityMicros(item && (item.qty !== undefined ? item.qty : item.quantity));
          const lineTotal = itemLineCentimes(item, quantity);
          if (quantity === null || lineTotal === null) { invalidItemCount++; continue; }
          const product = getProductRecord(item, data);
          const productId = item.id || item.productId || item.product_id || item.name || 'غير محدد';
          const productName = item.name || item.productName || product && product.name || String(productId);
          const category = item.category || item.categoryName || item.cat || (product && (product.category || product.categoryName || product.cat)) || 'غير مصنف';
          const isCategory = title === 'تقرير المبيعات حسب التصنيف';
          const key = isCategory ? category : productId;
          const label = isCategory ? category : productName;
          add(key,label,invoice.id,lineTotal,0n,0n,quantity);
        }
      }
    } else if (title === 'تقرير بحركة سداد العملاء حسب طريقة الدفع') {
      const cashRows = Array.isArray(data.cashMovements) ? data.cashMovements : [];
      const bankRows = Array.isArray(data.bankMovements) ? data.bankMovements : [];
      const allMovements = cashRows.concat(bankRows);
      for (const allocation of allocations) {
        if (!allocation || allocation.partyType !== 'customer' || allocation.invoiceType !== 'sales_invoice' ||
            allocation.sourceMovementType !== 'customer_debt') continue;
        if (!Number.isSafeInteger(allocation.amountCentimes) || allocation.amountCentimes <= 0 ||
            allocation.sourceMovementId === undefined || allocation.sourceMovementId === null ||
            String(allocation.sourceMovementId).trim() === '') {
          invalidItemCount++;
          continue;
        }
        const source = allMovements.find(row => row && row.referenceType === 'customer_debt' &&
          String(row.id) === String(allocation.sourceMovementId));
        const channel = source
          ? (source.paymentChannel || source.method || source.paymentMethod || 'unknown')
          : 'unlinked';
        const amount = BigInt(allocation.amountCentimes);
        add(channel,paymentChannelLabel(channel),allocation.invoiceId,amount,amount,0n,0n);
      }
    } else if (title === 'تقرير المبيعات حسب طريقة الدفع') {
      const cashRows = Array.isArray(data.cashMovements) ? data.cashMovements : [];
      const bankRows = Array.isArray(data.bankMovements) ? data.bankMovements : [];
      const allMovements = cashRows.concat(bankRows);
      for (const invoice of invoices) {
        const snapshot = snapshotInvoiceSettlement(invoice,allocations,returns);
        if (!snapshot.valid) { invalidInvoiceCount++; continue; }
        const initialRows = allMovements.filter(row => row &&
          row.referenceType === 'sales_invoice' && String(row.referenceId) === String(invoice.id));
        for (const movement of initialRows) {
          const parsedAmount = Number.isSafeInteger(movement.amountCentimes) && movement.amountCentimes >= 0
            ? BigInt(movement.amountCentimes) : parseMoneyCentimes(movement.amount);
          const amount = typeof parsedAmount === 'bigint' ? parsedAmount
            : Number.isSafeInteger(parsedAmount) && parsedAmount >= 0 ? BigInt(parsedAmount) : null;
          if (amount === null) { invalidItemCount++; continue; }
          const channel = movement.paymentChannel || movement.method || movement.paymentMethod || 'unknown';
          add(channel,paymentChannelLabel(channel),invoice.id,amount,amount,0n,0n);
        }
        const debtAllocations = allocations.filter(row => row && row.partyType === 'customer' &&
          row.invoiceType === 'sales_invoice' && row.sourceMovementType === 'customer_debt' &&
          String(row.invoiceId) === String(invoice.id));
        for (const allocation of debtAllocations) {
          if (!Number.isSafeInteger(allocation.amountCentimes) || allocation.amountCentimes <= 0) {
            invalidItemCount++;
            continue;
          }
          const source = allMovements.find(row => row && row.referenceType === 'customer_debt' &&
            String(row.id) === String(allocation.sourceMovementId));
          const channel = source
            ? (source.paymentChannel || source.method || source.paymentMethod || 'طريقة غير محددة')
            : 'تحصيل غير مربوط';
          const amount = BigInt(allocation.amountCentimes);
          add(channel,paymentChannelLabel(channel),invoice.id,amount,amount,0n,0n);
        }
        if (!initialRows.length && snapshot.paidAtIssueCentimes > 0) {
          const amount = BigInt(snapshot.paidAtIssueCentimes);
          add('unknown','طريقة غير محددة',invoice.id,amount,amount,0n,0n);
        }
        if (snapshot.outstandingCentimes > 0) {
          add('credit','آجل / المتبقي',invoice.id,0n,0n,BigInt(snapshot.outstandingCentimes),0n);
        }
        if (!initialRows.length && !debtAllocations.length && snapshot.outstandingCentimes === 0) {
          add('unknown','طريقة غير محددة',invoice.id,0n,0n,0n,0n);
        }
      }
    } else {
      for (const invoice of invoices) {
        const snapshot = snapshotInvoiceSettlement(invoice,allocations,returns);
        if (!snapshot.valid) { invalidInvoiceCount++; continue; }
        let key = 'غير محدد';
        let label = 'غير محدد';
        if (title === 'تقرير المبيعات حسب العميل') {
          const customer = invoice.customerObj || {};
          key = customer.id || invoice.customerId || invoice.customer || 'cash-customer';
          label = customer.name || invoice.customer || 'عميل نقدي';
        } else if (title === 'تقرير المبيعات حسب المستخدم') {
          key = invoice.userId || invoice.userName || 'غير محدد';
          label = invoice.userName || invoice.userId || 'غير محدد';
        } else if (title === 'تقرير المبيعات حسب المخزن') {
          key = invoice.warehouseId || invoice.warehouseName || invoice.warehouse || 'غير محدد';
          label = invoice.warehouseName || invoice.warehouse || 'غير محدد';
        } else if (title === 'تقرير أداء نقاط البيع') {
          const user = invoice.userName || invoice.userId || 'مستخدم غير محدد';
          const warehouse = invoice.warehouseName || invoice.warehouse || 'مخزن غير محدد';
          const device = invoice.posId || invoice.deviceId || invoice.terminalId || 'نقطة بيع';
          key = String(user) + '|' + String(warehouse) + '|' + String(device);
          label = String(user) + ' — ' + String(warehouse) + ' — ' + String(device);
        } else {
          const mode = title === 'تقرير المبيعات اليومية' ? 'day' :
            title === 'تقرير المبيعات الأسبوعية' ? 'week' :
            title === 'تقرير المبيعات الشهرية' ? 'month' : 'year';
          key = dateGroupKey(invoice,mode);
          label = key;
        }
        add(key,label,invoice.id,BigInt(snapshot.totalCentimes),BigInt(snapshot.collectedCentimes),
          BigInt(snapshot.outstandingCentimes),0n);
      }
    }
    let rows = Array.from(map.values()).map(group => ({
      key:group.key,label:group.label,invoiceCount:group.invoiceIds.size,
      totalCentimes:group.totalCentimes,collectedCentimes:group.collectedCentimes,
      outstandingCentimes:group.outstandingCentimes,quantityMicros:group.quantityMicros
    }));
    if (title === 'تقرير المنتجات الأكثر مبيعاً') rows.sort((a,b)=>a.quantityMicros===b.quantityMicros?0:(a.quantityMicros>b.quantityMicros?-1:1));
    else if (title === 'تقرير المنتجات الأقل مبيعاً') rows.sort((a,b)=>a.quantityMicros===b.quantityMicros?0:(a.quantityMicros<b.quantityMicros?-1:1));
    else rows.sort((a,b)=>a.totalCentimes===b.totalCentimes?String(a.label).localeCompare(String(b.label)):(a.totalCentimes>b.totalCentimes?-1:1));
    return {rows:rows,invalidInvoiceCount:invalidInvoiceCount,invalidItemCount:invalidItemCount};
  }

  function inDateRange(row, from, to) {
    const date = parseInvoiceDate(row);
    if (!date) return false;
    const day = new Date(date.getFullYear(),date.getMonth(),date.getDate()).getTime();
    const start = from ? new Date(from + 'T00:00:00').getTime() : -Infinity;
    const end = to ? new Date(to + 'T23:59:59.999').getTime() : Infinity;
    return day >= start && day <= end;
  }

  function renderPeriodComparison(data) {
    const range = typeof root.getReportRange === 'function' ? root.getReportRange() : {};
    if (!range.from || !range.to) {
      const content = root.document && root.document.getElementById('customReportContent');
      if (content) content.innerHTML = '<p role="alert">حدد تاريخ البداية والنهاية لمقارنة فترتين متساويتين.</p>';
      return;
    }
    const start = new Date(range.from + 'T00:00:00');
    const end = new Date(range.to + 'T23:59:59.999');
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      const content = root.document && root.document.getElementById('customReportContent');
      if (content) content.innerHTML = '<p role="alert">نطاق التاريخ غير صالح للمقارنة.</p>';
      return;
    }
    const dayMs = 86400000;
    const days = Math.floor((new Date(start.getFullYear(),start.getMonth(),start.getDate()).getTime() -
      new Date(end.getFullYear(),end.getMonth(),end.getDate()).getTime()) / dayMs) * -1 + 1;
    const previousEnd = new Date(start.getTime() - dayMs);
    const previousStart = new Date(previousEnd.getTime() - (days - 1) * dayMs);
    const fromKey = date => date.getFullYear() + '-' + String(date.getMonth()+1).padStart(2,'0') + '-' + String(date.getDate()).padStart(2,'0');
    const allInvoices = Array.isArray(data.invoices) ? data.invoices.filter(invoice =>
      invoice && (typeof root.anasIsApprovedReportInvoice === 'function'
        ? root.anasIsApprovedReportInvoice(invoice)
        : invoice.cancelled !== true && invoice.reversed !== true && invoice.approved !== false &&
          String(invoice.status || '').toUpperCase() !== 'CANCELLED')) : [];
    const currentInvoices = allInvoices.filter(invoice=>inDateRange(invoice,range.from,range.to));
    const previousInvoices = allInvoices.filter(invoice=>inDateRange(invoice,fromKey(previousStart),fromKey(previousEnd)));
    const allAllocations = Array.isArray(data.settlementAllocations)?data.settlementAllocations:[];
    const allReturns = Array.isArray(data.returns)?data.returns:[];
    const currentAllocations = allAllocations.filter(row=>inDateRange(row,range.from,range.to));
    const previousAllocations = allAllocations.filter(row=>inDateRange(row,fromKey(previousStart),fromKey(previousEnd)));
    const currentReturns = allReturns.filter(row=>inDateRange(row,range.from,range.to));
    const previousReturns = allReturns.filter(row=>inDateRange(row,fromKey(previousStart),fromKey(previousEnd)));
    const current = buildSalesReportTotals(currentInvoices,currentAllocations,currentReturns);
    const previous = buildSalesReportTotals(previousInvoices,previousAllocations,previousReturns);
    const difference = current.netSalesCentimes === null || previous.netSalesCentimes === null
      ? null : current.netSalesCentimes - previous.netSalesCentimes;
    const percent = previous.netSalesCentimes === null || previous.netSalesCentimes === 0 || difference === null
      ? '—' : ((difference / previous.netSalesCentimes) * 100).toFixed(1) + '%';
    const content = root.document && root.document.getElementById('customReportContent');
    if (content) content.innerHTML = '<table style="width:100%;border-collapse:collapse;text-align:center"><thead><tr><th>الفترة</th><th>الفواتير</th><th>صافي المبيعات</th><th>المحصل</th><th>المتبقي</th></tr></thead><tbody>' +
      '<tr><td>الحالية</td><td>' + current.invoiceCount + '</td><td>' + formatCentimes(current.netSalesCentimes) +
      '</td><td>' + formatCentimes(current.collectedCentimes) + '</td><td>' + formatCentimes(current.outstandingCentimes) + '</td></tr>' +
      '<tr><td>السابقة (' + days + ' يوم)</td><td>' + previous.invoiceCount + '</td><td>' + formatCentimes(previous.netSalesCentimes) +
      '</td><td>' + formatCentimes(previous.collectedCentimes) + '</td><td>' + formatCentimes(previous.outstandingCentimes) + '</td></tr>' +
      '</tbody></table><p>الفرق في صافي المبيعات: ' + formatCentimes(difference) + ' (' + escapeHtml(percent) + ')</p>' +
      '<p style="font-size:12px;color:var(--mp-text-muted,#64748b)">الفترة السابقة مساوية في عدد الأيام، والتحصيل والمرتجعات محسوبان داخل كل فترة فقط.</p>';
  }

  function renderGroupedSalesReport(title) {
    const data = getAppData();
    if (!data || typeof data !== 'object') return;
    if (title === 'تقرير مقارنة فترات المبيعات') { renderPeriodComparison(data); return; }
    const invoices = typeof root.getReportApprovedInvoices === 'function'
      ? root.getReportApprovedInvoices()
      : (Array.isArray(data.invoices) ? data.invoices.filter(invoice => invoice &&
        invoice.cancelled !== true && invoice.reversed !== true && invoice.approved !== false) : []);
    const allocations = (Array.isArray(data.settlementAllocations) ? data.settlementAllocations : [])
      .filter(row => isInReportRange(row, ['createdAt','date','timestamp']));
    const returns = (Array.isArray(data.returns) ? data.returns : [])
      .filter(row => isInReportRange(row, ['createdAt','date','timestamp']));
    const grouped = buildGroupedSalesRows(title,data,invoices,allocations,returns);
    const productMode = title === 'تقرير المبيعات حسب المنتج' || title === 'تقرير المبيعات حسب التصنيف' ||
      title === 'تقرير المنتجات الأكثر مبيعاً' || title === 'تقرير المنتجات الأقل مبيعاً';
    const debtCollectionMode = title === 'تقرير بحركة سداد العملاء حسب طريقة الدفع';
    const headers = debtCollectionMode
      ? ['طريقة الدفع','عدد الفواتير','إجمالي التحصيل']
      : productMode
        ? ['المنتج / التصنيف','عدد الفواتير','الكمية','قيمة البنود']
        : ['البند','عدد الفواتير','إجمالي المبيعات / التحصيل','المحصل','المتبقي'];
    const rows = grouped.rows.slice(0, title === 'تقرير المنتجات الأكثر مبيعاً' || title === 'تقرير المنتجات الأقل مبيعاً' ? 20 : 500)
      .map(row => '<tr><td>' + escapeHtml(row.label) + '</td><td>' + row.invoiceCount + '</td>' +
        (debtCollectionMode
          ? '<td>' + escapeHtml(formatBigIntCentimes(row.totalCentimes)) + '</td>'
          : productMode
            ? '<td>' + escapeHtml(formatQuantityMicros(row.quantityMicros)) + '</td><td>' + escapeHtml(formatBigIntCentimes(row.totalCentimes)) + '</td>'
            : '<td>' + escapeHtml(formatBigIntCentimes(row.totalCentimes)) + '</td><td>' +
              escapeHtml(formatBigIntCentimes(row.collectedCentimes)) + '</td><td>' +
              escapeHtml(formatBigIntCentimes(row.outstandingCentimes)) + '</td>') + '</tr>').join('');
    const table = grouped.rows.length
      ? '<div style="max-height:380px;overflow:auto"><table style="width:100%;border-collapse:collapse;text-align:center;color:var(--mp-text-dark,#0f172a)"><thead><tr style="background:var(--mp-table-head,#f1f5f9)">' +
        headers.map(header=>'<th>' + escapeHtml(header) + '</th>').join('') + '</tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<p style="text-align:center">لا توجد بيانات في الفترة المحددة.</p>';
    const warning = grouped.invalidInvoiceCount || grouped.invalidItemCount
      ? '<p role="alert" style="color:#b91c1c;font-weight:700">تنبيه مطابقة: فواتير غير صالحة ' + grouped.invalidInvoiceCount +
        '، وأسطر منتجات غير صالحة ' + grouped.invalidItemCount + '؛ لم تُحوّل القيم غير الصالحة إلى أصفار.</p>' : '';
    const note = title === 'تقرير بحركة سداد العملاء حسب طريقة الدفع'
      ? '<p style="font-size:12px;color:var(--mp-text-muted,#64748b)">يعرض تخصيصات تسديد ديون العملاء المسجلة خلال الفترة، بما في ذلك الفواتير الصادرة قبلها، ويقسم حركة الدفع حسب مبالغ التخصيص لمنع تكرار الحركة المشتركة.</p>'
      : productMode
        ? '<p style="font-size:12px;color:var(--mp-text-muted,#64748b)">قيمة البنود قبل توزيع خصم الفاتورة والمرتجعات؛ راجع تقرير الخصومات والمرتجعات للمطابقة النهائية.</p>'
        : '<p style="font-size:12px;color:var(--mp-text-muted,#64748b)">تعرض النتائج الفواتير المعتمدة فقط، وتُحسب الأرصدة بعد تخصيصات التحصيل والمرتجعات المسجلة داخل الفترة.</p>';
    const content = root.document && root.document.getElementById('customReportContent');
    if (content) content.innerHTML = warning + note + table;
  }

  const api = Object.freeze({
    parseMoneyCentimes: parseMoneyCentimes,
    snapshotInvoiceSettlement: snapshotInvoiceSettlement,
    buildSalesReportTotals: buildSalesReportTotals,
    renderSalesReport: renderSalesReport,
    buildGroupedSalesRows: buildGroupedSalesRows,
    renderGroupedSalesReport: renderGroupedSalesReport,
    GROUPED_REPORT_TITLES: GROUPED_REPORT_TITLES
  });
  root.ANASSalesReports = api;

  if (typeof root.showReportDetails === 'function' && !root.__ANAS_SALES_REPORTS_PATCHED__) {
    const original = root.showReportDetails;
    root.__ANAS_SALES_REPORTS_PATCHED__ = true;
    root.showReportDetails = function (title) {
      const result = original.apply(this, arguments);
      if (title === 'تقرير المبيعات' || title === 'عرض فواتير المبيعات') renderSalesReport(title);
      else if (GROUPED_REPORT_TITLES.indexOf(title) !== -1) renderGroupedSalesReport(title);
      return result;
    };
  }
})(window);
