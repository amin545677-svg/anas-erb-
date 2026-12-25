'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  getFirebaseCredentialMode,
  getMissingConfiguration,
  hasGoogleOidcCredentials,
  parseServiceAccount,
  readServiceAccountSecret
} = require('../functions/render-server.js');

const base = {
  FIREBASE_APP_ID: 'staging-app-id',
  FIREBASE_PROJECT_ID: 'anas-erp-staging-a25e1',
  ANAS_ALLOWED_ORIGINS: 'https://anas-erp-staging-a25e1.web.app'
};
const account = {
  type: 'service_account',
  project_id: 'anas-erp-staging-a25e1',
  client_email: 'firebase-adminsdk@anas-erp-staging-a25e1.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\\nfake-test-key\\n-----END PRIVATE KEY-----'
};

test('Render Secret File is discovered and validated without exposing its contents', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'anas-render-secret-'));
  try {
    fs.writeFileSync(path.join(directory, 'FIREBASE_SERVICE_ACCOUNT_JSON'), JSON.stringify(account));
    const env = { ...base, FIREBASE_SERVICE_ACCOUNT_FILE: '' };
    const fsApi = Object.create(fs);
    fsApi.readdirSync = () => fs.readdirSync(directory);
    fsApi.statSync = file => fs.statSync(path.join(directory, path.basename(file)));
    fsApi.readFileSync = (file, encoding) => fs.readFileSync(path.join(directory, path.basename(file)), encoding);
    assert.equal(getFirebaseCredentialMode(env, fsApi, [directory]), 'service-account-file');
    assert.deepEqual(readServiceAccountSecret(env, fsApi, [directory]), account);
    assert.deepEqual(getMissingConfiguration(env, fsApi, [directory]), []);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('explicit Secret File path is supported and project mismatches are rejected', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'anas-render-explicit-secret-'));
  const file = path.join(directory, 'firebase-admin.json');
  try {
    fs.writeFileSync(file, JSON.stringify(account));
    assert.deepEqual(readServiceAccountSecret({ ...base, FIREBASE_SERVICE_ACCOUNT_FILE: file }), account);
    assert.throws(() => parseServiceAccount(JSON.stringify({ ...account, project_id: 'production' }), base.FIREBASE_PROJECT_ID), /does not match/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('OIDC is accepted only when Render supplies a valid external-account ADC config', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'anas-render-oidc-'));
  const credentialsPath = path.join(directory, 'credentials.json');
  try {
    const provider = 'projects/123456/locations/global/workloadIdentityPools/anas-render/providers/render';
    fs.writeFileSync(credentialsPath, JSON.stringify({
      type: 'external_account',
      audience: '//iam.googleapis.com/' + provider,
      subject_token_type: 'urn:ietf:params:oauth:token-type:jwt'
    }));
    const env = { ...base, GCP_WORKLOAD_IDENTITY_PROVIDER: provider, GOOGLE_APPLICATION_CREDENTIALS: credentialsPath };
    assert.equal(hasGoogleOidcCredentials(env), true);
    assert.equal(getFirebaseCredentialMode(env), 'oidc');
    assert.deepEqual(getMissingConfiguration(env), []);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('a provider name alone does not falsely mark the financial API ready', () => {
  const env = { ...base, GCP_WORKLOAD_IDENTITY_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/render/providers/render' };
  assert.equal(getFirebaseCredentialMode(env), 'missing');
  assert.deepEqual(getMissingConfiguration(env), [
    'valid Render Firebase secret file or configured GCP OIDC credentials'
  ]);
});

test('legacy service-account JSON remains supported as a migration fallback', () => {
  const env = { ...base, FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(account) };
  assert.equal(getFirebaseCredentialMode(env), 'service-account-file');
  assert.deepEqual(getMissingConfiguration(env), []);
});

test('financial API remains health-only when no credentials are configured', () => {
  assert.equal(getFirebaseCredentialMode(base), 'missing');
  assert.deepEqual(getMissingConfiguration(base), [
    'valid Render Firebase secret file or configured GCP OIDC credentials'
  ]);
});

test('Render secret discovery searches every configured directory, including the app root fallback', () => {
  const secretsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'anas-render-secrets-dir-'));
  const appRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'anas-render-app-root-'));
  try {
    fs.writeFileSync(path.join(appRoot, 'firebase-adminsdk.json'), JSON.stringify(account));
    assert.deepEqual(readServiceAccountSecret(base, fs, [secretsDirectory, appRoot]), account);
    assert.equal(getFirebaseCredentialMode(base, fs, [secretsDirectory, appRoot]), 'service-account-file');
    assert.deepEqual(getMissingConfiguration(base, fs, [secretsDirectory, appRoot]), []);
  } finally {
    fs.rmSync(secretsDirectory, { recursive: true, force: true });
    fs.rmSync(appRoot, { recursive: true, force: true });
  }
});
