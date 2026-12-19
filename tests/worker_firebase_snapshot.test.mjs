import "./worker_firebase_snapshot_cors_test.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const source = await readFile(resolve("cloudflare/worker_firebase_snapshot.js"), "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const { default: worker } = await import(moduleUrl);
const allowedOrigin = "https://anas-erp-staging-a25e1.web.app";
const MAX_BODY_BYTES_FOR_TEST = 700 * 1024;
const env = { FIREBASE_API_KEY: "test-key", FIREBASE_PROJECT_ID: "anas-erb", ALLOWED_ORIGINS: "https://anas-erp-staging-a25e1.web.app,https://anas-erp-staging-a25e1.firebaseapp.com" };

test("staging Wrangler config is isolated from production Worker identity and origins", async () => {
  const [staging, production, deployWorkflow, liveAcceptance] = await Promise.all([
    readFile(resolve("cloudflare/wrangler-staging.toml"), "utf8"),
    readFile(resolve("cloudflare/wrangler.toml"), "utf8"),
    readFile(resolve(".github/workflows/deploy-firebase-snapshot-staging.yml"), "utf8"),
    readFile(resolve("scripts/test-live-firebase-snapshot-staging.mjs"), "utf8")
  ]);
  assert.match(staging, /^name = "anas-erp-firebase-snapshot-staging"$/m);
  assert.match(staging, /^FIREBASE_PROJECT_ID = "anas-erp-staging-a25e1"$/m);
  assert.match(staging, /^ALLOWED_ORIGINS = "https:\/\/anas-erp-staging-a25e1\.web\.app,https:\/\/anas-erp-staging-a25e1\.firebaseapp\.com"$/m);
  assert.doesNotMatch(staging, /^\[secrets\]$/m, "Wrangler secrets are provisioned through the authenticated deployment workflow, not an unsupported config table.");
  assert.ok(deployWorkflow.includes("if: github.ref == 'refs/heads/staging/unified-release-candidate' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')"), "Staging Snapshot Worker must deploy on the protected staging branch after push-gate verification, while retaining manual dispatch.");
  const secretStepStart = deployWorkflow.indexOf("- name: Set Staging Firebase Web API key as Worker secret");
  const secretStepEnd = deployWorkflow.indexOf("\n      - name:", secretStepStart + 10);
  assert.ok(secretStepStart >= 0 && secretStepEnd > secretStepStart, "Firebase API key secret binding step must exist.");
  const secretStep = deployWorkflow.slice(secretStepStart, secretStepEnd);
  assert.match(secretStep, /CLOUDFLARE_API_TOKEN:\s*\$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
  assert.match(secretStep, /CLOUDFLARE_ACCOUNT_ID:\s*\$\{\{ secrets\.CLOUDFLARE_ACCOUNT_ID \}\}/);
  assert.doesNotMatch(secretStep, /FIREBASE_STAGING_WEB_API_KEY:\s*\$\{\{ secrets\.FIREBASE_STAGING_WEB_API_KEY \}\}/, "Worker secret upload must not bypass the validated GITHUB_ENV value.");
  assert.match(deployWorkflow, /Resolve and validate Firebase Staging Web API key[\s\S]*?FIREBASE_STAGING_WEB_API_KEY:\s*\$\{\{ secrets\.FIREBASE_STAGING_WEB_API_KEY \}\}[\s\S]*?scripts\/resolve-staging-web-api-key\.mjs/,
    "The repository secret may only enter the validation step; the resolved value is exported for subsequent deployment steps.");
  assert.match(secretStep, /wrangler@3\.90\.0 secret put FIREBASE_API_KEY/);
  assert.match(deployWorkflow, /JSON\.parse\(fs\.readFileSync\(process\.argv\[1\],\s*"utf8"\)\)/,
    "live health response must be parsed as JSON, not loaded as a JavaScript module.");
  assert.match(deployWorkflow, /Access-Control-Request-Method: POST/);
  assert.match(deployWorkflow, /Access-Control-Request-Headers: authorization,content-type/);
  assert.match(deployWorkflow, /scripts\/audit-pr263-v42-integrity\.mjs/,
    "Snapshot Worker deployment must rerun when the exact-candidate integrity audit changes.");
  assert.match(deployWorkflow, /scripts\/resolve-staging-web-api-key\.mjs/, "Snapshot deployment must resolve the live Staging Firebase key.");
  assert.match(deployWorkflow, /Resolve and validate Firebase Staging Web API key/);
  assert.doesNotMatch(deployWorkflow, /FIREBASE_STAGING_WEB_API_KEY: \$\{\{ secrets\.FIREBASE_STAGING_WEB_API_KEY \}\}[\s\S]{0,180}secret put/, "Worker secret upload must consume the validated GITHUB_ENV value.");
  assert.match(deployWorkflow, /Run authenticated staging Snapshot upload, download and CAS acceptance/);
  assert.match(liveAcceptance, /snapshotWriteAttempted = true/);
  assert.match(liveAcceptance, /if \(snapshotWriteAttempted && idToken\)/, "Snapshot cleanup must be conditional on successful owner authentication.");
  assert.match(liveAcceptance, /accounts:lookup\?key=/, "Custom-token identity must be verified through the documented accounts:lookup endpoint.");
  assert.doesNotMatch(liveAcceptance, /data\.localId/, "Custom-token exchange response must not be assumed to contain localId.");
  assert.match(liveAcceptance, /authenticatedUser\.localId !== uid/, "The returned ID token must resolve to the exact temporary test UID.");
    assert.match(liveAcceptance, /deleteSnapshotDocument\(uid, idToken\)/, "Snapshot cleanup must use the owner ID token.");
  assert.ok(deployWorkflow.includes("STAGING_SERVICE_ACCOUNT_JSON: ${{ secrets.FIREBASE_STAGING_SERVICE_ACCOUNT || secrets.FIREBASE_STAGING_SERVICE_ACCOUNT_JSON || secrets.FIREBASE_STAGING_SERVICE_ACCOUNT_V2 }}"),
    "live authenticated acceptance must use the same staging service-account secret fallback as Hosting deployment.");
  assert.match(liveAcceptance, /method: "POST"/);
  assert.match(liveAcceptance, /method: "GET"/);
  assert.match(liveAcceptance, /staleWrite.response.status !== 409/);
  assert.match(liveAcceptance, /deleteSnapshotDocument/);
  assert.match(liveAcceptance, /deleteTemporaryAuthUser/);
  assert.match(production, /^name = "anas-erp-firebase-snapshot"$/m);
  assert.match(production, /^FIREBASE_PROJECT_ID = "anas-erb"$/m);
  assert.match(production, /^ALLOWED_ORIGINS = "https:\/\/amin545677-svg\.github\.io"$/m);
  assert.doesNotMatch(staging, /anas-erb|amin545677-svg\.github\.io/);
  assert.notEqual(staging.match(/^name = "([^"]+)"$/m)?.[1], production.match(/^name = "([^"]+)"$/m)?.[1]);
  assert.notEqual(staging.match(/^FIREBASE_PROJECT_ID = "([^"]+)"$/m)?.[1], production.match(/^FIREBASE_PROJECT_ID = "([^"]+)"$/m)?.[1]);
});


function request(path, { method = "GET", body, auth = true } = {}) {
  const headers = new Headers({ Origin: allowedOrigin });
  if (auth) headers.set("Authorization", "Bearer firebase-test-token");
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return new Request("https://worker.test" + path, {
    method, headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function mockFirebaseLookup() {
  return new Response(JSON.stringify({ users: [{ localId: "test-user" }] }), { status: 200 });
}

test("metadata GET returns the Firestore updateTime without returning business data", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    assert.match(String(url), /documents\/users\/test-user\/snapshots\/latest$/);
    return new Response(JSON.stringify({
      updateTime: "2026-10-25T12:00:00.000000Z",
      fields: { payload: { stringValue: JSON.stringify({ products: [] }) } }
    }), { status: 200 });
  };
  try {
    const response = await worker.fetch(request("/snapshot?metadata=1"), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ok: true, exists: true, revision: "2026-10-25T12:00:00.000000Z"
    });
  } finally { globalThis.fetch = oldFetch; }
});

test("stale revision is rejected instead of overwriting a newer snapshot", async () => {
  const oldFetch = globalThis.fetch;
  let patchUrl = "";
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    patchUrl = String(url);
    assert.equal(init.method, "PATCH");
    return new Response(JSON.stringify({
      error: { status: "FAILED_PRECONDITION", message: "The update time precondition failed." }
    }), { status: 400 });
  };
  try {
    const response = await worker.fetch(request("/snapshot", {
      method: "POST",
      body: { data: JSON.stringify({ products: [], customers: [] }), revision: "2026-10-25T12:00:00.000000Z" }
    }), env);
    assert.equal(new URL(patchUrl).searchParams.get("currentDocument.updateTime"), "2026-10-25T12:00:00.000000Z");
    assert.equal(response.status, 409);
    const result = await response.json();
    assert.equal(result.conflict, true);
    assert.match(result.error, /changed after it was read/i);
  } finally { globalThis.fetch = oldFetch; }
});

