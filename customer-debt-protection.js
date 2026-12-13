(function (root) {
  'use strict';

  function anasCustomerDebtForSave(isEditing, existingCustomer, requestedDebt) {
    if (!isEditing) return requestedDebt;
    return existingCustomer && Object.prototype.hasOwnProperty.call(existingCustomer, 'debt')
      ? existingCustomer.debt : 0;
  }

  function anasCustomerDebtFilterMatches(customer, filter) {
    const raw = customer && Object.prototype.hasOwnProperty.call(customer, 'debt') ? customer.debt : 0;
    if (typeof raw === 'boolean' || (raw !== null && typeof raw === 'object')) return filter === 'all';
    const debt = raw === null || raw === '' || (typeof raw === 'string' && raw.trim() === '') ? 0 : Number(raw);
    if (!Number.isFinite(debt) || debt < 0) return filter === 'all';
    if (filter === 'debt') return debt > 0;
    if (filter === 'clear') return debt === 0;
    return filter === 'all';
  }

  function anasGetCustomerDebtCollections(customerId, movements) {
    if (!Array.isArray(movements) || customerId === undefined || customerId === null || String(customerId).trim() === '') return [];
    return movements.filter(m => {
      if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
      const amount = Number(m.amount);
      return m.referenceType === 'customer_debt' &&
        String(m.referenceId ?? '') === String(customerId) &&
        m.type === 'add' && Number.isFinite(amount) && amount > 0;
    }).slice().sort((a, b) => {
      const dateA = Date.parse(a.date), dateB = Date.parse(b.date);
      return (Number.isFinite(dateB) ? dateB : 0) - (Number.isFinite(dateA) ? dateA : 0);
    }).slice(0, 10);
  }

  function escapeCustomerDebtHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function anasRenderCustomerDebtCollections(customer, movements) {
    const rows = anasGetCustomerDebtCollections(customer && customer.id, movements);
    const safe = value => typeof root.escapeQuickText === 'function'
      ? root.escapeQuickText(String(value ?? '')) : escapeCustomerDebtHtml(value);
    const money = value => Number(value).toLocaleString('fr-DZ', { maximumFractionDigits: 2 }) + ' د.ج';
    const content = rows.length ? rows.map(m => {
      const parsedDate = Date.parse(m.date);
      const date = Number.isFinite(parsedDate) ? new Date(parsedDate).toLocaleString('fr-DZ') : 'تاريخ غير محدد';
      return '<div style="display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px solid var(--border-color,#e2e8f0)">' +
        '<div style="min-width:0"><strong>' + safe(date) + '</strong><div style="font-size:11px;color:var(--text-muted,#64748b)">' +
        safe(m.userName || 'مستخدم غير محدد') + '</div></div><strong style="white-space:nowrap;color:#16a34a">' +
        money(Number(m.amount)) + '</strong></div>';
    }).join('') : '<p style="font-size:12px;color:var(--text-muted,#64748b)">لا توجد حركات تحصيل مسجلة لهذا العميل في سجل الصندوق.</p>';
    return '<details style="margin-top:10px"><summary style="cursor:pointer;font-size:13px;color:var(--text-muted,#64748b)">' +
      'سجل تحصيل الديون المسجل (' + rows.length + ' آخر حركات)</summary><div style="margin-top:7px">' + content + '</div></details>';
  }

  function setCustomerDirectoryDebtFilter(filter) {
    if (!['all', 'debt', 'clear'].includes(filter)) return false;
    root.anasCustomerDirectoryDebtFilter = filter;
    if (root.document) root.document.querySelectorAll('[data-customer-debt-filter]').forEach(button => {
      const active = button.getAttribute('data-customer-debt-filter') === filter;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (button.classList && typeof button.classList.toggle === 'function') button.classList.toggle('active', active);
      if (button.style) {
        button.style.fontWeight = active ? '700' : '400';
        button.style.borderColor = active ? 'var(--primary-color,#1e3a6d)' : '';
      }
    });
    if (typeof root.renderCustomerDirectory === 'function') root.renderCustomerDirectory();
    return true;
  }

  function cloneData(value) {
    if (typeof root.structuredClone === 'function') return root.structuredClone(value);
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function hasActiveInvoice(row, customerId) {
    if (!row || row.approved === false || row.isApproved === false || row.posted === false ||
        row.financiallyPosted === false || row.cancelled || row.isCancelled || row.reversed) return false;
    const status = String(row.status || '').toLowerCase();
    if (['cancelled', 'canceled', 'void', 'voided', 'draft', 'pending', 'awaiting_approval', 'unconfirmed'].includes(status)) return false;
    const id = row.customerId ?? row.clientId ?? row.customerObj?.id ?? row.customer?.id ?? row.client?.id ?? '';
    return String(id) === String(customerId);
  }

  function anasGetCustomerDebtSnapshot(target = root) {
    const data = target.AppData || {};
    const rawCustomers = Array.isArray(data.customers) ? data.customers : [];
    const duplicateIds = new Set(), seen = new Set();
    for (const customer of rawCustomers) {
      const id = customer && customer.id != null ? String(customer.id).trim() : '';
      if (!id) continue;
      if (seen.has(id)) duplicateIds.add(id);
      else seen.add(id);
    }
    const builder = target.anasBuildCustomerReconciliationRows;
    if (typeof builder !== 'function') return { available: false, failed: false, byId: new Map(), duplicateIds };
    try {
      const rows = builder(data, { from: '', to: '' }, target.reportParseDate);
      if (!Array.isArray(rows)) throw new Error('نتيجة مصادقة دفتر العملاء غير صالحة.');
      const byId = new Map();
      for (const row of rows) {
        if (!row || row.customerId === undefined || row.customerId === null || String(row.customerId).trim() === '') continue;
        const id = String(row.customerId);
        if (byId.has(id)) duplicateIds.add(id);
        else byId.set(id, row);
      }
      return { available: true, failed: false, byId, duplicateIds };
    } catch (error) {
      if (target.console && typeof target.console.error === 'function') target.console.error('ANAS customer debt snapshot failed closed:', error);
      return { available: true, failed: true, byId: new Map(), duplicateIds };
    }
  }

  function anasGetCustomerEffectiveDebt(customer, snapshot, target = root) {
    const data = target.AppData || {};
    const id = customer && customer.id != null ? String(customer.id) : '';
    const hasMovements = !!id && Array.isArray(data.clientMovements) &&
      data.clientMovements.some(row => row && String(row.clientId ?? '') === id);
    const hasInvoices = !!id && Array.isArray(data.invoices) &&
      data.invoices.some(row => hasActiveInvoice(row, id));
    const canonicalRequired = !!customer && (customer.ledgerVersion === 2 || hasMovements || hasInvoices);
    if (snapshot && id && snapshot.duplicateIds && snapshot.duplicateIds.has(id))
      return { valid: false, cents: null, source: 'ambiguous' };
    if (canonicalRequired && (!snapshot || !snapshot.available))
      return { valid: false, cents: null, source: 'ledger-unavailable' };
    if (snapshot && snapshot.available && canonicalRequired) {
      const row = id && snapshot.byId.get(id);
      if (snapshot.failed || !row || Number(row.invalidRows || 0) > 0 ||
          Number(row.missingDateRows || 0) > 0 || typeof row.closingBalanceCents !== 'bigint')
        return { valid: false, cents: null, source: 'ledger' };
      return { valid: true, cents: row.closingBalanceCents, source: 'ledger' };
    }
    const raw = customer && customer.debt != null ? customer.debt : 0;
    if (typeof raw === 'boolean' || (raw !== null && typeof raw === 'object'))
      return { valid: false, cents: null, source: 'summary' };
    if (raw === '' || (typeof raw === 'string' && raw.trim() === ''))
      return { valid: true, cents: 0n, source: 'summary' };
    try {
      const cents = typeof target.anasToCents === 'function'
        ? target.anasToCents(raw) : Math.round(Number(raw) * 100);
      if (!Number.isSafeInteger(cents) || cents < 0) return { valid: false, cents: null, source: 'summary' };
      return { valid: true, cents: BigInt(cents), source: 'summary' };
    } catch (_) { return { valid: false, cents: null, source: 'summary' }; }
  }

  function anasFormatCustomerDebtCents(cents) {
    const value = typeof cents === 'bigint' ? cents : BigInt(cents);
    const absolute = value < 0n ? -value : value;
    return (absolute / 100n).toLocaleString('fr-DZ') + ',' + String(absolute % 100n).padStart(2, '0') + ' د.ج';
  }

  function exactDecimal(cents) {
    const value = typeof cents === 'bigint' ? cents : BigInt(cents);
    const absolute = value < 0n ? -value : value;
    return (value < 0n ? '-' : '') + (absolute / 100n).toString() + '.' + String(absolute % 100n).padStart(2, '0');
  }

  function createCustomerView(target) {
    const data = target.AppData || {};
    const raw = Array.isArray(data.customers) ? data.customers : [];
    const valid = raw.filter(c => c && typeof c === 'object' && !Array.isArray(c));
    const snapshot = anasGetCustomerDebtSnapshot(target);
    const seen = new Set();
    let ambiguousIdentityCount = 0;
    const rows = valid.map(customer => {
      const id = customer.id == null ? '' : String(customer.id).trim();
      if (!id || seen.has(id)) ambiguousIdentityCount++;
      if (id) seen.add(id);
      const state = anasGetCustomerEffectiveDebt(customer, snapshot, target);
      const safeForNumericView = state.valid &&
        state.cents <= BigInt(Number.MAX_SAFE_INTEGER) &&
        state.cents >= BigInt(-Number.MAX_SAFE_INTEGER);
      const view = { ...customer, debt: safeForNumericView ? exactDecimal(state.cents) : 'invalid' };
      return { customer, view, state };
    });
    return {
      data, raw, rows, snapshot,
      malformedCount: raw.length - valid.length,
      ambiguousIdentityCount
    };
  }

  function queryMatches(target, fields, query) {
    if (!query) return true;
    return typeof target.anasQueryMatches === 'function'
      ? target.anasQueryMatches(fields, query)
      : fields.some(value => String(value ?? '').toLowerCase().includes(String(query).toLowerCase()));
  }

  function insertWarning(target, container, message, beforeNode) {
    if (!message || !target.document || !container) return;
    const warning = target.document.createElement('div');
    warning.className = 'card';
    warning.setAttribute('role', 'alert');
    warning.style.cssText = 'padding:10px;margin:8px 0;color:#b45309;';
    warning.textContent = message;
    if (beforeNode && beforeNode.parentNode === container) container.insertBefore(warning, beforeNode);
    else container.appendChild(warning);
  }

  function renderCustomerDebtsWithLedger(target, original) {
    return function (...args) {
      const view = createCustomerView(target);
      const previous = view.data.customers;
      view.data.customers = view.rows.map(row => row.view);
      let result;
      try { result = original.apply(this, args); }
      finally { view.data.customers = previous; }
      const container = target.document && target.document.getElementById('custDebtsContainer');
      if (!container) return result;
      const queryText = target.document.getElementById('customerDebtSearch')?.value || '';
      const query = typeof target.anasNormalizeQueryText === 'function' ? target.anasNormalizeQueryText(queryText) : String(queryText).toLowerCase();
      const visible = view.rows.filter(row => queryMatches(target, [
        row.view.name, row.view.phone, row.view.phone2, row.view.address, row.view.rc,
        row.view.nif, row.view.nis, row.view.art, row.view.debt
      ], query));
      const cards = Array.from(container.querySelectorAll('article.menu-action-card'));
      cards.forEach((card, index) => {
        const row = visible[index];
        if (!row) return;
        const amount = card.querySelector('div[style*="text-align"] strong');
        if (amount) {
          const state = row.state;
          amount.textContent = !state.valid ? 'رصيد غير صالح' :
            state.cents > 0n ? anasFormatCustomerDebtCents(state.cents) :
            state.cents < 0n ? 'رصيد دائن: ' + anasFormatCustomerDebtCents(-state.cents) : 'خالص ✅';
          amount.style.color = !state.valid ? '#b45309' : state.cents > 0n ? '#ef4444' : state.cents < 0n ? '#2563eb' : '#15803d';
        }
        const age = card.querySelector('small');
        if (row.state.valid && row.state.cents > 0n && age) {
          const rawDate = row.customer.debtDate;
          const stamp = rawDate ? new Date(rawDate).getTime() : NaN;
          if (!Number.isFinite(stamp)) {
            age.textContent = '(تاريخ الدين غير محدد)';
            age.style.color = '#b45309';
          } else {
            const days = Math.max(0, Math.floor((Date.now() - stamp) / 86400000));
            age.textContent = '(منذ ' + days + ' يوم)';
            age.style.color = days > 30 ? '#ef4444' : '#64748b';
          }
        }
      });
      const filterStatus = target.document.getElementById('customerDebtFilterStatus');
      if (filterStatus) filterStatus.textContent = query
        ? 'نتائج البحث: ' + visible.length + ' من ' + view.rows.length + ' عميلاً صالحاً.'
        : 'إجمالي العملاء الصالحين: ' + view.rows.length + '.';
      const invalidCount = visible.filter(row => !row.state.valid).length;
      const warnings = [];
      if (view.malformedCount) warnings.push('سجلات عملاء تالفة لم تُعرض: ' + view.malformedCount);
      if (view.ambiguousIdentityCount) warnings.push('سجلات بهوية عميل ناقصة أو مكررة: ' + view.ambiguousIdentityCount);
      if (invalidCount) warnings.push('أرصدة غير صالحة أو غير قابلة للمصادقة: ' + invalidCount);
      if (warnings.length) insertWarning(target, container, warnings.join(' · '), container.firstChild);
      return result;
    };
  }

  function renderCustomerDirectoryWithLedger(target, original) {
    return function (...args) {
      const view = createCustomerView(target);
      const previous = view.data.customers;
      view.data.customers = view.rows.map(row => row.view);
      let result;
      try { result = original.apply(this, args); }
      finally { view.data.customers = previous; }
      const box = target.document && target.document.getElementById('customerDirectoryList');
      if (!box) return result;
      const queryText = target.document.getElementById('customerDirectorySearch')?.value || '';
      const query = typeof target.anasNormalizeQueryText === 'function' ? target.anasNormalizeQueryText(queryText) : String(queryText).toLowerCase();
      const filter = target.anasCustomerDirectoryDebtFilter || 'all';
      const visible = view.rows.filter(row =>
        anasCustomerDebtFilterMatches(row.view, filter) &&
        queryMatches(target, [row.view.name,row.view.phone,row.view.phone2,row.view.address,row.view.rc,row.view.nif,row.view.nis,row.view.art], query));
      const cards = Array.from(box.querySelectorAll('article.card'));
      cards.forEach((card, index) => {
        const row = visible[index];
        if (!row) return;
        const amount = card.querySelector('div[style*="text-align:left"] strong') || card.querySelector('div[style*="text-align"] strong');
        if (!amount) return;
        const state = row.state;
        amount.textContent = !state.valid ? 'رصيد غير صالح' :
          state.cents < 0n ? 'رصيد دائن: ' + anasFormatCustomerDebtCents(-state.cents) :
          anasFormatCustomerDebtCents(state.cents);
        amount.style.color = !state.valid ? '#b45309' : state.cents > 0n ? '#dc2626' : state.cents < 0n ? '#2563eb' : '#16a34a';
      });
      const summary = Array.from(box.querySelectorAll('div[style*="grid-template-columns"] .card strong'));
      let total = 0n;
      for (const row of visible) if (row.state.valid && row.state.cents > 0n) total += row.state.cents;
      if (summary.length > 1) summary[1].textContent = anasFormatCustomerDebtCents(total);
      const invalidCount = visible.filter(row => !row.state.valid).length;
      const warnings = [];
      if (view.malformedCount) warnings.push('سجلات عملاء تالفة لم تُعرض: ' + view.malformedCount);
      if (view.ambiguousIdentityCount) warnings.push('سجلات بهوية عميل ناقصة أو مكررة: ' + view.ambiguousIdentityCount);
      if (invalidCount) warnings.push('أرصدة غير صالحة أو غير قابلة للمصادقة: ' + invalidCount);
      const grid = box.querySelector('div[style*="grid-template-columns"]');
      if (warnings.length) insertWarning(target, box, warnings.join(' · '), grid ? grid.nextSibling : null);
      return result;
    };
  }

  function sendCustomerSocialMessage(target, customerId, channel) {
    const data = target.AppData || {};
    const customers = Array.isArray(data.customers) ? data.customers : [];
    const matches = customers.filter(c => c && typeof c === 'object' && !Array.isArray(c) &&
      c.id != null && String(c.id) === String(customerId));
    if (matches.length !== 1) {
      if (typeof target.alert === 'function') target.alert(matches.length ? 'معرّف العميل مكرر؛ أوقفنا إرسال كشف الحساب.' : 'تعذر العثور على العميل أو أن سجله غير صالح.');
      return false;
    }
    const customer = matches[0];
    const state = anasGetCustomerEffectiveDebt(customer, anasGetCustomerDebtSnapshot(target), target);
    if (!state.valid) {
      if (typeof target.alert === 'function') target.alert('رصيد العميل غير صالح أو غير مطابق للدفتر؛ أوقفنا إرسال كشف الحساب.');
      return false;
    }
    const debtLabel = state.cents < 0n
      ? 'رصيد دائن ' + anasFormatCustomerDebtCents(-state.cents)
      : anasFormatCustomerDebtCents(state.cents);
    const message = 'مرحبا ' + String(customer.name || 'عميل') +
      '، يرجى العلم بأن رصيد حسابكم الحالي لدى مؤسسة ' + String(data.storeConfig?.name || 'المؤسسة') +
      ' هو: ' + debtLabel + '. شكراً لتعاملكم معنا.';
    const rawPhone = String(customer.phone || '');
    const phone = rawPhone.replace(/[^0-9]/g, '');
    if (channel === 'whatsapp') {
      const core = target.ANASMicroPOSCore;
      const intlPhone = core && typeof core.normalizeAlgeriaPhone === 'function'
        ? core.normalizeAlgeriaPhone(rawPhone)
        : (phone.startsWith('0') && phone.length === 10 ? '213' + phone.slice(1) : (/^213[567]\d{8}$/.test(phone) ? phone : ''));
      if (!intlPhone) {
        if (typeof target.alert === 'function') target.alert('رقم الهاتف غير صالح لواتساب. أدخل رقماً جزائرياً محمولاً صحيحاً يبدأ بـ 05 أو 06 أو 07.');
        return false;
      }
      target.open('https://wa.me/' + intlPhone + '?text=' + encodeURIComponent(message), '_blank', 'noopener');
      return true;
    }
    if (channel === 'messenger') { target.open('https://m.me/', '_blank'); return true; }
    if (channel === 'sms') {
      if (!phone) {
        if (typeof target.alert === 'function') target.alert('لا يوجد رقم هاتف مسجل لهذا العميل.');
        return false;
      }
      target.open('sms:' + phone + '?body=' + encodeURIComponent(message), '_blank');
      return true;
    }
    return false;
  }

  const ANAS_ALERT_DEBT_GRACE_DAYS = 30;

  function anasBuildSystemAlerts(target = root) {
    const data = target.AppData || {};
    const alerts = [];
    const products = Array.isArray(data.products) ? data.products : [];
    const customers = Array.isArray(data.customers) ? data.customers : [];
    products.forEach((product, index) => {
      if (!product || typeof product !== 'object' || Array.isArray(product)) return;
      const rawStock = product.stock;
      if (rawStock === null || rawStock === undefined || typeof rawStock === 'boolean' ||
          (typeof rawStock !== 'number' && typeof rawStock !== 'string') ||
          (typeof rawStock === 'string' && rawStock.trim() === '')) return;
      const stock = Number(rawStock);
      const rawThreshold = Number(product.minAlert);
      const threshold = Number.isFinite(rawThreshold) && rawThreshold > 0 ? rawThreshold : 5;
      if (!Number.isFinite(stock) || stock > threshold) return;
      const name = String(product.name || 'منتج بدون اسم');
      const id = product.id == null || String(product.id).trim() === '' ? name + ':' + index : String(product.id);
      alerts.push({
        key: 'stock:' + id,
        type: 'stock',
        severity: stock <= 0 ? 'critical' : 'warning',
        title: stock <= 0 ? 'نفاد المخزون' : 'نقص المخزون',
        message: 'سلعة [' + name + '] متبقي منها ' + stock + ' ' + String(product.unit || '') +
          ' فقط (حد الطلب: ' + threshold + ').',
        amount: stock,
        threshold,
        productId: product.id ?? null
      });
    });
    const snapshot = anasGetCustomerDebtSnapshot(target);
    customers.forEach((customer, index) => {
      if (!customer || typeof customer !== 'object' || Array.isArray(customer)) return;
      const state = anasGetCustomerEffectiveDebt(customer, snapshot, target);
      if (!state.valid || state.cents <= 0n) return;
      const rawDate = customer.debtDate;
      if (rawDate === null || rawDate === undefined || String(rawDate).trim() === '') return;
      const stamp = new Date(rawDate).getTime();
      if (!Number.isFinite(stamp)) return;
      const days = Math.max(0, Math.floor((Date.now() - stamp) / 86400000));
      if (days <= ANAS_ALERT_DEBT_GRACE_DAYS) return;
      const name = String(customer.name || 'عميل بدون اسم');
      const id = customer.id == null || String(customer.id).trim() === '' ? name + ':' + index : String(customer.id);
      const amount = anasFormatCustomerDebtCents(state.cents);
      alerts.push({
        key: 'debt:' + id,
        type: 'debt',
        severity: days > 90 ? 'critical' : 'warning',
        title: 'ديون متأخرة',
        message: 'العميل [' + name + '] متبقي عليه ' + amount + ' منذ ' + days + ' يوم.',
        amount,
        amountCents: state.cents,
        days,
        customerId: customer.id ?? null
      });
    });
    return alerts;
  }

  function updateSystemAlertBadge(target, alerts) {
    const count = Array.isArray(alerts) ? alerts.length : 0;
    const badge = target.document && target.document.getElementById('notifBadgeCount');
    if (badge) {
      badge.textContent = String(count);
      badge.innerText = String(count);
      badge.hidden = count === 0;
      if (badge.style) badge.style.display = count > 0 ? 'block' : 'none';
      if (typeof badge.setAttribute === 'function') badge.setAttribute('aria-label', count ? 'عدد التنبيهات: ' + count : 'لا توجد تنبيهات');
      const button = typeof badge.closest === 'function' ? badge.closest('button') : null;
      if (button && typeof button.setAttribute === 'function') button.setAttribute('aria-label', count ? 'التنبيهات، عدد التنبيهات: ' + count : 'التنبيهات');
    }
    const dashboardBadge = target.document && target.document.getElementById('dashboardAlertBadge');
    if (dashboardBadge) {
      dashboardBadge.textContent = String(count);
      dashboardBadge.hidden = count === 0;
    }
    return count;
  }

  function checkSystemAlerts(target = root) {
    const alerts = anasBuildSystemAlerts(target);
    updateSystemAlertBadge(target, alerts);
    return alerts;
  }

  function renderAlertsList(target = root) {
    const alerts = anasBuildSystemAlerts(target);
    updateSystemAlertBadge(target, alerts);
    const container = target.document && target.document.getElementById('alertModalMessageList');
    if (!container) return alerts;
    if (typeof container.setAttribute === 'function') container.setAttribute('aria-live', 'polite');
    if (!alerts.length) {
      container.innerHTML = '<p style="text-align:center;color:#64748b;">لا يوجد تنبيهات حالياً</p>';
      return alerts;
    }
    container.innerHTML = alerts.map(alert => {
      const title = escapeCustomerDebtHtml(alert.title);
      const message = escapeCustomerDebtHtml(alert.message);
      const color = alert.severity === 'critical' ? '#dc2626' : '#b45309';
      return '<div role="listitem" style="padding:8px 0;border-bottom:1px solid var(--border-color,#e2e8f0);font-size:12px">' +
        '<strong style="color:' + color + '">' + title + '</strong><div>' + message + '</div></div>';
    }).join('');
    return alerts;
  }

  function installAlertRefreshControl(target = root) {
    const doc = target.document;
    const list = doc && doc.getElementById('alertModalMessageList');
    if (!list || !list.parentNode || typeof doc.createElement !== 'function') return false;
    if (doc.getElementById('alertRefreshControls')) return true;
    const controls = doc.createElement('div');
    controls.id = 'alertRefreshControls';
    controls.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:0 0 10px;';
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'btn-pos-hasib';
    button.textContent = '↻ تحديث التنبيهات';
    button.setAttribute('aria-label', 'تحديث تنبيهات المخزون والديون');
    button.style.cssText = 'padding:7px 12px;font-size:12px;';
    button.addEventListener('click', () => refreshSystemAlerts(target));
    const stamp = doc.createElement('small');
    stamp.id = 'alertLastUpdated';
    stamp.setAttribute('aria-live', 'polite');
    stamp.style.cssText = 'color:var(--text-muted,#64748b);';
    stamp.textContent = 'لم يتم التحديث بعد';
    controls.appendChild(button);
    controls.appendChild(stamp);
    list.parentNode.insertBefore(controls, list);
    return true;
  }

  function refreshSystemAlerts(target = root) {
    const alerts = checkSystemAlerts(target);
    const modal = target.document && target.document.getElementById('alertModal');
    const isOpen = !!(modal && modal.classList && typeof modal.classList.contains === 'function' && modal.classList.contains('active'));
    if (isOpen) renderAlertsList(target);
    const stamp = target.document && target.document.getElementById('alertLastUpdated');
    if (stamp) {
      const now = new Date();
      stamp.textContent = 'آخر تحديث: ' + now.toLocaleTimeString('fr-DZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    return alerts;
  }

  function installCustomerMutationGuards(target = root) {
    if (!target || target.__ANAS_CUSTOMER_MUTATION_GUARDS_INSTALLED__) return false;
    target.__ANAS_CUSTOMER_MUTATION_GUARDS_INSTALLED__ = true;
    target.anasGetCustomerDebtSnapshot = () => anasGetCustomerDebtSnapshot(target);
    target.anasGetCustomerEffectiveDebt = (customer, snapshot) => anasGetCustomerEffectiveDebt(customer, snapshot || anasGetCustomerDebtSnapshot(target), target);
    target.anasFormatCustomerDebtCents = anasFormatCustomerDebtCents;
    if (target.document && typeof target.document.querySelectorAll === 'function') {
      target.document.querySelectorAll('[data-customer-debt-filter]').forEach(button => {
        const active = (target.anasCustomerDirectoryDebtFilter || 'all') === button.getAttribute('data-customer-debt-filter');
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (button.classList && typeof button.classList.toggle === 'function') button.classList.toggle('active', active);
      });
    }
    target.anasBuildSystemAlerts = () => anasBuildSystemAlerts(target);
    target.checkSystemAlerts = () => checkSystemAlerts(target);
    target.renderAlertsList = () => renderAlertsList(target);
    target.refreshSystemAlerts = () => refreshSystemAlerts(target);
    installAlertRefreshControl(target);
    const originalOpenNotifications = target.openNotificationModal;
    if (typeof originalOpenNotifications === 'function' && !originalOpenNotifications.__anasAlertRefreshWrapped) {
      const wrappedOpenNotifications = function (...args) {
        const result = originalOpenNotifications.apply(this, args);
        refreshSystemAlerts(target);
        return result;
      };
      wrappedOpenNotifications.__anasAlertRefreshWrapped = true;
      target.openNotificationModal = wrappedOpenNotifications;
    }
    if (target.document && typeof target.document.addEventListener === 'function') {
      if (target.document.readyState === 'loading') target.document.addEventListener('DOMContentLoaded', () => refreshSystemAlerts(target), { once: true });
      else refreshSystemAlerts(target);
      target.document.addEventListener('visibilitychange', () => {
        if (target.document.visibilityState !== 'hidden') refreshSystemAlerts(target);
      });
      ['anas:storage-committed', 'anas:appdata-updated'].forEach(eventName => {
        target.document.addEventListener(eventName, () => refreshSystemAlerts(target));
      });
    }
    if (typeof target.addEventListener === 'function') {
      ['focus', 'online', 'storage', 'anas:storage-hydrated'].forEach(eventName => target.addEventListener(eventName, () => refreshSystemAlerts(target)));
    }
    const originalSaveDB = target.saveDB;
    if (typeof originalSaveDB === 'function' && !originalSaveDB.__anasAlertRefreshWrapped) {
      const wrappedSaveDB = function (...args) {
        const result = originalSaveDB.apply(this, args);
        if (result === true) refreshSystemAlerts(target);
        return result;
      };
      wrappedSaveDB.__anasAlertRefreshWrapped = true;
      target.saveDB = wrappedSaveDB;
    }
    const originalSaveDBDurably = target.saveDBDurably;
    if (typeof originalSaveDBDurably === 'function' && !originalSaveDBDurably.__anasAlertRefreshWrapped) {
      const wrappedSaveDBDurably = async function (...args) {
        const result = await originalSaveDBDurably.apply(this, args);
        if (result === true) refreshSystemAlerts(target);
        return result;
      };
      wrappedSaveDBDurably.__anasAlertRefreshWrapped = true;
      target.saveDBDurably = wrappedSaveDBDurably;
    }

    if (typeof target.renderCustomersDebts === 'function' && !target.renderCustomersDebts.__anasLedgerWrapped) {
      const original = target.renderCustomersDebts;
      const wrapped = renderCustomerDebtsWithLedger(target, original);
      wrapped.__anasLedgerWrapped = true;
      target.renderCustomersDebts = wrapped;
    }
    if (typeof target.renderCustomerDirectory === 'function' && !target.renderCustomerDirectory.__anasLedgerWrapped) {
      const original = target.renderCustomerDirectory;
      const wrapped = renderCustomerDirectoryWithLedger(target, original);
      wrapped.__anasLedgerWrapped = true;
      target.renderCustomerDirectory = wrapped;
    }
    if (typeof target.sendSocialMsg === 'function' && !target.sendSocialMsg.__anasLedgerWrapped) {
      const wrapped = function (customerId, channel) { return sendCustomerSocialMessage(target, customerId, channel); };
      wrapped.__anasLedgerWrapped = true;
      target.sendSocialMsg = wrapped;
    }
    if (typeof target.getDebtAgeDays === 'function' && !target.getDebtAgeDays.__anasLedgerWrapped) {
      const wrapped = function (value) {
        if (value === null || value === undefined || String(value).trim() === '') return null;
        const stamp = new Date(value).getTime();
        return Number.isFinite(stamp) ? Math.max(0, Math.floor((Date.now() - stamp) / 86400000)) : null;
      };
      wrapped.__anasLedgerWrapped = true;
      target.getDebtAgeDays = wrapped;
    }

    let saveBusy = false, activeEditingId = null, deferredClose = false, deferredDebtRender = false, deferredDirectoryRender = false;
    const originalEdit = target.editCustomer;
    if (typeof originalEdit === 'function') {
      target.editCustomer = function (id, ...args) {
        const matches = Array.isArray(target.AppData?.customers)
          ? target.AppData.customers.filter(customer => customer && typeof customer === 'object' &&
              !Array.isArray(customer) && customer.id != null && String(customer.id) === String(id))
          : [];
        if (matches.length !== 1) {
          if (typeof target.alert === 'function') target.alert(matches.length
            ? 'معرّف العميل مكرر؛ أوقفنا التعديل لحماية الحساب الصحيح.'
            : 'العميل غير موجود أو سجله غير صالح.');
          return false;
        }
        activeEditingId = String(id);
        return originalEdit.call(this, id, ...args);
      };
    }
    const originalOpen = target.openAddCustomerModal;
    if (typeof originalOpen === 'function') {
      target.openAddCustomerModal = function (...args) {
        activeEditingId = null;
        return originalOpen.apply(this, args);
      };
    }
    const originalClose = target.closeModal;
    if (typeof originalClose === 'function') {
      target.closeModal = function (id, ...args) {
        if (saveBusy && id === 'addCustomerModal') { deferredClose = true; return; }
        return originalClose.call(this, id, ...args);
      };
    }
    const originalDebtRender = target.renderCustomersDebts;
    if (typeof originalDebtRender === 'function') {
      target.renderCustomersDebts = function (...args) {
        if (saveBusy) { deferredDebtRender = true; return; }
        return originalDebtRender.apply(this, args);
      };
    }
    const originalDirectoryRender = target.renderCustomerDirectory;
    if (typeof originalDirectoryRender === 'function') {
      target.renderCustomerDirectory = function (...args) {
        if (saveBusy) { deferredDirectoryRender = true; return; }
        return originalDirectoryRender.apply(this, args);
      };
    }

    const originalSave = target.saveNewCustomerMpos;
    if (typeof originalSave === 'function') {
      target.saveNewCustomerMpos = async function (...args) {
        if (saveBusy) {
          if (typeof target.alert === 'function') target.alert('عملية حفظ العميل قيد التنفيذ؛ انتظر تأكيدها.');
          return false;
        }
        const currentCustomers = Array.isArray(target.AppData?.customers) ? target.AppData.customers : null;
        if (!currentCustomers) {
          if (typeof target.alert === 'function') target.alert('سجل العملاء غير صالح؛ أوقفنا الحفظ لحماية البيانات.');
          return false;
        }
        const seenCustomerIds = new Set();
        for (const customer of currentCustomers) {
          if (!customer || typeof customer !== 'object' || Array.isArray(customer)) {
            if (typeof target.alert === 'function') target.alert('سجل العملاء يحتوي على عنصر تالف؛ أصلح السجل قبل الحفظ.');
            return false;
          }
          if (customer.id !== undefined && customer.id !== null && String(customer.id).trim() !== '') {
            const id = String(customer.id);
            if (seenCustomerIds.has(id)) {
              if (typeof target.alert === 'function') target.alert('سجل العملاء يحتوي على معرّفات مكررة؛ أوقفنا الحفظ لحماية الحسابات.');
              return false;
            }
            seenCustomerIds.add(id);
          }
        }
        if (activeEditingId !== null && currentCustomers.filter(customer => customer.id != null && String(customer.id) === activeEditingId).length !== 1) {
          if (typeof target.alert === 'function') target.alert('تعذر تعديل العميل: هويته غير فريدة.');
          return false;
        }
        let snapshot;
        try { snapshot = cloneData(target.AppData); }
        catch (error) {
          if (typeof target.alert === 'function') target.alert('تعذر إنشاء نسخة حماية لبيانات العميل؛ لم يتم الحفظ.');
          return false;
        }
        const originalAlert = target.alert;
        let successMessage = null, durableAcknowledged = false;
        saveBusy = true;
        deferredClose = deferredDebtRender = deferredDirectoryRender = false;
        target.alert = function (message) {
          const text = String(message ?? '');
          if (text.includes('تم تحديث بيانات العميل') || text.includes('تمت إضافة العميل')) successMessage = text;
          else if (typeof originalAlert === 'function') originalAlert.call(target, message);
        };
        try {
          const result = await originalSave.apply(this, args);
          if (!successMessage) return result;
          if (activeEditingId !== null) {
            const previousCustomer = Array.isArray(snapshot.customers)
              ? snapshot.customers.find(customer => customer && customer.id != null && String(customer.id) === activeEditingId)
              : null;
            const matches = Array.isArray(target.AppData?.customers)
              ? target.AppData.customers.filter(customer => customer && customer.id != null && String(customer.id) === activeEditingId)
              : [];
            if (!previousCustomer || matches.length !== 1) throw new Error('تعذر التحقق من هوية العميل بعد التعديل.');
            const current = matches[0];
            if (Object.prototype.hasOwnProperty.call(previousCustomer, 'debt')) current.debt = previousCustomer.debt;
            else delete current.debt;
            if (Object.prototype.hasOwnProperty.call(previousCustomer, 'debtDate')) current.debtDate = previousCustomer.debtDate;
            else delete current.debtDate;
            if (typeof target.saveDB !== 'function' || target.saveDB() !== true)
              throw new Error('تعذر حفظ بيانات العميل مع حماية رصيده المحاسبي.');
          }
          if (typeof target.saveDBDurably !== 'function' || await target.saveDBDurably() !== true)
            throw new Error('لم يؤكد التخزين الدائم اعتماد بيانات العميل.');
          durableAcknowledged = true;
          saveBusy = false;
          if (deferredClose && typeof originalClose === 'function') originalClose.call(target, 'addCustomerModal');
          if (deferredDebtRender && typeof originalDebtRender === 'function') originalDebtRender.call(target);
          if (deferredDirectoryRender && typeof originalDirectoryRender === 'function') originalDirectoryRender.call(target);
          if (typeof originalAlert === 'function') originalAlert.call(target, successMessage);
          activeEditingId = null;
          return true;
        } catch (error) {
          if (durableAcknowledged) {
            saveBusy = false;
            if (typeof originalAlert === 'function') originalAlert.call(target, 'تم حفظ بيانات العميل نهائياً، لكن تعذر تحديث العرض. لا تعاود الحفظ؛ أعد فتح سجل العميل أو حدّث الصفحة.');
            return true;
          }
          target.AppData = snapshot;
          let rollbackPersisted = false;
          try {
            if (typeof target.saveDB !== 'function' || target.saveDB() !== true) throw new Error('تعذر تجهيز استرجاع بيانات العميل.');
            if (typeof target.saveDBDurably !== 'function' || await target.saveDBDurably() !== true) throw new Error('تعذر تأكيد حفظ استرجاع بيانات العميل.');
            rollbackPersisted = true;
          } catch (rollbackError) {
            if (target.console && typeof target.console.error === 'function') target.console.error('ANAS customer profile rollback failed', rollbackError);
          }
          saveBusy = false;
          if (activeEditingId !== null && typeof originalEdit === 'function') originalEdit.call(target, activeEditingId);
          if (typeof originalDebtRender === 'function') originalDebtRender.call(target);
          if (typeof originalDirectoryRender === 'function') originalDirectoryRender.call(target);
          if (typeof originalAlert === 'function') originalAlert.call(target,
            'تعذر حفظ بيانات العميل: ' + String(error?.message || 'فشل الحفظ') +
            (rollbackPersisted ? '؛ أُعيدت البيانات السابقة وحُفظت دائماً.' : '؛ أُعيدت البيانات في الذاكرة لكن تعذر تأكيد حفظ التراجع.'));
          return false;
        } finally {
          target.alert = originalAlert;
          saveBusy = false;
          deferredClose = deferredDebtRender = deferredDirectoryRender = false;
        }
      };
    }

    const originalCollect = target.collectCustDebt;
    if (typeof originalCollect === 'function' && !originalCollect.__anasDurableRollbackWrapped) {
      const wrapped = async function (customerId, ...args) {
        const matches = Array.isArray(target.AppData?.customers)
          ? target.AppData.customers.filter(customer => customer && typeof customer === 'object' &&
              !Array.isArray(customer) && customer.id != null && String(customer.id) === String(customerId))
          : [];
        if (matches.length !== 1) {
          if (typeof target.alert === 'function') target.alert(matches.length
            ? 'معرّف العميل مكرر؛ أوقفنا القبض لحماية الدفتر.'
            : 'العميل غير موجود أو سجله غير صالح.');
          return false;
        }
        let snapshot;
        try { snapshot = cloneData(target.AppData); }
        catch (error) {
          if (typeof target.alert === 'function') target.alert('تعذر إنشاء نسخة حماية قبل القبض؛ لم يتم تنفيذ العملية.');
          return false;
        }
        const customer = matches[0];
        const debtState = anasGetCustomerEffectiveDebt(customer, anasGetCustomerDebtSnapshot(target), target);
        if (!debtState.valid || debtState.cents <= 0n || debtState.cents > BigInt(Number.MAX_SAFE_INTEGER)) {
          if (typeof target.alert === 'function') target.alert('رصيد العميل غير صالح أو غير قابل للتحصيل وفق الدفتر؛ لم يتم تسجيل القبض.');
          return false;
        }
        if (debtState.source === 'ledger') customer.debt = exactDecimal(debtState.cents);
        const originalAlert = target.alert;
        const originalDurable = target.saveDBDurably;
        let failureMessage = null, durableAcknowledged = false, thrown = null;
        target.alert = function (message) {
          const text = String(message ?? '');
          if (text.includes('لم يتم اعتماد القبض')) failureMessage = text;
          else if (typeof originalAlert === 'function') originalAlert.call(target, message);
        };
        if (typeof originalDurable === 'function') {
          target.saveDBDurably = async function (...saveArgs) {
            const result = await originalDurable.apply(this, saveArgs);
            if (result === true && !target.__ANAS_DEBT_ROLLBACK_IN_PROGRESS__) durableAcknowledged = true;
            return result;
          };
        }
        try { await originalCollect.call(this, customerId, ...args); }
        catch (error) { thrown = error; }
        finally {
          target.alert = originalAlert;
          if (originalDurable) target.saveDBDurably = originalDurable;
        }
        if (durableAcknowledged && (failureMessage || thrown)) {
          if (typeof originalAlert === 'function') originalAlert.call(target, 'تم حفظ سند القبض، لكن تعذر إكمال عرض ما بعد الحفظ. لا تعاود القبض؛ راجع السجل أولاً.');
          return false;
        }
        if (!failureMessage && !thrown) {
          if (!durableAcknowledged) target.AppData = snapshot;
          return durableAcknowledged;
        }
        // The V42 debt collector may already have restored and durably persisted
        // the pre-operation graph. Do not replace that live graph with this
        // wrapper's detached clone or issue a second rollback save.
        if (failureMessage && failureMessage.includes('أُعيدت الحالة السابقة وحُفظت دائماً.')) {
          if (typeof target.updateCashUI === 'function') target.updateCashUI();
          if (typeof target.renderCustomersDebts === 'function') target.renderCustomersDebts();
          if (typeof originalAlert === 'function') originalAlert.call(target, failureMessage);
          return false;
        }
        target.AppData = snapshot;
        let rollbackPersisted = false;
        try {
          if (typeof target.saveDB !== 'function' || target.saveDB() !== true) throw new Error('تعذر تجهيز استرجاع بيانات القبض.');
          if (typeof originalDurable !== 'function' || await originalDurable.call(target) !== true) throw new Error('تعذر تأكيد حفظ استرجاع بيانات القبض.');
          rollbackPersisted = true;
        } catch (rollbackError) {
          if (target.console && typeof target.console.error === 'function') target.console.error('ANAS customer collection durable rollback failed', rollbackError);
        }
        if (typeof target.updateCashUI === 'function') target.updateCashUI();
        if (typeof target.renderCustomersDebts === 'function') target.renderCustomersDebts();
        if (typeof originalAlert === 'function') originalAlert.call(target,
          (failureMessage || 'لم يتم اعتماد القبض: ' + String(thrown?.message || 'فشل الحفظ')) +
          (rollbackPersisted ? '؛ أُعيدت الحالة السابقة وحُفظت دائماً.' : '؛ أُعيدت الحالة في الذاكرة لكن تعذر تأكيد حفظ التراجع؛ لا تعاود العملية قبل فحص التخزين.'));
        return false;
      };
      wrapped.__anasDurableRollbackWrapped = true;
      target.collectCustDebt = wrapped;
    }
    return true;
  }

  const api = Object.freeze({
    anasCustomerDebtForSave,
    anasCustomerDebtFilterMatches,
    anasGetCustomerDebtCollections,
    anasRenderCustomerDebtCollections,
    setCustomerDirectoryDebtFilter,
    anasGetCustomerDebtSnapshot,
    anasGetCustomerEffectiveDebt,
    anasFormatCustomerDebtCents,
    anasBuildSystemAlerts,
    checkSystemAlerts,
    renderAlertsList,
    refreshSystemAlerts,
    installCustomerMutationGuards
  });
  Object.assign(root, api);
  installCustomerMutationGuards(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
