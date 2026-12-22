/**
 * Isolated durable mutation queue orchestration for ANAS ERP.
 *
 * This adapter is not wired into V42. It uses a localStorage-compatible
 * interface and injected cloud transport so the lifecycle can be tested
 * deterministically before any production integration.
 */
import { reconcilePendingMutations } from "./mutation_reconciliation.mjs";
import { MUTATION_KEYS } from "./mutation_keys.mjs";
import { recoverPreparedMutationsOnBoot } from "./v42_transactional_bridge.mjs";

export { MUTATION_KEYS } from "./mutation_keys.mjs";

const readJson = (storage, key, fallback) => {
  const raw = storage.getItem(key);
  if (raw == null || raw === "") return structuredClone(fallback);
  try { return JSON.parse(raw); }
  catch { throw new Error(`Invalid JSON in storage key ${key}`); }
};
const writeJson = (storage, key, value) => storage.setItem(key, JSON.stringify(value));
const uniqueByOpId = items => {
  const seen = new Set();
  return items.filter(item => {
    if (!item || typeof item.opId !== "string" || !item.opId || seen.has(item.opId)) return false;
    seen.add(item.opId);
    return true;
  });
};
const statusOf = response => response?.status ?? response?.httpStatus ?? 200;
const hasCommittedRevision = value => typeof value === "string" && value.trim().length > 0;
const isConflict = error => statusOf(error) === 409 || error?.status === 409 || error?.httpStatus === 409;
const SERVER_OWNED_MUTATION_TYPES = new Set([
  // Sale invoices must not be replayed through the generic owner-snapshot path.
  // They remain durable locally until the server-authoritative SALE_INVOICE
  // callable is deployed and the client is explicitly wired to it.
  "SALE_INVOICE",
  "SALE_RETURN",
  "PURCHASE_RETURN",
  "INVOICE_CANCEL",
  "CUSTOMER_SETTLEMENT_ALLOCATION",
  "SUPPLIER_SETTLEMENT_ALLOCATION"
]);
const mutationTypeOf = item => item?.type ?? item?.operationType;
const isServerOwnedMutation = item => SERVER_OWNED_MUTATION_TYPES.has(mutationTypeOf(item));

function captureStorage(storage, keys) {
  return Object.fromEntries(keys.map(key => [key, storage.getItem(key)]));
}
function restoreStorage(storage, captured) {
  for (const [key, value] of Object.entries(captured)) {
    if (value == null) storage.removeItem(key);
    else storage.setItem(key, value);
  }
}

/** Restore the attempt snapshot without dropping operations queued during network I/O. */
function restoreAttemptStorage(storage, captured) {
  const pendingKey = MUTATION_KEYS.pending;
  const pendingBefore = captured[pendingKey] == null ? [] : JSON.parse(captured[pendingKey]);
  const pendingDuringAttempt = readJson(storage, pendingKey, []);
  const originalIds = new Set(pendingBefore.map(item => item?.opId).filter(Boolean));
  const concurrent = pendingDuringAttempt.filter(item =>
    item && typeof item.opId === "string" && item.opId && !originalIds.has(item.opId)
  );
  restoreStorage(storage, captured);
  if (concurrent.length) {
    const restored = readJson(storage, pendingKey, []);
    writeJson(storage, pendingKey, uniqueByOpId([...restored, ...concurrent]));
  }
}

/**
 * Persist a local mutation with a recoverable write-ahead journal.
 * The intent is written before AppData so a crash between keys can be recovered.
 * LocalStorage has no multi-key transaction; rescue+PREPARED state makes the
 * sequence detectable and recoverable rather than pretending it is atomic.
 */
