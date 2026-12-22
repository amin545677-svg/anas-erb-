'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf('// Purchase-specific decimal parser');
const end = html.indexOf('function savePurchaseItem()', start);
assert.ok(start >= 0 && end > start, 'purchase centime and inventory valuation helpers must be isolatable');
const source = html.slice(start, end);

function aggregate(products) {
  const context = {};
  vm.createContext(context);
  vm.runInContext(source + '\nthis.aggregate = anasInventoryCostAggregateCents;', context, { timeout: 1500 });
  return context.aggregate(products);
}

test('inventory valuation returns exact cents for valid stock and unit costs', () => {
  const result = aggregate([
    { id: 'P-1', name: 'Tea 250g', stock: '3', buyPrice: '10.10' },
    { id: 'P-2', name: 'Tea 500g', stock: '2.5', buyPrice: '20.00' }
  ]);
  assert.equal(result.totalCentimes, 8030);
  assert.equal(result.validRecords, 2);
  assert.equal(result.invalidRecords, 0);
  assert.equal(result.complete, true);
  assert.deepEqual(JSON.parse(JSON.stringify(result.invalidItems)), []);
});

test('negative stock is reported as invalid and never silently clamped to zero', () => {
  const result = aggregate([
    { id: 'P-NEG', name: 'Negative item', stock: '-4', buyPrice: '12.00' },
    { id: 'P-OK', name: 'Valid item', stock: '2', buyPrice: '5.00' }
  ]);
  assert.equal(result.totalCentimes, 1000);
  assert.equal(result.validRecords, 1);
  assert.equal(result.invalidRecords, 1);
  assert.equal(result.complete, false);
  assert.deepEqual(JSON.parse(JSON.stringify(result.invalidItems)), [{
    productId: 'P-NEG',
    productName: 'Negative item',
    stock: '-4',
    reason: 'NEGATIVE_STOCK_QUANTITY'
  }]);
});

test('invalid quantity, invalid cost and per-item valuation overflow fail closed with diagnostics', () => {
  const result = aggregate([
    { id: 'P-Q', name: 'Bad quantity', stock: 'not-a-number', buyPrice: '2.00' },
    { id: 'P-C', name: 'Bad cost', stock: '1', buyPrice: 'unknown' },
    { id: 'P-O', name: 'Overflow', stock: '9007199254', buyPrice: '100000000000' }
  ]);
  assert.equal(result.invalidRecords, 3);
  assert.equal(result.complete, false);
  assert.deepEqual(JSON.parse(JSON.stringify(result.invalidItems.map(x => x.reason))), [
    'INVALID_STOCK_QUANTITY',
    'INVALID_UNIT_COST',
    'INVALID_STOCK_VALUE'
  ]);
});

test('aggregate stock valuation overflow is reported separately from per-item overflow', () => {
  const result = aggregate([
    { id: 'P-LARGE-1', name: 'Large but representable item 1', stock: '1', buyPrice: '50000000000000' },
    { id: 'P-LARGE-2', name: 'Large but representable item 2', stock: '1', buyPrice: '50000000000000' }
  ]);
  assert.equal(result.totalCentimes, 5000000000000000);
  assert.equal(result.validRecords, 1);
  assert.equal(result.invalidRecords, 1);
  assert.equal(result.complete, false);
  assert.deepEqual(JSON.parse(JSON.stringify(result.invalidItems.map(x => x.reason))), ['STOCK_VALUE_OVERFLOW']);
});

test('zero stock does not require a historical unit cost', () => {
  const result = aggregate([{ id: 'P-Z', name: 'Empty stock', stock: '0', buyPrice: '' }]);
  assert.equal(result.totalCentimes, 0);
  assert.equal(result.validRecords, 1);
  assert.equal(result.invalidRecords, 0);
  assert.equal(result.complete, true);
});

test('missing product collection remains an empty, complete valuation', () => {
  const result = aggregate(null);
  assert.equal(result.totalCentimes, 0);
  assert.equal(result.validRecords, 0);
  assert.equal(result.invalidRecords, 0);
  assert.equal(result.complete, true);
});
