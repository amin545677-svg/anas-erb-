import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const consoleWorkflow = fs.readFileSync(new URL('.github/workflows/deploy-reverse-ledger-console-staging.yml', root), 'utf8');
const functionsWorkflow = fs.readFileSync(new URL('.github/workflows/deploy-reverse-ledger-functions-staging.yml', root), 'utf8');

test('live acceptance recognizes exact-SHA Functions deployments dispatched manually or by push', () => {
  assert.match(
    consoleWorkflow,
    /const run = \(runs\.workflow_runs \|\| \[\]\)\.find\(row => \['push', 'workflow_dispatch'\]\.includes\(row\.event\) && row\.head_sha === process\.env\.GITHUB_SHA\);/
  );
  assert.match(consoleWorkflow, /inputs\.run_functions_live_acceptance == true/);
  assert.match(functionsWorkflow, /inputs\.confirm_staging_functions_deploy == 'DEPLOY_STAGING_FUNCTIONS'/);
});
