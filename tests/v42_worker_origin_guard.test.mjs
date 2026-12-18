import test from "node:test";
import assert from "node:assert/strict";
import { resolveV42WorkerBaseUrl } from "../sync/v42_runtime_bootstrap.mjs";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

const TRUSTED = "https://anas-erp-firebase-snapshot-staging.amin545677.workers.dev";

function fakeGlobal(saved = "", input = "") {
  return {
    localStorage: { getItem: key => key === "ANAS_ERP_WORKER_URL" ? saved : null },
    document: { getElementById: id => id === "anasWorkerUrl" ? { value: input } : null }
  };
}

test("uses the canonical staging Worker when no override is configured", () => {
  assert.equal(resolveV42WorkerBaseUrl(fakeGlobal()), TRUSTED);
});

test("accepts only the canonical staging Worker origin", () => {
  assert.equal(resolveV42WorkerBaseUrl(fakeGlobal(TRUSTED + "/")), TRUSTED);
  assert.equal(resolveV42WorkerBaseUrl(fakeGlobal("", TRUSTED)), TRUSTED);
});

test("rejects arbitrary HTTPS hosts before a Firebase bearer token can be sent", () => {
  assert.throws(() => resolveV42WorkerBaseUrl(fakeGlobal("https://attacker.example/collect")),
    /V42_WORKER_ORIGIN_NOT_ALLOWLISTED/);
  assert.throws(() => resolveV42WorkerBaseUrl(fakeGlobal("", "https://attacker.example/")),
    /V42_WORKER_ORIGIN_NOT_ALLOWLISTED/);
});

test("rejects path, query, fragment, and credential injection", () => {
  for (const value of [
    TRUSTED + "/proxy",
    TRUSTED + "/?token=leak",
    TRUSTED + "/#fragment",
    "https://user:pass@" + new URL(TRUSTED).host
  ]) assert.throws(() => resolveV42WorkerBaseUrl(fakeGlobal(value)));
});

test("malformed saved URLs fail closed", () => {
  assert.throws(() => resolveV42WorkerBaseUrl(fakeGlobal("not a URL")),
    /V42_WORKER_URL_INVALID/);
});


test("manual Firebase backup refuses arbitrary Worker origins before obtaining or sending an ID token", () => {
  assert.match(html, /const normalizeSnapshotWorkerUrl=raw=>/);
  const start = html.indexOf("async function workerRequest(method,body,options={})");
  const end = html.indexOf("window.anasTestWorker=async function()", start);
  assert.ok(start >= 0 && end > start, "manual Firebase Worker request must be isolatable");
  const requestSource = html.slice(start, end);
  assert.match(requestSource, /normalizeSnapshotWorkerUrl\(/);
  assert.ok(requestSource.indexOf("normalizeSnapshotWorkerUrl(") < requestSource.indexOf("getIdToken"),
    "the Worker origin must be validated before Firebase bearer-token retrieval");
  const healthStart = html.indexOf("window.anasTestWorker=async function()");
  const healthEnd = html.indexOf("window.anasFirebasePush=async function()", healthStart);
  const healthSource = html.slice(healthStart, healthEnd);
  assert.match(healthSource, /normalizeSnapshotWorkerUrl\(/);
});

test("legacy unauthenticated webhook panel is removed from the cloud settings UI", () => {
  assert.doesNotMatch(html, /id="syncWebhookUrl"/);
  assert.match(html, /تم إيقاف واجهة Webhook القديمة لحماية بيانات ANAS ERP/);
  assert.match(html, /window\.anasFirebasePush=async function\(/);
  assert.match(html, /window\.anasFirebasePull=async function\(/);
});
