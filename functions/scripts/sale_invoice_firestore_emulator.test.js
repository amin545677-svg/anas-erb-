'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const emulatorHost = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim();

test('real Firestore Emulator commits one sale for two concurrent identical operationIds', {
  skip: !emulatorHost && 'FIRESTORE_EMULATOR_HOST is required; run via firebase emulators:exec'
}, async () => {
  const admin = require('firebase-admin');
  const { getFirestore, FieldValue } = require('firebase-admin/firestore');
  const { createSaleInvoiceHandler } = require('../sale-invoice-service.js');
  const ReverseLedger = require('../lib/reverse-ledger.js');

  const projectId = process.env.GCLOUD_PROJECT || 'demo-anas-erp';
  const app = admin.initializeApp({ projectId }, 'sale-idempotency-emulator-test');
  const db = getFirestore(app);
  const uid = 'emulator-sale-user';
  const operationId = 'SALE-EMU-OP-00000001';
  const periodId = 'FY-2026-12';
  const snapshotRef = db.collection('users').doc(uid).collection('snapshots').doc('latest');
  const grantRef = db.collection('reverseLedgerGrants').doc(uid);
  const periodRef = db.collection('financialPeriods').doc(periodId);
  const operationRef = db.collection('reverseLedgerOperations').doc(operationId);

  const state = {
    tenantId: 'TENANT-EMU',
    caisseBalance: 0,
    warehouses: [{ id: 'WH-MAIN', name: 'Main', kind: 'MAIN', tenantId: 'TENANT-EMU', storeId: 'STORE-EMU' }],
    products: [{ id: 'P-1', name: 'Product 1', stock: '4', warehouseStock: {}, price1: '10.00', price2: '8.00', price3: '7.00', buyPrice: '6.00' }],
    customers: [{ id: 'C-1', ledgerVersion: 2, debt: 0, tenantId: 'TENANT-EMU', storeId: 'STORE-EMU' }],
    invoices: [], purchases: [], stockMovements: [], cashMovements: [], bankMovements: [],
    clientMovements: [], settlementAllocations: []
  };

  try {
    await Promise.all([
      snapshotRef.set({ payload: JSON.stringify(state) }),
      grantRef.set({ uid, active: true, status: 'ACTIVE', schemaVersion: 1, tenantId: 'TENANT-EMU', storeIds: ['STORE-EMU'], permissions: ['sale_invoice_post'] }),
      periodRef.set({ status: 'OPEN' })
    ]);

    class EmulatorHttpsError extends Error {
      constructor(code, message) { super(message); this.code = code; }
    }
    const handler = createSaleInvoiceHandler({
      db,
      getUser: async () => ({ disabled: false, displayName: 'Firestore Emulator Test' }),
      FieldValue,
      HttpsError: EmulatorHttpsError,
      ReverseLedger,
      now: () => 1798063200000
    });
    const request = {
      auth: { uid },
      app: { appId: 'firestore-emulator-test' },
      data: {
        operationId, periodId, warehouseId: 'WH-MAIN', priceTier: 1,
        customerId: 'C-1', paidCentimes: 1000, paymentChannel: 'cash',
        discountCentimes: 0,
        lines: [{ productId: 'P-1', quantityMicroUnits: 1000000 }]
      }
    };

    const [first, second] = await Promise.all([handler(request), handler(structuredClone(request))]);
    assert.equal(first.status, 'POSTED');
    assert.deepEqual(second, first, 'the retry must return the idempotent committed result');

    const [snapshotSnap, operationSnap] = await Promise.all([snapshotRef.get(), operationRef.get()]);
    assert.equal(operationSnap.exists, true);
    const persisted = JSON.parse(snapshotSnap.get('payload'));
    assert.equal(persisted.products[0].stock, 3);
    assert.equal(persisted.invoices.length, 1);
    assert.equal(persisted.stockMovements.filter(row => row.type === 'SALE_OUT').length, 1);
    assert.equal(persisted.cashMovements.length, 1);
    assert.equal(persisted.clientMovements.length, 2);
    assert.equal(persisted.settlementAllocations.length, 1);
  } finally {
    await Promise.all([snapshotRef.delete(), grantRef.delete(), periodRef.delete(), operationRef.delete()]);
    await app.delete();
  }
});
