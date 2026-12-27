import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const sourcePath = fileURLToPath(new URL("../warehouse-transfer-audit.js", import.meta.url));
const source = fs.readFileSync(sourcePath, "utf8");
const engine = fs.readFileSync(fileURLToPath(new URL("../printing/arabic-escpos-engine.js", import.meta.url)), "utf8");

test("printer integration script has valid JavaScript syntax", () => {
  const result = spawnSync(process.execPath, ["--check", sourcePath], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout || "node --check failed");
});

test("printer has a dedicated dashboard entry and independent Micro POS page", () => {
  assert.match(source, /view\.id\s*=\s*['"]view-printer['"]/);
  assert.match(source, /data-erp-module['"],\s*['"]printer['"]/);
  assert.match(source, /className='menu-action-card anas-dashboard-printer-entry'/);
  assert.match(source, /dashboardActions\.appendChild\(entry\)/);
  assert.doesNotMatch(source, /dashboardGrid\.appendChild\(entry\)/);
  assert.match(source, /window\.openView\('printer'\)/);
  assert.match(source, /view\.appendChild\(panel\)/);
  assert.match(source, /إعدادات الطابعة/);
  assert.match(source, /<details id="anasThermalDetails"><summary class="pt-disclosure"/);
  assert.match(source, /اضغط لعرض جميع معلومات وإعدادات الطباعة/);
  assert.match(source, /panel\.innerHTML\+='<\/div><\/details>'/);
  assert.match(source, /anasThermalAndroidPrinter/);
  assert.match(source, /anasThermalPreview/);
});

test("printer navigation uses event listeners and a real back control", () => {
  assert.match(source, /data-printer-back/);
  assert.match(source, /querySelector\('\[data-printer-back\]'\)\.addEventListener/);
  assert.doesNotMatch(source, /onclick=["']window\.openView/);
});

test("printer connection errors expose actionable Android bridge diagnostics", () => {
  assert.match(source, /getPairedPrinters/);
  assert.match(source, /setDefaultPrinter/);
  assert.match(source, /getLastPrintError/);
  assert.match(source, /printDocument/);
  assert.match(engine, /NO_SUPPORTED_PRINTER_TRANSPORT/);
});
