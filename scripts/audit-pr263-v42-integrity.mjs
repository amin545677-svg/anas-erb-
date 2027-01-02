#!/usr/bin/env node
'use strict';

// Read-only release-candidate audit. Run from the checked-out candidate repository.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

// PR #263 is already merged. Keep main frozen at its merged blob; pin this separately reviewed staging-only candidate shell.
const EXPECTED_MAIN_INDEX_BLOB = '52eafcb842959312b1ef7e7850d2be89f0197b49';
const run = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

run(['fetch', '--no-tags', '--depth=1', 'origin', 'main']);
const mainBlob = run(['rev-parse', 'origin/main:index.html']).trim();
assert.equal(mainBlob, EXPECTED_MAIN_INDEX_BLOB, 'Production V42 index.html blob changed; audit refuses to continue.');
const candidateBlob = run(['rev-parse', 'HEAD:index.html']).trim();
const stagingIndexBlob = run(['rev-parse', 'HEAD:staging/index.html']).trim();
const EXPECTED_STAGING_INDEX_BLOB = '63838fb1a60f35af52aba100b154e18825cfe7f4';
assert.equal(stagingIndexBlob, EXPECTED_STAGING_INDEX_BLOB, 'Staging index.html differs from the reviewed staging shell.');
// Reviewed candidate shell includes the authenticated Firebase Worker allowlist and retires the unauthenticated webhook panel.
// Reviewed candidate shell with the isolated mobile OCR image-validation fix; production main remains pinned separately above.
// Reviewed candidate shell includes the isolated ESC/POS invoice reprint routing and truthful handoff status; the preceding reviewed AI import safety and provenance shell is retained.
// Reviewed candidate shell retains the approved AI import safeguards and ESC/POS routing, adds USB/network transport configuration, and requires explicit paper-output confirmation.
// Reviewed inventory valuation hardening rejects negative stock and returns per-item diagnostics; main remains pinned independently.
// Reviewed staging candidate includes the retained V42 safety baseline plus customer directory, 65 auditable inquiry rows, negative-stock valuation rejection, and localized centime-safe pricing repairs. Main remains independently pinned.
// Reviewed staging candidate additionally includes saved printer transport resolution, native Android PrintManager handoff, and unified CSV/XLSX/PDF/print report exports with formula-injection protection.
// Reviewed staging candidate: V42 safety baseline plus inquiry catalog, customer directory, centime-safe pricing, thermal printer routing/Android print bridge, and centralized CSV/XLSX/PDF report actions.
// Reviewed 2026-12-22: report catalog/customer/pricing changes plus thermal 58/80 sizing, first-pair discovery, Android PrintManager and Z-report fallback. Main remains independently pinned.
// Reviewed 2026-12-22: named thermal pages stay in normal flow; receipt-only print isolation and 58/80mm report width are enforced.
// Reviewed 2026-12-22: thermal page isolation, printer BLE profile discovery/settings, and report/A4 browser fallbacks.
// Reviewed 2026-12-22: preflight BLE/USB pairing before durable queue writes and prioritize saved/network transports.
// Reviewed 2026-12-22: keep RawBT fallback when Web Bluetooth is unavailable; preserve A4/thermal print isolation.
// Reviewed 2026-12-22: responsive report table wrappers and A4 print table reset; production main remains independently pinned.
// Reviewed 2026-12-23: candidate shell adds same-snapshot durable-write deduplication; production main remains independently pinned.
// Reviewed 2026-12-23: responsive reports, guarded warehouse destinations, and same-snapshot durable transfer acknowledgement.
// Reviewed 2026-12-26: add Android/system print fallback after thermal transport failure; retain explicit physical-output confirmation.
// Reviewed 2026-12-26: staging-only thermal RawBT gesture handoff, BLE pacing, print diagnostics, and MicroPOS parity settings; production main remains pinned independently.
// Reviewed 2026-12-26: diagnostics moved into document flow, explicit RawBT handoff added, and mobile hit-target regression covers 360px and 412px.
// Reviewed 2026-12-27: retain the approved mobile dashboard touch-target CSS added after dd8a998; production main remains pinned independently.
// Reviewed 2026-12-27: apply saved invoice display toggles to A4 and thermal output; preserve the production main fingerprint.
// Reviewed 2026-12-27: MicroPOS-aligned printer settings panel, durable save/test actions, and printer display/ESC-POS option wiring; main remains pinned independently.
// Reviewed 2026-12-28: shared A4/thermal invoice display model, explicit previous-debt default, and verified staging shell pins.
// Reviewed 2026-12-30: native Android thermal auto stays on ESC/POS SPP; failed SPP jobs do not silently fall through to RawBT or Android PrintManager. Explicit system/A4 printing remains available.
// Reviewed 2026-12-30: mobile Google sign-in uses top-level Firebase redirect; desktop retains popup without synthetic timeout. Contract test covers persistence and redirect restoration.
// Reviewed 2027-01-01: category reports honor imported `cat`; OCR rejects low-confidence financial text. Production main remains independently pinned.
// Reviewed 2027-01-02: UTF text decoding and mobile printer test action moved above persistent bottom navigation; main remains independently pinned.
const EXPECTED_CANDIDATE_INDEX_BLOB = '4ac1545e0f698a428cf21bdd9ff9bceafc8250d1';
// Reviewed 2026-12-31: AI Center answer-card presentation and inline question composer; index.html and production main remain unchanged.
// Reviewed 2026-12-31: AI Center answer-card presentation and RTL inline question composer; index.html and production main remain unchanged.
// Reviewed 2026-12-31: responsive mobile audit cards and corrected RTL AI composer sizing.
// Reviewed 2026-12-31: AI Center long-scroll containment and reserved mobile navigation clearance.
// Reviewed 2026-12-31: AI Center scroll stays inside the mobile workspace while long cards remain in normal flow.
const EXPECTED_CANDIDATE_UI_CSS_BLOB = '8f8011b8fc09b4754dc63ba28cc230415a2c20ae';
assert.equal(candidateBlob, EXPECTED_CANDIDATE_INDEX_BLOB,
  'Staging candidate index.html differs from the reviewed release-candidate blob.');