test("first snapshot upload uses an atomic create-only precondition", async () => {
  const oldFetch = globalThis.fetch;
  let patchUrl = "";
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    patchUrl = String(url);
    assert.equal(init.method, "PATCH");
    return new Response(JSON.stringify({ updateTime: "2026-10-25T13:00:00.000000Z" }), { status: 200 });
  };
  try {
    const response = await worker.fetch(request("/snapshot", {
      method: "POST", body: { data: JSON.stringify({ products: [], customers: [] }), revision: null }
    }), env);
    assert.equal(new URL(patchUrl).searchParams.get("currentDocument.exists"), "false");
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.saved, true);
    assert.equal(result.revision, "2026-10-25T13:00:00.000000Z");
  } finally { globalThis.fetch = oldFetch; }
});


test("snapshot writes without an observed revision are rejected before Firestore writes", async () => {
  const oldFetch = globalThis.fetch;
  let firestoreCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    firestoreCalls++;
    throw new Error("revision-less snapshot must not reach Firestore");
  };
  try {
    const response = await worker.fetch(request("/snapshot", {
      method: "POST",
      body: { data: JSON.stringify({ products: [], customers: [] }) }
    }), env);
    assert.equal(response.status, 428);
    assert.deepEqual(await response.json(), {
      error: "Snapshot revision is required. Read the latest cloud metadata and retry.",
      code: "SNAPSHOT_REVISION_REQUIRED"
    });
    assert.equal(firestoreCalls, 0, "revision-less writes must never reach Firestore");
  } finally { globalThis.fetch = oldFetch; }
});

