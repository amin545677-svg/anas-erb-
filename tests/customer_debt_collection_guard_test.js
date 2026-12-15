const assert = require('node:assert/strict');
const fs = require('node:fs');
const debt = require('../customer-debt-protection.js');

const html = fs.readFileSync('index.html', 'utf8');
assert.match(html, /async function collectCustDebt\(cId\)/, 'customer collection remains asynchronous');
assert.match(html, /matches\.length !== 1/, 'customer collection must reject ambiguous customer identity');
assert.match(html, /await saveDBDurably\(\)/, 'customer collection must await durable persistence');
const collectionStart = html.indexOf('async function collectCustDebt(cId)');
const collectionEnd = html.indexOf('\n        async function ', collectionStart + 40);
assert.ok(collectionStart >= 0 && collectionEnd > collectionStart, 'customer collection body must be isolatable');
assert.match(html.slice(collectionStart, collectionEnd),
  /filter\(inv => anasIsCollectibleSalesInvoice\(inv, customer\.id\)\)/,
  'customer debt collection must actually apply the active-invoice eligibility gate');

const helperStart = html.indexOf('function anasIsCollectibleSalesInvoice(invoice, customerId) {');
const helperEnd = html.indexOf('async function collectCustDebt(cId)', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'debt collection must expose a standalone active-invoice eligibility gate');
const isCollectible = new Function(html.slice(helperStart, helperEnd) + '; return anasIsCollectibleSalesInvoice;')();
const activeInvoice = { id:'ACTIVE-1', customerId:'C1', total:100, paid:0, remaining:100 };
assert.equal(isCollectible(activeInvoice, 'C1'), true, 'active legacy invoices without an explicit status remain collectible');
for (const status of ['DRAFT','PENDING','AWAITING_APPROVAL','UNCONFIRMED','CANCELLED','CANCELED','VOID','VOIDED']) {
  assert.equal(isCollectible({ ...activeInvoice, status }, 'C1'), false, status + ' invoices must not enter debt collection FIFO');
}
for (const flag of ['approved','isApproved','posted','financiallyPosted','cancelled','isCancelled','reversed']) {
  const value = ['approved','isApproved','posted','financiallyPosted'].includes(flag) ? false : true;
  assert.equal(isCollectible({ ...activeInvoice, [flag]: value }, 'C1'), false,
    flag + ' must fail closed when it marks an invoice as unposted or reversed');
}
assert.equal(isCollectible({ ...activeInvoice, customerId:'C2' }, 'C1'), false, 'another customer invoice must not be collected');
console.log('PASS: canonical V42 customer collection retains identity and durable-write guards');

function makeRoot({ durableResults = [true], editing = false } = {}) {
  const alerts = [];
  let saves = 0, durableCalls = 0, closeCalls = 0, renders = 0;
  const customer = { id: 'C1', name: 'Original', debt: 12.34, debtDate: '2026-01-01' };
  const root = {
    AppData: { customers: editing ? [customer] : [], clientMovements: [], cashMovements: [], caisseBalance: 0 },
    alerts,
    alert(message) { alerts.push(String(message)); },
    saveDB() { saves++; return true; },
    async saveDBDurably() {
      const result = durableResults[Math.min(durableCalls, durableResults.length - 1)];
      durableCalls++;
      return result;
    },
    closeModal(id) { if (id === 'addCustomerModal') closeCalls++; },
    renderCustomersDebts() { renders++; },
    renderCustomerDirectory() { renders++; },
    updateCashUI() {},
    openAddCustomerModal() { root.editingCustomerId = null; },
    editCustomer(id) {
      const match = root.AppData.customers.find(row => String(row.id) === String(id));
      if (match) { root.editingCustomerId = match.id; match.name = match.name; }
    },
    saveNewCustomerMpos() {
      if (root.editingCustomerId != null) {
        const match = root.AppData.customers.find(row => String(row.id) === String(root.editingCustomerId));
        if (!match) { root.alert('تعذر العثور على العميل'); return false; }
        match.name = 'Updated';
      } else {
        root.AppData.customers.push({ id: 'C2', name: 'New customer', debt: 0 });
      }
      root.saveDB();
      root.closeModal('addCustomerModal');
      root.alert(root.editingCustomerId != null ? 'تم تحديث بيانات العميل بنجاح ✅' : 'تمت إضافة العميل بكافة البيانات بنجاح ✅');
      root.editingCustomerId = null;
      root.renderCustomersDebts();
      root.renderCustomerDirectory();
      return true;
    },
    async collectCustDebt(id) {
      const row = root.AppData.customers.find(customerRow => String(customerRow.id) === String(id));
      const before = row.debt;
      row.debt = 7.34;
      root.AppData.clientMovements.push({ id: 'MUTATED', clientId: String(id), amountCentimes: 500 });
      root.saveDB();
      try {
        if (await root.saveDBDurably() !== true) throw new Error('simulated durable failure');
      } catch (error) {
        row.debt = before;
        root.AppData.clientMovements = [];
        root.alert('لم يتم اعتماد القبض: ' + error.message);
      }
    }
  };
  debt.installCustomerMutationGuards(root);
  return { root, alerts, get saves() { return saves; }, get durableCalls() { return durableCalls; },
    get closeCalls() { return closeCalls; }, get renders() { return renders; }, customer };
}

