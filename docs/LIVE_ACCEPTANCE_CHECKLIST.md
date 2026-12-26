# ANAS ERP — Live Acceptance Checklist (Oppo Reno 9)

**Target:** Firebase Staging `anas-erp-staging-a25e1`  
**Route:** `https://anas-erp-staging-a25e1.web.app/erp/`  
**Device:** Oppo Reno 9 · Android · Chrome (Incognito for clean-cache verification)  
**Release contract:** V42 shell · `SW: r48` · cache namespace `anas-erp-v54-25-r48`

> This checklist records a real device test. Do not mark a row PASS from CI evidence alone. Use isolated staging test data only; never use production customers, products, balances, or invoices. Record evidence and timestamps. If a test cannot be performed, mark BLOCKED, not PASS.

## 1. Test record

| Field | Value |
|---|---|
| Tester | |
| Test date/time (local) | |
| Device model / Android version | Oppo Reno 9 / |
| Browser and version | |
| Staging URL | |
| Expected commit SHA | |
| Displayed commit SHA | |
| Service Worker stamp | |
| Cache namespace | |
| Network profile | Wi-Fi / mobile / offline |
| Thermal printer model / app | |

## 2. Release identity and clean load

- [ ] Open the exact `/erp/` URL in a fresh Incognito session.
- [ ] Confirm the application loads and sign-in completes.
- [ ] Confirm the live status shows the exact deployed commit SHA.
- [ ] Confirm the release stamp is exactly `SW: r48`.
- [ ] Confirm the cache namespace is exactly `anas-erp-v54-25-r48`.
- [ ] Reload twice; confirm no stale shell, blank screen, or unverified-release warning.
- [ ] Capture screenshots of the status stamp and application home screen.

**PASS criteria:** all three identity values match the release record; no unverified badge or stale shell.  
**Evidence / notes:** 

## 3. IndexedDB persistence and offline recovery

- [ ] While online, open the ERP and wait for its storage/durability indicator to report READY.
- [ ] Create or update a harmless staging-only draft/test record.
- [ ] Close and reopen the tab; confirm the record remains after reload.
- [ ] Enable Airplane mode (verify Wi-Fi and mobile data are both off).
- [ ] Reload the ERP; confirm the cached shell opens and the offline state is explicit.
- [ ] Navigate to permitted offline screens and confirm there is no blank page or uncaught error.
- [ ] Attempt only an operation explicitly supported for offline queuing; record its operation ID.
- [ ] Restore connectivity; confirm queued work synchronizes once and the UI reports the final state.
- [ ] Confirm no duplicate invoice, stock movement, or cash movement was created.

**PASS criteria:** IndexedDB data survives reload; offline shell works; reconnection does not duplicate a mutation.  
**Evidence / notes:** 

## 4. Truck POS — warehouse-scoped stock and idempotency

Use a dedicated staging product and a non-main truck/warehouse whose stock is represented by `product.warehouseStock[warehouseId]`. Record the initial values before the test.

| Measurement | Before | After first post | After retry |
|---|---:|---:|---:|
| `warehouseStock[warehouseId]` | | | |
| `product.stock` (must remain unchanged for non-main warehouse) | | | |
| Posted invoices matching operationId | 0 | 1 | 1 |
| `SALE_OUT` movements matching operationId/invoice | 0 | 1 | 1 |
| Cash movements matching operationId/invoice | 0 | 0 or 1, per payment mode | unchanged |
| Operation ID | | | |

- [ ] Confirm the selected warehouse is the intended truck warehouse, not the main warehouse.
- [ ] Record product ID, warehouse ID, initial warehouse stock and main `product.stock`.
- [ ] Create a staging-only sale with a newly generated unique `operationId`.
- [ ] Confirm exactly one invoice is posted.
- [ ] Confirm exactly one corresponding `SALE_OUT` movement exists.
- [ ] Confirm `warehouseStock[warehouseId]` decreased by exactly the sold quantity.
- [ ] Confirm `product.stock` did not change for this non-main warehouse.
- [ ] Retry the exact same request with the exact same `operationId`.
- [ ] Confirm the retry returns the original result and creates no additional invoice, movement, or cash entry.
- [ ] Capture the invoice, movement IDs, operation record and before/after stock values.

