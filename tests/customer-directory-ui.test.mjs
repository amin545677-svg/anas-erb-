import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../customer-directory-ui.js', import.meta.url), 'utf8');
const context = { window: {}, document: undefined };
vm.runInNewContext(source, context, { filename: 'customer-directory-ui.js' });
const ui = context.window.ANASCustomerDirectoryUI;
test('customer directory sorts a copy and preserves stable ordering for equal values', () => {
  const rows = [{ id: 'b', name: 'عمر', debt: 20 }, { id: 'a', name: 'أحمد', debt: 20 }, { id: 'c', name: 'أحمد', debt: 0 }];
  const original = rows.map(row => row.id);
  assert.deepEqual(Array.from(ui.sortCustomers(rows, 'debt-desc'), row => row.id), ['b', 'a', 'c']);
  assert.deepEqual(Array.from(ui.sortCustomers(rows, 'name-asc'), row => row.id), ['a', 'c', 'b']);
  const balances = [...rows, { id: 'd', name: 'زبون دائن', debt: -7.25 }, { id: 'e', name: 'بيانات تالفة', debt: 'bad' }];
  assert.deepEqual(Array.from(ui.sortCustomers(balances, 'debt-desc'), row => row.id), ['b', 'a', 'c', 'd', 'e']);
  assert.deepEqual(Array.from(ui.sortCustomers(balances, 'debt-asc'), row => row.id), ['d', 'c', 'b', 'a', 'e']);
  assert.deepEqual(rows.map(row => row.id), original);
});
test('customer directory pagination clamps page bounds and returns exact slices', () => {
  const rows = Array.from({ length: 25 }, (_, index) => index + 1);
  const page = ui.paginate(rows, 2, 10);
  assert.deepEqual(Array.from(page.items), Array.from({ length: 10 }, (_, index) => index + 11));
  assert.equal(page.page, 2);
  assert.equal(page.pageCount, 3);
  assert.equal(ui.paginate(rows, 99, 10).page, 3);
  assert.equal(ui.paginate(rows, 0, 10).page, 1);
  assert.deepEqual(Array.from(ui.paginate([], 1, 10).items), []);
});
test('customer directory distinguishes valid, blank and malformed balances without mutating records', () => {
  const rows = [{ debt: 12.5 }, { debt: '' }, { debt: 'bad' }, {}, { debt: -7.25 }];
  const before = JSON.stringify(rows);
  assert.equal(ui.balanceOf(rows[0]), 12.5);
  assert.equal(ui.balanceOf(rows[1]), 0);
  assert.equal(ui.balanceOf(rows[2]), null);
  assert.equal(ui.balanceOf(rows[4]), -7.25, 'negative balances are valid customer credit, not corrupt data');
  assert.deepEqual(JSON.parse(JSON.stringify(ui.statsFor(rows))), { total: 5, debtCount: 1, totalDebt: 12.5, invalidBalanceCount: 1 });
  assert.equal(JSON.stringify(rows), before);
});
test('staging shell, build manifest and service worker all load and cache the directory module', () => {
  const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const build = fs.readFileSync(new URL('../scripts/build-staging-hosting.mjs', import.meta.url), 'utf8');
  const worker = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(index, /<script src="\.\/customer-directory-ui\.js" defer><\/script>/);
  assert.match(build, /'customer-directory-ui\.js'/);
  assert.match(worker, /'\.\/customer-directory-ui\.js'/);
  assert.match(worker, /const APP_VERSION = 'r48'/);
});