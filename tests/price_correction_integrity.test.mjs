import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

function isolate(source, endMarker, context = {}) {
  const start = html.indexOf(source);
  const end = html.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'production source block must be isolatable: ' + source);
  const sandbox = { ...context, console, Number, String, Object, Array, Math };
  vm.createContext(sandbox);
  vm.runInContext(html.slice(start, end), sandbox);
  return sandbox;
}

test('shared decimal parser accepts comma and dot and rejects mixed separators', () => {
  const sandbox = isolate('function anasDecimalToScaledInteger', 'function anasToCents');
  const parse = vm.runInContext('anasDecimalToScaledInteger', sandbox);
  assert.equal(parse('125,50', 2), 12550);
  assert.equal(parse('125.50', 2), 12550);
  assert.equal(parse('0,25', 2), 25);
  assert.ok(Number.isNaN(parse('1,2.3', 2)));
  assert.ok(Number.isNaN(parse('1.2,3', 2)));
});

test('manual POS line price accepts comma decimal separator', () => {
  const cart = [{ id: 'p1', name: 'Tea', qty: 2, price: 10 }];
  const sandbox = isolate('function setPosCartItemPrice', 'function removePosCartItem', {
    posCart: cart,
    anasToCents: value => {
      const raw = String(value).trim();
      if (!/^\\d+(?:[.,]\\d{1,2})?$/.test(raw)) return NaN;
      return Math.round(Number(raw.replace(',', '.')) * 100);
    },
    anasCentsToCurrency: cents => cents / 100,
    snapshotPosCart: () => cart.map(item => ({ ...item })),
    restorePosCart: old => { cart.splice(0, cart.length, ...old); },
    savePosCartChange: () => true,
    alert: message => { throw new Error(message); }
  });
  assert.equal(vm.runInContext('setPosCartItemPrice', sandbox)(0, '17,75'), true);
  assert.equal(cart[0].price, 17.75);
});

test('price tier change writes active cart to persisted screen map', () => {
  const cart = [{ id: 'p1', price: 10, qty: 1 }];
  const map = { tab1: [{ id: 'old', price: 1 }], tab2: [{ id: 'other', price: 2 }] };
  const app = { activePriceTier: 1, activePosScreenTab: 'tab1', posScreensCarts: map,
    products: [{ id: 'p1', price1: 10, price2: 8, price3: 6 }] };
  const sandbox = isolate('function setPosPriceTier', 'function old_renderQuickProducts', {
    AppData: app, posCart: cart, saveDB: () => true, renderPosTable() {}, alert() {}
  });
  assert.equal(vm.runInContext('setPosPriceTier', sandbox)(2), true);
  assert.equal(app.activePriceTier, 2);
  assert.equal(app.posScreensCarts.tab1[0].price, 8);
  assert.equal(app.posScreensCarts.tab2[0].price, 2);
});

test('failed price tier write restores previous tier, cart and map identity', () => {
  const cart = [{ id: 'p1', price: 10, qty: 1 }];
  const map = { tab1: cart };
  const app = { activePriceTier: 1, activePosScreenTab: 'tab1', posScreensCarts: map,
    products: [{ id: 'p1', price1: 10, price2: 8, price3: 6 }] };
  const sandbox = isolate('function setPosPriceTier', 'function old_renderQuickProducts', {
    AppData: app, posCart: cart, saveDB: () => false, renderPosTable() {}, alert() {}
  });
  assert.equal(vm.runInContext('setPosPriceTier', sandbox)(2), false);
  assert.equal(app.activePriceTier, 1);
  assert.equal(sandbox.posCart[0].price, 10);
  assert.equal(app.posScreensCarts, map);
  assert.equal(map.tab1[0].price, 10, 'failed tier save must not mutate the original persisted cart row');
});

test('bulk price correction preserves centimes and accepts comma percentages', () => {
  const product = { id: 'p1', name: 'Tea', price1: 19.95, price2: 0.5, price3: '' };
  const alerts = [];
  const sandbox = isolate('function bulkEditPricesPrompt', '// ================= بطاقة المنتج والوحدة والصور =================', {
    AppData: { products: [product] },
    prompt: () => '5,25', confirm: () => true,
    anasDecimalToScaledInteger: (value, places) => {
      const raw = String(value).trim();
      if (!/^[+-]?\\d+(?:[.,]\\d*)?$/.test(raw)) return NaN;
      return Math.round(Number(raw.replace(',', '.')) * (10 ** places));
    },
    anasToCents: value => Math.round(Number(String(value).replace(',', '.')) * 100),
    anasCentsToCurrency: cents => cents / 100,
    saveDB: () => true, renderQuickProducts() {}, renderInventoryList() {},
    alert: message => alerts.push(String(message)), confirm: () => true
  });
  vm.runInContext('bulkEditPricesPrompt()', sandbox);
  assert.equal(product.price1, 21);
  assert.equal(product.price2, 0.53);
  assert.equal(alerts.length, 1);
});

test('bulk price correction restores all original prices when persistence fails', () => {
  const product = { id: 'p1', name: 'Tea', price1: 19.95, price2: 0.5, price3: 0 };
  const sandbox = isolate('function bulkEditPricesPrompt', '// ================= بطاقة المنتج والوحدة والصور =================', {
    AppData: { products: [product] }, prompt: () => '-10', confirm: () => true,
    anasDecimalToScaledInteger: (value, places) => Math.round(Number(String(value).replace(',', '.')) * (10 ** places)),
    anasToCents: value => Math.round(Number(value) * 100),
    anasCentsToCurrency: cents => cents / 100,
    saveDB: () => false, alert() {}, console
  });
  vm.runInContext('bulkEditPricesPrompt()', sandbox);
  assert.equal(product.price1, 19.95);
  assert.equal(product.price2, 0.5);
  assert.equal(product.price3, 0);
});

test('product form accepts comma decimals and caps money at two decimal places', () => {
  assert.match(html, /const normalized=raw\\.replace\\(',', '\\\.'\\)/);
  assert.match(html, /maxDecimals:2/);
  for (const id of ['newProdPrice1Input','newProdPrice2Input','newProdPrice3Input','newProdBuyCostInput']) {
    assert.match(html, new RegExp('type="text" inputmode="decimal" autocomplete="off" id="' + id + '"'));
  }
});