test("financial sub-ledgers are accepted and preserved in an atomic snapshot", async () => {
  const oldFetch = globalThis.fetch;
  let persistedPayload = "";
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    assert.equal(init.method, "PATCH");
    persistedPayload = JSON.parse(init.body).fields.payload.stringValue;
    return new Response(JSON.stringify({ updateTime: "2026-11-12T12:00:00.000000Z" }), { status: 200 });
  };
  const financialLedgers = {
    products: [{ id: "p1", stock: 1 }],
    customers: [{ id: "c1", debt: 0 }],
    suppliers: [{ id: "s1", balance: 5 }],
    bankMovements: [{ id: "B1", type: "add", amount: 10, referenceType: "sales_invoice", referenceId: "I1" }],
    supplierMovements: [{ id: "S1", supplierId: "s1", type: "purchase", amount: 5, referenceType: "purchase_invoice", referenceId: "P1" }],
    clientMovements: [{ movementId: "CM1", clientId: "c1", type: "receipt", amountCentimes: 1000, direction: "credit", referenceType: "customer_debt", referenceId: "c1", createdAt: "2026-11-12T12:00:00.000Z" }],
    settlementAllocations: [{ allocationId: "A1", partyType: "customer", partyId: "c1", invoiceType: "sales_invoice", invoiceId: "I1", sourceMovementId: "CM1", sourceMovementType: "customer_debt", amountCentimes: 1000, createdAt: "2026-11-12T12:00:00.000Z" }]
  };
  try {
    const response = await worker.fetch(request("/snapshot", {
      method: "POST", body: { data: JSON.stringify(financialLedgers), revision: null }
    }), env);
    assert.equal(response.status, 200);
    const saved = JSON.parse(persistedPayload);
    for (const key of ["bankMovements", "supplierMovements", "clientMovements", "settlementAllocations"]) {
      assert.deepEqual(saved[key], financialLedgers[key], key + " must survive snapshot serialization");
    }
  } finally { globalThis.fetch = oldFetch; }
});

