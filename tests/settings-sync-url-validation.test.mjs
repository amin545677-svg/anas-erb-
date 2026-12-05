import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('function saveSyncSettings()');
const end = html.indexOf('\n        function ', start + 10);
assert.ok(start >= 0 && end > start, 'saveSyncSettings must be present and extractable');
const source = html.slice(start, end);

function run(initial, value) {
  const data = { ...initial };
  const alerts = [];
  const statuses = [];
  let saves = 0;
  const context = {
    AppData: data,
    URL,
    document: { getElementById: () => ({ value }) },
    saveDB() { saves += 1; return true; },
    setSyncStatus(message, error) { statuses.push({ message, error }); },
    alert(message) { alerts.push(String(message)); },
    console: { error() {} }
  };
  vm.runInNewContext(source + '\nthis.invoke = saveSyncSettings;', context);
  context.invoke();
  return { data, alerts, statuses, saves };
}

test('accepts HTTPS API endpoints and persists them', () => {
  const result = run({ syncUrl: 'https://old.example/api' }, 'https://new.example/api');
  assert.equal(result.data.syncUrl, 'https://new.example/api');
  assert.equal(result.saves, 1);
  assert.ok(result.alerts.some(message => message.includes('تم حفظ إعداد الرابط')));
});

test('allows plain HTTP only for loopback development endpoints', () => {
  for (const url of ['http://localhost:8787/api', 'http://127.0.0.1:8787/api']) {
    const result = run({}, url);
    assert.equal(result.data.syncUrl, url);
    assert.equal(result.saves, 1);
  }
});

test('rejects non-HTTPS remote endpoints without changing the previous setting', () => {
  for (const url of ['http://example.com/api', 'ftp://localhost/api', 'ftp://127.0.0.1/api']) {
    const result = run({ syncUrl: 'https://trusted.example/api' }, url);
    assert.equal(result.data.syncUrl, 'https://trusted.example/api');
    assert.equal(result.saves, 0);
    assert.ok(result.alerts.length > 0);
  }
});

test('rejects embedded credentials in HTTPS URLs without persisting them', () => {
  const result = run({ syncUrl: 'https://trusted.example/api' }, 'https://user:secret@example.com/api');
  assert.equal(result.data.syncUrl, 'https://trusted.example/api');
  assert.equal(result.saves, 0);
  assert.ok(result.alerts.some(message => message.includes('اسم المستخدم أو كلمة المرور')));
});

test('allows clearing the saved sync endpoint', () => {
  const result = run({ syncUrl: 'https://old.example/api' }, '');
  assert.equal(result.data.syncUrl, '');
  assert.equal(result.saves, 1);
});
