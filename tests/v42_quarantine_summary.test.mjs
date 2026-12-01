import test from "node:test";
import assert from "node:assert/strict";
import { readV42QuarantineSummary } from "../sync/v42_runtime_bootstrap.mjs";
import { MUTATION_KEYS } from "../sync/mutation_queue_orchestrator.mjs";

function memoryStorage(value) {
  return { getItem: key => key === MUTATION_KEYS.quarantined ? value : null };
}

test("quarantine summary exposes review metadata without financial payloads", () => {
  const original = [{
    opId: "op-1",
    reason: "INSUFFICIENT_CLOUD_STOCK",
    status: "QUARANTINED",
    quarantinedAt: "2026-11-30T10:00:00.000Z",
    operation: { type: "SALE_INVOICE", payload: { invoice: { total: "999.99" } } }
  }];
  const summary = readV42QuarantineSummary(memoryStorage(JSON.stringify(original)));
  assert.deepEqual(summary, [{
    opId: "op-1",
    type: "SALE_INVOICE",
    reason: "INSUFFICIENT_CLOUD_STOCK",
    status: "QUARANTINED",
    quarantinedAt: "2026-11-30T10:00:00.000Z"
  }]);
  assert.equal(Object.hasOwn(summary[0], "payload"), false);
  assert.equal(original[0].operation.payload.invoice.total, "999.99",
    "reading diagnostics must not mutate the stored financial operation");
});

test("empty quarantine storage returns an empty summary", () => {
  assert.deepEqual(readV42QuarantineSummary(memoryStorage(null)), []);
  assert.deepEqual(readV42QuarantineSummary(memoryStorage("[]")), []);
});

test("malformed quarantine storage fails closed", () => {
  assert.throws(() => readV42QuarantineSummary(memoryStorage("{bad")),
    /V42_QUARANTINE_STORE_MALFORMED/);
  assert.throws(() => readV42QuarantineSummary(memoryStorage("{}")),
    /V42_QUARANTINE_STORE_MALFORMED/);
});

test("missing storage adapter is rejected explicitly", () => {
  assert.throws(() => readV42QuarantineSummary(null),
    /V42_QUARANTINE_STORAGE_UNAVAILABLE/);
});