test("malformed and duplicate financial sub-ledgers fail closed before Firestore writes", async () => {
  const oldFetch = globalThis.fetch;
  let firestoreCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    firestoreCalls++;
    throw new Error("invalid financial ledger must not reach Firestore");
  };
  try {
    const base = { products: [{ id: "p1", stock: 1 }], customers: [] };
    const invalidSnapshots = [
      { ...base, bankMovements: [{ id: "B-DUP", amount: 1 }, { id: "B-DUP", amount: 2 }] },
      { ...base, bankMovements: [{ id: "B-BAD", amount: -1 }] },
      { ...base, supplierMovements: [{ id: "S-DUP", amount: 1 }, { id: "S-DUP", amount: 2 }] },
      { ...base, supplierMovements: [{ id: "S-BAD", amount: "not-money" }] },
      { ...base, clientMovements: [{ movementId: "CM-DUP", amountCentimes: 100 }, { movementId: "CM-DUP", amountCentimes: 200 }] },
      { ...base, clientMovements: [{ movementId: "CM-BAD", amountCentimes: -1 }] },
      { ...base, settlementAllocations: [{ allocationId: "A-DUP", amountCentimes: 100 }, { allocationId: "A-DUP", amountCentimes: 200 }] },
      { ...base, settlementAllocations: [{ allocationId: "A-BAD", amountCentimes: 0 }] }
    ];
    for (const data of invalidSnapshots) {
      const response = await worker.fetch(request("/snapshot", {
        method: "POST", body: { data: JSON.stringify(data) }
      }), env);
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /integrity validation/i);
    }
    assert.equal(firestoreCalls, 0, "invalid financial ledgers must never be persisted");
  } finally { globalThis.fetch = oldFetch; }
});

test("malformed stock magnitudes are rejected before any Firestore write", async () => {
  const oldFetch = globalThis.fetch;
  let firestoreCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    firestoreCalls++;
    throw new Error("invalid snapshot must not reach Firestore");
  };
  try {
    const response = await worker.fetch(request("/snapshot", {
      method: "POST",
      body: { data: JSON.stringify({
        products: [{ id: "p1", stock: Number.MAX_SAFE_INTEGER + 1 }],
        customers: []
      }) }
    }), env);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /integrity validation/i);
    assert.equal(firestoreCalls, 0, "invalid stock magnitudes must not be persisted");
  } finally { globalThis.fetch = oldFetch; }
});

test("invalid historical COGS and inventory valuation magnitudes are rejected before Firestore writes", async () => {
  const oldFetch = globalThis.fetch;
  let firestoreCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    firestoreCalls++;
    throw new Error("invalid valuation movement must not reach Firestore");
  };
  try {
    const invalidMovements = [
      { id: "SALE-COST-BAD", productId: "p1", qty: -1, type: "SALE_OUT",
        originalSaleQuantityMicroUnits: 1000000, originalSaleCostCentimes: -1 },
      { id: "RETURN-VARIANCE-BAD", productId: "p1", qty: -1, type: "RETURN_OUT",
        inventoryBookValueCentimes: 10, valuationVarianceCentimes: Number.MAX_SAFE_INTEGER + 1 }
    ];
    for (const movement of invalidMovements) {
      const response = await worker.fetch(request("/snapshot", {
        method: "POST",
        body: { data: JSON.stringify({ products: [{ id: "p1", stock: 1 }], customers: [], stockMovements: [movement] }) }
      }), env);
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /integrity validation/i);
    }
    assert.equal(firestoreCalls, 0, "invalid valuation metadata must never be persisted");
  } finally { globalThis.fetch = oldFetch; }
});

