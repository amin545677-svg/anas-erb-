# ANAS ERP — Master Audit Ledger
**Audit reference:** `ANAS-ERP-ROYAL-MASTER-AUDIT-REPAIR-2026-12-25`  
**Evidence captured:** 2026-12-25  
**Scope:** Initial evidence-based checkpoint; not a declaration of commercial readiness.

## 1. Immutable execution boundary
- Permitted working branch: `staging/unified-release-candidate`.
- No new branch created by this audit.
- No changes made to `main` by this audit.
- No production data, invoices, ledger rows, credentials, or secrets were read or modified.
- Candidate HEAD at audit start: `880512f04e14fdb65b463e085e1c0eb6583e8f06`.
- PR #263 is already **CLOSED / MERGED**, merge commit `a05ba248e0b743557ddf3562b7794f2c1df8543b`, merged 2026-12-01. It cannot be returned to Draft after merge. No revert or compensating write was attempted.

## 2. Central bug register

| Bug ID | Severity | Module | Evidence / root cause | Fix / next action | Test / acceptance | Status |
|---|---|---|---|---|---|---|
| ANAS-P0-001 | P0 | Git / release governance | PR #263 was merged despite the stated Draft/unmerged constraint. Current PR state is closed/merged. | Historical violation; do not attempt a risky unmerge or modify main under this order. Preserve current branch-only boundary and require explicit governance decision for any future main action. | Re-read PR #263 metadata and merge commit. | OPEN — GOVERNANCE |
| ANAS-P0-002 | P0 | Protected production shell | `main/index.html` blob before PR merge was `526cd060b331cdd9cb2415033673f1943ce60a09`; current blob is `52eafcb842959312b1ef7e7850d2be89f0197b49`. Compare identifies `index.html` as modified by the PR merge (+8,750 / -1,676). The current audit script pins the post-merge hash, not the original protected hash. | Do not modify main or attempt restoration in this audit. Treat original fingerprint as a breached historical control; preserve current main fingerprint separately and seek explicit release-governance decision before any remediation. | Compare parent of merge commit with merge result; verify current blob. | OPEN — PROTECTED-FILE BREACH |
| ANAS-P0-003 | P0 | Render financial API | Live Render service `anas-erp-financial-staging` logs state `financialApiReady: false` and report no valid Firebase service-account secret file or configured GCP OIDC credentials. Health-only mode returns 503 for business routes. | Authorized Render administrator must configure a valid Staging-only Firebase service-account secret file (or valid OIDC credential configuration) without sharing secret values in chat. Then redeploy and verify readiness. | Require `/healthz` to report `financialApiReady: true`; authenticated callable smoke tests and financial integration tests must pass. | OPEN — BLOCKER |
| ANAS-P1-004 | P1 | OpenAI Staging Worker | Run `50931379438` deployed `anas-erp-openai-ai-staging`; health, CORS isolation and unauthenticated rejection passed. The real authenticated streaming smoke test failed: OpenAI account reported no remaining credits. | Account owner must restore eligible OpenAI API billing/credits or approve a separately funded provider path. Do not bypass the live smoke test. | Re-run real authenticated streaming test; require HTTP success and valid streamed content. | OPEN — BILLING BLOCKER |
| ANAS-P1-005 | P1 | Firebase Snapshot Worker (Staging) | Run `50931379313` on SHA `2b0058c3131727e62164af0487336dbdfdfd6dab` failed the exact-SHA Staging Test Gate precondition; deployment, live health/CORS and authenticated snapshot acceptance were skipped. No deployment run for current HEAD `880512f04e14fdb65b463e085e1c0eb6583e8f06` was found in its push-run set. | Authorized operator must dispatch the existing `Deploy ANAS ERP Firebase Snapshot Worker (Staging)` workflow after the exact-SHA gate is green; do not use production credentials or data. | Verify live `/health` reports staging service identity and configured=true; authenticated upload/download/read-after-write and revision-conflict (409) tests against isolated Staging. | OPEN — LIVE DEPLOYMENT UNVERIFIED |
| ANAS-P1-006 | P1 | Firebase Functions / Reverse Ledger | Current HEAD has no exact-SHA Staging Functions deployment run in the inspected push-run set. PR validation on earlier SHA skipped deployment. | Verify current Staging callable deployment identity/version; dispatch the approved Staging Functions workflow only with its explicit confirmation and exact-SHA gate. | Authenticated callable tests, idempotency, atomic settlement, ledger balance and no-duplicate posting on isolated Staging. | OPEN — DEPLOYMENT UNVERIFIED |
| ANAS-P2-007 | P2 | Physical-device acceptance | CI includes Chromium and WebView/storage simulations, but no evidence of a physical Oppo Reno 9 acceptance session was available. | Perform real-device acceptance in Chrome Android and Incognito; record device/browser, exact build SHA, results and screenshots/log evidence. | Login persistence, Mstore, POS sale, offline/reconnect, dark/light theme, printing and backup/restore. | OPEN — FIELD TEST |
| ANAS-P2-008 | P2 | GitHub branch protection | Read-only branch-protection endpoint returned HTTP 403 (integration access denied). | Authorized repository administrator should verify branch rules/rulesets in GitHub UI; do not infer protection from repository write permission. | Confirm protected main and branch restrictions, required checks and no bypass. | OPEN — ACCESS UNVERIFIED |
| ANAS-P2-009 | P2 | Version identity | Candidate shell title remains V42; Service Worker and staging build consistently use r48, while cache namespace includes legacy label `v54-25`. This is not proof that V42 was replaced, but the naming relationship is undocumented. | Document the distinction between application baseline (V42), build/SW generation (r48), and cache namespace; do not change version labels without comparison. | Verify UI title, build stamp, SW version, cache invalidation and upgrade/rollback behavior. | OPEN — DOCUMENTATION |
| ANAS-P2-010 | P2 | Snapshot Worker local browser diagnostic | Chromium AI-center tests logged a failed health probe to the production snapshot Worker from localhost, then passed via local fallback. This is not a live Staging Worker health test and does not prove the Staging Worker is down. | Keep local fallback behavior explicit; separately run the Staging Worker live health and authenticated acceptance workflow. | Distinguish local simulation from live Staging endpoint evidence. | OPEN — DIAGNOSTIC |

