'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');

const functionsRequire = createRequire(require.resolve('../functions/package.json'));
const { initializeApp, deleteApp } = functionsRequire('firebase-admin/app');
const { getFirestore, FieldValue } = functionsRequire('firebase-admin/firestore');
const { createSaleInvoiceHandler } = require('../functions/sale-invoice-service.js');
const ReverseLedger = require('../functions/lib/reverse-ledger.js');

const emulatorHost = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim();

test('Firestore Emulator: concurrent Truck POS sale decrements only warehouseStock once', {
  skip: !emulatorHost && 'FIRESTORE_EMULATOR_HOST is required; run via firebase emulators:exec'
}, async t => {
  const projectId = process.env.GCLOUD_PROJECT || 'demo-anas-erp';
  const suffix = crypto.randomUUID();
  const uid = 'truck-sale-emu-' + suffix;
  const operationId = 'SALE-TRUCK-' + suffix;
  const periodId = 'FY-2026-12-' + suffix.slice(0, 8);
  const app = initializeApp({ projectId }, 'truck-sale-emulator-' + suffix);
  const db = getFirestore(app);

  const snapshotRef = db.collection('users').doc(uid).collection('snapshots').doc('latest');
  const grantRef = db.collection('reverseLedgerGrants').doc(uid);
  const periodRef = db.collection('financialPeriods').doc(periodId);
  const operationRef = db.collection('reverseLedgerOperations').doc(operationId);

  const state = {
    tenantId: 'TENANT-TRUCK-EMU',
    storeId: 'STORE-TRUCK-EMU',
    caisseBalance: 0,
    warehouses: [{
      id: 'WH-TRUCK-EMU',
      name: 'Truck Emulator Warehouse',
      kind: 'TRUCK',
      tenantId: 'TENANT-TRUCK-EMU',
      storeId: 'STORE-TRUCK-EMU'
    }],
    products: [{
      id: 'PRODUCT-TRUCK-EMU',
      name: 'Truck POS Emulator Product',
      tenantId: 'TENANT-TRUCK-EMU',
      storeId: 'STORE-TRUCK-EMU',
      stock: '7.000',
      warehouseStock: { 'WH-TRUCK-EMU': '4.500' },
      price1: '8.00',
      price2: '8.00',
      price3: '8.00',
      buyPrice: '5.00'
    }],
    customers: [],
    invoices: [],
    purchases: [],
    stockMovements: [],
    cashMovements: [],
    bankMovements: [],
    clientMovements: [],
    settlementAllocations: []
  };

  t.after(async () => {
    await Promise.all([
      snapshotRef.delete().catch(() => {}),
      grantRef.delete().catch(() => {}),
      periodRef.delete().catch(() => {}),
      operationRef.delete().catch(() => {})
    ]);
    await deleteApp(app);
  });

  await Promise.all([
    snapshotRef.set({ payload: JSON.stringify(state) }),
    grantRef.set({
      uid,
      active: true,
      status: 'ACTIVE',
      schemaVersion: 1,
      tenantId: 'TENANT-TRUCK-EMU',
      storeIds: ['STORE-TRUCK-EMU'],
      permissions: ['sale_invoice_post']
    }),
    periodRef.set({ periodId, status: 'OPEN' })
  ]);

  class EmulatorHttpsError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }

  const handler = createSaleInvoiceHandler({
    db,
    getUser: async () => ({ disabled: false, displayName: 'Truck POS Emulator Test' }),
    FieldValue,
    HttpsError: EmulatorHttpsError,
    ReverseLedger,
    now: () => 1798063200000
  });

  const request = {
    auth: { uid },
    app: { appId: 'firestore-emulator-truck-pos' },
    data: {
      operationId,
      periodId,
      warehouseId: 'WH-TRUCK-EMU',
      priceTier: 1,
      customerId: null,
      paidCentimes: 1000,
      paymentChannel: 'cash',
      discountCentimes: 0,
      lines: [{ productId: 'PRODUCT-TRUCK-EMU', quantityMicroUnits: 1250000 }]
    }
  };

  const [first, second] = await Promise.all([
    handler(request),
    handler(structuredClone(request))
  ]);

  assert.equal(first.ok, true);
  assert.equal(first.status, 'POSTED');
  assert.equal(first.operationId, operationId);
  assert.deepEqual(second, first, 'concurrent requests with the same operationId must replay one result');

  const [snapshotSnap, operationSnap] = await Promise.all([
    snapshotRef.get(),
    operationRef.get()
  ]);
  assert.equal(snapshotSnap.exists, true);
  assert.equal(operationSnap.exists, true);
  assert.equal(operationSnap.get('status'), 'POSTED');
  assert.equal(operationSnap.get('operationType'), 'SALE_INVOICE');

  const persisted = JSON.parse(snapshotSnap.get('payload'));
  const product = persisted.products.find(row => row.id === 'PRODUCT-TRUCK-EMU');
  assert.ok(product, 'the truck product must remain in the persisted snapshot');

  // 1.25 units are removed from the truck warehouse exactly once.
  assert.equal(product.warehouseStock['WH-TRUCK-EMU'], 3.25);
  // A non-MAIN sale must never mutate the main warehouse stock field.
  assert.equal(product.stock, '7.000');

  const invoices = persisted.invoices.filter(row => row.operationId === operationId);
  assert.equal(invoices.length, 1);
  const invoice = invoices[0];
  assert.equal(invoice.warehouseId, 'WH-TRUCK-EMU');
  assert.equal(invoice.totalCentimes, 1000);

  const stockOut = persisted.stockMovements.filter(row =>
    row.type === 'SALE_OUT' &&
    row.referenceType === 'sales_invoice' &&
    row.referenceId === invoice.id &&
    row.warehouseId === 'WH-TRUCK-EMU'
  );
  assert.equal(stockOut.length, 1);
  assert.equal(stockOut[0].qty, -1.25);

  const cashMovements = persisted.cashMovements.filter(row =>
    row.referenceType === 'sales_invoice' && row.referenceId === invoice.id
  );
  assert.equal(cashMovements.length, 1);
  assert.equal(cashMovements[0].amountCentimes, 1000);
  assert.equal(persisted.caisseBalance, 10);

  assert.equal(operationSnap.get('result').invoice.id, invoice.id);
  assert.equal(operationSnap.get('result').stockMovementCount, 1);
});