test("malformed truck loads and warehouse transfers are rejected before persistence", async () => {
  const oldFetch = globalThis.fetch;
  let firestoreCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    firestoreCalls++;
    throw new Error("invalid operational snapshot must not reach Firestore");
  };
  try {
    const badSnapshots = [
      { products: [{ id: "p1", stock: 1 }], customers: [{ id: "C1" }, { id: "C1" }] },
      { products: [{ id: "p1", stock: 1 }], customers: [], suppliers: [{ id: "S1" }, { id: "S1" }] },
      { products: [{ id: "p1", stock: 1 }], customers: [], truckTrips: [
        { id: "T1", stockItems: [{ productId: "p1", qty: true }] }
      ] },
      { products: [{ id: "p1", stock: 1 }], customers: [], truckTrips: [
        { id: "T1", stockItems: [{ productId: "p1", qty: 1 }, { productId: "p1", qty: 2 }] }
      ] },
      { products: [{ id: "p1", stock: 1 }], customers: [], warehouseTransfers: [
        { id: "WT1", quantity: 0 }
      ] }
    ];
    for (const data of badSnapshots) {
      const response = await worker.fetch(request("/snapshot", {
        method: "POST", body: { data: JSON.stringify(data) }
      }), env);
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /integrity validation/i);
    }
    assert.equal(firestoreCalls, 0, "invalid truck/transfer records must not be persisted");
  } finally { globalThis.fetch = oldFetch; }
});

test("duplicate expense and stock ledger IDs are rejected before Firestore writes", async () => {
  const oldFetch = globalThis.fetch;
  let firestoreCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    firestoreCalls++;
    throw new Error("duplicate ledger IDs must not reach Firestore");
  };
  try {
    const badSnapshots = [
      { products: [{ id: "p1", stock: 1 }], customers: [], expenses: [
        { id: "E-DUP", amt: 10 }, { id: "E-DUP", amt: 12 }
      ] },
      { products: [{ id: "p1", stock: 1 }], customers: [], stockMovements: [
        { id: "M-DUP", qty: 1 }, { id: "M-DUP", qty: -1 }
      ] },
      { products: [{ id: "p1", stock: 1 }], customers: [], warehouseTransfers: [
        { id: "WT-DUP", quantity: 1 }, { id: "WT-DUP", quantity: 2 }
      ] }
    ];
    for (const data of badSnapshots) {
      const response = await worker.fetch(request("/snapshot", {
        method: "POST", body: { data: JSON.stringify(data) }
      }), env);
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /integrity validation/i);
    }
    assert.equal(firestoreCalls, 0, "duplicate ledger IDs must never be persisted");
  } finally { globalThis.fetch = oldFetch; }
});


test("duplicate purchase, cash, return, purchase invoice, and truck IDs are rejected before Firestore writes", async () => {
  const oldFetch = globalThis.fetch;
  let firestoreCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    firestoreCalls++;
    throw new Error("duplicate operational IDs must not reach Firestore");
  };
  try {
    const duplicateRows = [
      ["purchases", { id: "P-DUP", cost: 2, qty: 1, total: 2 }],
      ["cashMovements", { id: "C-DUP", amount: 2 }],
      ["returns", { id: "R-DUP", type: "customer" }],
      ["purchaseInvoices", { id: "PI-DUP", total: 2 }],
      ["trucks", { id: "T-DUP", name: "Truck" }]
    ];
    for (const [collection, row] of duplicateRows) {
      const data = { products: [{ id: "p1", stock: 1 }], customers: [], [collection]: [
        { ...row }, { ...row }
      ] };
      const response = await worker.fetch(request("/snapshot", {
        method: "POST", body: { data: JSON.stringify(data) }
      }), env);
      assert.equal(response.status, 400, collection + " duplicate IDs must be rejected");
      assert.match((await response.json()).error, /integrity validation/i);
    }
    assert.equal(firestoreCalls, 0, "duplicate operational IDs must never be persisted");
  } finally { globalThis.fetch = oldFetch; }
});

