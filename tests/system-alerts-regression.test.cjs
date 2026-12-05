const test = require('node:test');
const assert = require('node:assert/strict');
const alerts = require('../customer-debt-protection.js');

function calculate(data, ledgerRows) {
  const target = {
    AppData: data,
    anasToCents: value => Math.round(Number(value) * 100),
    console
  };
  if (ledgerRows !== undefined) target.anasBuildCustomerReconciliationRows = () => ledgerRows;
  return alerts.anasBuildSystemAlerts(target);
}

test('inventory alerts use finite stock and configured threshold', () => {
  const result = calculate({ products: [
    { id: 'p1', name: 'Tea', stock: 4, minAlert: 5 },
    { id: 'p2', name: 'Sugar', stock: 5, minAlert: 5 },
    { id: 'p3', name: 'Rice', stock: 6, minAlert: 5 }
  ] });
  assert.deepEqual(result.map(row => row.key), ['stock:p1', 'stock:p2']);
});

test('zero stock is critical and invalid or missing stock is never reported as zero', () => {
  const result = calculate({ products: [
    { id: 'empty', name: 'Empty', stock: 0, minAlert: 0 },
    { id: 'bad', name: 'Bad', stock: 'not-a-number', minAlert: 2 },
    { id: 'null', name: 'Null stock', stock: null, minAlert: 2 },
    { id: 'blank', name: 'Blank stock', stock: '', minAlert: 2 },
    { id: 'boolean', name: 'Boolean stock', stock: false, minAlert: 2 },
    { id: 'missing', name: 'Missing', minAlert: 2 }
  ] });
  assert.equal(result.length, 1);
  assert.equal(result[0].severity, 'critical');
  assert.equal(result[0].title, 'نفاد المخزون');
});

test('only positive debts older than 30 days are alerted', () => {
  const oldDate = new Date(Date.now() - 31 * 86400000).toISOString();
  const recentDate = new Date(Date.now() - 10 * 86400000).toISOString();
  const result = calculate({ customers: [
    { id: 'old', name: 'Old', debt: 1250, debtDate: oldDate },
    { id: 'recent', name: 'Recent', debt: 500, debtDate: recentDate },
    { id: 'settled', name: 'Settled', debt: 0, debtDate: oldDate },
    { id: 'invalid', name: 'Invalid', debt: 'not-a-number', debtDate: oldDate },
    { id: 'missing-date', name: 'Missing date', debt: 1000 }
  ] });
  assert.equal(result.length, 1);
  assert.equal(result[0].key, 'debt:old');
  assert.ok(result[0].amount.includes('250,00'));
  assert.equal(result[0].days, 31);
});

test('canonical ledger overrides stale summary debt and preserves legacy summary-only balances', () => {
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString();
  const result = calculate({ customers: [
    { id: 'canonical', name: 'Canonical', ledgerVersion: 2, debt: 0, debtDate: oldDate },
    { id: 'legacy', name: 'Legacy', debt: 750, debtDate: oldDate }
  ] }, [
    { customerId: 'canonical', closingBalanceCents: 90000n, invalidRows: 0, missingDateRows: 0 }
  ]);
  assert.equal(result.length, 2);
  assert.equal(result.find(row => row.key === 'debt:canonical').amount, '900,00 د.ج');
  assert.equal(result.find(row => row.key === 'debt:legacy').amount, '750,00 د.ج');
});

test('invalid canonical ledger rows fail closed rather than alerting stale summary debt', () => {
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString();
  const result = calculate({ customers: [
    { id: 'c1', name: 'Customer', ledgerVersion: 2, debt: 900, debtDate: oldDate }
  ] }, [
    { customerId: 'c1', closingBalanceCents: 90000n, invalidRows: 1, missingDateRows: 0 }
  ]);
  assert.equal(result.length, 0);
});

test('legacy opening debt remains visible when the only invoice is a draft', () => {
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString();
  const result = calculate({ customers: [
    { id: 'legacy', name: 'Legacy', debt: 750, debtDate: oldDate }
  ], invoices: [
    { id: 'DRAFT', customerId: 'legacy', status: 'DRAFT', total: 999, paid: 0 }
  ] }, []);
  assert.equal(result.length, 1);
  assert.equal(result[0].amount, '750,00 د.ج');
});

test('badge and alert modal render the same list and escape untrusted names', () => {
  const badge = {
    textContent: '', innerText: '', hidden: true, style: {},
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    closest() { return { setAttribute: (name, value) => { this.buttonLabel = value; } }; }
  };
  const container = { innerHTML: '', setAttribute(name, value) { this[name] = value; } };
  const target = {
    AppData: {
      products: [{ id: 'xss-product', name: '<script>alert(1)</script>', stock: 0, minAlert: 5 }],
      customers: [{ id: 'xss-customer', name: '<img src=x onerror=alert(1)>', debt: 100, debtDate: new Date(Date.now() - 40 * 86400000).toISOString() }]
    },
    document: { getElementById(id) { return id === 'notifBadgeCount' ? badge : id === 'alertModalMessageList' ? container : null; } },
    anasToCents: value => Math.round(Number(value) * 100),
    alert() {}, console
  };
  alerts.installCustomerMutationGuards(target);
  const badgeAlerts = target.checkSystemAlerts();
  const listAlerts = target.renderAlertsList();
  assert.equal(badgeAlerts.length, 2);
  assert.equal(listAlerts.length, 2);
  assert.equal(badge.textContent, '2');
  assert.equal(badge.hidden, false);
  assert.equal(badge.attributes['aria-label'], 'عدد التنبيهات: 2');
  assert.ok(container.innerHTML.includes('&lt;script&gt;'));
  assert.ok(container.innerHTML.includes('&lt;img'));
  assert.doesNotMatch(container.innerHTML, /<script>|<img/);
});

