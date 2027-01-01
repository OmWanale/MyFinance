import {
  computeLocalAccountBalance,
  computeLocalAnalyticsReport,
  computeLocalBudgetMetrics,
  computeLocalDashboardOverview,
  computeLocalInvestmentsOverview,
  computeLocalLiabilitiesOverview,
  computeLocalNetWorth
} from "./calculators.js";
import { createLocalRepositories } from "./repositories.js";
import {
  OPERATION_TYPES,
  SYNC_STATUSES,
  TABLE_NAMES,
  createLocalId,
  getActiveDatabase,
  getActiveDatabaseUserId
} from "./schema.js";

/**
 * Returns true when the browser explicitly reports offline connectivity.
 * Used to short-circuit form submissions directly to IndexedDB without
 * firing doomed network requests. Still paired with `isNetworkError()` for
 * flaky connections where navigator.onLine stays true.
 */
export function isBrowserOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * Returns true if an error represents offline/network unreachability
 * (as opposed to a 4xx validation/auth error from the backend).
 */
export function isNetworkError(error) {
  if (isBrowserOffline()) {
    return true;
  }
  if (!error) return false;
  if (typeof error.status === "number" && error.status >= 400 && error.status < 600) {
    return false;
  }
  return error.name === "TypeError" || /failed to fetch|network/i.test(String(error.message ?? ""));
}

export function getActiveLocalRepos() {
  const db = getActiveDatabase();
  const userId = getActiveDatabaseUserId();
  if (!db || !userId || !db.isOpen()) return null;
  return createLocalRepositories(db, userId);
}

/**
 * Safely mirrors authoritative server items into IndexedDB WITHOUT ever
 * overwriting or discarding records that have unsynced local pending changes.
 */
export async function cacheServerSnapshot(repo, metadataRepo, metadataKey, serverItems = []) {
  if (!repo || !Array.isArray(serverItems)) return;
  for (const item of serverItems) {
    const serverId = item?.id ?? item?.serverId;
    if (!serverId) continue;
    const existing = await repo.getByServerId(serverId, { includeDeleted: true });
    if (
      existing &&
      existing.syncStatus &&
      existing.syncStatus !== SYNC_STATUSES.SYNCED
    ) {
      // Preserve unsynced local modification until Phase 4 sync engine runs.
      continue;
    }
    await repo.upsertFromServer(item);
  }
  if (metadataRepo) {
    await metadataRepo.set(metadataKey, {
      entityType: metadataKey,
      lastSyncedAt: new Date().toISOString(),
      status: "cached"
    });
  }
}

/**
 * Merges unsynced local pending rows into an authoritative server list so
 * newly created/edited/deleted records from instant local-first saves never
 * flicker away while their background sync push is still in flight.
 */
export async function mergeLocalPendingIntoServerList(repo, serverItems = []) {
  if (!repo || !Array.isArray(serverItems)) return serverItems;
  const localRows = await repo.list({ includeDeleted: true });
  const pendingRows = localRows.filter(
    (r) => r.syncStatus && r.syncStatus !== SYNC_STATUSES.SYNCED
  );
  if (pendingRows.length === 0) return serverItems;

  const pendingByServerId = new Map();
  const pendingCreates = [];
  for (const row of pendingRows) {
    if (row.serverId) {
      pendingByServerId.set(row.serverId, row);
    } else if (row.syncStatus !== SYNC_STATUSES.PENDING_DELETE && !row.deletedAt) {
      pendingCreates.push({ ...row, id: row.id ?? row.localId });
    }
  }

  const merged = [];
  for (const serverItem of serverItems) {
    const serverId = serverItem?.id ?? serverItem?.serverId;
    const pending = serverId ? pendingByServerId.get(serverId) : null;
    if (pending) {
      if (pending.syncStatus === SYNC_STATUSES.PENDING_DELETE || pending.deletedAt) {
        continue;
      }
      merged.push({ ...serverItem, ...pending, id: serverId });
    } else {
      merged.push(serverItem);
    }
  }

  return [...pendingCreates, ...merged];
}

/**
 * Returns true if any queued pending operation targets the given entity type(s).
 * Lets post-save refreshes read immediately from Dexie with exact BigInt totals
 * instead of firing a slow redundant GET before background sync finishes.
 */
export async function hasPendingEntityOps(repos, entityTypes = []) {
  if (!repos || !Array.isArray(entityTypes) || entityTypes.length === 0) return false;
  const pending = await repos.pendingOperations.listByStatus("pending");
  if (pending.length === 0) return false;
  const set = new Set(entityTypes);
  return pending.some((op) => set.has(op.entityType));
}