test("duplicate user and alert IDs are rejected before Firestore writes", async () => {
  const oldFetch = globalThis.fetch;
  let firestoreCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    firestoreCalls++;
    throw new Error("duplicate IDs must not reach Firestore");
  };
  try {
    const badSnapshots = [
      { products: [{ id: "p1", stock: 1 }], customers: [], users: [
        { id: "user-1", name: "A" }, { id: "user-1", name: "B" }
      ] },
      { products: [{ id: "p1", stock: 1 }], customers: [], alerts: [
        { id: "alert-1", message: "A" }, { id: "alert-1", message: "B" }
      ] }
    ];
    for (const data of badSnapshots) {
      const response = await worker.fetch(request("/snapshot", {
        method: "POST", body: { data: JSON.stringify(data) }
      }), env);
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /integrity validation/i);
    }
    assert.equal(firestoreCalls, 0, "duplicate user and alert IDs must never be persisted");
  } finally { globalThis.fetch = oldFetch; }
});

test("oversized snapshot bodies are cancelled at the streaming limit", async () => {
  const oldFetch = globalThis.fetch;
  let firestoreCalls = 0;
  let cancelled = false;
  globalThis.fetch = async (url) => {
    if (String(url).includes("identitytoolkit.googleapis.com")) return mockFirebaseLookup();
    firestoreCalls++;
    throw new Error("oversized snapshot must not reach Firestore");
  };
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(MAX_BODY_BYTES_FOR_TEST + 1));
    },
    cancel() { cancelled = true; }
  });
  try {
    const headers = new Headers({
      Origin: allowedOrigin,
      Authorization: "Bearer firebase-test-token",
      "Content-Type": "application/json"
    });
    const response = await worker.fetch(new Request("https://worker.test/snapshot", {
      method: "POST", headers, body, duplex: "half"
    }), env);
    assert.equal(response.status, 413);
    assert.match((await response.json()).error, /700 KiB limit/i);
    assert.equal(cancelled, true, "request stream must be cancelled when the limit is exceeded");
    assert.equal(firestoreCalls, 0, "oversized bodies must never be persisted");
  } finally { globalThis.fetch = oldFetch; }
});

test("missing Firebase bearer token is rejected before any external request", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("unexpected external request"); };
  try {
    const response = await worker.fetch(request("/snapshot", { auth: false }), env);
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /Missing Firebase bearer token/i);
  } finally { globalThis.fetch = oldFetch; }
});

test("disallowed origins cannot use CORS preflight", async () => {
  const headers = new Headers({ Origin: "https://attacker.example" });
  const response = await worker.fetch(new Request("https://worker.test/snapshot", {
    method: "OPTIONS", headers
  }), env);
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});


test("health identifies the staging Firebase project without exposing secrets", async () => {
  const stagingEnv = {
    FIREBASE_API_KEY: "staging-test-key",
    FIREBASE_PROJECT_ID: "anas-erp-staging-a25e1",
    ALLOWED_ORIGINS: "https://anas-erp-staging-a25e1.web.app,https://anas-erp-staging-a25e1.firebaseapp.com"
  };
  const response = await worker.fetch(request("/health"), stagingEnv);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    service: "anas-erp-firebase-snapshot-staging",
    projectId: "anas-erp-staging-a25e1",
    configured: true
  });
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("health does not misidentify the production Firebase project as staging", async () => {
  const productionEnv = {
    FIREBASE_API_KEY: "production-test-key",
    FIREBASE_PROJECT_ID: "anas-erb",
    ALLOWED_ORIGINS: "https://anas-erp-staging-a25e1.web.app,https://anas-erp-staging-a25e1.firebaseapp.com"
  };
  const response = await worker.fetch(request("/health"), productionEnv);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    service: "anas-erp-firebase-snapshot",
    projectId: "anas-erb",
    configured: true
  });
});
