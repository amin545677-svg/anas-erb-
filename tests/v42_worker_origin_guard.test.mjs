import test from "node:test";
import assert from "node:assert/strict";
import { resolveV42WorkerBaseUrl } from "../sync/v42_runtime_bootstrap.mjs";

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