const candidateUiCssBlob = run(['rev-parse', 'HEAD:anas-erp-ui-safe-enhancements.css']).trim();
assert.equal(candidateUiCssBlob, EXPECTED_CANDIDATE_UI_CSS_BLOB,
  'Staging UI-safe enhancement stylesheet differs from the reviewed blob.');

const mainHtml = run(['show', 'origin/main:index.html']);
const candidateHtml = fs.readFileSync('index.html', 'utf8');
assert.match(candidateHtml, /class="anas-ai-conversation-tools"/, 'Reviewed AI conversation controls container is missing.');
assert.match(candidateHtml, /id="anasAiConversationSelect"/, 'Reviewed saved-conversation selector is missing.');
assert.match(candidateHtml, /ANASAIConversations\?\.create\(\)/, 'New conversation action is not wired.');
assert.match(candidateHtml, /ANASAIConversations\?\.renameCurrent\(\)/, 'Rename conversation action is not wired.');
assert.match(candidateHtml, /ANASAIConversations\?\.removeCurrent\(\)/, 'Delete conversation action is not wired.');
assert.match(candidateHtml, /const normalizeSnapshotWorkerUrl=raw=>/,
  'Firebase Snapshot Worker origin allowlist is missing from the cloud settings UI.');
const workerRequestStart = candidateHtml.indexOf('async function workerRequest(method,body,options={})');
const workerRequestEnd = candidateHtml.indexOf('window.anasTestWorker=async function()', workerRequestStart);
assert.ok(workerRequestStart >= 0 && workerRequestEnd > workerRequestStart,
  'Authenticated Firebase Snapshot Worker request boundary is missing.');
const workerRequestSource = candidateHtml.slice(workerRequestStart, workerRequestEnd);
assert.ok(workerRequestSource.indexOf('normalizeSnapshotWorkerUrl(') >= 0 &&
  workerRequestSource.indexOf('normalizeSnapshotWorkerUrl(') < workerRequestSource.indexOf('getIdToken'),
  'Firebase Worker origin must be validated before requesting a bearer token.');
assert.doesNotMatch(candidateHtml, /id="syncWebhookUrl"/,
  'Legacy unauthenticated generic webhook input must not return to cloud settings.');
assert.match(candidateHtml, /تم إيقاف واجهة Webhook القديمة لحماية بيانات ANAS ERP/,
  'Cloud settings must explain why the unsafe generic webhook is retired.');
