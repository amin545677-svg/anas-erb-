import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('report CSV declares semicolon delimiter for Excel regional settings and quotes Arabic fields safely', async () => {
  const html = await readFile('index.html', 'utf8');
  const start = html.indexOf('function anasExportCurrentReportCSV()');
  const end = html.indexOf('function anasPrintCurrentReport()', start);
  assert.ok(start >= 0 && end > start, 'report CSV exporter must exist');
  const exporter = html.slice(start, end);
  assert.ok(exporter.includes("let csv = '\\uFEFFsep=;\\r\\n'"));
  assert.ok(exporter.includes(".join(';')"));
  assert.ok(exporter.includes(".join('\\r\\n')"));
  assert.ok(html.includes('function anasCsvCell(value)'));
  assert.ok(html.includes('function anasExportCurrentReportXLSX()'));
  assert.ok(html.includes('function anasExportLocalAuditXLSX()'));
  const cellStart = html.indexOf('function anasCsvCell(value)');
  const cellEnd = html.indexOf('function anasExportCurrentReportCSV()', cellStart);
  const cell = html.slice(cellStart, cellEnd);
  assert.ok(cell.includes("s = \"'\" + s"));
  assert.ok(cell.includes("s.replace(/\"/g, '\"\"')"));
});

test('local audit and stocktake CSV declare their semicolon delimiter for Android Excel', async () => {
  const html = await readFile('index.html', 'utf8');
  const auditStart = html.indexOf('function anasExportLocalAudit()');
  const auditEnd = html.indexOf('function anasAiSafeText', auditStart);
  assert.ok(auditStart >= 0 && auditEnd > auditStart, 'local audit exporter must exist');
  assert.ok(html.slice(auditStart, auditEnd).includes("const csv='\\uFEFFsep=;\\r\\n'"),
    'audit CSV must carry UTF-8 BOM and explicit semicolon delimiter');
  const stocktakeStart = html.indexOf('window.anasExportStocktake=function()');
  const stocktakeEnd = html.indexOf('window.anasApproveStocktake=function()', stocktakeStart);
  assert.ok(stocktakeStart >= 0 && stocktakeEnd > stocktakeStart, 'stocktake exporter must exist');
  const stocktake = html.slice(stocktakeStart, stocktakeEnd);
  assert.ok(stocktake.includes("XLSX.writeFile(wb,s.id+'_stocktake.xlsx'"),
    'stocktake must export a real XLSX workbook when the bundled library is available');
  assert.ok(stocktake.includes("const csv='\\uFEFFsep=;\\r\\n'") && stocktake.includes(".join(';')"),
    'CSV fallback must carry UTF-8 BOM and an explicit semicolon delimiter');
});


test('local AI audit XLSX exports both purchase-cost and retail-value inventory totals', async () => {
  const html = await readFile('index.html', 'utf8');
  const start = html.indexOf('function anasExportLocalAuditXLSX()');
  const end = html.indexOf('function anasAiSafeText', start);
  assert.ok(start >= 0 && end > start, 'local audit XLSX exporter must exist');
  const exporter = html.slice(start, end);
  assert.match(exporter, /\['قيمة المخزون بسعر الشراء'\s*,\s*d\.summary\.stockCost\]/);
  assert.match(exporter, /\['قيمة المخزون بسعر البيع'\s*,\s*d\.summary\.stockSell\]/);
  assert.ok(exporter.includes("XLSX.writeFile(wb,'ANAS_ERP_Local_Audit.xlsx'"), 'audit export must be a real XLSX workbook');
});


test('smart import text decoder preserves UTF-8, UTF-16LE/BE, Arabic and legacy Windows text', async () => {
  const html = await readFile('index.html', 'utf8');
  const start = html.indexOf('async function anasReadSmartTextFile(file) {');
  const end = html.indexOf('async function handleSmartAiUpload(e)', start);
  assert.ok(start >= 0 && end > start, 'smart import text decoder must exist before upload handler');
  const source = html.slice(start, end);
  const bodyStart = source.indexOf('{');
  const bodyEnd = source.lastIndexOf('}');
  assert.ok(bodyStart >= 0 && bodyEnd > bodyStart, 'decoder function body must be extractable');
  const body = source.slice(bodyStart + 1, bodyEnd);
  const decode = new Function('TextDecoder', 'file', 'return (async function(file){' + body + '})(file);');
  const run = async (bytes) => decode(TextDecoder, { arrayBuffer: async () => Uint8Array.from(bytes).buffer });
  const enc = new TextEncoder();
  assert.equal(await run(enc.encode('اسم المنتج;السعر')), 'اسم المنتج;السعر');
  assert.equal(await run([0xEF,0xBB,0xBF,...enc.encode('اسم المنتج;السعر')]), 'اسم المنتج;السعر');
  const le = [0xFF,0xFE,...Array.from('اسم المنتج;السعر').flatMap(ch => { const n=ch.charCodeAt(0); return [n&255,n>>8]; })];
  assert.equal(await run(le), 'اسم المنتج;السعر');
  const be = [0xFE,0xFF,...Array.from('اسم المنتج;السعر').flatMap(ch => { const n=ch.charCodeAt(0); return [n>>8,n&255]; })];
  assert.equal(await run(be), 'اسم المنتج;السعر');
  assert.equal(await run([0x63,0x61,0x66,0xE9]), 'café');
  assert.match(await run([0xE3,0xD3,0xE3]), /\\p{Script=Arabic}/u);
});
