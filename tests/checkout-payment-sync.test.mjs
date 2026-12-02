import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync('index.html','utf8');
test('checkout keeps full payment equal to the new cart total and suppresses passager debt',()=>{
 const start=html.indexOf('function syncHasibInvoiceTotals()');
 const end=html.indexOf('function openProductPickerModalFromHasib()',start);
 assert.ok(start>=0&&end>start);
 assert.match(html.slice(start,end),/paymentMode === 'cash'\) paidInput\.value = total\.toFixed\(2\)/);
 const s=html.indexOf('function renderHasibPaymentSummary()');
 const e=html.indexOf('function refreshHasibPaymentGuidance()',s);
 assert.match(html.slice(s,e),/selected && previousDebtValid/);
 assert.match(html.slice(s,e),/invoiceRemainingCents === 0/);
});
