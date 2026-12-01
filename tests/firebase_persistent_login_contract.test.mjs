import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile('index.html', 'utf8');

test('V42 Firebase authentication persists email sessions and completes Google redirect safely', () => {
  const localPersistence = 'auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL)';
  assert.notEqual(html.indexOf(localPersistence), -1,
    'Firebase startup must initialize LOCAL persistence');
  assert.match(html, /auth\.setPersistence\(window\.firebase\.auth\.Auth\.Persistence\.LOCAL\)\s*\.then\(observeFirebaseAuth\)/,
    'the auth-state observer must run after LOCAL persistence resolves');
  assert.match(html, /auth\.onAuthStateChanged\s*\(/,
    'startup must observe Firebase auth state and restore the visible session');

  const emailLoginAt = html.indexOf('window.anasFirebaseLogin=async function()');
  const googleLoginAt = html.indexOf('window.anasFirebaseGoogleLogin=async function()');
  const logoutAt = html.indexOf('window.anasFirebaseLogout=async function()');
  assert.notEqual(emailLoginAt, -1, 'V42 must expose its email sign-in action');
  assert.notEqual(googleLoginAt, -1, 'V42 must expose its Google sign-in action');
  assert.notEqual(logoutAt, -1, 'V42 must expose an explicit sign-out action');

  const emailLogin = html.slice(emailLoginAt, googleLoginAt);
  assert.match(emailLogin, /auth\.setPersistence\(window\.firebase\.auth\.Auth\.Persistence\.LOCAL\)/,
    'email sign-in must explicitly retain LOCAL persistence');
  assert.match(emailLogin, /auth\.signInWithEmailAndPassword\(email,password\)/,
    'email sign-in must authenticate through Firebase Auth');

  const googleLogin = html.slice(googleLoginAt, logoutAt);
  assert.match(googleLogin, /auth\.signInWithRedirect\(provider\)/,
    'Google sign-in must use the supported redirect flow');
  assert.match(googleLogin, /auth\.getRedirectResult\(\)/,
    'Google redirect completion must be processed after returning to the app');
  assert.match(googleLogin, /auth\/popup-blocked/,
    'Google redirect handling must explain popup-blocked environments when relevant');

  assert.match(html.slice(logoutAt), /auth\.signOut\(\)/,
    'the user must retain an explicit Firebase sign-out control');
});