**PASS criteria:** one operation, one invoice, one stock-out; warehouse stock decreases exactly once; main stock is unchanged; retry is idempotent. Stop immediately and mark FAIL if any invariant is violated.  
**Evidence / IDs:** 

## 5. Thermal receipt — RawBT / Web Bluetooth

### Ordered print acceptance sequence

Run these three checks in order on the exact deployed SHA, using staging-only data:

1. **Test Print:** print the built-in short diagnostic receipt; verify Western digits `0123456789`, Arabic/French text, complete paper feed and no clipping.
2. **Short invoice:** print one staging-only invoice with a small number of lines; reconcile displayed totals against the invoice and confirm printing does not create or modify a financial posting.
3. **Long invoice:** print a staging-only invoice with enough lines to span multiple paper sections; verify line continuity, totals, final feed/cut and absence of truncation or overlap.

Record the deployed SHA, printer/app, connection path (RawBT or BLE), paper width, timestamp and a photograph for each physical output. A successful software handoff alone is not proof that paper printed.


- [ ] Select the paired thermal printer and record printer model, paper width and connection method.
- [ ] Print a staging test receipt containing Western digits `0123456789`, decimal amounts and Arabic/French text.
- [ ] Confirm digits remain Western (`0-9`) and amounts are legible.
- [ ] Confirm no left/right edge clipping, missing final line, overlapping text, or truncated totals.
- [ ] Confirm paper feed/cut behavior and that repeated print action does not create a second financial posting.
- [ ] Save a photo of the complete physical receipt.

**PASS criteria:** full receipt is legible, uncropped, uses Western digits, and print retry does not post another transaction.  
**Evidence / printer configuration:** 

## 6. Mobile reports and navigation

- [ ] Open customer report; verify horizontal scrolling is usable and columns remain associated with their headers.
- [ ] Scroll vertically through a long customer report; verify sticky headers remain aligned and do not cover row content.
- [ ] Open cash report; repeat horizontal/vertical scrolling checks.
- [ ] Verify totals and amounts are readable at the device's normal zoom.
- [ ] Verify back/close controls remain reachable and work after scrolling.
- [ ] Repeat in both light and dark themes.

**PASS criteria:** no clipped critical columns, detached headers, inaccessible controls, or unreadable figures in either theme.  
**Evidence / notes:** 

## 7. Final result

| Area | Result (PASS / FAIL / BLOCKED) | Evidence reference |
|---|---|---|
| Release identity / r48 | | |
| IndexedDB persistence | | |
| Offline shell and recovery | | |
| Truck POS stock isolation | | |
| operationId idempotency | | |
| Thermal receipt | | |
| Customer report scrolling / sticky header | | |
| Cash report scrolling / sticky header | | |
| Light / dark theme | | |

**Overall field acceptance:** PASS only if every required area is PASS. Any BLOCKED or FAIL means field acceptance is incomplete.

**Known external prerequisites:** live Firebase Functions deployment, Render `financialApiReady: true`, and a current financial snapshot are separate release gates. This checklist does not certify those gates and does not authorize live financial posting.

## 8. Android AAB API 36 release gate

Do not build or distribute `dz.anaserp.mobile` until all of the following are evidenced:

- [ ] Firestore Rules deployment and negative authorization tests PASS.
- [ ] All five trusted Firebase Functions are deployed to the staging project and callable tests PASS.
- [ ] Live acceptance on two devices passes, including financial sync conflict handling.
- [ ] The Oppo Reno 9 field checklist above is fully PASS.
- [ ] Render health endpoint explicitly reports `financialApiReady: true`.
- [ ] Current financial snapshot audit completes in `READ_ONLY_DRY_RUN` with reviewed results.
- [ ] Android API 36 build, signing, install, upgrade and smoke tests are recorded against the exact release SHA.

**AAB authorization:** not granted by this checklist; it requires closure evidence for every gate above.
