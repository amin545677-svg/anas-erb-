import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('AI invoice OCR uses only locally bundled Arabic, English and French runtime assets', async () => {
  const [html, worker, packageJson, builder] = await Promise.all([
    readFile('index.html', 'utf8'),
    readFile('sw.js', 'utf8'),
    readFile('package.json', 'utf8').then(JSON.parse),
    readFile('scripts/build-staging-hosting.mjs', 'utf8')
  ]);
  assert.equal(/cdn\.jsdelivr\.net\/npm\/tesseract|tessdata\.projectnaptha\.com/i.test(html), false);
  assert.ok(html.includes("./vendor/tesseract/tesseract.min.js"));
  assert.ok(html.includes("workerPath:new URL('worker.min.js'"));
  assert.ok(html.includes("langPath:new URL('lang/'"));
  assert.ok(html.includes("corePath:new URL('core/'"));
  assert.ok(html.includes("createWorker('ara+eng+fra',1"));
  assert.ok(worker.includes('const OCR_ASSETS = ['));
  for (const language of ['ara', 'eng', 'fra']) {
    assert.ok(worker.includes('vendor/tesseract/lang/' + language + '.traineddata.gz'));
    assert.ok(packageJson.dependencies['@tesseract.js-data/' + language]);
    assert.ok(builder.includes(language + '.traineddata.gz'));
  }
  for (const file of ['tesseract-core.wasm.js','tesseract-core-simd.wasm.js','tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js']) {
    assert.ok(builder.includes(file));
    assert.ok(worker.includes(file));
  }
  // Optional OCR assets are cached independently so one missing/large language pack
  // cannot reject the install or discard other successfully cached offline assets.
  assert.ok(worker.includes('Promise.allSettled(OCR_ASSETS.map(path => cache.add(path)))'));
  assert.ok(worker.includes('.then(() => self.skipWaiting())'));
});


test('invoice OCR accepts supported image MIME types and Android filenames with empty MIME', async () => {
  const html = await readFile('index.html', 'utf8');
  const start = html.indexOf('async function runInvoiceOcr()');
  const end = html.indexOf('async function copyInvoiceOcrText()', start);
  assert.ok(start >= 0 && end > start, 'invoice OCR handler must exist');
  const handler = html.slice(start, end);
  const match = handler.match(/const supportedImage=([^;]+);/);
  assert.ok(match, 'OCR handler must validate supported image types');
  const isSupported = new Function('mime', 'name', 'return ' + match[1]);
  assert.equal(isSupported('image/jpeg', 'receipt.jpg'), true);
  assert.equal(isSupported('image/png', 'receipt.png'), true);
  assert.equal(isSupported('', 'receipt.JPG'), true);
  assert.equal(isSupported('application/pdf', 'receipt.pdf'), false);
  assert.ok(handler.includes('if(!supportedImage'));
  assert.ok(handler.includes('out.scrollIntoView'));
});


test('invoice OCR rejects low-confidence and low-quality text instead of exposing misleading financial values', async () => {
  const html = await readFile('index.html', 'utf8');
  const start = html.indexOf('function anasOcrTextQuality(text,confidence)');
  const end = html.indexOf('async function anasPrepareInvoiceOcrImage', start);
  assert.ok(start >= 0 && end > start, 'OCR quality gate must exist');
  const qualitySource = html.slice(start, end);
  const quality = new Function(qualitySource + '; return anasOcrTextQuality;')();
  const weak = quality('فاتورة 100 200 300 product price 500', 44);
  assert.equal(weak.accepted, false, 'low-confidence OCR must not be accepted even when it contains many digits');
  assert.match(qualitySource, /conf>=55\\s*&&\\s*score>=58/);
  const handlerStart = html.indexOf('async function runInvoiceOcr()');
  const handlerEnd = html.indexOf('async function copyInvoiceOcrText()', handlerStart);
  const handler = html.slice(handlerStart, handlerEnd);
  assert.match(handler, /best\\.quality\\.confidence<55/);
  assert.match(handler, /best\\.quality\\.score<58/);
  assert.match(handler, /لم نعرض النص المشوّه/);
});