assert.doesNotMatch(candidateHtml, /document\.getElementById\(['"]syncWebhookUrl['"]\)/,
  'No navigation or runtime code may dereference the retired webhook input.');
assert.doesNotMatch(candidateHtml, /function anasValidateSyncUrl\(/,
  'The legacy arbitrary URL validator must be removed with the unauthenticated transport.');
assert.match(candidateHtml, /async function syncPushNow\(\)[\s\S]{0,500}window\.anasFirebasePush\(\)/,
  'Legacy push compatibility entry point must delegate to authenticated Firebase backup.');
assert.match(candidateHtml, /async function syncPullNow\(\)[\s\S]{0,500}window\.anasFirebasePull\(\)/,
  'Legacy pull compatibility entry point must delegate to authenticated Firebase restore.');


const extract = (source, pattern) => [...new Set([...source.matchAll(pattern)].map((match) => match[1]))];
const mainIds = extract(mainHtml, /\bid\s*=\s*["']([^"']+)["']/g);
const candidateIds = new Set(extract(candidateHtml, /\bid\s*=\s*["']([^"']+)["']/g));
const mainFunctions = extract(mainHtml, /(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g);
assert.ok(mainIds.length > 0, 'Production baseline DOM identifier set is empty.');
assert.ok(mainFunctions.length > 0, 'Production baseline function set is empty.');
const candidateFunctions = new Set(extract(candidateHtml, /(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g));
// These four diagnostics helpers were intentionally replaced by the silent, console-only
// startup handler: no persisted error log, toast, or diagnostic modal is allowed in the ERP UI.
const intentionallyRemovedDiagnostics = new Set([
  'anasModernInteractions', 'recordDiagnostic', 'showDiagnostics', 'notify',
  // Arbitrary-URL webhook validator retired with the unauthenticated transport.
  'anasValidateSyncUrl'
]);
// This is a DOM control, not a function: its removal is intentional because the
// generic unauthenticated webhook transport has been retired.
const intentionallyRemovedDomIds = new Set(['syncWebhookUrl']);
const missingIds = mainIds.filter((id) => !candidateIds.has(id) && !intentionallyRemovedDomIds.has(id));
const missingFunctions = mainFunctions.filter((name) =>
  !candidateFunctions.has(name) && !intentionallyRemovedDiagnostics.has(name)
);
assert.equal(missingIds.length, 0, 'V42 DOM identifiers are missing: ' + missingIds.join(', '));
assert.equal(missingFunctions.length, 0, 'V42 functions are missing: ' + missingFunctions.join(', '));
assert.ok(candidateFunctions.has('anasSilentDiagnostics'), 'silent diagnostics replacement must remain present');

const tracked = run(['ls-files']).split('\n').filter(Boolean);
const sourceFiles = tracked.filter((p) => /\.(?:js|mjs|cjs)$/.test(p) && !/(^|\/)(?:tests?|__tests__|node_modules|vendor)\//.test(p));
const byHash = new Map();
for (const path of sourceFiles) {
  if (!fs.existsSync(path)) continue;
  const hash = run(['hash-object', path]).trim();
  const prior = byHash.get(hash) || [];
  prior.push(path);
  byHash.set(hash, prior);
}
const intentionalMirrors = new Set([
  ['reverse-ledger/reverse-ledger.js', 'functions/lib/reverse-ledger.js'].sort().join('|'),
  ['reverse-ledger/authorization.js', 'functions/lib/authorization.js'].sort().join('|')
]);
const duplicateGroups = [...byHash.values()].filter((paths) => paths.length > 1);
const unexpectedDuplicates = duplicateGroups.filter((paths) => !intentionalMirrors.has(paths.slice().sort().join('|')));
assert.equal(unexpectedDuplicates.length, 0, 'Byte-identical duplicate source modules found: ' + JSON.stringify(unexpectedDuplicates));

const storageSource = fs.readFileSync('storage/android-resilient-storage.js', 'utf8');
const hasIndexedDb = storageSource.includes('global.indexedDB.open(');
assert.ok(hasIndexedDb, 'Android resilient storage module must open the IndexedDB database.');
assert.ok(storageSource.includes('anas_erp_v42_resilient_db'), 'Canonical V42 resilient IndexedDB database name is missing.');
const hasLocalStorage = /localStorage\s*\./i.test(candidateHtml);
const hasStorageErrorHandling = /try\s*\{[\s\S]{0,1200}(?:indexedDB|localStorage)[\s\S]{0,1200}\}\s*catch/i.test(candidateHtml);

assert.ok(hasLocalStorage, 'localStorage fallback/reference is missing from the V42 application shell.');
assert.ok(hasStorageErrorHandling, 'Storage operations lack a nearby try/catch failure boundary.');
console.log(JSON.stringify({
  audit: 'PASS',
  productionMainBlob: mainBlob,
  stagingCandidateBlob: candidateBlob,
  domIds: { expected: mainIds.length, checked: mainIds.length, candidate: candidateIds.size, missing: missingIds.length, retentionPercent: 100 },
  functions: { expected: mainFunctions.length, checked: mainFunctions.length, candidate: candidateFunctions.size, missing: missingFunctions.length, retentionPercent: 100 },
  duplicateSourceGroups: duplicateGroups.length,
  unexpectedDuplicateSourceGroups: unexpectedDuplicates.length,
  androidStorageStaticSmoke: { indexedDbOpen: hasIndexedDb, localStorageFallback: hasLocalStorage, guardedStorageAccess: hasStorageErrorHandling },
  note: 'Static source audit only; Android WebView/device behavior still requires field testing.'
}, null, 2));
