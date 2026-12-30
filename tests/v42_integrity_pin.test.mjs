'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const audit = readFileSync(new URL('../scripts/audit-pr263-v42-integrity.mjs', import.meta.url), 'utf8');

function gitBlobSha(path) {
  const bytes = readFileSync(new URL('../' + path, import.meta.url));
  const header = Buffer.from('blob ' + bytes.length + '\0');
  return createHash('sha1').update(header).update(bytes).digest('hex');
}

function pinnedBlob(variable) {
  const match = audit.match(new RegExp('const ' + variable + " = '([a-f0-9]{40})';"));
  assert.ok(match, 'Missing valid ' + variable + ' in the V42 integrity audit.');
  return match[1];
}

test('V42 candidate index integrity pin matches the checked-out candidate shell', () => {
  assert.equal(gitBlobSha('index.html'), pinnedBlob('EXPECTED_CANDIDATE_INDEX_BLOB'));
});

test('V42 staging index integrity pin matches the checked-out staging shell', () => {
  assert.equal(gitBlobSha('staging/index.html'), pinnedBlob('EXPECTED_STAGING_INDEX_BLOB'));
});

test('V42 UI stylesheet integrity pin matches the checked-out stylesheet', () => {
  assert.equal(gitBlobSha('anas-erp-ui-safe-enhancements.css'), pinnedBlob('EXPECTED_CANDIDATE_UI_CSS_BLOB'));
});

test('production main integrity pin remains explicit and independent', () => {
  assert.equal(pinnedBlob('EXPECTED_MAIN_INDEX_BLOB'), '52eafcb842959312b1ef7e7850d2be89f0197b49');
});
