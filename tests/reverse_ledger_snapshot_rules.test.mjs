import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";

const projectId = "demo-anas-erp";
const rules = await readFile(resolve("firebase/firestore.staging.rules"), "utf8");
let environmentSequence = 0;

async function createTestEnv() {
  // Each test gets a distinct Firebase app/project namespace. The SDK freezes
  // Firestore settings after first use; reusing the same project app after
  // cleanup can otherwise fail with failed-precondition in later tests.
  const isolatedProjectId = `${projectId}-snapshot-rules-${++environmentSequence}`;
  return initializeTestEnvironment({
    projectId: isolatedProjectId,
    firestore: { rules, host: "127.0.0.1", port: 8080 }
  });
}

test("owner can use the legacy snapshot backup before a reverse-ledger grant exists", async t => {
  const testEnv = await createTestEnv();
  t.after(() => testEnv.cleanup());

  const uid = "snapshot-owner-before-grant";
  const db = testEnv.authenticatedContext(uid).firestore();
  const snapshotRef = doc(db, "users", uid, "snapshots", "latest");

  await assertSucceeds(setDoc(snapshotRef, {
    payload: JSON.stringify({ marker: "before-grant" })
  }));
  const snapshot = await assertSucceeds(getDoc(snapshotRef));
  assert.equal(snapshot.get("payload"), JSON.stringify({ marker: "before-grant" }));
});

test("a trusted reverse-ledger grant locks legacy snapshot writes but preserves owner reads", async t => {
  const testEnv = await createTestEnv();
  t.after(() => testEnv.cleanup());

  const uid = "snapshot-owner-after-grant";
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore();
    await setDoc(doc(adminDb, "users", uid, "snapshots", "latest"), {
      payload: JSON.stringify({ marker: "authoritative-posted-state" })
    });
    await setDoc(doc(adminDb, "reverseLedgerGrants", uid), {
      uid, active: true, schemaVersion: 1, permissions: ["reverse_sale_return"]
    });
  });

  const ownerDb = testEnv.authenticatedContext(uid).firestore();
  const snapshotRef = doc(ownerDb, "users", uid, "snapshots", "latest");
  const read = await assertSucceeds(getDoc(snapshotRef));
  assert.equal(read.get("payload"), JSON.stringify({ marker: "authoritative-posted-state" }));

  await assertFails(setDoc(snapshotRef, {
    payload: JSON.stringify({ marker: "stale-legacy-worker-overwrite" })
  }));

  const after = await assertSucceeds(getDoc(snapshotRef));
  assert.equal(after.get("payload"), JSON.stringify({ marker: "authoritative-posted-state" }));
});

test("another user cannot read or overwrite the owner's snapshot", async t => {
  const testEnv = await createTestEnv();
  t.after(() => testEnv.cleanup());

  const ownerUid = "snapshot-owner-isolated";
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore();
    await setDoc(doc(adminDb, "users", ownerUid, "snapshots", "latest"), {
      payload: JSON.stringify({ marker: "private" })
    });
  });

  const otherDb = testEnv.authenticatedContext("different-user").firestore();
  const ref = doc(otherDb, "users", ownerUid, "snapshots", "latest");
  await assertFails(getDoc(ref));
  await assertFails(setDoc(ref, { payload: "{}" }));
});

test("client users receive permission-denied for every root and nested reverse-ledger control-plane collection", async t => {
  const testEnv = await createTestEnv();
  t.after(() => testEnv.cleanup());

  const uid = "snapshot-control-plane-user";
  const db = testEnv.authenticatedContext(uid).firestore();
  const rootCollections = [
    ["reverseLedgerGrants", uid],
    ["financialPeriods", "FY-2026-10"],
    ["reverseLedgerOperations", "REV-OP-00000001"],
    ["reverseLedgerApprovals", "REV-APP-00000001"],
    ["reverseLedgerState", uid],
    ["reverseLedgerEntries", "REV-ENTRY-00000001"],
    ["capitalLedgerGrants", uid],
    ["capitalLedgerPeriods", "CAP-FY-2026"],
    ["capitalLedgerOperations", "CAP-OP-00000001"],
    ["capitalLedgerEntries", "CAP-ENTRY-00000001"],
    ["capitalLedgerAccounts", "TENANT-A_3000"]
  ];
  for (const [collection, id] of rootCollections) {
    const ref = doc(db, collection, id);
    await assertFails(getDoc(ref));
    await assertFails(setDoc(ref, { ownerUid: uid, status: "POSTED" }));
  }

  const nestedCollections = [
    ["reverseLedgerGrants", "grant-1"],
    ["financialPeriods", "period-1"],
    ["reverseLedgerOperations", "operation-1"],
    ["reverseLedgerState", "state-1"],
    ["reverseLedgerEntries", "entry-1"],
    ["capitalLedgerGrants", "grant-1"],
    ["capitalLedgerPeriods", "period-1"],
    ["capitalLedgerOperations", "operation-1"],
    ["capitalLedgerEntries", "entry-1"],
    ["capitalLedgerAccounts", "account-1"]
  ];
  for (const [collection, id] of nestedCollections) {
    const ref = doc(db, "users", uid, collection, id);
    await assertFails(getDoc(ref));
    await assertFails(setDoc(ref, { ownerUid: uid, status: "POSTED" }));
  }
});
