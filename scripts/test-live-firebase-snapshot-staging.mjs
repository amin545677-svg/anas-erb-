import { createSign, randomBytes } from "node:crypto";

const PROJECT_ID = "anas-erp-staging-a25e1";
const IDENTITY_TOOLKIT_AUDIENCE =
  "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";
const apiKey = process.env.FIREBASE_STAGING_WEB_API_KEY || "";
const serviceAccountRaw = process.env.STAGING_SERVICE_ACCOUNT_JSON || "";
const workerBase = (process.env.STAGING_SNAPSHOT_WORKER_URL || "").replace(/\/+$/, "");
const origin = process.env.STAGING_ORIGIN || "";

function requireValue(value, name) {
  if (!value) throw new Error("Missing required staging test setting: " + name);
  return value;
}

function base64url(value) {
  return Buffer.from(typeof value === "string" ? value : JSON.stringify(value))
    .toString("base64url");
}

function signJwt(payload, privateKey) {
  const header = base64url({ alg: "RS256", typ: "JWT" });
  const body = base64url(payload);
  const unsigned = header + "." + body;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  return unsigned + "." + signer.sign(privateKey, "base64url");
}

async function readJson(response, label) {
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch (_) {
    throw new Error(label + " returned non-JSON HTTP " + response.status);
  }
  return { response, data };
}

async function exchangeCustomToken(customToken) {
  const url = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=" +
    encodeURIComponent(apiKey);
  const { response, data } = await readJson(await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Referer": origin },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    signal: AbortSignal.timeout(20000)
  }), "Firebase custom-token exchange");
  if (!response.ok || !data.idToken || !data.localId) {
    throw new Error("Firebase custom-token exchange failed with HTTP " + response.status +
      ": " + String(data.error?.message || "no ID token returned").slice(0, 180));
  }
  return data;
}

async function mintFirestoreAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }, serviceAccount.private_key);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    }),
    signal: AbortSignal.timeout(20000)
  });
  const { data } = await readJson(response, "Google service-account OAuth exchange");
  if (!response.ok || !data.access_token) {
    throw new Error("Could not mint staging Firestore cleanup token (HTTP " + response.status + ")");
  }
  return data.access_token;
}

async function deleteSnapshotDocument(uid, accessToken) {
  const url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(PROJECT_ID) +
    "/databases/(default)/documents/users/" + encodeURIComponent(uid) + "/snapshots/latest";
  const response = await fetch(url, {
    method: "DELETE",
    headers: { Authorization: "Bearer " + accessToken },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok && response.status !== 404) {
    const body = await response.text();
    throw new Error("Temporary staging snapshot cleanup failed (HTTP " + response.status +
      "): " + body.slice(0, 180));
  }
}

async function deleteTemporaryAuthUser(idToken) {
  const url = "https://identitytoolkit.googleapis.com/v1/accounts:delete?key=" +
    encodeURIComponent(apiKey);
  const { response, data } = await readJson(await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Referer": origin },
    body: JSON.stringify({ idToken }),
    signal: AbortSignal.timeout(20000)
  }), "Temporary Firebase Auth user cleanup");
  if (!response.ok) {
    throw new Error("Temporary staging Auth user cleanup failed (HTTP " + response.status +
      "): " + String(data.error?.message || "").slice(0, 180));
  }
}

