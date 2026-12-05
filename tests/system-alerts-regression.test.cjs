const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('        const ANAS_ALERT_DEBT_GRACE_DAYS = 30;');
const end = html.indexOf('\n        function checkSystemAlerts()', start);
assert.ok(start >= 0 && end > start, 'unified alert calculation block must exist');
const source = html.slice(start, end);

function calculate(data, ledgerRows) {
  const sandbox = { AppData: data, Date, Number, String, Array, Math, BigInt };
  if (ledgerRows !== undefined) {
    sandbox.window = { anasBuildCustomerReconciliationRows: () => ledgerRows, reportParseDate: undefined };
  }
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return sandbox.anasBuildSystemAlerts();
}

test('inventory alert is raised at or below configured threshold', () => {
  const alerts = calculate({ products: [
    { id: 'p1', name: 'Tea', stock: 4, minAlert: 5 },
    { id: 'p2', name: 'Sugar', stock: 5, minAlert: 5 },
    { id: 'p3', name: 'Rice', stock: 6, minAlert: 5 }
  ] });
  assert.deepEqual(Array.from(alerts, x => x.key), ['stock:p1', 'stock:p2']);
});

test('zero stock is critical and invalid or missing stock is not misreported as zero', () => {
  const alerts = calculate({ products: [
    { id: 'empty', name: 'Empty', stock: 0, minAlert: 0 },
    { id: 'bad', name: 'Bad', stock: 'not-a-number', minAlert: 2 },
    { id: 'missing', name: 'Missing', minAlert: 2 }
  ] });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].severity, 'critical');
  assert.equal(alerts[0].title, 'نفاد المخزون');
});

test('only positive debts older than 30 days are alerted', () => {
  const oldDate = new Date(Date.now() - 31 * 86400000).toISOString();
  const recentDate = new Date(Date.now() - 10 * 86400000).toISOString();
  const alerts = calculate({ customers: [
    { id: 'old', name: 'Old', debt: 1250, debtDate: oldDate },
    { id: 'recent', name: 'Recent', debt: 500, debtDate: recentDate },
    { id: 'settled', name: 'Settled', debt: 0, debtDate: oldDate },
    { id: 'invalid', name: 'Invalid', debt: 800, debtDate: 'not-a-date' },
    { id: 'negative', name: 'Credit', debt: -20, debtDate: oldDate }
  ] });
  assert.deepEqual(alerts.map(x => x.key), ['debt:old']);
  assert.equal(alerts[0].days, 31);
});

test('alerts are empty when stock is healthy and all customer balances are settled', () => {
  assert.equal(calculate({
    products: [{ id: 'p', name: 'Tea', stock: 12, minAlert: 5 }],
    customers: [{ id: 'c', name: 'Customer', debt: 0 }]
  }).length, 0);
});

test('duplicate records with the same stable identity produce one alert', () => {
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString();
  const alerts = calculate({ products: [
    { id: 'same-product', name: 'Tea', stock: 1, minAlert: 5 },
    { id: 'same-product', name: 'Tea duplicate row', stock: 0, minAlert: 5 }
  ], customers: [
    { id: 'same-customer', name: 'Customer', debt: 100, debtDate: oldDate },
    { id: 'same-customer', name: 'Customer duplicate row', debt: 200, debtDate: oldDate }
  ] });
  assert.equal(alerts.length, 2);
  assert.deepEqual(Array.from(alerts, x => x.key), ['stock:same-product', 'debt:same-customer']);
});

test('malformed records and invalid balances are ignored without inventing zero stock or debt', () => {
  const alerts = calculate({
    products: [null, [], { id: 'bad-stock', name: 'Bad', stock: 'x', minAlert: 2 }, { id: 'valid-zero', name: 'Empty', stock: 0, minAlert: 0 }],
    customers: [null, [], { id: 'bad-debt', name: 'Bad debt', debt: 'x', debtDate: new Date(Date.now() - 40 * 86400000).toISOString() }, { id: 'no-date', name: 'No date', debt: 50 }]
  });
  assert.deepEqual(alerts.map(item => item.key), ['stock:valid-zero']);
});

test('untrusted product and customer names remain data and are escaped at the alert HTML output boundary', () => {
  const alerts = calculate({
    products: [{ id: 'xss-product', name: '<img src=x onerror=alert(1)>', stock: 0, minAlert: 0 }],
    customers: [{ id: 'xss-customer', name: '<svg onload=alert(1)>', debt: 10, debtDate: new Date(Date.now() - 40 * 86400000).toISOString() }]
  });
  assert.equal(alerts.length, 2);
  assert.ok(alerts.every(item => item.name.includes('<') && item.name.includes('>')));
  const rendererStart = html.indexOf('function renderAlertsList(precomputedAlerts)');
  const rendererEnd = html.indexOf('function refreshSystemAlerts', rendererStart);
  const renderer = html.slice(rendererStart, rendererEnd);
  assert.ok(renderer.includes('escape(item.name)'), 'alert renderer must HTML-escape names at the output boundary');
});

test('overdue debt uses canonical reconciled customer ledger instead of stale customer summary', () => {
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString();
  const alerts = calculate({ customers: [
    { id: 'c1', name: 'Customer', ledgerVersion: 2, debt: 0, debtDate: oldDate }
  ] }, [
    { customerId: 'c1', closingBalanceCents: 123456n, invalidRows: 0, missingDateRows: 0 }
  ]);
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].detail.includes(',56 د.ج · منذ 45 يوماً'));
});

test('canonical ledger settlement suppresses stale positive customer debt summary', () => {
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString();
  const alerts = calculate({ customers: [
    { id: 'c1', name: 'Customer', ledgerVersion: 2, debt: 900, debtDate: oldDate }
  ] }, [
    { customerId: 'c1', closingBalanceCents: 0n, invalidRows: 0, missingDateRows: 0 }
  ]);
  assert.equal(alerts.length, 0);
});

test('invalid canonical customer ledger rows fail closed and do not produce debt alerts', () => {
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString();
  const alerts = calculate({ customers: [
    { id: 'c1', name: 'Customer', ledgerVersion: 2, debt: 900, debtDate: oldDate }
  ] }, [
    { customerId: 'c1', closingBalanceCents: 90000n, invalidRows: 1, missingDateRows: 0 }
  ]);
  assert.equal(alerts.length, 0);
})
test('legacy summary-only customer debt remains visible before ledger history exists', () => {
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString();
  const alerts = calculate({ customers: [
    { id: 'legacy-customer', name: 'Legacy customer', debt: 750, debtDate: oldDate }
  ] }, []);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].amount, 750);
});;
