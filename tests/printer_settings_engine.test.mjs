import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  assert.equal(engine.normalizeSettings({ bottomMarginPx: 62 }).bottomMarginLines, 2);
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
  assert.ok(base.fields.some(row => row[0] === 'عنوان العميل'));
  assert.ok(!hidden.fields.some(row => row[0] === 'عنوان العميل'));
  assert.ok(base.totals.some(row => row[0] === 'الدين السابق'));
  assert.ok(!hidden.totals.some(row => row[0] === 'الدين السابق'));
  assert.ok(hidden.rows.length > 0 && hidden.rows[0].length === 1);
});

test('previous debt follows the configured default and explicit toggle', () => {
  const input = { invoiceTotalMinor: 100, paidMinor: 0, oldDebtMinor: 20, customerName: 'Client', items: [] };
  const defaultReceipt = engine.buildInvoiceReceipt(input);
  const enabledReceipt = engine.buildInvoiceReceipt({ ...input, displaySettings: { showCustomerPreviousDebt: true } });
  const disabledReceipt = engine.buildInvoiceReceipt({ ...input, displaySettings: { showCustomerPreviousDebt: false } });
  assert.equal(defaultReceipt.totals.some(row => row[0] === 'الدين السابق'), false);
  assert.equal(enabledReceipt.totals.some(row => row[0] === 'الدين السابق'), true);
  assert.equal(disabledReceipt.totals.some(row => row[0] === 'الدين السابق'), false);
});

test('all ten invoice display settings alter thermal, A4 or post-save output model', () => {
  const input = { invoiceTotalMinor: 100, paidMinor: 0, oldDebtMinor: 20, customerName: 'Client', customerAddress: 'Street', customerPhone: '0550000000', taxQr: 'TAX-QR', items: [{ name: 'Tea', code: 'T-01', expiryDate: '2027-01-01', description: 'Green tea', imageUrl: 'https://example.com/tea.png', quantity: 1, unitPriceMinor: 100, totalMinor: 100 }] };
  const off = engine.buildInvoiceReceipt({ ...input, displaySettings: { showCustomerAddressPhone: false, showCustomerPreviousDebt: false, printProductNameSeparateRow: false, showProductDescription: false, showTaxQr: false } });
  const on = engine.buildInvoiceReceipt({ ...input, displaySettings: { showCustomerAddressPhone: true, showCustomerPreviousDebt: true, printProductNameSeparateRow: true, showProductDescription: true, showTaxQr: true } });
  assert.equal(off.fields.some(row => row[0] === 'عنوان العميل' || row[0] === 'رقم الهاتف'), false);
  assert.equal(on.fields.some(row => row[0] === 'عنوان العميل'), true);
  assert.equal(on.fields.some(row => row[0] === 'QR الضريبة'), true);
  assert.equal(off.totals.some(row => row[0] === 'الدين السابق'), false);
  assert.equal(on.totals.some(row => row[0] === 'الدين السابق'), true);
  assert.equal(off.rows[0].length, 4);
  assert.equal(on.rows[0].length, 1);
  assert.ok(on.rows.some(row => String(row[0]).startsWith('الوصف:')));
  const a4Off = engine.buildA4InvoiceDisplay({ ...input, displaySettings: {} });
  const a4On = engine.buildA4InvoiceDisplay({ ...input, previousDebt: 20, a4FooterText: 'A4 FOOTER', displaySettings: { showCustomerAddressPhone: true, showCustomerPreviousDebt: true, showExpiryInA4: true, showProductCodeInA4: true, showProductDescription: true, showProductImage: true, showTaxQr: true, selectA4OnSend: true, autoPrintAfterSave: true, footerTopOffset: 24 } });
  assert.equal(a4Off.items[0].productCode, ''); assert.equal(a4Off.items[0].expiry, ''); assert.equal(a4Off.items[0].description, ''); assert.equal(a4Off.items[0].image, '');
  assert.equal(a4On.items[0].productCode, 'T-01'); assert.equal(a4On.items[0].expiry, '2027-01-01'); assert.equal(a4On.items[0].description, 'Green tea'); assert.equal(a4On.items[0].image, 'https://example.com/tea.png');
  assert.equal(a4On.showCustomerAddressPhone, true); assert.equal(a4On.showCustomerPreviousDebt, true); assert.equal(a4On.showTaxQr, true); assert.equal(a4On.taxQr, 'TAX-QR');
  assert.equal(a4On.selectA4OnSend, true); assert.equal(a4On.autoPrintAfterSave, true); assert.equal(a4On.a4FooterText, 'A4 FOOTER'); assert.equal(a4On.footerTopOffset, 24);
});

