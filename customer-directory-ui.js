(function () {
  'use strict';
  const state = { page: 1, pageSize: 12, sort: 'name-asc', initialized: false };
  const collator = new Intl.Collator('ar', { sensitivity: 'base', numeric: true });
  function balanceOf(customer) {
    const raw = customer && customer.debt;
    if (raw === null || raw === undefined || raw === '') return 0;
    if (typeof raw === 'string' && !raw.trim()) return 0;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }
  function sortCustomers(customers, mode) {
    const rows = (Array.isArray(customers) ? customers : []).map((customer, index) => ({ customer, index }));
    rows.sort((a, b) => {
      const av = a.customer || {}, bv = b.customer || {};
      let result = 0;
      if (mode === 'debt-desc' || mode === 'debt-asc') {
        const x = balanceOf(av), y = balanceOf(bv);
        if (x === null || y === null) result = x === null ? (y === null ? 0 : 1) : -1;
        else result = mode === 'debt-desc' ? y - x : x - y;
      } else {
        result = collator.compare(String(av.name || ''), String(bv.name || ''));
        if (mode === 'name-desc') result *= -1;
      }
      return result || a.index - b.index;
    });
    return rows.map(row => row.customer);
  }
  function paginate(items, page, pageSize) {
    const rows = Array.isArray(items) ? items : [];
    const size = Math.max(1, Math.floor(Number(pageSize) || 12));
    const pageCount = Math.max(1, Math.ceil(rows.length / size));
    const currentPage = Math.min(pageCount, Math.max(1, Math.floor(Number(page) || 1)));
    return { items: rows.slice((currentPage - 1) * size, currentPage * size), page: currentPage, pageCount, total: rows.length, pageSize: size };
  }
  function statsFor(customers) {
    const rows = Array.isArray(customers) ? customers : [];
    let debtCount = 0, totalDebt = 0, invalidBalanceCount = 0;
    rows.forEach(customer => {
      const balance = balanceOf(customer);
      if (balance === null) invalidBalanceCount++;
      else if (balance > 0) { debtCount++; totalDebt += balance; }
    });
    return { total: rows.length, debtCount, totalDebt, invalidBalanceCount };
  }
  const api = { balanceOf, sortCustomers, paginate, statsFor };
  if (typeof window !== 'undefined') window.ANASCustomerDirectoryUI = api;
  if (typeof document === 'undefined') return;

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const money = value => Number(value || 0).toLocaleString('fr-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' د.ج';
  function normalized(value) {
    return String(value ?? '').normalize('NFKC').toLocaleLowerCase('ar')
      .replace(/[\u064B-\u065F\u0670]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').trim();
  }
  function queryMatches(customer, query) {
    if (!query) return true;
    const fields = [customer.name, customer.phone, customer.phone2, customer.address, customer.rc, customer.nif, customer.nis, customer.art, customer.id];
    if (typeof window.anasQueryMatches === 'function') return window.anasQueryMatches(fields, query);
    const needle = normalized(query);
    return fields.some(value => normalized(value).includes(needle));
  }
  function debtMatches(customer, filter) {
    if (typeof window.anasCustomerDebtFilterMatches === 'function') return window.anasCustomerDebtFilterMatches(customer, filter);
    const value = balanceOf(customer);
    if (filter === 'debt') return value !== null && value > 0;
    if (filter === 'clear') return value === 0;
    return true;
  }

  function ensureShell() {
    const view = document.getElementById('view-customers');
    const list = document.getElementById('customerDirectoryList');
    if (!view || !list) return null;
    const card = list.closest('.card');
    if (!card) return null;
    if (!state.initialized) {
      const oldMenu = view.querySelector(':scope > .action-menu-list');
      if (oldMenu) {
        const details = document.createElement('details');
        details.className = 'anas-customer-legacy-actions';
        const summary = document.createElement('summary');
        summary.textContent = 'العمليات المالية والتقارير';
        details.appendChild(summary);
        details.appendChild(oldMenu);
        view.insertBefore(details, card);
        view.insertBefore(card, details);
        const firstAction = oldMenu.querySelector('.menu-action-card[onclick*="openAddCustomerModal"]');
        if (firstAction) firstAction.remove();
      }
      card.classList.add('anas-customer-directory');
      const heading = card.querySelector('h3');
      if (heading) heading.textContent = 'دليل الزبائن';
      const intro = card.querySelector('p');
      if (intro) intro.textContent = 'إدارة موحدة لبيانات الزبائن وأرصدتهم، مع بحث سريع وفرز وصفحات مناسبة للهاتف.';
      const search = document.getElementById('customerDirectorySearch');
      if (search) {
        search.placeholder = 'ابحث بالاسم أو الهاتف أو العنوان أو NIF أو RC...';
        search.setAttribute('aria-label', 'البحث في دليل الزبائن');
        search.removeAttribute('oninput');
      }
      const addButton = document.createElement('button');
      addButton.type = 'button'; addButton.className = 'anas-customer-add'; addButton.textContent = '＋ إضافة زبون';
      addButton.addEventListener('click', () => { if (typeof window.openAddCustomerModal === 'function') window.openAddCustomerModal(); });
      if (heading) heading.insertAdjacentElement('afterend', addButton);
      const stats = document.createElement('div');
      stats.id = 'anasCustomerDirectoryStats'; stats.className = 'anas-customer-stats'; stats.setAttribute('aria-live', 'polite');
      if (search) search.insertAdjacentElement('beforebegin', stats);
      const toolbar = document.createElement('div');
      toolbar.className = 'anas-customer-toolbar';
      toolbar.innerHTML = '<label for="anasCustomerSort">ترتيب العرض</label><select id="anasCustomerSort" aria-label="ترتيب الزبائن"><option value="name-asc">الاسم: أ إلى ي</option><option value="name-desc">الاسم: ي إلى أ</option><option value="debt-desc">أعلى رصيد مستحق</option><option value="debt-asc">أقل رصيد مستحق</option></select>';
      const filterGroup = card.querySelector('[data-customer-debt-filter]')?.parentElement;
      if (filterGroup) filterGroup.insertAdjacentElement('beforebegin', toolbar);
      else if (search) search.insertAdjacentElement('afterend', toolbar);
      const status = document.createElement('div');
      status.id = 'anasCustomerDirectoryStatus'; status.className = 'anas-customer-status'; status.setAttribute('role', 'status');
      list.insertAdjacentElement('beforebegin', status);
      const pagination = document.createElement('div');
      pagination.id = 'anasCustomerDirectoryPagination'; pagination.className = 'anas-customer-pagination'; pagination.setAttribute('aria-label', 'صفحات دليل الزبائن');
      list.insertAdjacentElement('afterend', pagination);
      if (search) search.addEventListener('input', () => { state.page = 1; render(); });
      toolbar.querySelector('select').addEventListener('change', event => { state.sort = event.target.value; state.page = 1; render(); });
      pagination.addEventListener('click', event => {
        const button = event.target.closest('button[data-page]');
        if (!button || button.disabled) return;
        state.page = Number(button.dataset.page) || 1; render();
      });
      list.addEventListener('click', event => {
        const button = event.target.closest('button[data-edit-customer]');
        if (!button) return;
        if (typeof window.editCustomer === 'function') window.editCustomer(button.getAttribute('data-edit-customer'));
      });
      if (!document.getElementById('anas-customer-directory-styles')) {
        const style = document.createElement('style');
        style.id = 'anas-customer-directory-styles';
        style.textContent = `
          #view-customers .anas-customer-directory{padding:14px;margin:10px 0;border-radius:18px}
          #view-customers .anas-customer-directory h3{display:inline-block;margin:0 10px 10px 0;font-size:19px;font-weight:900}
          #view-customers .anas-customer-add{float:left;min-height:42px;padding:8px 13px;border:0;border-radius:11px;background:var(--mp-accent,#2563eb);color:#fff;font-weight:800}
          #view-customers #customerDirectorySearch{clear:both;width:100%;min-height:48px;font-size:16px;border-radius:12px}
          #view-customers .anas-customer-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0}
          #view-customers .anas-customer-stat{min-width:0;padding:11px;border:1px solid var(--border-color,#dbe3ee);border-radius:13px;background:var(--card-bg,#f8fafc)}
          #view-customers .anas-customer-stat small{display:block;color:var(--text-muted,#64748b);font-size:11px}
          #view-customers .anas-customer-stat strong{display:block;margin-top:4px;font-size:17px;overflow-wrap:anywhere}
          #view-customers .anas-customer-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:10px 0}
          #view-customers .anas-customer-toolbar label{font-size:12px;color:var(--text-muted,#64748b)}
          #view-customers .anas-customer-toolbar select{max-width:68%;min-height:40px;padding:6px 9px;border:1px solid var(--border-color,#cbd5e1);border-radius:10px;background:var(--input-bg,#fff);color:var(--text-color,var(--anas-text,#172033))}
          #view-customers .anas-customer-status{font-size:12px;color:var(--text-muted,#64748b);margin:8px 2px}
          #view-customers .anas-customer-card{margin:9px 0;padding:13px;border:1px solid var(--border-color,#dbe3ee);border-radius:15px;background:var(--card-bg,#fff);color:var(--text-color,var(--anas-text,#172033));box-shadow:0 2px 8px rgba(15,23,42,.045)}
          #view-customers .anas-customer-main{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
          #view-customers .anas-customer-name{font-size:15px;font-weight:900;overflow-wrap:anywhere}
          #view-customers .anas-customer-meta{margin-top:5px;font-size:12px;color:var(--text-muted,#64748b);overflow-wrap:anywhere;line-height:1.7}
          #view-customers .anas-customer-balance{flex:0 0 auto;text-align:left;max-width:45%;font-size:12px}
          #view-customers .anas-customer-balance strong{display:block;font-size:13px;overflow-wrap:anywhere}
          #view-customers .anas-customer-actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:11px}
          #view-customers .anas-customer-actions a,#view-customers .anas-customer-actions button{display:inline-flex;align-items:center;justify-content:center;min-height:38px;padding:7px 10px;border:1px solid var(--border-color,#cbd5e1);border-radius:10px;background:var(--card-bg,#fff);color:var(--text-color,var(--anas-text,#172033));font-size:12px;font-weight:800;text-decoration:none}
          #view-customers .anas-customer-edit{background:var(--mp-accent,#2563eb)!important;color:#fff!important;border-color:transparent!important}
          #view-customers .anas-customer-card details{margin-top:9px;font-size:12px;color:var(--text-muted,#64748b)}
          #view-customers .anas-customer-pagination{display:flex;align-items:center;justify-content:center;gap:8px;margin:12px 0;flex-wrap:wrap}
          #view-customers .anas-customer-pagination button{min-width:42px;min-height:40px;border:1px solid var(--border-color,#cbd5e1);border-radius:10px;background:var(--card-bg,#fff);color:var(--text-color,var(--anas-text,#172033));font-weight:800}
          #view-customers .anas-customer-pagination button:disabled{opacity:.4}
          #view-customers .anas-customer-pagination span{font-size:12px;color:var(--text-muted,#64748b)}
          #view-customers .anas-customer-legacy-actions{margin:10px 0;padding:11px;border:1px solid var(--border-color,#dbe3ee);border-radius:13px;background:var(--card-bg,#fff)}
          #view-customers .anas-customer-legacy-actions summary{cursor:pointer;font-weight:800;font-size:13px;padding:5px}
          :root[data-anas-theme="dark"] #view-customers .anas-customer-stat,:root[data-anas-theme="dark"] #view-customers .anas-customer-card,:root[data-anas-theme="dark"] #view-customers .anas-customer-legacy-actions{background:#172338;color:#f1f5f9;border-color:#465773}
          :root[data-anas-theme="dark"] #view-customers .anas-customer-toolbar select,:root[data-anas-theme="dark"] #view-customers .anas-customer-actions a,:root[data-anas-theme="dark"] #view-customers .anas-customer-actions button,:root[data-anas-theme="dark"] #view-customers .anas-customer-pagination button{background:#111c2e;color:#f1f5f9;border-color:#52647f}
          @media(max-width:420px){#view-customers .anas-customer-stats{grid-template-columns:repeat(2,minmax(0,1fr))}#view-customers .anas-customer-stat:last-child{grid-column:1/-1}}
          @media(min-width:760px){#view-customers .anas-customer-directory{padding:18px}#view-customers #customerDirectoryList{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#view-customers .anas-customer-card{margin:0}}
        `;
        document.head.appendChild(style);
      }
      state.initialized = true;
    }
    return { list, search: document.getElementById('customerDirectorySearch') };
  }

  function render() {
    const shell = ensureShell();
    if (!shell) return;
    const all = Array.isArray(window.AppData?.customers) ? window.AppData.customers.filter(Boolean) : [];
    const query = shell.search ? shell.search.value : '';
    const filter = window.anasCustomerDirectoryDebtFilter || 'all';
    const filtered = all.filter(customer => queryMatches(customer, query) && debtMatches(customer, filter));
    const page = paginate(sortCustomers(filtered, state.sort), state.page, state.pageSize);
    state.page = page.page;
    const summary = statsFor(all);
    const stats = document.getElementById('anasCustomerDirectoryStats');
    if (stats) stats.innerHTML =
      '<div class="anas-customer-stat"><small>إجمالي الزبائن</small><strong>' + summary.total.toLocaleString('fr-DZ') + '</strong></div>' +
      '<div class="anas-customer-stat"><small>زبائن عليهم ديون</small><strong>' + summary.debtCount.toLocaleString('fr-DZ') + '</strong></div>' +
      '<div class="anas-customer-stat"><small>إجمالي الديون</small><strong style="color:#dc2626">' + money(summary.totalDebt) + '</strong></div>';
    const status = document.getElementById('anasCustomerDirectoryStatus');
    if (status) status.textContent = 'عرض ' + (page.total ? (page.page - 1) * page.pageSize + 1 : 0) + '–' +
      Math.min(page.page * page.pageSize, page.total) + ' من ' + page.total + ' نتيجة' +
      (summary.invalidBalanceCount ? ' · تنبيه: ' + summary.invalidBalanceCount + ' رصيد غير صالح يحتاج مراجعة' : '');

    const safe = escapeHtml;
    shell.list.innerHTML = page.items.length ? page.items.map(customer => {
      const balance = balanceOf(customer);
      const phone = String(customer.phone || '').replace(/[^\d+]/g, '');
      const phone2 = String(customer.phone2 || '').replace(/[^\d+]/g, '');
      let whatsapp = '';
      try {
        const engine = window.ANASAdvancedFinancialEngine;
        if (engine && typeof engine.buildWhatsAppStatementUrl === 'function') whatsapp = engine.buildWhatsAppStatementUrl(customer) || '';
      } catch (_) {}
      const collections = typeof window.anasRenderCustomerDebtCollections === 'function'
        ? window.anasRenderCustomerDebtCollections(customer, window.AppData?.cashMovements) : '';
      return '<article class="anas-customer-card"><div class="anas-customer-main"><div style="min-width:0;flex:1">' +
        '<div class="anas-customer-name">' + safe(customer.name || 'زبون بدون اسم') + '</div>' +
        '<div class="anas-customer-meta">📞 ' + safe(customer.phone || 'لا يوجد هاتف') + (customer.phone2 ? ' · ' + safe(customer.phone2) : '') + '</div>' +
        '<div class="anas-customer-meta">📍 ' + safe(customer.address || 'العنوان غير مسجل') + '</div></div>' +
        '<div class="anas-customer-balance"><small style="color:var(--text-muted,#64748b)">الرصيد المستحق</small><strong style="color:' +
        (balance === null ? '#d97706' : balance > 0 ? '#dc2626' : balance < 0 ? '#2563eb' : '#16a34a') + '">' +
        (balance === null ? 'رصيد غير صالح' : balance < 0 ? 'رصيد دائن: ' + money(Math.abs(balance)) : money(balance)) + '</strong></div></div><div class="anas-customer-actions">' +
        (phone ? '<a href="tel:' + safe(phone) + '" aria-label="اتصال بالزبون">📞 اتصال</a>' : '') +
        (phone2 ? '<a href="tel:' + safe(phone2) + '" aria-label="اتصال بالرقم الثاني">☎️ الرقم الثاني</a>' : '') +
        (whatsapp ? '<a href="' + safe(whatsapp) + '" target="_blank" rel="noopener noreferrer">واتساب · كشف الحساب</a>' : '') +
        '<button type="button" class="anas-customer-edit" data-edit-customer="' + safe(customer.id) + '">✏️ تعديل البيانات</button>' +
        '</div><details><summary>البيانات الإدارية والحركة</summary><div style="line-height:1.9;margin-top:6px;overflow-wrap:anywhere">' +
        'RC: ' + safe(customer.rc || '—') + ' · NIF: ' + safe(customer.nif || '—') + '<br>NIS: ' +
        safe(customer.nis || '—') + ' · Art: ' + safe(customer.art || '—') + '<br>GPS: ' + safe(customer.location || '—') +
        '</div>' + (collections || '') + '</details></article>';
    }).join('') : '<div class="anas-customer-card" style="grid-column:1/-1;text-align:center;padding:24px">' +
      '<div style="font-size:30px">👥</div><strong>' + (all.length ? 'لا توجد نتائج مطابقة' : 'لا يوجد زبائن مسجلون') +
      '</strong><p style="font-size:13px;color:var(--text-muted,#64748b)">' +
      (all.length ? 'غيّر البحث أو الفلتر لعرض نتائج أخرى.' : 'أضف أول زبون ليظهر هنا.') +
      '</p>' + (all.length ? '<button type="button" class="anas-customer-edit" onclick="clearCustomerDirectorySearch()">مسح البحث</button>' : '') + '</div>';

    const pagination = document.getElementById('anasCustomerDirectoryPagination');
    if (pagination) pagination.innerHTML = page.pageCount > 1
      ? '<button type="button" data-page="' + (page.page - 1) + '" ' + (page.page <= 1 ? 'disabled' : '') +
        ' aria-label="الصفحة السابقة">السابق</button><span>صفحة ' + page.page + ' من ' + page.pageCount +
        '</span><button type="button" data-page="' + (page.page + 1) + '" ' + (page.page >= page.pageCount ? 'disabled' : '') +
        ' aria-label="الصفحة التالية">التالي</button>'
      : '<span>' + (page.total ? 'جميع النتائج معروضة' : 'لا توجد صفحات إضافية') + '</span>';

    document.querySelectorAll('#view-customers [data-customer-debt-filter]').forEach(button => {
      const active = button.getAttribute('data-customer-debt-filter') === filter;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  window.renderCustomerDirectory = render;
  window.clearCustomerDirectorySearch = function () {
    const input = document.getElementById('customerDirectorySearch');
    if (input) input.value = '';
    state.page = 1; render();
  };
  function initialize() { ensureShell(); render(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();