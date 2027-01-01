import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('live Staging Firestore negative authorization probes cover all server-only capital collections', async () => {
  const source = await readFile(new URL('../scripts/verify-live-staging-firestore-rules.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('const COLLECTIONS = [');
  const end = source.indexOf('];', start);
  assert.ok(start >= 0 && end > start, 'live Firestore rules probe collection list must exist');
  const block = source.slice(start, end);
  for (const collection of [
    'capitalLedgerGrants',
    'capitalLedgerPeriods',
    'capitalLedgerOperations',
    'capitalLedgerEntries',
    'capitalLedgerAccounts'
  ]) assert.ok(block.includes("'" + collection + "'"), 'missing live negative-authorization probe for ' + collection);
  assert.ok(source.includes('response.status === 403'));
  assert.ok(source.includes('PERMISSION_DENIED'));
  assert.ok(!source.includes('response.status === 401'), '401 must never count as proof that Firestore Rules denied a write');
});