export function commitLocalMutation({ storage, nextAppData, operation }) {
  if (!storage || !operation || typeof operation.opId !== "string" || !operation.opId.trim()) {
    throw new Error("Storage and a mutation with a non-empty opId are required");
  }
  const keys = [MUTATION_KEYS.appData, MUTATION_KEYS.pending, MUTATION_KEYS.rescue];
  const before = captureStorage(storage, keys);
  const rescue = {
    schema: 1, phase: "LOCAL_MUTATION_PREPARE", before,
    operation: structuredClone(operation), createdAt: new Date().toISOString()
  };
  writeJson(storage, MUTATION_KEYS.rescue, rescue);
  try {
    const pending = readJson(storage, MUTATION_KEYS.pending, []);
    if (!Array.isArray(pending)) throw new Error("Pending queue must be an array");
    const committed = structuredClone(nextAppData);
    if (!committed || typeof committed !== "object" || Array.isArray(committed)) {
      throw new Error("AppData must be an object");
    }
    if (!pending.some(item => item?.opId === operation.opId)) {
      const previousSequence = Number(committed.anasLocalMutationSequence) || 0;
      const maxPendingSequence = pending.reduce((max, item) => Math.max(max, Number(item?.localSeq) || 0), 0);
      const localSeq = Math.max(previousSequence, maxPendingSequence) + 1;
      committed.anasLocalMutationSequence = localSeq;
      const durableOperation = {
        ...structuredClone(operation),
        idempotencyKey: operation.idempotencyKey || ("ANAS:" + operation.type + ":" + operation.opId),
        createdAtMs: Number.isSafeInteger(operation.createdAtMs) ? operation.createdAtMs : Date.parse(operation.createdAt),
        localSeq
      };
      writeJson(storage, MUTATION_KEYS.pending, [...pending, { ...durableOperation, status: "PREPARED" }]);
    }
    const ids = new Set(Array.isArray(committed.appliedOpIds) ? committed.appliedOpIds : []);
    ids.add(operation.opId);
    committed.appliedOpIds = [...ids];
    writeJson(storage, MUTATION_KEYS.appData, committed);
    const prepared = readJson(storage, MUTATION_KEYS.pending, []);
    writeJson(storage, MUTATION_KEYS.pending, prepared.map(item =>
      item?.opId === operation.opId ? { ...item, status: "PENDING" } : item
    ));
    storage.removeItem(MUTATION_KEYS.rescue);
    return { appData: committed, operationId: operation.opId };
  } catch (error) {
    restoreStorage(storage, before);
    throw error;
  }
}

/** Recover a leftover write-ahead snapshot after an interrupted local commit. */
export function recoverInterruptedLocalMutation(storage) {
  const rescue = readJson(storage, MUTATION_KEYS.rescue, null);
  if (!rescue || !["LOCAL_MUTATION_PREPARE", "PRE_RECONCILE"].includes(rescue.phase) || !rescue.before) return false;
  restoreStorage(storage, rescue.before);
  storage.removeItem(MUTATION_KEYS.rescue);
  return true;
}

