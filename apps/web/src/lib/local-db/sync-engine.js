import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { createLocalRepositories } from "./repositories.js";
import {
  OPERATION_STATUSES,
  OPERATION_TYPES,
  SYNC_STATUSES,
  TABLE_NAMES,
  getActiveDatabase,
  getActiveDatabaseUserId
} from "./schema.js";

const ENTITY_ORDER = Object.freeze({
  userPreferences: 1,
  account: 2,
  budget: 3,
  savingsGoal: 3,
  investment: 3,
  liability: 3,
  recurringTransaction: 4,
  transaction: 5,
  liabilityPayment: 6
});

const ENTITY_TO_REPO_KEY = Object.freeze({
  account: "accounts",
  transaction: "transactions",
  budget: "budgets",
  savingsGoal: "savingsGoals",
  recurringTransaction: "recurringTransactions",
  investment: "investments",
  liability: "liabilities",
  userPreferences: "userPreferences"
});

const PULL_CURSOR_KEY = "global_pull_cursor";
export const MAX_SYNC_RETRIES = 5;
const activeSyncLocks = new Map();
const userSyncEpochs = new Map();

export function getUserSyncEpoch(userId) {
  return userSyncEpochs.get(userId) ?? 0;
}

/**
 * Invalidates any in-flight sync run belonging to `userId` (called on logout or
 * account switch) so stale responses never mutate another user's session state.
 */
export function abortUserSync(userId) {
  if (!userId) return;
  userSyncEpochs.set(userId, getUserSyncEpoch(userId) + 1);
}

/**
 * Resets any operations left stuck in `in_flight` (e.g. after tab kill or
 * browser crash mid-sync) back to `pending` so no financial change is ever lost.
 */
export async function recoverInterruptedOperations(repos) {
  const stuck = await repos.pendingOperations.listByStatus(OPERATION_STATUSES.IN_FLIGHT);
  for (const op of stuck) {
    await repos.pendingOperations.markStatus(op.opId, OPERATION_STATUSES.PENDING, {
      lastError: op.lastError ?? "Recovered interrupted synchronization."
    });
  }
  return stuck.length;
}

export function computeBackoffMs(retryCount = 0) {
  const base = 1000;
  const max = 60_000;
  return Math.min(max, base * 2 ** Math.max(0, retryCount));
}

function getRepoForEntity(repos, entityType) {
  const key = ENTITY_TO_REPO_KEY[entityType];
  return key ? repos[key] : null;
}

function sortOperationsByDependency(ops) {
  return [...ops].sort((a, b) => {
    const orderDiff = (ENTITY_ORDER[a.entityType] ?? 99) - (ENTITY_ORDER[b.entityType] ?? 99);
    if (orderDiff !== 0) return orderDiff;
    return String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? ""));
  });
}

async function buildServerIdMap(repos) {
  const map = {};
  for (const entityType of Object.keys(ENTITY_TO_REPO_KEY)) {
    const repo = getRepoForEntity(repos, entityType);
    if (!repo) continue;
    const rows = await repo.list({ includeDeleted: true });
    for (const row of rows) {
      if (row.localId && row.serverId) {
        map[row.localId] = row.serverId;
      }
    }
  }
  return map;
}

/**
 * Uploads queued pending operations in dependency-safe order.
 * Never silently discards failed operations.
 */