export async function readOfflineAccounts(repos) {
  const [accounts, transactions] = await Promise.all([
    repos.accounts.list(),
    repos.transactions.list()
  ]);
  const items = accounts.map((acc) => {
    const bal = computeLocalAccountBalance(acc, transactions);
    return {
      ...acc,
      id: acc.id ?? acc.serverId ?? acc.localId,
      currentBalancePaise: bal.currentBalancePaise.toString()
    };
  });
  let totalBalancePaise = 0n;
  for (const a of items) {
    if (!a.isArchived) totalBalancePaise += BigInt(a.currentBalancePaise);
  }
  return {
    items,
    summary: {
      totalBalancePaise: totalBalancePaise.toString(),
      activeCount: items.filter((a) => !a.isArchived).length,
      archivedCount: items.filter((a) => a.isArchived).length
    },
    source: "local-indexeddb"
  };
}

export async function readOfflineTransactions(repos, query = {}) {
  const all = await repos.transactions.list();
  const filtered = all.filter((tx) => {
    if (query.type && tx.type !== query.type) return false;
    if (query.accountId && tx.accountId !== query.accountId && tx.accountLocalId !== query.accountId && tx.toAccountId !== query.accountId) return false;
    if (query.categoryId && tx.categoryId !== query.categoryId) return false;
    if (query.startDate && String(tx.date) < query.startDate) return false;
    if (query.endDate && String(tx.date) > query.endDate) return false;
    if (query.search) {
      const q = query.search.toLowerCase();
      const hay = `${tx.description ?? ""} ${tx.notes ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorted = filtered.sort((a, b) =>
    String(b.date ?? "").localeCompare(String(a.date ?? ""))
  );

  let incomePaise = 0n;
  let expensePaise = 0n;
  for (const tx of sorted) {
    if (tx.type === "INCOME") incomePaise += BigInt(tx.amountPaise ?? "0");
    if (tx.type === "EXPENSE") expensePaise += BigInt(tx.amountPaise ?? "0");
  }

  return {
    items: sorted.map((t) => ({ ...t, id: t.id ?? t.serverId ?? t.localId })),
    totals: {
      incomePaise: incomePaise.toString(),
      expensePaise: expensePaise.toString()
    },
    pagination: {
      page: 1,
      pageSize: Math.max(sorted.length, 20),
      totalCount: sorted.length,
      totalPages: 1
    },
    source: "local-indexeddb"
  };
}

export async function readOfflineBudgets(repos) {
  const [budgets, transactions] = await Promise.all([
    repos.budgets.list(),
    repos.transactions.list()
  ]);
  const activeExpenses = transactions.filter((t) => t.type === "EXPENSE");
  const items = budgets.map((b) => computeLocalBudgetMetrics(b, activeExpenses));
  return {
    items,
    summary: {
      activeCount: items.filter((b) => !b.isArchived).length,
      exceededCount: items.filter((b) => !b.isArchived && b.status === "EXCEEDED").length,
      nearLimitCount: items.filter((b) => !b.isArchived && b.status === "NEAR_LIMIT").length
    },
    source: "local-indexeddb"
  };
}

export async function readOfflineDashboard(repos, query) {
  const [accounts, transactions, budgets] = await Promise.all([
    repos.accounts.list(),
    repos.transactions.list(),
    repos.budgets.list()
  ]);
  return computeLocalDashboardOverview({ accounts, transactions, budgets }, query);
}

export async function readOfflineAnalytics(repos, query) {
  const [accounts, transactions, budgets] = await Promise.all([
    repos.accounts.list(),
    repos.transactions.list(),
    repos.budgets.list()
  ]);
  return computeLocalAnalyticsReport({ accounts, transactions, budgets }, query);
}

export async function readOfflineNetWorth(repos) {
  const [accounts, transactions, investments, liabilities] = await Promise.all([
    repos.accounts.list(),
    repos.transactions.list(),
    repos.investments.list(),
    repos.liabilities.list()
  ]);
  return {
    ...computeLocalNetWorth({ accounts, transactions, investments, liabilities }),
    source: "local-indexeddb"
  };
}

/**
 * Resolves a record by either localId or serverId inside a local repository.
 */
async function resolveRecord(repo, id) {
  return (await repo.getByLocalId(id)) ?? (await repo.getByServerId(id));
}

export async function createOfflineRecord(repo, payload) {
  const record = await repo.putLocal(
    {
      ...payload,
      syncStatus: SYNC_STATUSES.PENDING_CREATE
    },
    { enqueueOperation: true }
  );
  return {
    ...record,
    id: record.id ?? record.serverId ?? record.localId
  };
}

export async function updateOfflineRecord(repo, id, patch) {
  const existing = await resolveRecord(repo, id);
  if (!existing) {
    throw new Error("Local record not found while offline.");
  }
  const updated = await repo.updateLocal(existing.localId, patch, {
    enqueueOperation: true
  });
  return {
    ...updated,
    id: updated.id ?? updated.serverId ?? updated.localId
  };
}

export async function deleteOfflineRecord(repo, id) {
  const existing = await resolveRecord(repo, id);
  if (!existing) {
    throw new Error("Local record not found while offline.");
  }
  return repo.softDeleteLocal(existing.localId, { enqueueOperation: true });
}

export async function readOfflineInvestments(repos) {
  const investments = await repos.investments.list();
  return {
    ...computeLocalInvestmentsOverview(investments),
    source: "local-indexeddb"
  };
}

export async function readOfflineLiabilities(repos) {
  const liabilities = await repos.liabilities.list();
  return {
    ...computeLocalLiabilitiesOverview(liabilities),
    source: "local-indexeddb"
  };
}

export async function recordOfflineLiabilityPayment(repos, liabilityId, payment) {
  const existing = await resolveRecord(repos.liabilities, liabilityId);
  if (!existing) {
    throw new Error("Liability not found locally while offline.");
  }

  const amt = BigInt(payment.amountPaise ?? "0");
  if (amt <= 0n) {
    throw new Error("Payment amount must be greater than zero.");
  }

  const prevOutstanding = BigInt(existing.outstandingPaise ?? "0");
  const nextOutstanding = prevOutstanding > amt ? prevOutstanding - amt : 0n;
  const localPayment = {
    id: createLocalId("pay"),
    amountPaise: amt.toString(),
    date: payment.date,
    accountId: payment.accountId ?? null,
    notes: payment.notes ?? null,
    createdAt: new Date().toISOString(),
    syncStatus: SYNC_STATUSES.PENDING_CREATE
  };
  const nextPayments = [...(Array.isArray(existing.payments) ? existing.payments : []), localPayment];

  let updated = null;
  await repos.runTransaction(
    [TABLE_NAMES.LIABILITIES, TABLE_NAMES.PENDING_OPERATIONS],
    async () => {
      updated = await repos.liabilities.updateLocal(existing.localId, {
        outstandingPaise: nextOutstanding.toString(),
        payments: nextPayments
      });
      await repos.pendingOperations.enqueue({
        entityType: "liabilityPayment",
        localId: existing.localId,
        serverId: existing.serverId ?? null,
        operation: OPERATION_TYPES.CREATE,
        payload: {
          liabilityId: existing.serverId ?? existing.localId,
          amountPaise: amt.toString(),
          date: payment.date,
          accountId: payment.accountId ?? null
        }
      });
    }
  );

  return {
    ...updated,
    id: updated.id ?? updated.serverId ?? updated.localId,
    payment: localPayment,
    source: "local-indexeddb"
  };
}

export async function readOfflinePreferences(repos) {
  const rows = await repos.userPreferences.list();
  if (!rows.length) return null;
  const pref = rows[0];
  return {
    ...pref,
    id: pref.id ?? pref.serverId ?? pref.localId,
    source: "local-indexeddb"
  };
}

export async function cacheServerPreferences(repos, serverPrefs) {
  if (!repos || !serverPrefs) return null;
  const existingRows = await repos.userPreferences.list();
  const existing = existingRows[0] ?? null;
  if (
    existing &&
    existing.syncStatus &&
    existing.syncStatus !== SYNC_STATUSES.SYNCED
  ) {
    // Preserve unsynced local preference changes until Phase 4 sync runs.
    return existing;
  }
  const serverId = serverPrefs.id ?? serverPrefs.userId ?? existing?.serverId ?? "current";
  return repos.userPreferences.upsertFromServer(
    { ...serverPrefs, id: serverId },
    { localId: existing?.localId }
  );
}

export async function saveOfflinePreferences(repos, patch) {
  const existingRows = await repos.userPreferences.list();
  const existing = existingRows[0] ?? null;
  if (existing) {
    const updated = await repos.userPreferences.updateLocal(
      existing.localId,
      patch,
      { enqueueOperation: true }
    );
    return {
      ...updated,
      id: updated.id ?? updated.serverId ?? updated.localId,
      source: "local-indexeddb"
    };
  }
  const created = await repos.userPreferences.putLocal(
    {
      ...patch,
      syncStatus: SYNC_STATUSES.PENDING_CREATE
    },
    { enqueueOperation: true }
  );
  return {
    ...created,
    id: created.id ?? created.serverId ?? created.localId,
    source: "local-indexeddb"
  };
}