## 3. Verified exact-HEAD evidence

Candidate SHA: `880512f04e14fdb65b463e085e1c0eb6583e8f06`.

- Staging Test Gate run [51806695733](https://github.com/amin545677-svg/anas-erb-/actions/runs/51806695733): completed successfully on the exact candidate SHA.
- Hosting deployment run [51806695815](https://github.com/amin545677-svg/anas-erb-/actions/runs/51806695815): completed successfully on the exact candidate SHA. Firebase project `anas-erp-staging-a25e1`; 66 files uploaded; live HTTP 200 checks confirmed the V42 shell, exact deployed SHA, r48 build stamp, r48 Service Worker cache namespace, offline storage modules and staging-only configuration.
- Firestore Staging Rules run [51806695737](https://github.com/amin545677-svg/anas-erb-/actions/runs/51806695737): completed successfully on the exact candidate SHA; live unauthenticated direct-write rejection check passed.
- The `PERMISSION_DENIED` log entries in the Firestore emulator security test were expected negative authorization assertions; the test passed 4/4 and is not classified as a defect.
- The r48 alignment is verified in source and in the Hosting deployment log: build script emits r48, `sw.js` uses r48, `anas-live-status.js` accepts r48, and deployed content matched the exact SHA.

## 4. Render evidence

- Service: `anas-erp-financial-staging`; status `live`; branch `staging/unified-release-candidate`; region Frankfurt; plan Free.
- Current live deploy: `dep-dcmt73ek1f9s73f08r30`, commit `89e5aada37a41ba7fbf8387b1e107801da62104d`.
- Candidate is 14 commits ahead of that deploy; the inspected comparison showed no `functions/` source changes among those 14 commits.
- Runtime logs explicitly state health-only mode and `financialApiReady: false`. The service being Live is not evidence that financial routes are ready.

## 5. Release gate snapshot

| Gate | State | Evidence |
|---|---|---|
| Static/build and Staging Test Gate | PASS on candidate SHA | Run 51806695733 |
| Hosting deployment and exact content | PASS on candidate SHA | Run 51806695815 |
| Firestore Rules deployment | PASS on candidate SHA | Run 51806695737 |
| Accounting / Render financial API readiness | BLOCKED | Render runtime reports financialApiReady=false |
| OpenAI live streaming | BLOCKED | Run 50931379438 — no API credits |
| Firebase Snapshot live acceptance | UNVERIFIED | Staging deploy attempt skipped after failed exact-SHA gate |
| Firebase Functions exact-SHA deployment | UNVERIFIED | No current-HEAD deploy evidence found |
| Physical Oppo Reno 9 acceptance | NOT RUN / UNVERIFIED | No device evidence |
| Main protected-file fingerprint | BREACHED HISTORICALLY | 526cd... -> 52eaf... at PR #263 merge |
| Branch protection/rulesets | UNVERIFIED | GitHub API returned 403 |

**Decision:** ANAS ERP is **NOT APPROVED for commercial readiness** at this checkpoint. Passing the candidate CI gate and Hosting deployment does not override the Render financial API blocker, OpenAI billing failure, unverified live snapshot/functions acceptance, physical-device gap, or historical protected-file breach.

## 6. Audit integrity rules
- Keep every issue OPEN until its exact acceptance evidence exists.
- Do not delete or rewrite failed workflow history.
- Do not expose or paste secret values into issues, commits, logs, or chat.
- Do not modify `main/index.html`, merge PRs, create branches, or change production data as part of this audit.
- Any subsequent branch update must use an expected-SHA lease and re-check the branch head before retrying.


## 7. Follow-up verification — live repository and Render recheck (2026-12-25)

### Source identity and governance
- Re-read branch ref immediately before this update: `staging/unified-release-candidate` at `c84ea9e81d9c34ae2d2a456856a157884bbe3fb5`.
- This HEAD is a documentation-only commit whose sole changed path is this audit ledger; its parent is `880512f04e14fdb65b463e085e1c0eb6583e8f06`. No application source was changed by the current audit update.
- PR #263 was re-fetched: state **CLOSED**, `merged=true`, merge commit `a05ba248e0b743557ddf3562b7794f2c1df8543b`. The older PR body contains historical statements that it was Draft; current PR metadata supersedes those statements.
- Current `main:index.html` blob: `52eafcb842959312b1ef7e7850d2be89f0197b49`. Historical protected fingerprint: `526cd060b331cdd9cb2415033673f1943ce60a09`. Current candidate `staging/unified-release-candidate:index.html` blob: `f0da320d4cede71881e0e38a18d09c67ff5285c9`. No index file was changed by this audit update.
- Branch-protection endpoint remains inaccessible (HTTP 403, integration permission denied). Repository rulesets read returned an empty array; this does not establish whether classic branch protection is configured. Keep ANAS-P2-008 OPEN.

### Exact-SHA workflow evidence
- Latest code-validation checkpoint remains SHA `880512f04e14fdb65b463e085e1c0eb6583e8f06`; Staging Test Gate run `51806695733` is SUCCESS and its financial-regression job steps all report success.
- Staging console/Hosting run `51806695815` is SUCCESS. The `deploy-staging-console` job deployed the dedicated staging bundle and completed live content checks. Its separate `live-staging-acceptance` job is **SKIPPED**, not passed.
- Firestore Staging Rules run `51806695737` is SUCCESS, including live unauthenticated direct-write rejection.
- No push workflow runs are associated with documentation-only HEAD `c84ea9e81d9c34ae2d2a456856a157884bbe3fb5`; the above code/test/deployment evidence is for its parent SHA, not for a new run on c84ea9e.
- These results do not prove live Firebase Functions deployment, Snapshot Worker deployment, financial callable acceptance, or physical-device acceptance.

### Render financial API — current live recheck
- Render service `anas-erp-financial-staging` is Live, configured for branch `staging/unified-release-candidate`, root directory `functions`, and start command `npm run start:render`.
- Latest live deploy: `dep-dcmt73ek1f9s73f08r30`, commit `89e5aada37a41ba7fbf8387b1e107801da62104d`.
- Git comparison shows current candidate HEAD is 15 commits ahead of that deploy; none of those 15 changed files are under `functions/`. Thus the financial startup blocker is not explained by an unshipped Functions source change in that range.
- Render environment-variable name audit (values not read): `ANAS_ALLOWED_ORIGINS`, `ANAS_ENVIRONMENT`, `FIREBASE_APP_ID`, `FIREBASE_PROJECT_ID`. Runtime logs from the latest deploy still report `financialApiReady: false` and no valid Render Firebase secret file or configured GCP OIDC credentials.
- Source `functions/render-server.js` deliberately starts health-only mode when valid Firebase credentials are absent; `GET /healthz` returns a minimal health response with `financialApiReady:false`, while business routes return HTTP 503. This is fail-closed behavior, not an acceptable financial API state.
- No environment variable or secret was changed. Resolution requires an authorized administrator to install a valid Staging-only Firebase service-account secret file or configure valid GCP Workload Identity credentials, then redeploy and perform authenticated callable acceptance.

### Execution limitations and integrity
- A local Git clone was attempted but the execution container could not resolve `github.com`; no local test suite was run in this session.
- No code, production data, secrets, branch protection, PR state, or deployment settings were modified by this audit update.
- All ten existing bug-register entries remain OPEN. Do not close any item until its specific acceptance evidence is captured.


## 8. Follow-up video and repository investigation — 2026-12-30

### Video-derived observations
- The uploaded 6m30s Android screen recording shows a Google sign-in failure with `auth/popup-timeout`, Render deployment history, Google account selection, and a staging app stamp `SW: r49 | Build SHA: bfcba28`.
- The video’s displayed build SHA predates commit `9d5750e164997961b06b487e8cfa138b5466a4a3`, which changed mobile Google authentication to a top-level Firebase redirect and removed the synthetic 15-second popup timeout.
- The current candidate source contains the mobile redirect, desktop popup, LOCAL persistence, redirect-result restoration, and no synthetic popup timer. Static source-contract checks against current `index.html` all passed. This is source verification, not live-device login acceptance.
- No exact-SHA Firebase Hosting deployment evidence for the mobile redirect commit was found in the inspected current run set. The video’s r49/bfcba28 stamp is not proof that the later auth fix is deployed.

### Render recheck
- Render service `srv-dcl1h87avr4c73e6hvc0` remains configured for branch `staging/unified-release-candidate`, root `functions`, with auto-deploy disabled.
- The current latest deployment is `dep-dcmt73ek1f9s73f08r30`, commit `89e5aada37a41ba7fbf8387b1e107801da62104d`, status Live.
- Environment-variable names currently present are only `ANAS_ALLOWED_ORIGINS`, `ANAS_ENVIRONMENT`, `FIREBASE_APP_ID`, and `FIREBASE_PROJECT_ID`. No credential variable or Render secret file was discovered.
- Runtime logs on 2026-12-25 and 2026-12-26 repeatedly report `financialApiReady: false` because neither a valid Firebase service-account secret file nor valid GCP OIDC credentials are available. The service is running in intentional health-only mode; financial routes remain unavailable. Do not expose or paste credentials in chat.
- The earlier `65fc766` deploy failure on 2026-12-22 (non-zero exit) was superseded by successful later deploys. The later successful deployment still did not enable the financial API.

### Exact-SHA CI investigation and repair
- Candidate branch HEAD before this follow-up was `e70761f255be804fda9b31385280f21705de4414`.
- Staging Test Gate run `52671649585` on that SHA passed steps 1–36, including the persistent Firebase login contract, then failed at V42 integrity step 37 because the audit script still pinned candidate `index.html` blob `a5f97d5ed32ba0ab82761f875a649f7ec3baa517`.
- Investigation of the index history confirmed that the only change after that reviewed blob was the reviewed mobile Google redirect/no-synthetic-timeout change; the current blob is `c3d2b5d7a8924a245499e023e07f118df07e2d7b`. The candidate CSS and `staging/index.html` pins still match their reviewed hashes.
- Updated the read-only integrity audit pin and recorded the reviewed mobile-auth delta in commit `77c24fe8b4a3a5532b4e2f10cd27ced571451623`, using a force-with-lease update with expected previous branch HEAD `e70761f255be804fda9b31385280f21705de4414`.
- Re-read the current candidate index and audit file after the update: the candidate blob matches the new pin. Manual static checks for LOCAL persistence, mobile redirect, desktop popup, redirect-result restoration, popup-blocked fallback, and absence of the synthetic timeout all passed.
- No new GitHub Actions run was returned for commit `77c24fe8b4a3a5532b4e2f10cd27ced571451623`. Therefore the repaired audit gate is **not yet CI-verified**; do not mark the Staging Test Gate green.

### Governance and release decision
- PR #263 is already merged (2026-12-01); it cannot be restored to Draft. No attempt was made to unmerge or revert it.
- Current `main/index.html` remains at blob `52eafcb842959312b1ef7e7850d2be89f0197b49`; no write to main was made in this follow-up.
- Work remained on `staging/unified-release-candidate`; no new branch was created.
- Commercial readiness remains **BLOCKED** by missing Render Firebase credentials, lack of exact-SHA CI rerun after the audit-pin repair, absence of exact-SHA Hosting proof for the mobile auth change, and outstanding physical-device acceptance.
