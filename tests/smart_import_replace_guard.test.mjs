import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('smart import keeps merge active and blocks destructive replace until separately authorized', async () => {
  const html = await readFile('index.html', 'utf8');
  assert.match(html, /id="smartImportMode"/);
  assert.match(html, /value="merge" selected/);
  assert.match(html, /value="replace" disabled/);
  assert.match(html, /requestedImportMode==='replace'/);
  assert.match(html, /const importMode='merge'/);
  assert.match(html, /const protectedExisting=importMode==='replace'\?existing\.filter\(record=>isReferenced\(record,target\)\):\[\]/);
  assert.match(html, /const next=importMode==='replace'\?protectedExisting\.map\(record=>\(\{\.\.\.record\}\)\):JSON\.parse\(before\)/);
  assert.match(html, /warehouseBalances/);
  assert.match(html, /const productItemRef=item=>hasId\(item\?\.productId\)\|\|hasId\(item\?\.product_id\)\|\|hasId\(item\?\.product\?\.id\)\|\|hasId\(item\?\.id\)/,
    'product history checks must inspect product IDs separately from invoice-line IDs');
  assert.ok(html.includes('inv.customer_id') && html.includes('inv.supplier_id'),
    'safe replace must recognize snake-case customer and supplier references too');
  assert.match(html, /'debt','balance','creditUsed','initial_debt','credit_limit'/);
  assert.match(html, /ANAS_ERP_PRE_IMPORT_BACKUP_V1/);
  assert.match(html, /await saveDBDurably\(\)/);
  assert.match(html, /فشل الحفظ، أُعيدت بيانات القسم إلى الحالة السابقة/);
  assert.match(html, /احتُفظ تلقائياً بـ '\+retainedProtected/);
  assert.match(html, /return matchedIndex<0\|\|importDecisions\[matchedIndex\]==='ignore'\|\|importDecisions\[matchedIndex\]==='delete'/,
    'ignored matched rows that remain ledger-protected must be counted as retained');
});

test('invalid import rows are isolated while valid rows continue through one verified durable commit', async () => {
  const html = await readFile('index.html', 'utf8');
  const invalidGate = html.slice(html.indexOf('if(errors.length){'), html.indexOf('if(!staged.length)', html.indexOf('if(errors.length){')));
  assert.match(invalidGate, /تم استبعاد/);
  assert.doesNotMatch(invalidGate, /return;/, 'one invalid row must not abort all valid rows');
  assert.match(html, /const rowErrors=errors\.slice\(\)/);
  assert.match(html, /stagedRowNumbers=\[\]/);
  assert.match(html, /__anasSourceRowNo:Number\(r\.__anasSourceRowNo\)\|\|index\+1/);
  assert.match(html, /Number\(r&&r\.__anasSourceRowNo\)\|\|ix\+2/);
  assert.match(html, /stagedRowNumbers\.push\(rowNo\)/);
  assert.ok(html.includes(String.raw`rowErrors.push('الصف '+(stagedRowNumbers[stagedIndex]||stagedIndex+2)+': ')`), 'row rejection message must retain the original source row number');
  assert.match(html, /if\(added\|\|updated\)\{\s*if\(await saveDBDurably\(\)!==true\)/);
  assert.match(html, /JSON\.stringify\(verifiedPayload\.data&&verifiedPayload\.data\[target\]\|\|\[\]\)!==before/);
});

test('replace mode guards preserve invoice, stock, debt and supplier history references', async () => {
  const html = await readFile('index.html', 'utf8');
  for (const token of [
    'AppData.invoices', 'AppData.purchases', 'AppData.stockMovements',
    'AppData.warehouseTransfers', 'AppData.clientMovements',
    'AppData.settlementAllocations', 'AppData.supplierMovements', 'AppData.truckTrips'
  ]) assert.ok(html.includes(token), 'missing safe-replace reference guard: ' + token);
});
