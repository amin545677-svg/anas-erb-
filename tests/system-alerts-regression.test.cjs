import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('        const ANAS_ALERT_DEBT_GRACE_DAYS = 30;');
const end = html.indexOf('\n        function checkSystemAlerts()', start);
assert.ok(start >= 0 && end > start, 'unified alert calculation block must exist');
const source = html.slice(start, end);

function calculate(data) {
  const sandbox = { AppData: data, Date, Number, String, Array, Math, BigInt };
  return requireFunction(sandbox);
}
function requireFunction(sandbox) {
  // Execute only the pure alert calculator; no DOM, storage, or network access.
  const vm = require('node:vm');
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
  assert.deepEqual(alerts.map(x => x.key), ['stock:p1', 'stock:p2']);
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
