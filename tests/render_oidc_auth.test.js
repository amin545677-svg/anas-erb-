'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getFirebaseCredentialMode, getMissingConfiguration } = require('../functions/render-server.js');

const base = {
  FIREBASE_APP_ID: 'staging-app-id',
  FIREBASE_PROJECT_ID: 'anas-erp-staging-a25e1',
  ANAS_ALLOWED_ORIGINS: 'https://anas-erp-staging-a25e1.web.app'
};

test('Render managed GCP OIDC satisfies Firebase credential configuration without a JSON key', () => {
  const env = { ...base, GCP_WORKLOAD_IDENTITY_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/render/providers/render' };
  assert.equal(getFirebaseCredentialMode(env), 'oidc');
  assert.deepEqual(getMissingConfiguration(env), []);
});

test('legacy service-account JSON remains supported as a migration fallback', () => {
  const env = { ...base, FIREBASE_SERVICE_ACCOUNT_JSON: '{"project_id":"anas-erp-staging-a25e1"}' };
  assert.equal(getFirebaseCredentialMode(env), 'service-account-json');
  assert.deepEqual(getMissingConfiguration(env), []);
});

test('financial API remains health-only when neither OIDC nor JSON credentials are configured', () => {
  const env = { ...base };
  assert.equal(getFirebaseCredentialMode(env), 'missing');
  assert.deepEqual(getMissingConfiguration(env), [
    'GCP_WORKLOAD_IDENTITY_PROVIDER or FIREBASE_SERVICE_ACCOUNT_JSON'
  ]);
});

test('OIDC takes precedence when both OIDC and a legacy JSON key are present', () => {
  const env = {
    ...base,
    GCP_WORKLOAD_IDENTITY_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/render/providers/render',
    FIREBASE_SERVICE_ACCOUNT_JSON: '{"private_key":"legacy"}'
  };
  assert.equal(getFirebaseCredentialMode(env), 'oidc');
  assert.deepEqual(getMissingConfiguration(env), []);
});
