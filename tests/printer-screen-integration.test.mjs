import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const sourcePath = fileURLToPath(new URL("../warehouse-transfer-audit.js", import.meta.url));
const source = (await import("node:fs")).readFileSync(sourcePath, "utf8");

test("printer integration script has valid JavaScript syntax", () => {
  const result = spawnSync(process.execPath, ["--check", sourcePath], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout || "node --check failed");
});

test("printer has a dedicated dashboard entry and independent page", () => {
  assert.match(source, /view\.id\s*=\s*['"]view-printer['"]/);
  assert.match(source, /data-erp-module['"],\s*['"]printer['"]/);
  assert.match(source, /window\.openView\('printer'\)/);
  assert.match(source, /view\.appendChild\(panel\)/);
});

test("printer navigation uses event listeners, not fragile inline handlers", () => {
  assert.match(source, /data-printer-back/);
  assert.match(source, /data-printer-settings/);
  assert.match(source, /querySelector\('\[data-printer-back\]'\)\.addEventListener/);
  assert.match(source, /querySelector\('\[data-printer-settings\]'\)\.addEventListener/);
  assert.doesNotMatch(source, /onclick=["']window\.openView/);
});
