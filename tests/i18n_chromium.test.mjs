import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';

const ROOT = process.cwd();

function startServer() {
  const html = [
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ANAS i18n test</title></head><body>',
    '<div id="view-settings"><section class="settings-card">إعدادات الاختبار</section></div>',
    '<nav><span id="homeLabel">الرئيسية</span></nav>',
    '<main><button id="salesLabel">المبيعات</button><div id="dynamicLabels"></div>',
    '<span id="protectedBusinessText" data-user-content>المبيعات</span>',
    '<input id="rtlInput" dir="rtl" placeholder="بحث..." /></main>',
    '<script src="/core/i18n.js"></script></body></html>'
  ].join('');
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }
    if (pathname === '/core/i18n.js') {
      fs.readFile(path.join(ROOT, 'core/i18n.js'), (error, bytes) => {
        if (error) { res.writeHead(500).end('Unable to load i18n engine'); return; }
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(bytes);
      });
      return;
    }
    res.writeHead(404).end('Not found');
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

test('real Chromium multilingual acceptance: language selector, RTL/LTR, dynamic text, protected business data and reload persistence', async () => {
  const server = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#anasLanguageSelect', { timeout: 5000 });

    const initial = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      dir: document.documentElement.dir,
      label: document.getElementById('homeLabel').textContent,
      select: document.getElementById('anasLanguageSelect').value
    }));
    assert.deepEqual(initial, { lang: 'ar', dir: 'rtl', label: 'الرئيسية', select: 'ar' });

    await page.selectOption('#anasLanguageSelect', 'en');
    await page.waitForFunction(() => document.documentElement.lang === 'en' &&
      document.getElementById('homeLabel')?.textContent.trim() === 'Home');
    await page.evaluate(() => {
      const node = document.createElement('span');
      node.id = 'dynamicInventoryLabel';
      node.textContent = 'المخزون';
      document.getElementById('dynamicLabels').appendChild(node);
    });
    await page.waitForFunction(() => document.getElementById('dynamicInventoryLabel')?.textContent.trim() === 'Inventory');
    const english = await page.evaluate(() => ({
      dir: document.documentElement.dir,
      sales: document.getElementById('salesLabel').textContent.trim(),
      dynamic: document.getElementById('dynamicInventoryLabel').textContent.trim(),
      protected: document.getElementById('protectedBusinessText').textContent.trim(),
      inputDir: document.getElementById('rtlInput').getAttribute('dir'),
      persisted: localStorage.getItem('anas.erp.ui.language.v1')
    }));
    assert.equal(english.dir, 'ltr');
    assert.equal(english.sales, 'Sales');
    assert.equal(english.dynamic, 'Inventory');
    assert.equal(english.protected, 'المبيعات', 'business data marked protected must remain unchanged');
    assert.equal(english.inputDir, 'auto', 'RTL user input must switch to automatic bidi in LTR UI');
    assert.equal(english.persisted, 'en');

    await page.selectOption('#anasLanguageSelect', 'fr');
    await page.waitForFunction(() => document.documentElement.lang === 'fr' &&
      document.getElementById('homeLabel')?.textContent.trim() === 'Accueil');
    assert.equal((await page.locator('#dynamicInventoryLabel').textContent()).trim(), 'Stock');

    await page.selectOption('#anasLanguageSelect', 'ar');
    await page.waitForFunction(() => document.documentElement.lang === 'ar' &&
      document.getElementById('homeLabel')?.textContent.trim() === 'الرئيسية');
    const arabic = await page.evaluate(() => ({
      dir: document.documentElement.dir,
      dynamic: document.getElementById('dynamicInventoryLabel').textContent.trim(),
      inputDir: document.getElementById('rtlInput').getAttribute('dir')
    }));
    assert.deepEqual(arabic, { dir: 'rtl', dynamic: 'المخزون', inputDir: 'rtl' });

    await page.selectOption('#anasLanguageSelect', 'en');
    await page.waitForFunction(() => localStorage.getItem('anas.erp.ui.language.v1') === 'en');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#anasLanguageSelect', { timeout: 5000 });
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    assert.equal(await page.locator('#anasLanguageSelect').inputValue(), 'en', 'saved language must survive a page reload');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
