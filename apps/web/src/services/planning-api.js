import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  cacheServerSnapshot,
  createOfflineRecord,
  deleteOfflineRecord,
  getActiveLocalRepos,
  hasPendingEntityOps,
  isBrowserOffline,
  isNetworkError,
  mergeLocalPendingIntoServerList,
  updateOfflineRecord
} from "@/lib/local-db/index.js";

async function readLocalSavingsGoalsSummary(repos) {
  const items = (await repos.savingsGoals.list()).map((g) => ({
    ...g,
    id: g.id ?? g.serverId ?? g.localId
  }));
  let totalTarget = 0n;
  let totalSaved = 0n;
  for (const g of items) {
    if (g.status === "ARCHIVED") continue;
    totalTarget += BigInt(g.targetAmountPaise ?? "0");
    totalSaved += BigInt(g.savedAmountPaise ?? "0");
  }
  return {
    items,
    summary: {
      activeCount: items.filter((g) => g.status === "ACTIVE").length,
      completedCount: items.filter((g) => g.status === "COMPLETED").length,
      archivedCount: items.filter((g) => g.status === "ARCHIVED").length,
      totalTargetPaise: totalTarget.toString(),
      totalSavedPaise: totalSaved.toString(),
      totalRemainingPaise: (totalTarget > totalSaved ? totalTarget - totalSaved : 0n).toString()
    },
    source: "local-indexeddb"
  };
}

async function readLocalRecurringSummary(repos) {
  const items = (await repos.recurringTransactions.list()).map((r) => ({
    ...r,
    id: r.id ?? r.serverId ?? r.localId
  }));
  return {
    items,
    summary: {
      activeCount: items.filter((i) => i.status === "ACTIVE").length,
      pausedCount: items.filter((i) => i.status === "PAUSED").length,
      cancelledCount: items.filter((i) => i.status === "CANCELLED").length,
      dueCount: 0
    },
    source: "local-indexeddb"
  };
}

// ---- Savings Goals ----
export async function listSavingsGoals({ includeArchived = true, signal } = {}) {
  const qs = includeArchived ? "" : "?includeArchived=false";
  const repos = getActiveLocalRepos();
  if (repos && (isBrowserOffline() || (await hasPendingEntityOps(repos, ["savingsGoal"])))) {
    return readLocalSavingsGoalsSummary(repos);
  }
  try {
    const data = await requestJson(`${API_ROUTES.SAVINGS_GOALS}${qs}`, { method: "GET", signal });
    if (repos) {
      await cacheServerSnapshot(
        repos.savingsGoals,
        repos.syncMetadata,
        "savingsGoals",
        data.items
      ).catch(() => {});
      const items = await mergeLocalPendingIntoServerList(repos.savingsGoals, data.items);
      return { ...data, items };
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readLocalSavingsGoalsSummary(repos);
    }
    throw error;
  }
}

export async function getSavingsGoal(goalId, signal) {
  const repos = getActiveLocalRepos();
  if (repos && isBrowserOffline()) {
    const local =
      (await repos.savingsGoals.getByLocalId(goalId)) ??
      (await repos.savingsGoals.getByServerId(goalId));
    if (local) return { ...local, id: local.id ?? local.serverId ?? local.localId };
  }
  try {
    const data = await requestJson(
      `${API_ROUTES.SAVINGS_GOALS}/${encodeURIComponent(goalId)}`,
      { method: "GET", signal }
    );
    if (repos && data?.goal) {
      await cacheServerSnapshot(repos.savingsGoals, null, "savingsGoals", [data.goal]).catch(() => {});
    }
    return data.goal;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      const local =
        (await repos.savingsGoals.getByLocalId(goalId)) ??
        (await repos.savingsGoals.getByServerId(goalId));
      if (local) return { ...local, id: local.id ?? local.serverId ?? local.localId };
    }
    throw error;
  }
}

export async function createSavingsGoal(payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return createOfflineRecord(repos.savingsGoals, {
      ...payload,
      savedAmountPaise: "0",
      remainingAmountPaise: payload.targetAmountPaise,
      percentageDisplay: "0.0%",
      progressBarPercent: 0,
      status: "ACTIVE",
      entries: [],
      timeline: []
    });
  }
  const data = await requestJson(API_ROUTES.SAVINGS_GOALS, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.goal;
}

export async function updateSavingsGoal(goalId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return updateOfflineRecord(repos.savingsGoals, goalId, payload);
  }
  const data = await requestJson(
    `${API_ROUTES.SAVINGS_GOALS}/${encodeURIComponent(goalId)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.goal;
}

export async function archiveSavingsGoal(goalId, csrfToken, { permanent = false } = {}) {
  const qs = permanent ? "?permanent=true" : "";
  const repos = getActiveLocalRepos();
  if (repos) {
    if (permanent) return deleteOfflineRecord(repos.savingsGoals, goalId);
    return updateOfflineRecord(repos.savingsGoals, goalId, { status: "ARCHIVED" });
  }
  return requestJson(
    `${API_ROUTES.SAVINGS_GOALS}/${encodeURIComponent(goalId)}${qs}`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
}

export async function recordGoalEntry(goalId, payload, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.SAVINGS_GOALS}/${encodeURIComponent(goalId)}/entries`,
    {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  const repos = getActiveLocalRepos();
  if (repos && data?.goal) {
    await repos.savingsGoals.upsertFromServer(data.goal).catch(() => {});
  }
  return data.goal;
}

// ---- Recurring Transactions ----
export async function listRecurringSchedules(signal) {
  const repos = getActiveLocalRepos();
  if (
    repos &&
    (isBrowserOffline() || (await hasPendingEntityOps(repos, ["recurringTransaction"])))
  ) {
    return readLocalRecurringSummary(repos);
  }
  try {
    const data = await requestJson(API_ROUTES.RECURRING, { method: "GET", signal });
    if (repos) {
      await cacheServerSnapshot(
        repos.recurringTransactions,
        repos.syncMetadata,
        "recurringTransactions",
        data.items
      ).catch(() => {});
      const items = await mergeLocalPendingIntoServerList(
        repos.recurringTransactions,
        data.items
      );
      return { ...data, items };
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readLocalRecurringSummary(repos);
    }
    throw error;
  }
}

export async function createRecurringSchedule(payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return createOfflineRecord(repos.recurringTransactions, {
      ...payload,
      nextOccurrenceDate: payload.startDate,
      status: "ACTIVE"
    });
  }
  const data = await requestJson(API_ROUTES.RECURRING, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.schedule;
}

export async function updateRecurringSchedule(id, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return updateOfflineRecord(repos.recurringTransactions, id, payload);
  }
  const data = await requestJson(
    `${API_ROUTES.RECURRING}/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.schedule;
}

export async function cancelRecurringSchedule(id, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return updateOfflineRecord(repos.recurringTransactions, id, { status: "CANCELLED" });
  }
  return requestJson(`${API_ROUTES.RECURRING}/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { [CSRF_HEADER_NAME]: csrfToken }
  });
}

export async function skipRecurringOccurrence(id, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.RECURRING}/${encodeURIComponent(id)}/skip`,
    {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
  return data.schedule;
}

export async function processDueRecurring(csrfToken, asOfDate) {
  return requestJson(`${API_ROUTES.RECURRING}/process-due`, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(asOfDate ? { asOfDate } : {})
  });
}
