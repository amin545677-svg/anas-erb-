import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';

const css = await fs.readFile('anas-erp-ui-safe-enhancements.css', 'utf8');
const html = await fs.readFile('index.html', 'utf8');
const legacyInventoryStyle = html.match(/<style id="anas-inventory-card-layout-v1">([\s\S]*?)<\/style>/)?.[1];
assert.ok(legacyInventoryStyle, 'the legacy inventory layout is present for cascade regression coverage');
assert.ok(html.includes("card.className = 'menu-action-card anas-inventory-product-card'"));
assert.ok(html.includes('class="anas-inventory-card-main"'));
assert.ok(html.includes('class="anas-inventory-card-actions"'));
assert.ok(html.includes('data-action="edit"') && html.includes('data-action="delete"'));
assert.ok(html.includes("addEventListener('click', () => editProductModal(id))"));
assert.ok(html.includes("addEventListener('click', () => deleteProduct(id))"));

function luminance(value) {
  const rgb = value.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  assert.equal(rgb?.length, 3);
  const linear = rgb.map(v => {
    v /= 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
}
function contrast(fg, bg) {
  const a = luminance(fg), b = luminance(bg);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}

test('inventory cards are responsive, non-overlapping and readable in light/dark themes', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<!doctype html><html lang="ar" dir="rtl" data-anas-theme="light"><head><meta charset="utf-8"><style>:root{--mp-border:#cbd5e1;--mp-card-bg:#fff;--mp-text-dark:#0f172a;--mp-text-muted:#64748b}*{box-sizing:border-box}body{margin:0;padding:12px;background:#f8fafc}</style><style>' + legacyInventoryStyle + '</style><style>' + css + '</style></head><body><main id="inventoryItemsContainer" class="action-menu-list">' +
      '<article class="menu-action-card anas-inventory-product-card"><div class="anas-inventory-card-main"><span class="anas-inventory-card-thumb">🍵</span><div class="anas-inventory-card-info"><strong class="anas-inventory-product-name">شاي أخضر ممتاز طويل الاسم لاختبار التفاف النص ومنع التداخل داخل البطاقة</strong><span class="anas-inventory-product-unit">(علبة كبيرة)</span><small class="anas-inventory-product-meta">باركود: 1234567890123 | شراء: 250 د.ج | جملة: 300 د.ج | المورد: المورد الرئيسي</small><span class="anas-inventory-product-stock">المتوفر بالمخزن: 25 قطعة</span></div></div><div class="anas-inventory-card-actions"><button data-action="edit">✏️ تعديل</button><button data-action="delete">🗑️</button></div></article>' +
      '<article class="menu-action-card anas-inventory-product-card"><div class="anas-inventory-card-main"><span class="anas-inventory-card-thumb">☕</span><div class="anas-inventory-card-info"><strong class="anas-inventory-product-name">قهوة عربية</strong><span class="anas-inventory-product-unit">(كغ)</span><small class="anas-inventory-product-meta">باركود: 987654321 | شراء: 400 د.ج | المورد: مورد ثان</small><span class="anas-inventory-product-stock">المتوفر بالمخزن: 9 كغ</span></div></div><div class="anas-inventory-card-actions"><button data-action="edit">✏️ تعديل</button><button data-action="delete">🗑️</button></div></article>' +
      '<article class="menu-action-card anas-inventory-product-card"><div class="anas-inventory-card-main"><span class="anas-inventory-card-thumb">🍚</span><div class="anas-inventory-card-info"><strong class="anas-inventory-product-name">سكر أبيض</strong><span class="anas-inventory-product-unit">(كيس)</span><small class="anas-inventory-product-meta">باركود: 111222333 | شراء: 100 د.ج</small><span class="anas-inventory-product-stock">المتوفر بالمخزن: 50 كيس</span></div></div><div class="anas-inventory-card-actions"><button data-action="edit">✏️ تعديل</button><button data-action="delete">🗑️</button></div></article>' +
      '</main></body></html>');
    for (const width of [320, 360, 390, 420, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const m = await page.evaluate(() => {
        const root = document.documentElement;
        const container = document.querySelector('#inventoryItemsContainer');
        return {
          viewport: root.clientWidth,
          scrollWidth: root.scrollWidth,
          columns: getComputedStyle(container).gridTemplateColumns.split(' ').length,
          cards: [...container.children].map(card => {
            const r = card.getBoundingClientRect();
            const info = card.querySelector('.anas-inventory-card-info').getBoundingClientRect();
            const actions = card.querySelector('.anas-inventory-card-actions').getBoundingClientRect();
            const buttons = [...card.querySelectorAll('button')].map(b => {
              const x = b.getBoundingClientRect();
              return { width:x.width, height:x.height, left:x.left, right:x.right };
            });
            return { left:r.left, right:r.right, width:r.width, top:r.top,
              infoLeft:info.left, infoRight:info.right, actionsTop:actions.top, buttons };
          })
        };
      });
      assert.ok(m.scrollWidth <= m.viewport + 1, 'no horizontal overflow at ' + width);
      assert.equal(m.cards.length, 3);
      for (const card of m.cards) {
        assert.ok(card.width >= Math.min(width - 24, 270), 'usable card width at ' + width);
        assert.ok(card.infoLeft >= card.left - 1 && card.infoRight <= card.right + 1, 'text stays inside card at ' + width);
        assert.ok(card.actionsTop >= card.top, 'actions follow product information');
        for (const b of card.buttons) {
          assert.ok(b.width >= 42 && b.height >= 40, 'touch target at ' + width);
          assert.ok(b.left >= card.left - 1 && b.right <= card.right + 1, 'button stays inside card at ' + width);
        }
      }
      if (width <= 420) assert.equal(m.columns, 1, 'one column on phones');
      if (width >= 768) assert.ok(m.columns >= 2, 'multiple columns on larger screens');
    }
    for (const theme of ['light', 'dark']) {
      await page.locator('html').evaluate((el, value) => el.setAttribute('data-anas-theme', value), theme);
      const v = await page.locator('.anas-inventory-product-name').first().evaluate(el => ({
        color:getComputedStyle(el).color,
        background:getComputedStyle(el.closest('.anas-inventory-product-card')).backgroundColor,
        display:getComputedStyle(el.closest('.anas-inventory-product-card')).display,
        radius:getComputedStyle(el.closest('.anas-inventory-product-card')).borderRadius
      }));
      assert.equal(v.display, 'grid', 'modern grid wins over legacy flex in ' + theme);
      assert.ok(parseFloat(v.radius) >= 14);
      assert.ok(contrast(v.color, v.background) >= 4.5, 'WCAG AA product-name contrast in ' + theme);
    }
  } finally {
    await browser.close();
  }
});