export async function pushPendingOperations(
  repos,
  { fetchJson, getCsrfToken, isCancelled = () => false }
) {
  await recoverInterruptedOperations(repos);
  const pending = await repos.pendingOperations.listByStatus(OPERATION_STATUSES.PENDING);
  if (pending.length === 0) {
    return { pushed: 0, synced: 0, failed: 0, conflicts: 0, retryable: 0 };
  }

  const ordered = sortOperationsByDependency(pending);
  const serverIdMap = await buildServerIdMap(repos);
  const wireOps = [];

  for (const op of ordered) {
    const repo = getRepoForEntity(repos, op.entityType);
    const localRec = repo
      ? await repo.getByLocalId(op.localId, { includeDeleted: true })
      : null;

    wireOps.push({
      opId: op.opId,
      entityType: op.entityType,
      localId: op.localId,
      serverId: op.serverId ?? serverIdMap[op.localId] ?? localRec?.serverId ?? null,
      operation: op.operation,
      clientRequestId: op.clientRequestId ?? null,
      expectedServerUpdatedAt: localRec?.serverUpdatedAt ?? null,
      payload: op.payload ?? {}
    });
    await repos.pendingOperations.markStatus(op.opId, OPERATION_STATUSES.IN_FLIGHT);
  }

  let res;
  try {
    const token = await getCsrfToken();
    res = await fetchJson(API_ROUTES.SYNC_PUSH, {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: token },
      body: JSON.stringify({ operations: wireOps, serverIdMap })
    });
  } catch (err) {
    // Restore in_flight ops safely back to pending so no local change is lost.
    if (!isCancelled()) {
      for (const op of ordered) {
        const nextRetry = (op.retryCount ?? 0) + 1;
        const status =
          err?.status === 401 || nextRetry < MAX_SYNC_RETRIES
            ? OPERATION_STATUSES.PENDING
            : OPERATION_STATUSES.FAILED;
        await repos.pendingOperations.markStatus(op.opId, status, {
          lastError: err instanceof Error ? err.message : "Network sync error.",
          incrementRetry: err?.status !== 401
        }).catch(() => {});
      }
    }
    throw err;
  }

  if (isCancelled()) {
    // Session ended mid-request; do not mutate local state for the logged-out user.
    return { pushed: ordered.length, synced: 0, failed: 0, conflicts: 0, retryable: 0, aborted: true };
  }

  const results = res?.results ?? [];
  let synced = 0;
  let failed = 0;
  let conflicts = 0;
  let retryable = 0;

  for (const result of results) {
    const op = ordered.find((item) => item.opId === result.opId);
    if (!op) continue;
    const repo = getRepoForEntity(repos, result.entityType ?? op.entityType);

    if (result.status === "synced" || result.status === "duplicate") {
      synced += 1;
      await repos.pendingOperations.markStatus(op.opId, OPERATION_STATUSES.SYNCED);
      if (result.serverId) {
        await repos.idMappings.map(
          result.entityType ?? op.entityType,
          op.localId,
          result.serverId
        );
      }
      if (repo && result.serverRecord) {
        await repo.upsertFromServer(result.serverRecord, { localId: op.localId });
      }
    } else if (result.status === "conflict") {
      conflicts += 1;
      const localVersion = repo
        ? await repo.getByLocalId(op.localId, { includeDeleted: true })
        : op.payload;
      await repos.pendingOperations.markStatus(op.opId, OPERATION_STATUSES.CONFLICT, {
        lastError: result.message ?? "Conflict detected."
      });
      await repos.syncConflicts.create({
        entityType: op.entityType,
        localId: op.localId,
        serverId: result.serverId ?? null,
        localVersion,
        serverVersion: result.serverRecord,
        message: result.message
      });
      if (repo && localVersion) {
        await repo.updateLocal(op.localId, {
          syncStatus: SYNC_STATUSES.CONFLICT
        });
      }
    } else if (result.retryable && (op.retryCount ?? 0) + 1 < MAX_SYNC_RETRIES) {
      retryable += 1;
      await repos.pendingOperations.markStatus(op.opId, OPERATION_STATUSES.PENDING, {
        lastError: result.message ?? "Temporary sync error.",
        incrementRetry: true
      });
    } else {
      failed += 1;
      await repos.pendingOperations.markStatus(op.opId, OPERATION_STATUSES.FAILED, {
        lastError: result.message ?? "Sync failed after retry limit.",
        incrementRetry: true
      });
    }
  }

  return { pushed: ordered.length, synced, failed, conflicts, retryable };
}

/**
 * Pulls incremental server changes and merges atomically into IndexedDB.
 * Never overwrites unsynced local records — creates a conflict record instead.
 */
export async function pullServerChanges(
  repos,
  { fetchJson, isCancelled = () => false }
) {
  const meta = await repos.syncMetadata.get(PULL_CURSOR_KEY);
  const since = meta?.cursor ?? null;
  const suffix = since ? `?since=${encodeURIComponent(since)}` : "";
  const data = await fetchJson(`${API_ROUTES.SYNC_CHANGES}${suffix}`, {
    method: "GET"
  });

  if (isCancelled()) {
    return { applied: 0, conflicts: 0, cursor: since, aborted: true };
  }

  const changes = data?.changes ?? {};
  let applied = 0;
  let conflicts = 0;

  const mergeList = async (entityType, items = []) => {
    const repo = getRepoForEntity(repos, entityType);
    if (!repo || !Array.isArray(items) || items.length === 0) return;
    for (const serverItem of items) {
      if (!serverItem?.id) continue;
      const existing = await repo.getByServerId(serverItem.id, {
        includeDeleted: true
      });
      if (
        existing &&
        existing.syncStatus &&
        existing.syncStatus !== SYNC_STATUSES.SYNCED &&
        existing.syncStatus !== SYNC_STATUSES.CONFLICT
      ) {
        const serverMs = new Date(serverItem.updatedAt ?? 0).getTime();
        const baseMs = new Date(existing.serverUpdatedAt ?? 0).getTime();
        if (serverMs > baseMs) {
          conflicts += 1;
          await repos.syncConflicts.create({
            entityType,
            localId: existing.localId,
            serverId: serverItem.id,
            localVersion: existing,
            serverVersion: serverItem,
            message: "Server version changed while local edits were pending."
          });
          await repo.updateLocal(existing.localId, {
            syncStatus: SYNC_STATUSES.CONFLICT
          });
        }
        continue;
      }
      await repo.upsertFromServer(serverItem);
      applied += 1;
    }
  };

  await mergeList("account", changes.accounts);
  await mergeList("transaction", changes.transactions);
  await mergeList("budget", changes.budgets);
  await mergeList("savingsGoal", changes.savingsGoals);
  await mergeList("recurringTransaction", changes.recurringTransactions);
  await mergeList("investment", changes.investments);
  await mergeList("liability", changes.liabilities);
  if (changes.preferences) {
    await mergeList("userPreferences", [changes.preferences]);
  }

  const nextCursor = data?.cursor ?? data?.serverTime ?? new Date().toISOString();
  await repos.syncMetadata.set(PULL_CURSOR_KEY, {
    entityType: "global",
    cursor: nextCursor,
    lastSyncedAt: nextCursor,
    status: conflicts > 0 ? "conflict" : "synced"
  });

  return { applied, conflicts, cursor: nextCursor };
}

