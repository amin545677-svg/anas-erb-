import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('local product import auto-detects headers and persists a verified IndexedDB snapshot before upsert', async () => {
  const html = await readFile('index.html', 'utf8');
  const start = html.indexOf('function showSmartImportPreview(fileName,rows)');
  const end = html.indexOf('function clearAllSalesInvoices()', start);
  assert.ok(start >= 0 && end > start, 'smart import preview function must exist');
  const preview = html.slice(start, end);
  assert.ok(preview.includes("box.querySelector('#smartImportAiAnalyze').click()"),
    'local header analysis must run automatically when the preview opens');
  assert.ok(preview.includes("price1:['سعر البيع','سعر البيع 1','سعرالبيع1'"),
    'the Lumina workbook sale-price heading must be recognized');
  assert.ok(preview.includes("minStock:['الحد الأدنى','حد الطلب','minstock','minimumstock']"),
    'minimum-stock heading must be recognized');
  assert.ok(preview.includes("box.querySelector('#smartImportBackupAck').checked=true"),
    'local backup option must be enabled by default');
  assert.ok(!preview.includes("if(!box.querySelector('#smartImportBackupAck').checked)"),
    'the automatically verified IndexedDB backup must not require a manual checkbox gate');
  assert.ok(!preview.includes("if(!confirm('فحص الملف نجح"),
    'the primary preview confirmation must not be followed by a second native confirm dialog');
  assert.ok(preview.includes("if(await saveDBDurably()!==true)"),
    'the single confirmation path must await durable IndexedDB persistence');
  assert.ok(preview.includes("indexedDB.open('anas_erp_v42_resilient_db',1)"),
    'the backup must be persisted in the application IndexedDB database');
  assert.ok(preview.includes("tx.objectStore('snapshots').put({key:backupKey"),
    'the backup must be written to the snapshots object store');
  assert.ok(preview.includes("tx.objectStore('snapshots').get(backupKey)"),
    'the backup must be read back and verified before import');
  assert.ok(html.includes("__anasSourceRowNo:Number(r.__anasSourceRowNo)||index+1"),
    'row validation must preserve the original source row number after header normalization');
  assert.ok(preview.includes("const hasExplicitId=explicitImportIds.has(item.id)") &&
    preview.includes("const byId=hasExplicitId?next.filter") &&
    preview.includes("const byBarcode=") && preview.includes("const byName=") &&
    preview.includes("(!hasExplicitId&&!item.barcode?byName:[])"),
    'product upsert must prefer explicit code, then barcode, and use normalized name only when no stable identity was supplied');
  assert.ok(preview.includes("if(byId.length&&byBarcode.length&&byId[0]!==byBarcode[0])") &&
    preview.includes("if(byBarcode.length===1&&byName.length===1&&byBarcode[0]!==byName[0])"),
    'conflicting product identities must fail closed rather than merge unrelated products');
  assert.ok(preview.includes("if(id) explicitImportIds.add(recordId)"),
    'generated import IDs must not be mistaken for IDs supplied by the source workbook');
  assert.ok(preview.includes("if(seenNames.has(keyName) && target!=='products')") &&
    preview.includes("if(target==='products' && seenNames.has(keyName) && !id && !val(r,'barcode'))"),
    'product names may repeat when stable product codes or barcodes distinguish the records');
  assert.ok(preview.includes("const liveStock=existingProduct.stock") &&
    preview.includes("existingProduct.stock=liveStock") &&
    preview.includes("const liveBuyPrice=existingProduct.buyPrice"),
    'catalog upsert must preserve posted stock and cost basis for existing inventory');
  assert.ok(!preview.includes('anasGetFirebaseIdToken') && !preview.includes('fetch(url'),
    'local header analysis must not require Firebase login or cloud AI');
  assert.ok(preview.includes("if(await saveDBDurably()!==true)"),
    'the import must wait for the durable IndexedDB application save acknowledgement');
});


test('Arabic AI sale command parses quantity, product, customer and price without a unit keyword', async () => {
  const html = await readFile('index.html', 'utf8');
  assert.doesNotMatch(html, /Firebase يؤكد عدم وجود جلسة دخول نشطة/,
    'local import and AI fallback must not surface the obsolete Firebase session error');
  const start = html.indexOf('function anasPrepareNaturalLanguageDraft()');
  const end = html.indexOf('function anasConvertNaturalDraftToSale(form)', start);
  assert.ok(start >= 0 && end > start, 'local Arabic natural-language draft parser must exist');
  const parser = html.slice(start, end);
  assert.ok(parser.includes(String.raw`(?:بيع|شراء|اشتر|أضف|اضف|كمية|عدد|بكمية)\\s*`), 'quantity extraction must accept a direct sell command without a unit word');
  assert.ok(parser.includes(String.raw`(?:بسعر|السعر|ثمن|سعر الوحدة|بـ)\\s*`), 'unit price must be parsed from the Arabic بسعر phrase');
  assert.ok(parser.includes(String.raw`(?:للعميل|للزبون|لزبون|العميل|الزبون)\s+`), 'customer name must be parsed from للعميل');
  assert.ok(parser.includes("transaction.startsWith('بيع')") && parser.includes('تحويل إلى فاتورة مبيعات جاهزة'),
    'a uniquely matched sale draft must expose the ready-sales-invoice conversion action');
  assert.ok(html.includes("anasRunLocalBusinessAudit();"), 'opening the AI Center must run the local business audit automatically');
  assert.ok(html.includes('stockCost') && html.includes('stockSell'), 'the local AI audit must value inventory at purchase and sale prices');
  assert.ok(html.includes('max-height:85dvh') || html.includes('max-height: 85dvh'), 'mobile modal content must be constrained to 85dvh');
});
