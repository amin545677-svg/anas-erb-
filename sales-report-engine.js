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
      if (!Number.isSafeInteger(row.amountCentimes) || row.amountCentimes <= 0)
        return invalid('INVALID_SETTLEMENT_ALLOCATION');
      laterCollected += BigInt(row.amountCentimes);
      if (laterCollected > BigInt(Number.MAX_SAFE_INTEGER)) return invalid('SETTLEMENT_OVERFLOW');
    }

    let returnDebtReduction = 0n;
    for (const row of returns) {
      if (!row || typeof row !== 'object' || Array.isArray(row) ||
          row.status !== 'POSTED' || row.returnType !== 'SALE_RETURN' ||
          row.originalInvoiceType !== 'sales_invoice' ||
          String(row.originalInvoiceId == null ? '' : row.originalInvoiceId) !== String(invoice.id)) continue;
      const returnTotal = Number.isSafeInteger(row.totalCentimes) && row.totalCentimes >= 0
        ? row.totalCentimes : parseMoneyCentimes(row.total);
      if (!Number.isSafeInteger(row.debtReductionCentimes) || row.debtReductionCentimes < 0 ||
          !Number.isSafeInteger(returnTotal) || row.debtReductionCentimes > returnTotal)
        return invalid('INVALID_RETURN_DEBT_REDUCTION');
      returnDebtReduction += BigInt(row.debtReductionCentimes);
      if (returnDebtReduction > BigInt(Number.MAX_SAFE_INTEGER)) return invalid('RETURN_REDUCTION_OVERFLOW');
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
      returnDebtReductionCentimes: Number(returnDebtReduction),
      outstandingCentimes: Number(outstanding),
      status: outstanding === 0n
        ? (returnDebtReduction > 0n && collected < BigInt(total) ? 'مغلق بمرتجع' : 'خالص')
        : (collected > 0n ? 'جزئي' : 'آجل')
    };
  }

  function buildSalesReportTotals(invoices, allocations, returns) {
    if (!Array.isArray(invoices) || !Array.isArray(allocations) || !Array.isArray(returns))
      return { valid: false, invalidInvoiceCount: 0, invalidReturnCount: 0 };
    let invoiceTotal = 0n;
    let collected = 0n;
    let outstanding = 0n;
    let discounts = 0n;
    let invalidInvoiceCount = 0;
    for (const invoice of invoices) {
      const snapshot = snapshotInvoiceSettlement(invoice, allocations, returns);
      const discount = invoice && (invoice.discount === undefined || invoice.discount === null || invoice.discount === '')
        ? 0 : parseMoneyCentimes(invoice.discount);
      if (!snapshot.valid || !Number.isSafeInteger(discount) || discount < 0) {
        invalidInvoiceCount++;
        continue;
      }
      invoiceTotal += BigInt(snapshot.totalCentimes);
      collected += BigInt(snapshot.collectedCentimes);
      outstanding += BigInt(snapshot.outstandingCentimes);
      discounts += BigInt(discount);
    }

    let returnTotal = 0n;
    let invalidReturnCount = 0;
    for (const row of returns) {
      if (!row || row.status !== 'POSTED' || row.returnType !== 'SALE_RETURN' ||
          row.originalInvoiceType !== 'sales_invoice') continue;
      const cents = Number.isSafeInteger(row.totalCentimes) && row.totalCentimes >= 0
        ? row.totalCentimes : parseMoneyCentimes(row.total);
      if (!Number.isSafeInteger(cents) || cents < 0 ||
          !Number.isSafeInteger(row.debtReductionCentimes) || row.debtReductionCentimes < 0 ||
          row.debtReductionCentimes > cents ||
          row.originalInvoiceId === undefined || row.originalInvoiceId === null ||
          String(row.originalInvoiceId).trim() === '') {
        invalidReturnCount++;
        if (Number.isSafeInteger(cents) && cents >= 0) returnTotal += BigInt(cents);
        continue;
      }
      returnTotal += BigInt(cents);
    }
    const safe = value => value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= 0n ? Number(value) : null;
    const invoiceTotalCentimes = safe(invoiceTotal);
    const returnCentimes = safe(returnTotal);
    const netSalesCentimes = invoiceTotalCentimes === null || returnCentimes === null
      ? null : invoiceTotalCentimes - returnCentimes;
    return {
      valid: invalidInvoiceCount === 0 && invalidReturnCount === 0 &&
        invoiceTotalCentimes !== null && returnCentimes !== null &&
        safe(collected) !== null && safe(outstanding) !== null && safe(discounts) !== null,
      invoiceCount: invoices.length,
      validInvoiceCount: invoices.length - invalidInvoiceCount,
      invalidInvoiceCount: invalidInvoiceCount,
      invalidReturnCount: invalidReturnCount,
      invoiceTotalCentimes: invoiceTotalCentimes,
      collectedCentimes: safe(collected),
      outstandingCentimes: safe(outstanding),
      discountCentimes: safe(discounts),
      returnCentimes: returnCentimes,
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
    const whole = (absolute / 100n).toString().replace(/\\B(?=(\\d{3})+(?!\\d))/g, ' ');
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
      .filter(row => isInReportRange(row, ['createdAt']));
    const returns = (Array.isArray(data.returns) ? data.returns : [])
      .filter(row => isInReportRange(row, ['createdAt', 'date', 'timestamp']));
    const totals = buildSalesReportTotals(invoices, allocations, returns);
    const money = formatCentimes;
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
      ['إجمالي الفواتير', money(totals.invoiceTotalCentimes)],
      ['الخصومات', money(totals.discountCentimes)],
      ['المرتجعات', money(totals.returnCentimes)],
      ['صافي المبيعات', money(totals.netSalesCentimes)],
      ['المبالغ المحصلة', money(totals.collectedCentimes)],
      ['المبالغ المتبقية', money(totals.outstandingCentimes)],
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
        ' فاتورة و' + totals.invalidReturnCount + ' مرتجعاً تحتوي على بيانات تسوية أو مبالغ غير صالحة؛ لم تُحوّل القيم التالفة إلى أصفار.</p>'
      : '<p style="color:var(--mp-text-muted,#64748b);font-size:12px">احتُسب التحصيل من دفعات الفواتير وتخصيصات تسديد ديون العملاء، والمتبقي بعد تسويات الفترة وتخفيضات ديون المرتجعات.</p>';
    const profitIntegrity = !profitComplete
      ? '<p role="alert" style="color:#b45309;font-weight:700">تنبيه تكلفة وربحية: تعذر اعتماد تكلفة البضاعة أو الربح كاملاً؛ عدد أسطر التكلفة الناقصة: ' +
        escapeHtml(profit && Number.isSafeInteger(profit.incompleteCostLines) ? profit.incompleteCostLines : 'غير محدد') +
        '، وعدد السجلات غير الصالحة: ' + escapeHtml(profit && Number.isSafeInteger(profit.invalidRows) ? profit.invalidRows : 'غير محدد') +
        '. راجع تكاليف الشراء والمرتجعات قبل اعتماد هامش الربح.</p>' : '';
    const content = root.document && root.document.getElementById('customReportContent');
    if (content) content.innerHTML = summary + integrity + profitIntegrity + table;
  }

  const api = Object.freeze({
    parseMoneyCentimes: parseMoneyCentimes,
    snapshotInvoiceSettlement: snapshotInvoiceSettlement,
    buildSalesReportTotals: buildSalesReportTotals,
    renderSalesReport: renderSalesReport
  });
  root.ANASSalesReports = api;

  if (typeof root.showReportDetails === 'function' && !root.__ANAS_SALES_REPORTS_PATCHED__) {
    const original = root.showReportDetails;
    root.__ANAS_SALES_REPORTS_PATCHED__ = true;
    root.showReportDetails = function (title) {
      const result = original.apply(this, arguments);
      if (title === 'تقرير المبيعات' || title === 'عرض فواتير المبيعات') renderSalesReport(title);
      return result;
    };
  }
})(window);