(async () => {
  {
    const result = makeRoot({ durableResults: [true] });
    const saved = await result.root.saveNewCustomerMpos();
    assert.equal(saved, true);
    assert.equal(result.root.AppData.customers.length, 1);
    assert.equal(result.durableCalls, 1, 'profile save must wait for one durable acknowledgement');
    assert.equal(result.closeCalls, 1, 'modal closes only after durable acknowledgement');
    assert.ok(result.alerts.some(message => message.includes('تمت إضافة العميل')));
  }
  console.log('PASS: customer profile creation is not reported or closed before durable commit');

  {
    const result = makeRoot({ durableResults: [false, true] });
    const saved = await result.root.saveNewCustomerMpos();
    assert.equal(saved, false);
    assert.equal(result.root.AppData.customers.length, 0, 'failed create restores complete prior customer list');
    assert.equal(result.durableCalls, 2, 'failed profile commit must durably persist rollback');
    assert.equal(result.saves, 2, 'legacy capture hook runs for attempted save and rollback');
    assert.equal(result.closeCalls, 0, 'modal remains open when durable save fails');
    assert.ok(result.alerts.some(message => message.includes('حُفظت دائماً')));
  }
  console.log('PASS: failed customer profile save restores and durably persists the previous graph');

  {
    const result = makeRoot({ durableResults: [false, true], editing: true });
    result.root.editCustomer('C1');
    const saved = await result.root.saveNewCustomerMpos();
    assert.equal(saved, false);
    assert.equal(result.root.AppData.customers[0].name, 'Original');
    assert.equal(result.root.editingCustomerId, 'C1', 'failed edit restores the active edit context');
    assert.equal(result.closeCalls, 0);
  }
  console.log('PASS: failed customer edit restores the original profile and keeps the edit form recoverable');

  {
    const result = makeRoot({ durableResults: [true], editing: true });
    result.root.editCustomer('C1');
    const saved = await result.root.saveNewCustomerMpos();
    assert.equal(saved, true);
    assert.equal(result.root.AppData.customers[0].name, 'Updated');
    assert.equal(result.root.AppData.customers[0].debt, 12.34, 'successful profile edit must preserve the authoritative debt');
    assert.equal(result.root.AppData.customers[0].debtDate, '2026-01-01');
    assert.equal(result.durableCalls, 1);
    assert.equal(result.closeCalls, 1);
  }
  console.log('PASS: successful profile edit cannot overwrite the accounting debt or debt date');

  {
    const result = makeRoot({ durableResults: [true] });
    result.root.AppData.customers = [{ id: 'DUP', name: 'A' }, { id: 'DUP', name: 'B' }];
    assert.equal(await result.root.saveNewCustomerMpos(), false);
    assert.equal(result.saves, 0, 'duplicate identities must be rejected before persistence');
    assert.ok(result.alerts.some(message => message.includes('معرّفات مكررة')));
    assert.equal(result.root.editCustomer('DUP'), false, 'ambiguous customer IDs cannot be edited');
  }
  console.log('PASS: duplicate customer identities block both create and edit mutations');

  {
    const result = makeRoot({ durableResults: [false, false] });
    await result.root.saveNewCustomerMpos();
    assert.equal(result.root.AppData.customers.length, 0);
    assert.ok(result.alerts.some(message => message.includes('تعذر تأكيد حفظ التراجع')));
  }
  console.log('PASS: unconfirmed customer rollback persistence is explicitly reported');

  {
    const result = makeRoot({ durableResults: [false, true] });
    result.root.AppData.customers.push(result.customer);
    await result.root.collectCustDebt('C1');
    assert.equal(result.root.AppData.customers[0].debt, 12.34);
    assert.deepEqual(result.root.AppData.clientMovements, []);
    assert.equal(result.durableCalls, 2, 'failed collection must durably persist its full rollback snapshot');
    assert.equal(result.saves, 2);
    assert.ok(result.alerts.some(message => message.includes('حُفظت دائماً')));
  }
  console.log('PASS: failed customer collection restores and durably persists the complete graph');

  {
    const result = makeRoot({ durableResults: [false, false] });
    result.root.AppData.customers.push(result.customer);
    await result.root.collectCustDebt('C1');
    assert.equal(result.root.AppData.customers[0].debt, 12.34);
    assert.ok(result.alerts.some(message => message.includes('تعذر تأكيد حفظ التراجع')));
  }
  console.log('PASS: customer collection warns when durable rollback cannot be confirmed');

  {
    const target = {
      AppData: {
        customers: [
          { id: 'LEDGER', name: 'Ledger', ledgerVersion: 2, debt: 999 },
          { id: 'LEGACY', name: 'Legacy', debt: 7.5 },
          { id: 'DUP', name: 'Duplicate A', debt: 1 },
          { id: 'DUP', name: 'Duplicate B', debt: 2 },
          { id: 'INVALID', name: 'Invalid', ledgerVersion: 2, debt: 5 },
          { id: 'ACTIVE', name: 'Active invoice legacy', debt: 5 }
        ],
        invoices: [
          { id: 'DRAFT', customerId: 'LEGACY', status: 'DRAFT', total: 999, paid: 0 },
          { id: 'POSTED', customerId: 'ACTIVE', status: 'POSTED', total: 20, paid: 20 }
        ],
        clientMovements: []
      },
      anasToCents: value => Math.round(Number(value) * 100),
      anasBuildCustomerReconciliationRows: () => [
        { customerId: 'LEDGER', closingBalanceCents: 12345n, invalidRows: 0, missingDateRows: 0 },
        { customerId: 'INVALID', closingBalanceCents: 500n, invalidRows: 1, missingDateRows: 0 },
        { customerId: 'ACTIVE', closingBalanceCents: 0n, invalidRows: 0, missingDateRows: 0 }
      ]
    };
    const snapshot = debt.anasGetCustomerDebtSnapshot(target);
    const [ledger, legacy, duplicate, invalid, active] = [
      target.AppData.customers[0], target.AppData.customers[1], target.AppData.customers[2],
      target.AppData.customers[4], target.AppData.customers[5]
    ].map(customer => debt.anasGetCustomerEffectiveDebt(customer, snapshot, target));
    assert.equal(ledger.cents, 12345n, 'canonical ledger overrides stale summary');
    assert.equal(legacy.cents, 750n, 'draft invoice must not suppress legacy opening debt');
    assert.equal(duplicate.valid, false, 'duplicate IDs must be rejected');
    assert.equal(invalid.valid, false, 'invalid canonical rows must not fall back to summary');
    assert.equal(active.cents, 0n, 'posted invoice history makes canonical ledger authoritative');
    assert.equal(debt.anasGetCustomerEffectiveDebt({ id: 'BOOL', debt: false }, snapshot, target).valid, false,
      'boolean debt values must not be coerced to a zero balance');
    assert.equal(debt.anasCustomerDebtFilterMatches({ debt: false }, 'clear'), false);
    assert.equal(debt.anasFormatCustomerDebtCents(12345n).includes('123,45'), true);
  }
  console.log('PASS: customer views prefer canonical ledger, preserve legacy opening balances and fail closed on corrupt rows');

  {
    const target = {
      AppData: { customers: [{ id: 'V2', ledgerVersion: 2, debt: 50 }], invoices: [], clientMovements: [] },
      alert() {}
    };
    const snapshot = debt.anasGetCustomerDebtSnapshot(target);
    assert.equal(debt.anasGetCustomerEffectiveDebt(target.AppData.customers[0], snapshot, target).valid, false);
  }
  console.log('PASS: version-2 customer debt fails closed when canonical reconciliation is unavailable');

  {
    const observed = [];
    const target = {
      AppData: { customers: [{ id: 'C1', name: 'Ledger', ledgerVersion: 2, debt: 999 }], invoices: [], clientMovements: [] },
      anasBuildCustomerReconciliationRows: () => [{ customerId: 'C1', closingBalanceCents: 12345n, invalidRows: 0, missingDateRows: 0 }],
      anasQueryMatches: () => true,
      anasNormalizeQueryText: value => String(value || ''),
      anasCustomerDebtFilterMatches: debt.anasCustomerDebtFilterMatches,
      renderCustomersDebts() { observed.push(root.AppData.customers[0].debt); },
      renderCustomerDirectory() { observed.push(root.AppData.customers[0].debt); }
    };
    const root = target;
    debt.installCustomerMutationGuards(target);
    target.renderCustomersDebts();
    target.renderCustomerDirectory();
    assert.deepEqual(observed, ['123.45', '123.45']);
    assert.equal(target.AppData.customers[0].debt, 999, 'rendering must not mutate stored customer summary');
  }
  console.log('PASS: customer list and directory render canonical balances without mutating AppData');

  {
    const alerts = [];
    let opened = '';
    const target = {
      AppData: {
        customers: [
          { id: 'DUP', name: 'A', phone: '0550000000', debt: 10 },
          { id: 'DUP', name: 'B', phone: '0550000001', debt: 20 }
        ],
        storeConfig: { name: 'ANAS' }, invoices: [], clientMovements: []
      },
      alert: message => alerts.push(String(message)),
      sendSocialMsg() { return false; },
      open: url => { opened = String(url); },
      ANASMicroPOSCore: { normalizeAlgeriaPhone: () => '213550000000' },
      anasBuildCustomerReconciliationRows: () => []
    };
    debt.installCustomerMutationGuards(target);
    assert.equal(target.sendSocialMsg('DUP', 'whatsapp'), false);
    assert.equal(opened, '');
    assert.ok(alerts.some(message => message.includes('مكرر')));
  }
  console.log('PASS: customer messaging blocks duplicate customer identities');

  {
    let opened = '';
    const target = {
      AppData: {
        customers: [{ id: 'C1', name: 'Ledger customer', phone: '0550000000', debt: 999, ledgerVersion: 2 }],
        storeConfig: { name: 'ANAS' }, invoices: [], clientMovements: []
      },
      anasBuildCustomerReconciliationRows: () => [{ customerId: 'C1', closingBalanceCents: 12345n, invalidRows: 0, missingDateRows: 0 }],
      alert() {}, sendSocialMsg() { return false; }, open: url => { opened = String(url); },
      ANASMicroPOSCore: { normalizeAlgeriaPhone: () => '213550000000' }
    };
    debt.installCustomerMutationGuards(target);
    assert.equal(target.sendSocialMsg('C1', 'whatsapp'), true);
    assert.ok(decodeURIComponent(opened).includes('123,45 د.ج'));
  }
  console.log('PASS: outbound customer statement uses canonical reconciled balance');

  {
    const target = { getDebtAgeDays() { return 0; } };
    debt.installCustomerMutationGuards(target);
    assert.equal(target.getDebtAgeDays(''), null);
    assert.equal(target.getDebtAgeDays('invalid-date'), null);
    assert.equal(target.getDebtAgeDays(new Date(Date.now() - 31 * 86400000).toISOString()), 31);
  }
  console.log('PASS: customer debt age rejects missing and invalid dates');
})().catch(error => { console.error(error); process.exitCode = 1; });
