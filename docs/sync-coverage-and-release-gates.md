# ANAS ERP — Sync Coverage Audit and Safe Release Gates

Audit basis: staging branch commit `3d04a4b3767946c01e09fbbceb23b7f566ff266b` (2026-12-19).
Scope: V42 staging mutation capture, local journal, reconciliation queue, and Firebase Snapshot Worker.
This is an engineering coverage inventory, not a claim that every ERP workflow is cloud-synchronized.

## Verified staging baseline

- Staging Test Gate completed successfully on the audited commit.
- Firebase Snapshot Worker deployment completed successfully on the same commit.
- The deployment workflow passed live Worker health/CORS checks and authenticated Snapshot upload, download, and compare-and-swap acceptance.
- Two-device HTTP 409 conflict acceptance and Firestore Emulator transaction/security-rule suites passed in the Staging Test Gate.
- These results validate the Snapshot transport and tested runtime contracts. They do not establish production deployment or full multi-user operational synchronization.

## Current runtime boundaries

- The V42 sync bootstrap is restricted to the dedicated staging Firebase Hosting origins.
- It uses the allowlisted Firebase Snapshot Worker and a Firebase ID token; arbitrary configured Worker origins are rejected.
- Operational sync is user-invoked; the bootstrap explicitly does not upload automatically at boot.
- Operational reconciliation is separate from the legacy full-snapshot backup/restore controls.
- A business mutation without a verified capture/replay contract is retained locally and sets a persistent sync barrier. While that barrier exists, operational push and pull are blocked. This is intentional fail-closed behavior.
- Conflicts and unsafe replay candidates are quarantined for review rather than silently overwritten.
- Server-owned financial operations must not be replayed through the legacy Snapshot reconciliation path.

## Mutation capture contracts currently implemented

The capture factory accepts these five mutation types. Acceptance is conditional on the validation in the runtime installer; this list is not a blanket guarantee for every UI action.

| Mutation type | Current capture boundary | Important safeguards |
|---|---|---|
| `SALE_INVOICE` | One new sales invoice and its validated linked cash, bank, stock, customer-ledger, settlement-allocation, and audit rows | Existing ledger rows cannot be modified/deleted; invoice linkage and centime-exact audit totals are checked; unrelated deltas are rejected |
| `DEBT_COLLECTION` | One customer-debt cash receipt with its matching customer movement, settlement allocations, and audit event | Customer identity, receipt amount, allocation source, and audit linkage must agree |
| `CASH_MOVEMENT` | A direct manual cash adjustment only | Manual-adjustment reference, direction, positive centime amount, and exact non-negative balance delta are checked |
| `EXPENSE_OPERATION` | One expense with its optional opening-balance movement, cash movement, and audit row | Payment method, settlement status, cash effect, balance delta, identifiers, and audit linkage are validated |
| `TRUCK_FLEET_OPERATION` | A validated fleet-state change and explicitly captured related collections | Fleet schema and deterministic replay/reconciliation checks apply; concurrent truck/trip ownership conflicts are quarantined |

## Explicitly server-owned financial mutation types

The queue orchestrator protects these types from legacy Snapshot replay:

- `SALE_RETURN`
- `PURCHASE_RETURN`
- `INVOICE_CANCEL`
- `CUSTOMER_SETTLEMENT_ALLOCATION`
- `SUPPLIER_SETTLEMENT_ALLOCATION`

These require their trusted server-side ledger/settlement path. They must not be enabled by merely adding their names to the local capture allowlist.

## Domains still requiring independent contracts

Standalone changes in the following areas are not generally covered by the five capture contracts and must remain local-only/blocked or be rejected until their own atomic replay contract is implemented and tested:

- Purchases and purchase invoices; supplier master-data and supplier movements.
- Standalone customer/supplier edits and opening balances.
- Standalone stock adjustments, stocktakes, warehouse transfers, and returns.
- Standalone bank movements, treasury/payment records, and cash operations not matching the manual-adjustment contract.
- User, role, permission, alert, category, and unit changes.
- Any mixed save that combines a supported operation with unrelated business collection changes.

Some of these collections can appear as validated linked deltas inside a sale or fleet operation. That does not make their independent UI workflows supported.

## Non-negotiable acceptance gates before expanding coverage

1. Trace the real UI mutation entrypoint and its exact before/after write-set.
2. Define a versioned operation schema, stable operation ID, idempotency key, actor/tenant/store scope, and explicit entity references.
3. Validate all amounts using integer centimes and preserve existing ledger rows as immutable history.
4. Implement server-side authorization, ownership checks, atomic writes, deduplication, and replay-safe responses. Snapshot CAS alone is not a substitute for these controls.
5. Define deterministic conflict behavior. Ambiguous edits/deletes or overlapping financial writes must quarantine, not last-write-win.
6. Add unit, failure-injection, restart/recovery, offline, duplicate-delivery, and two-device integration tests for the exact workflow.
7. Prove no partial write, no duplicate financial effect, no loss of local data, and no unauthorized cross-user/store visibility.
8. Deploy only to staging, verify the exact deployed commit and live acceptance, then obtain explicit approval before any production rollout.

## Next safe engineering sequence

1. Build a UI-entrypoint-to-collection write-set inventory for purchases, suppliers, inventory adjustments, transfers, returns, and standalone customer/supplier changes.
2. Prioritize one workflow at a time based on business risk and dependency order.
3. Implement each workflow through the trusted transactional server path where it affects financial ledgers; use Snapshot transport only for the role it actually provides.
4. Keep unsupported operations visibly queued/blocked with a useful diagnostic; never clear the persistent barrier merely because a cloud snapshot exists.
5. Validate on two staging devices using isolated test accounts and stores before widening the supported set.

## Release protection

- Work only on `staging/unified-release-candidate`.
- Do not modify protected `main/index.html`, create another branch, merge a PR, or change production services without explicit authorization.
- Update the branch with an expected-SHA lease; stop and re-inspect if the branch head changes.
- Never delete, reset, or overwrite user business data to make synchronization appear healthy.
