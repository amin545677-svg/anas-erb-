import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../core/ai-conversations.js", import.meta.url), "utf8");
const start = source.indexOf("async function createInternal(){");
const end = source.indexOf("\nasync function ensure", start);
assert.notEqual(start, -1, "createInternal must exist");
assert.ok(end > start, "createInternal must have a stable function boundary");
const createInternal = source.slice(start, end);

test("persists a new conversation before pruning previously saved conversations", () => {
  const persist = createInternal.indexOf("await put(conversation)");
  const prepareEviction = createInternal.indexOf("const nextItems=");
  const evict = createInternal.indexOf("await remove(uid,old.id)");
  assert.ok(persist >= 0, "new conversation must be persisted");
  assert.ok(prepareEviction > persist, "eviction planning must happen after successful persistence");
  assert.ok(evict > prepareEviction, "old records must only be removed after the new record is persisted");
});

test("a failed old-record cleanup cannot invalidate the newly persisted conversation", () => {
  const persist = createInternal.indexOf("await put(conversation)");
  const cleanup = createInternal.indexOf("try{await remove(uid,old.id);}");
  const cleanupCatch = createInternal.indexOf("catch(error){status(", cleanup);
  assert.ok(cleanup > persist, "cleanup must follow the new conversation write");
  assert.ok(cleanupCatch > cleanup, "cleanup errors must be caught and reported without rejecting creation");
});
