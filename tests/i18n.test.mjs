import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../core/i18n.js', import.meta.url), 'utf8');

function createRuntime(initialLanguage = null) {
  const values = new Map();
  if (initialLanguage) values.set('anas.erp.ui.language.v1', initialLanguage);
  const root = {
    localStorage: {
      getItem(key) { return values.has(key) ? values.get(key) : null; },
      setItem(key, value) { values.set(key, String(value)); }
    },
    Intl,
    Date,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    dispatchEvent() { return true; }
  };
  vm.runInNewContext(source, { window: root, Intl, Date, console });
  return { api: root.ANASI18n, values };
}

test('supports exactly Arabic, English and French with Arabic as the safe default', () => {
  const { api } = createRuntime();
  assert.deepEqual(Array.from(api.supportedLanguages), ['ar', 'en', 'fr']);
  assert.equal(api.getLanguage(), 'ar');
  assert.equal(api.getDirection(), 'rtl');
});

test('loads a valid saved language and rejects unsupported values', () => {
  const { api } = createRuntime('fr');
  assert.equal(api.getLanguage(), 'fr');
  assert.equal(api.getDirection(), 'ltr');
  assert.equal(api.setLanguage('de'), false);
  assert.equal(api.getLanguage(), 'fr');
});

test('switches language, direction and persists the preference', () => {
  const { api, values } = createRuntime();
  assert.equal(api.setLanguage('en'), true);
  assert.equal(api.getLanguage(), 'en');
  assert.equal(api.getDirection(), 'ltr');
  assert.equal(values.get(api.storageKey), 'en');
  assert.equal(api.setLanguage('ar'), true);
  assert.equal(api.getDirection(), 'rtl');
});

test('translates known static labels and preserves unknown business text', () => {
  const { api } = createRuntime();
  assert.equal(api.translate('المبيعات', 'en'), 'Sales');
  assert.equal(api.translate('المخزون', 'fr'), 'Stock');
  assert.equal(api.translate('منتج شريفي الخاص', 'en'), 'منتج شريفي الخاص');
  assert.equal(api.translate('المبيعات', 'ar'), 'المبيعات');
});

test('formats numbers, dates and currency using the active interface locale', () => {
  const { api } = createRuntime();
  api.setLanguage('en', { persist:false });
  assert.equal(api.formatNumber(1234.5), new Intl.NumberFormat('en-GB').format(1234.5));
  assert.equal(api.formatDate(new Date('2026-12-19T00:00:00Z')), new Intl.DateTimeFormat('en-GB', {year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date('2026-12-19T00:00:00Z')));
  assert.equal(api.formatCurrency(1234.5, 'DZD'), new Intl.NumberFormat('en-GB', {style:'currency',currency:'DZD'}).format(1234.5));
});