test('customer alerts reject duplicate customer IDs and invalid dates', () => {
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString();
  const result = calculate({ customers: [
    { id: 'dup', name: 'A', debt: 100, debtDate: oldDate },
    { id: 'dup', name: 'B', debt: 200, debtDate: oldDate },
    { id: 'bad-date', name: 'Bad date', debt: 500, debtDate: 'not-a-date' }
  ] });
  assert.equal(result.length, 0);
});

test('alert refresh hooks recompute badges after durable writes and app hydration/commit events', async () => {
  const listeners = new Map();
  const badge = { textContent: '', innerText: '', hidden: true, style: {}, setAttribute() {}, closest() { return null; } };
  const modal = { classList: { contains: () => true } };
  const stamp = { textContent: '' };
  const container = { innerHTML: '', setAttribute() {} };
  const document = {
    readyState: 'complete',
    visibilityState: 'visible',
    getElementById(id) {
      return id === 'notifBadgeCount' ? badge :
        id === 'alertModal' ? modal :
        id === 'alertLastUpdated' ? stamp :
        id === 'alertModalMessageList' ? container : null;
    },
    addEventListener(name, fn) { listeners.set('document:' + name, fn); }
  };
  const target = {
    AppData: { products: [{ id: 'tea', name: 'Tea', stock: 8, minAlert: 5 }], customers: [] },
    document,
    addEventListener(name, fn) { listeners.set('window:' + name, fn); },
    saveDB() { return true; },
    async saveDBDurably() { return true; },
    anasToCents: value => Math.round(Number(value) * 100),
    console
  };
  alerts.installCustomerMutationGuards(target);
  assert.equal(badge.hidden, true);
  target.AppData.products[0].stock = 2;
  assert.equal(target.saveDB(), true);
  assert.equal(badge.textContent, '1');
  assert.match(container.innerHTML, /نقص المخزون/);
  target.AppData.products[0].stock = 9;
  assert.equal(await target.saveDBDurably(), true);
  assert.equal(badge.hidden, true);
  assert.match(container.innerHTML, /لا يوجد تنبيهات حالياً/);
  target.AppData.products[0].stock = 0;
  listeners.get('window:anas:storage-hydrated')();
  assert.equal(badge.textContent, '1');
  assert.equal(target.refreshSystemAlerts().length, 1);
  assert.match(stamp.textContent, /آخر تحديث:/);
});

test('manual alert refresh control is installed safely and refreshes the visible list', () => {
  const nodes = new Map();
  const makeNode = tagName => ({
    tagName, id: '', textContent: '', innerHTML: '', style: {}, attributes: {}, children: [], listeners: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, handler) { this.listeners[name] = handler; },
    appendChild(child) { this.children.push(child); child.parentNode = this; if (child.id) nodes.set(child.id, child); }
  });
  const parent = {
    children: [],
    insertBefore(node, before) {
      const index = this.children.indexOf(before);
      this.children.splice(index < 0 ? this.children.length : index, 0, node);
      node.parentNode = this;
      if (node.id) nodes.set(node.id, node);
    }
  };
  const list = makeNode('div');
  list.id = 'alertModalMessageList';
  list.parentNode = parent;
  parent.children.push(list);
  nodes.set(list.id, list);
  const badge = { textContent: '', innerText: '', hidden: true, style: {}, setAttribute() {}, closest() { return null; } };
  const modal = { classList: { contains: () => true } };
  const document = {
    readyState: 'complete',
    getElementById(id) {
      return id === 'notifBadgeCount' ? badge : id === 'alertModal' ? modal : nodes.get(id) || null;
    },
    createElement: makeNode,
    addEventListener() {},
    querySelectorAll() { return []; }
  };
  const target = {
    AppData: { products: [{ id: 'p1', name: 'شاي', stock: 7, minAlert: 5 }], customers: [] },
    document,
    addEventListener() {},
    console
  };
  alerts.installCustomerMutationGuards(target);
  const controls = document.getElementById('alertRefreshControls');
  assert.ok(controls, 'manual refresh controls should be added to the existing alert modal');
  const button = controls.children[0];
  assert.equal(button.textContent, '↻ تحديث التنبيهات');
  assert.equal(typeof button.listeners.click, 'function');
  target.AppData.products[0].stock = 0;
  button.listeners.click();
  assert.equal(badge.textContent, '1');
  assert.match(list.innerHTML, /نفاد المخزون/);
  assert.match(document.getElementById('alertLastUpdated').textContent, /آخر تحديث:/);
});
