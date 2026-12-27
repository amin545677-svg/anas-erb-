import test from 'node:test';
import assert from 'node:assert/strict';
import engine from '../printing/arabic-escpos-engine.js';

function canvasFactory() {
  return {
    width: 0, height: 0,
    getContext() {
      return {
        font: '16px Arial', fillStyle: '#000', textBaseline: 'top', textAlign: 'left', direction: 'ltr',
        measureText(value) { return { width: String(value).length * 8 }; },
        scale() {}, fillRect() {}, fillText() {}, drawImage() {},
        getImageData(_x, _y, width, height) {
          const data = new Uint8ClampedArray(width * height * 4);
          for (let i = 0; i < data.length; i += 4) { data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255; }
          if (data.length >= 4) { data[0] = 0; data[1] = 0; data[2] = 0; }
          return { data, width, height };
        }
      };
    }
  };
}

test('printer settings normalize paper, copies, margins and command modes', () => {
  const settings = engine.normalizeSettings({ paperWidthMm: '80mm', copies: 2, bottomMarginLines: 4, fontSizePx: 20, rightMarginPx: 6, cutPaperMode: 1, openDrawerMode: 2 });
  assert.equal(settings.widthDots, 576);
  assert.equal(settings.copies, 2);
  assert.equal(settings.bottomMarginLines, 4);
  assert.equal(settings.rightMarginPx, 6);
  assert.equal(settings.cutPaperMode, 1);
  assert.equal(settings.openDrawerMode, 2);
  assert.throws(() => engine.normalizeSettings({ copies: 4 }), /INVALID_PRINTER_COPIES/);
  assert.throws(() => engine.normalizeSettings({ bottomMarginLines: 256 }), /INVALID_BOTTOM_MARGIN/);
});

test('bottom margin changes raster height and emits ESC d n before cut', () => {
  const doc = { business: 'ANAS', title: 'Test', fields: [], rows: [], totals: [], footer: 'End' };
  const small = engine.renderReceiptCanvas(doc, { paper: '58mm', canvasFactory, bottomMarginLines: 0 });
  const large = engine.renderReceiptCanvas(doc, { paper: '58mm', canvasFactory, bottomMarginLines: 3 });
  assert.ok(large.height > small.height);
  const encoded = engine.encodeMonoBitmap({ data: new Uint8ClampedArray([0, 0, 0, 255]), width: 1, height: 1 }, 1, 1);
  const canvas = { width: 1, height: 1, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray([0,0,0,255]), width: 1, height: 1 }) }) };
  const result = engine.canvasToEscPos(canvas, { bottomMarginLines: 3, cutPaperMode: 1, copies: 1 });
  const bytes = [...result.payload];
  const feedAt = bytes.findIndex((v, i) => v === 0x1b && bytes[i + 1] === 0x64);
  const cutAt = bytes.findIndex((v, i) => v === 0x1d && bytes[i + 1] === 0x56);
  assert.ok(feedAt >= 0 && cutAt > feedAt);
  assert.equal(bytes[feedAt + 2], 3);
  assert.ok(encoded.bitmap instanceof Uint8Array);
});

test('copies change payload size and invoice display flags change document content', () => {
  const canvas = { width: 1, height: 1, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray([0,0,0,255]), width: 1, height: 1 }) }) };
  const one = engine.canvasToEscPos(canvas, { copies: 1 });
  const two = engine.canvasToEscPos(canvas, { copies: 2 });
  assert.ok(two.payload.length > one.payload.length);
  const base = engine.buildInvoiceReceipt({ invoiceTotalMinor: 100, paidMinor: 0, oldDebtMinor: 20, displaySettings: { showCustomerPreviousDebt: true }, customerName: 'Client', customerAddress: 'Street', customerPhone: '0550000000', items: [{ name: 'Tea', description: 'Green tea', quantity: 1, unitPriceMinor: 100, totalMinor: 100 }] });
  const hidden = engine.buildInvoiceReceipt({ invoiceTotalMinor: 100, paidMinor: 0, oldDebtMinor: 20, customerName: 'Client', customerAddress: 'Street', customerPhone: '0550000000', items: [{ name: 'Tea', description: 'Green tea', quantity: 1, unitPriceMinor: 100, totalMinor: 100 }], displaySettings: { showCustomerAddressPhone: false, showCustomerPreviousDebt: false, showProductDescription: false, printProductNameSeparateRow: true } });
  assert.ok(base.fields.some(row => row[0] === 'العنوان'));
  assert.ok(!hidden.fields.some(row => row[0] === 'العنوان'));
  assert.ok(base.totals.some(row => row[0] === 'الدين السابق'));
  assert.ok(!hidden.totals.some(row => row[0] === 'الدين السابق'));
  assert.ok(hidden.rows.length > 0 && hidden.rows[0].length === 1);
});