test('A4 selection, post-save auto print and durable save are wired without browser alerts', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const postStart = html.indexOf('function showInvoicePostSaveActions');
  const postEnd = html.indexOf('function printLastConfirmedInvoice', postStart);
  const postSave = html.slice(postStart, postEnd);
  assert.match(postSave, /invoiceOutputActions\.selectA4OnSend/);
  assert.match(postSave, /anasInvoiceA4Btn.*click\(\)/);
  assert.match(postSave, /invoiceOutputActions\.autoPrintAfterSave/);
  assert.match(postSave, /printLastConfirmedInvoice\('thermal58'\)/);
  const saveStart = html.indexOf('async function savePrinterSettings');
  const saveEnd = html.indexOf('async function anasDiscoverPrinterFromSettings', saveStart);
  const save = html.slice(saveStart, saveEnd);
  assert.match(save, /await saveDBDurably\(\)/);
  assert.match(save, /previousStore/);
  assert.match(save, /previousThermal/);
  assert.match(save, /anasPrinterToast/);
  assert.doesNotMatch(save, /alert\s*\(/);
  const a4Start = html.indexOf('function printLegalA4Invoice');
  const a4End = html.indexOf('function openInvoicePreview', a4Start);
  const a4 = html.slice(a4Start, a4End);
  for (const key of ['showCustomerAddressPhone', 'showCustomerPreviousDebt', 'showTaxQr']) assert.match(a4, new RegExp('a4Display\\.' + key));
  assert.match(a4, /a4Display\.items\.some\(item => item\.productCode\)/);
  assert.match(a4, /a4Display\.items\.some\(item => item\.expiry\)/);
  assert.match(a4, /if \(item\.description\)/);
  assert.match(a4, /if \(item\.image\)/);
});

test('A4 margins and 13 configured invoice labels reach printable display with blank fallbacks',()=>{const labels={salesInvoice:'مبيعات مخصصة',salesReturnInvoice:'مرتجع',quotation:'عرض',type:'النوع:',number:'رقم:',date:'تاريخ:',time:'وقت:',customer:'عميل',phone:'هاتف',address:'عنوان',product:'صنف',quantity:'عدد',price:'ثمن'};const a4=engine.buildA4InvoiceDisplay({invoiceLabels:labels,a4Margins:{right:11,left:12,top:31,bottom:32}});assert.deepEqual(a4.margins,{right:11,left:12,top:31,bottom:32});assert.deepEqual(a4.labels,labels);assert.deepEqual(engine.buildA4InvoiceDisplay({}).margins,{right:10,left:10,top:30,bottom:30});assert.equal(engine.buildA4InvoiceDisplay({invoiceLabels:{number:''}}).labels.number,'الرقم:');assert.throws(()=>engine.buildA4InvoiceDisplay({a4Margins:{right:-1}}),/INVALID_A4_MARGIN/);});
test('barcode printer model defaults to one',()=>{assert.equal(engine.normalizeSettings({}).barcodePrinterModel,1);assert.equal(engine.normalizeSettings({barcodePrinterModel:3}).barcodePrinterModel,3);});
test('thermal invoice uses configured label strings and default fallbacks',()=>{const r=engine.buildInvoiceReceipt({invoiceNumber:'I-1',date:'2026-12-28',customerName:'عميل',customerAddress:'عنوان',customerPhone:'055',invoiceTotalMinor:100n,paidMinor:100n,items:[{name:'شاي',quantity:1,unitPriceMinor:100n,totalMinor:100n}],invoiceLabels:{salesInvoice:'مبيعات',number:'رقم:',date:'تاريخ:',customer:'عميل مخصص',address:'عنوان مخصص',phone:'هاتف مخصص',quantity:'عدد',price:'ثمن'},displaySettings:{showCustomerAddressPhone:true}});assert.equal(r.title,'مبيعات');assert.equal(r.fields[0][0],'رقم:');assert.equal(r.fields[2][0],'عميل مخصص');assert.equal(r.fields[3][0],'عنوان مخصص');assert.equal(r.fields[4][0],'هاتف مخصص');assert.equal(engine.buildInvoiceReceipt({invoiceTotalMinor:0n,paidMinor:0n,invoiceLabels:{number:''}}).fields[0][0],'الرقم:');});
test('printer settings UI wires barcode, margin modal, labels, durable save and Bluetooth Toast',()=>{const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.match(html,/id="cfgBarcodePrinterModel"/);assert.match(html,/anasEditA4Margins/);assert.match(html,/هوامش الطباعة لورق قياس A4/);assert.match(html,/ابحث عن طابعة مقترنة واخترها من القائمة أولاً\./);assert.match(html,/await saveDBDurably\(\)/);for(const label of ['فاتورة مبيعات','فاتورة مرتجع مبيعات','عرض سعر','النوع:','الرقم:','التاريخ:','الوقت:','اسم العميل','رقم الهاتف','عنوان العميل','المنتج','الكمية','السعر'])assert.ok(html.includes(label),label);assert.match(html,/a4Display\.margins\?\.top/);});