async function main() {
  requireValue(apiKey, "FIREBASE_STAGING_WEB_API_KEY");
  requireValue(serviceAccountRaw, "STAGING_SERVICE_ACCOUNT_JSON");
  requireValue(workerBase, "STAGING_SNAPSHOT_WORKER_URL");
  requireValue(origin, "STAGING_ORIGIN");

  const serviceAccount = JSON.parse(serviceAccountRaw);
  if (serviceAccount.project_id !== PROJECT_ID ||
      !serviceAccount.client_email || !serviceAccount.private_key ||
      serviceAccount.token_uri !== "https://oauth2.googleapis.com/token") {
    throw new Error("Refusing live snapshot acceptance outside the canonical staging service account.");
  }

  const firestoreAccessToken = await mintFirestoreAccessToken(serviceAccount);
  const uid = "ci-snapshot-" + Date.now() + "-" + randomBytes(8).toString("hex");
  const now = Math.floor(Date.now() / 1000);
  const customToken = signJwt({
    iss: serviceAccount.client_email,
    sub: serviceAccount.client_email,
    aud: IDENTITY_TOOLKIT_AUDIENCE,
    iat: now,
    exp: now + 3600,
    uid
  }, serviceAccount.private_key);

  let idToken = "";
  let primaryError = null;
  try {
    const auth = await exchangeCustomToken(customToken);
    if (auth.localId !== uid) throw new Error("Firebase returned a different temporary test UID.");
    idToken = auth.idToken;

    const probe = "snapshot-e2e-" + randomBytes(10).toString("hex");
    const appData = {
      products: [{ id: "ci-product-" + probe, stock: 7 }],
      customers: [{ id: "ci-customer-" + probe, debt: 0 }],
      suppliers: [],
      invoices: [],
      purchases: [],
      expenses: [],
      cashMovements: [],
      bankMovements: [],
      supplierMovements: [],
      clientMovements: [],
      settlementAllocations: [],
      stockMovements: [],
      warehouseTransfers: [],
      truckTrips: [],
      returns: [],
      purchaseInvoices: [],
      trucks: [],
      users: [],
      alerts: [],
      warehouses: [],
      caisseBalance: 0,
      __ciSnapshotProbe: probe
    };
    const headers = {
      Authorization: "Bearer " + idToken,
      Origin: origin,
      "Content-Type": "application/json"
    };

    const upload = await readJson(await fetch(workerBase + "/snapshot", {
      method: "POST",
      headers,
      body: JSON.stringify({ data: JSON.stringify(appData), revision: null }),
      signal: AbortSignal.timeout(25000)
    }), "Authenticated Snapshot upload");
    if (!upload.response.ok || upload.data.ok !== true || upload.data.saved !== true ||
        typeof upload.data.revision !== "string") {
      throw new Error("Authenticated Snapshot upload failed with HTTP " + upload.response.status +
        ": " + String(upload.data.error || "unexpected response").slice(0, 180));
    }

    const staleWrite = await readJson(await fetch(workerBase + "/snapshot", {
      method: "POST",
      headers,
      body: JSON.stringify({ data: JSON.stringify(appData), revision: null }),
      signal: AbortSignal.timeout(25000)
    }), "Stale Snapshot compare-and-swap test");
    if (staleWrite.response.status !== 409 || staleWrite.data.conflict !== true) {
      throw new Error("Stale Snapshot write was not rejected with HTTP 409 (received " +
        staleWrite.response.status + ").");
    }

    const download = await readJson(await fetch(workerBase + "/snapshot", {
      method: "GET",
      headers: { Authorization: "Bearer " + idToken, Origin: origin },
      signal: AbortSignal.timeout(25000)
    }), "Authenticated Snapshot download");
    if (!download.response.ok || download.data.ok !== true || download.data.exists !== true ||
        typeof download.data.data !== "string") {
      throw new Error("Authenticated Snapshot download failed with HTTP " + download.response.status +
        ": " + String(download.data.error || "unexpected response").slice(0, 180));
    }
    const restored = JSON.parse(download.data.data);
    if (JSON.stringify(restored) !== JSON.stringify(appData)) {
      throw new Error("Snapshot upload/download round-trip changed the application payload.");
    }
  } catch (error) {
    primaryError = error;
  } finally {
    const cleanupErrors = [];
    try { await deleteSnapshotDocument(uid, firestoreAccessToken); }
    catch (error) { cleanupErrors.push(error.message); }
    if (idToken) {
      try { await deleteTemporaryAuthUser(idToken); }
      catch (error) { cleanupErrors.push(error.message); }
    }
    if (cleanupErrors.length) {
      const cleanupMessage = "Temporary staging test cleanup failed: " + cleanupErrors.join("; ");
      primaryError = primaryError
        ? new Error(primaryError.message + " | " + cleanupMessage)
        : new Error(cleanupMessage);
    }
  }

  if (primaryError) throw primaryError;
  console.log("PASS: authenticated Firebase Snapshot POST/GET round-trip, stale-write HTTP 409, and temporary test data cleanup.");
}

main().catch(error => {
  console.error(error.message || error);
  process.exitCode = 1;
});