/**
 * Single-flight bidirectional sync (push pending ops, then pull incremental server changes).
 * Prevents concurrent sync runs for the same userId.
 */
export async function runBidirectionalSync(
  userId,
  { repos, fetchJson, getCsrfToken } = {}
) {
  if (!userId) {
    throw new Error("Authenticated userId is required for sync.");
  }
  if (activeSyncLocks.has(userId)) {
    return activeSyncLocks.get(userId);
  }

  const resolvedRepos = (() => {
    if (repos) return repos;
    const db = getActiveDatabase();
    const activeUid = getActiveDatabaseUserId();
    if (!db || !db.isOpen() || activeUid !== userId) return null;
    return createLocalRepositories(db, userId);
  })();

  if (!resolvedRepos) {
    return { skipped: true, reason: "Local database not open for user." };
  }

  const startEpoch = getUserSyncEpoch(userId);
  const isCancelled = () => getUserSyncEpoch(userId) !== startEpoch;

  const promise = (async () => {
    const pushResult = await pushPendingOperations(resolvedRepos, {
      fetchJson,
      getCsrfToken,
      isCancelled
    });
    if (isCancelled() || pushResult.aborted) {
      return { skipped: true, aborted: true, reason: "Session ended during sync." };
    }
    const pullResult = await pullServerChanges(resolvedRepos, {
      fetchJson,
      isCancelled
    });
    if (isCancelled() || pullResult.aborted) {
      return { skipped: true, aborted: true, reason: "Session ended during sync." };
    }
    const pendingCount = await resolvedRepos.pendingOperations.countPending();
    const conflictCount = await resolvedRepos.syncConflicts.countUnresolved();
    return {
      skipped: false,
      push: pushResult,
      pull: pullResult,
      pendingCount,
      conflictCount,
      syncedAt: pullResult.cursor
    };
  })().finally(() => {
    activeSyncLocks.delete(userId);
  });

  activeSyncLocks.set(userId, promise);
  return promise;
}

/**
 * Resolves a stored sync conflict safely using either the local or server version.
 */
export async function resolveSyncConflict(repos, conflictId, choice) {
  const conflict = await repos.syncConflicts.getById(conflictId);
  if (!conflict) {
    throw new Error("Conflict record not found.");
  }
  const repo = getRepoForEntity(repos, conflict.entityType);
  if (!repo) {
    throw new Error(`Unsupported conflict entity: ${conflict.entityType}`);
  }

  if (choice === "keep_server") {
    await repo.upsertFromServer(conflict.serverVersion, {
      localId: conflict.localId
    });
    await repos.syncConflicts.markResolved(conflictId, "keep_server");
    return { conflictId, resolution: "keep_server" };
  }

  if (choice === "keep_local") {
    const serverUpdatedAt = conflict.serverVersion?.updatedAt ?? null;
    const patch = { ...(conflict.localVersion ?? {}) };
    delete patch.localId;
    delete patch.serverId;
    delete patch.userId;
    delete patch.syncStatus;
    delete patch.createdAt;
    delete patch.updatedAt;
    delete patch.serverUpdatedAt;

    await repo.updateLocal(conflict.localId, {
      ...patch,
      serverUpdatedAt,
      syncStatus: SYNC_STATUSES.PENDING_UPDATE
    });
    await repos.pendingOperations.enqueue({
      entityType: conflict.entityType,
      localId: conflict.localId,
      serverId: conflict.serverId ?? conflict.serverVersion?.id ?? null,
      operation: OPERATION_TYPES.UPDATE,
      payload: patch
    });
    await repos.syncConflicts.markResolved(conflictId, "keep_local");
    return { conflictId, resolution: "keep_local" };
  }

  throw new Error(`Unknown conflict resolution choice: ${choice}`);
}

export function tryRegisterBackgroundSync() {
  if (
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator)
  ) {
    return;
  }
  navigator.serviceWorker.ready
    .then((reg) => {
      if ("sync" in reg) {
        return reg.sync.register("myfinance-sync");
      }
      return undefined;
    })
    .catch(() => {
      // Foreground sync handles correctness when Background Sync is unsupported.
    });
}