export function createMutationQueueOrchestrator({
  storage,
  pullCloud,
  pushCloud,
  reconcile = reconcilePendingMutations,
  maxConflictRetries = 3
}) {
  if (!storage || typeof pullCloud !== "function" || typeof pushCloud !== "function") {
    throw new Error("storage, pullCloud and pushCloud are required");
  }
  if (!Number.isSafeInteger(maxConflictRetries) || maxConflictRetries < 1) {
    throw new Error("maxConflictRetries must be a positive safe integer");
  }

  async function pushCurrent() {
    recoverInterruptedLocalMutation(storage);
    recoverPreparedMutationsOnBoot(storage);
    const pendingAtStart = readJson(storage, MUTATION_KEYS.pending, []);
    if (!Array.isArray(pendingAtStart)) throw new Error("Pending queue must be an array");
    const protectedPending = pendingAtStart.filter(item =>
      item?.status === "PENDING" && isServerOwnedMutation(item)
    );
    if (protectedPending.length) {
      return {
        status: "protected-server-owned",
        retained: protectedPending.length,
        blockedServerOwned: protectedPending.map(item => ({
          opId: item.opId, type: mutationTypeOf(item)
        }))
      };
    }
    const capturedIds = new Set(pendingAtStart.filter(x =>
      x?.status === "PENDING" && !isServerOwnedMutation(x)
    ).map(x => x?.opId).filter(Boolean));
    const appData = readJson(storage, MUTATION_KEYS.appData, null);
    if (!appData) throw new Error("Local AppData is missing");
    const revision = readJson(storage, MUTATION_KEYS.revision, null);
    try {
      const response = await pushCloud({ data: structuredClone(appData), baseRevision: revision });
      if (statusOf(response) === 409) return { status: "conflict", retained: capturedIds.size };
      if (statusOf(response) < 200 || statusOf(response) >= 300) {
        return { status: "failed", httpStatus: statusOf(response), retained: capturedIds.size };
      }
      // A 2xx without the new Firestore updateTime is not a durable sync acknowledgement.
      // Keep the local outbox intact until the next verified read.
      if (!hasCommittedRevision(response?.revision)) {
        return { status: "invalid-cloud-ack", reason: "MISSING_OR_INVALID_REVISION", retained: capturedIds.size };
      }
      const current = readJson(storage, MUTATION_KEYS.pending, []);
      writeJson(storage, MUTATION_KEYS.pending, current.filter(item => !capturedIds.has(item?.opId)));
      if (response?.revision != null) writeJson(storage, MUTATION_KEYS.revision, response.revision);
      return { status: "pushed", removed: capturedIds.size };
    } catch (error) {
      if (isConflict(error)) return { status: "conflict", retained: capturedIds.size };
      return { status: "network-error", retained: capturedIds.size, error: String(error?.message || error) };
    }
  }

  async function reconcileAndSync() {
    recoverInterruptedLocalMutation(storage);
    recoverPreparedMutationsOnBoot(storage);
    let lastConflict = null;
    for (let attempt = 1; attempt <= maxConflictRetries; attempt++) {
      const keys = [MUTATION_KEYS.appData, MUTATION_KEYS.pending, MUTATION_KEYS.quarantined, MUTATION_KEYS.revision];
      const before = captureStorage(storage, keys);
      const pending = readJson(storage, MUTATION_KEYS.pending, []);
      if (!Array.isArray(pending)) throw new Error("Pending queue must be an array");
      const pendingAtStart = pending.filter(item => item?.status === "PENDING");
      // There is no trusted SALE_INVOICE posting callable yet. Do not let a sale
      // be replayed, quarantined, or retired by generic snapshot reconciliation:
      // retain the durable outbox record until the server posting contract exists.
      const unpostedSales = pendingAtStart.filter(item => mutationTypeOf(item) === "SALE_INVOICE");
      if (unpostedSales.length) {
        return {
          status: "blocked-server-authoritative",
          retained: unpostedSales.length,
          blockedServerOwned: unpostedSales.map(item => ({
            opId: item.opId, type: mutationTypeOf(item)
          }))
        };
      }
      // These financial mutations are owned by the trusted reverse-ledger /
      // settlement server path. Never replay them through the legacy snapshot
      // reconciliation engine, even when an old client left them in its queue.
      const serverOwned = pendingAtStart.filter(isServerOwnedMutation);
      const replayable = pendingAtStart.filter(item => !isServerOwnedMutation(item));
      // Retire only the queue records captured at the beginning of this attempt,
      // and only after the cloud accepts the reconciled snapshot.
      const capturedIds = new Set(pendingAtStart.map(item => item?.opId).filter(Boolean));
      let cloud;
      try {
        cloud = await pullCloud();
        const hasRevision = cloud && Object.prototype.hasOwnProperty.call(cloud, "revision");
        const validRevision = hasRevision && (
          cloud.revision === null ||
          Number.isInteger(cloud.revision) ||
          (typeof cloud.revision === "string" && cloud.revision.length > 0)
        );
        if (!cloud || !cloud.data || !validRevision) {
          throw new Error("Cloud response must include data and a valid revision (string, integer, or null for create-only)");
        }
        writeJson(storage, MUTATION_KEYS.rescue, {
          schema: 1, phase: "PRE_RECONCILE", before,
          cloudRevision: cloud.revision, createdAt: new Date().toISOString()
        });
        const result = reconcile(cloud.data, replayable);
        // A cloud fleet-state change can race a device even when its local queue
        // is empty. Surface divergent fleet state for explicit review, never
        // silently replace the device's fleet view with a remote snapshot.
        const localSnapshotBeforePull = readJson(storage, MUTATION_KEYS.appData, null);
        const localFleetState = localSnapshotBeforePull?.anasFleetState;
        const cloudFleetState = cloud.data?.anasFleetState;
        const hasPendingFleetMutation = pendingAtStart.some(operation =>
          mutationTypeOf(operation) === "TRUCK_FLEET_OPERATION"
        );
        const hasComparableFleetStates = localFleetState && typeof localFleetState === "object" &&
          !Array.isArray(localFleetState) && cloudFleetState && typeof cloudFleetState === "object" &&
          !Array.isArray(cloudFleetState);
        if (!hasPendingFleetMutation && hasComparableFleetStates &&
            JSON.stringify(localFleetState) !== JSON.stringify(cloudFleetState)) {
          const opId = "REMOTE_FLEET_STATE_CONFLICT:" + String(cloud.revision ?? "unknown");
          result.review.push({
            opId,
            reason: "TRUCK_FLEET_STATE_CONFLICT",
            operation: {
              opId,
              type: "TRUCK_FLEET_OPERATION",
              payload: { baseState: structuredClone(localFleetState), nextState: structuredClone(localFleetState) }
            },
            cloudState: structuredClone(cloudFleetState),
            localState: structuredClone(localFleetState)
          });
        }
        const durableLocalSequence = Math.max(
          Number(cloud.data.anasLocalMutationSequence) || 0,
          ...pendingAtStart.map(item => Number(item?.localSeq) || 0)
        );
        if (Number.isSafeInteger(durableLocalSequence) && durableLocalSequence > 0) {
          result.snapshot.anasLocalMutationSequence = Math.max(
            Number(result.snapshot.anasLocalMutationSequence) || 0,
            durableLocalSequence
          );
        }
        const quarantinedNow = [
          ...serverOwned.map(operation => ({
            opId: operation.opId,
            reason: "SERVER_OWNED_FINANCIAL_MUTATION_NOT_REPLAYED_LOCALLY",
            operation: structuredClone(operation),
            status: "QUARANTINED",
            quarantinedAt: new Date().toISOString()
          })),
          ...result.review.map(item => ({
            ...structuredClone(item),
            status: "QUARANTINED",
            quarantinedAt: new Date().toISOString()
          }))
        ];
        const priorQuarantine = readJson(storage, MUTATION_KEYS.quarantined, []);
        if (!Array.isArray(priorQuarantine)) throw new Error("Quarantine store must be an array");
        const quarantineIds = new Set(priorQuarantine.map(item => item?.opId).filter(Boolean));
        const quarantine = [...priorQuarantine];
        for (const item of quarantinedNow) {
          const idx = quarantine.findIndex(old => old?.opId && old.opId === item.opId);
          if (idx >= 0) quarantine[idx] = item;
          else quarantine.push(item);
          quarantineIds.add(item.opId);
        }

        // Do not remove queue entries or persist quarantine as final until cloud accepts
        // this exact revision. Rescue allows rollback if any local write fails.
        writeJson(storage, MUTATION_KEYS.appData, result.snapshot);
        writeJson(storage, MUTATION_KEYS.revision, cloud.revision);
        const response = await pushCloud({ data: structuredClone(result.snapshot), baseRevision: cloud.revision });
        if (statusOf(response) === 409) {
          lastConflict = { attempt, revision: cloud.revision };
          restoreAttemptStorage(storage, before);
          storage.removeItem(MUTATION_KEYS.rescue);
          continue;
        }
        if (statusOf(response) < 200 || statusOf(response) >= 300) {
          throw Object.assign(new Error(`Cloud push failed with HTTP ${statusOf(response)}`), { status: statusOf(response) });
        }

        // Do not retire the local journal or commit quarantine without the server revision.
        // A lost or malformed acknowledgement is ambiguous and must remain recoverable.
        if (!hasCommittedRevision(response?.revision)) {
          throw Object.assign(new Error("Cloud accepted snapshot without a valid revision acknowledgement"), { code: "INVALID_CLOUD_ACK" });
        }

        const currentPending = readJson(storage, MUTATION_KEYS.pending, []);
        // Remove only operations present at the start of this attempt; operations
        // appended while the network request was in flight remain untouched.
        writeJson(storage, MUTATION_KEYS.pending, currentPending.filter(item => !capturedIds.has(item?.opId)));
        writeJson(storage, MUTATION_KEYS.quarantined, quarantine);
        if (response?.revision != null) writeJson(storage, MUTATION_KEYS.revision, response.revision);
        storage.removeItem(MUTATION_KEYS.rescue);
        return {
          status: "synced", attempts: attempt, baseRevision: cloud.revision,
          applied: result.appliedNow.filter(item => item.outcome === "applied").map(item => item.opId),
          skippedDuplicate: result.appliedNow.filter(item => item.outcome === "already-applied").map(item => item.opId),
          quarantined: quarantinedNow.map(item => ({ opId: item.opId, reason: item.reason })),
          blockedServerOwned: serverOwned.map(item => ({ opId: item.opId, type: item.type }))
        };
      } catch (error) {
        // A network error after the remote server accepted a request is ambiguous.
        // Restore local state but retain pending operations; retry relies on opId and
        // entity-level idempotency in the next pull/reconcile cycle.
        restoreAttemptStorage(storage, before);
        storage.removeItem(MUTATION_KEYS.rescue);
        if (isConflict(error)) {
          lastConflict = { attempt, revision: cloud?.revision ?? null };
          continue;
        }
        return { status: "failed", attempts: attempt, error: String(error?.message || error) };
      }
    }
    return { status: "conflict-limit", attempts: maxConflictRetries, lastConflict };
  }

  return { pushCurrent, reconcileAndSync };
}
