import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../core/ai-conversations.js", import.meta.url), "utf8");
const start = source.indexOf("async function createInternal(){");
const end = source.indexOf("\nasync function ensure", start);
assert.notEqual(start, -1, "createInternal must exist");
assert.ok(end > start, "createInternal must have a stable function boundary");
const createInternal = source.slice(start, end);
const ensureStart = source.indexOf("async function ensure");
const ensureEnd = source.indexOf("\nfunction history", ensureStart);
const ensure = source.slice(ensureStart, ensureEnd);

test("conversation cap refuses new creation without deleting previously saved conversations", () => {
  assert.match(createInternal, /if\(items\.length>=MAX_CONVERSATIONS\)/);
  assert.match(createInternal, /لم تُحذف أي محادثة تلقائياً/);
  assert.match(createInternal, /return null/);
  assert.doesNotMatch(createInternal, /await remove\(/);
  assert.doesNotMatch(createInternal, /const evicted=/);
});

test("restoring an account does not hide older persisted conversations beyond the creation cap", () => {
  assert.match(ensure, /\.sort\(\(a,b\)=>String\(b\.updatedAt\|\|''\)\.localeCompare\(String\(a\.updatedAt\|\|''\)\)\);/);
  assert.doesNotMatch(ensure, /slice\(0,MAX_CONVERSATIONS\)/);
});
