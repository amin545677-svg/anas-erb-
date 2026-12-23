# executeSaleInvoice — pre-activation integration checklist

Status: **NOT EXPORTED / NOT DEPLOYED / NOT APPROVED FOR LIVE USE**

Target branch: `staging/unified-release-candidate`
Prepared against base commit: `3a556a0f8b551b24de24409992eb1d66a954d72a`

## Callable contract

Proposed callable name: `executeSaleInvoice`

Proposed client payload (strict allow-list):
- `operationId`: unique idempotency key, 8–160 characters, stable across retries.
- `periodId`: open financial period identifier.
- `warehouseId`: selected source warehouse/truck identifier.
- `priceTier`: integer 1, 2, or 3.
- `customerId`: customer identifier for a named customer; null only for a fully paid anonymous sale.
- `paidCentimes`: non-negative safe integer in centimes.
- `paymentChannel`: cash, cheque, transfer, card, or other.
- `discountCentimes`: non-negative safe integer; non-zero requires a separate discount-approval grant.
- `lines`: 1–200 entries, each containing only `productId` and positive `quantityMicroUnits`.

The client must not submit unit prices, totals, tenant/store scope, stock balances, cost, invoice identifiers, movement identifiers, or ledger records. Prices and stock are resolved from the trusted server snapshot.

## Required server-side gates

- Firebase Auth identity must be present and the account must not be disabled.
- Callable must use `enforceAppCheck: true`; handler must reject a missing App Check context.
- Active trusted grant must include `sale_invoice_post`.
- A non-zero discount additionally requires `sale_discount_approve`.
- Financial period must exist and be OPEN.
- Warehouse and customer must pass independent trusted financial-scope authorization.
- Server-side prices are resolved from the stored product tier; client prices are rejected.
- Money uses integer centimes; quantities use integer micro-units.
- Deterministic invoice/payment/stock/client movement identifiers and operationId idempotency must remain stable across retries.
- Snapshot and operation record are committed in one Firestore transaction; retry/rollback and concurrent duplicate tests must pass.
- Stock deduction must target only `product.stock` for MAIN or `product.warehouseStock[warehouseId]` for a secondary warehouse.

## Legacy customer and valuation behavior

- If the customer ledger is not V2 and the invoice has a positive remaining balance, reject the sale before commit. Do not mutate stock, invoice, cash, customer, or ledger state.
- A fully paid sale may reference a legacy customer, but must not write V2 client movements or allocations into that legacy ledger.
- For a V2 customer, preserve the existing invoice debit, receipt, and allocation parity checks.
- Each `SALE_OUT` must retain the original historical cost and explicit `valuationStatus`.
- If valuation is `MISSING`, keep `originalSaleCostCentimes: null`; never coerce it to zero. The sale may be recorded with an unvalued cost marker, but profit for that line and final invoice profit must remain null/non-reportable until historical valuation is resolved.
- Missing historical cost is an accounting exception for reporting and reconciliation; it is not permission to invent a cost.

## Activation blockers — all must close before export/wiring

- [ ] Run sale-invoice unit/regression tests on the exact candidate SHA, including both legacy-credit rejection and fully-paid legacy-customer acceptance.
- [ ] Review the exact deployed Functions bundle and dependency/runtime compatibility.
- [ ] Complete security review of Auth, App Check, grant scope, discount authorization, transaction reads/writes, idempotency and error mapping.
- [ ] Reconcile the customer-ledger difference of 194,670 DZD from a verified, consistent snapshot.
- [ ] Classify and reconcile all 29 cash movements from that same snapshot.
- [ ] Verify stock valuation schema against production-shaped `SALE_OUT` records and historical cost fields.
- [ ] Obtain explicit technical approval for the callable contract and activation plan.
- [ ] Deploy only to isolated staging, verify deployed SHA and post-deploy behavior, then perform controlled field acceptance.

## Explicit non-actions

This checklist does not export the callable, modify `functions/index.js`, enable any production endpoint, deploy Functions, or read/write live financial data. The service remains unregistered until every activation blocker is evidenced and approved.
