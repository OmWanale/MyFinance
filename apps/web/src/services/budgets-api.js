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
  readOfflineBudgets,
  updateOfflineRecord
} from "@/lib/local-db/index.js";

export async function listBudgets({ includeArchived = true, signal } = {}) {
  const params = new URLSearchParams();
  if (!includeArchived) params.set("includeArchived", "false");
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const repos = getActiveLocalRepos();

  if (repos && (isBrowserOffline() || (await hasPendingEntityOps(repos, ["budget", "transaction"])))) {
    return readOfflineBudgets(repos);
  }

  try {
    const data = await requestJson(`${API_ROUTES.BUDGETS}${suffix}`, {
      method: "GET",
      signal
    });
    if (repos) {
      await cacheServerSnapshot(
        repos.budgets,
        repos.syncMetadata,
        "budgets",
        data.items
      ).catch(() => {});
      const items = await mergeLocalPendingIntoServerList(repos.budgets, data.items);
      return { ...data, items };
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readOfflineBudgets(repos);
    }
    throw error;
  }
}

export async function getBudgetDetails(budgetId, signal) {
  const repos = getActiveLocalRepos();
  try {
    const data = await requestJson(`${API_ROUTES.BUDGETS}/${encodeURIComponent(budgetId)}`, {
      method: "GET",
      signal
    });
    if (repos && data?.budget) {
      await cacheServerSnapshot(repos.budgets, null, "budgets", [data.budget]).catch(() => {});
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      const local =
        (await repos.budgets.getByLocalId(budgetId)) ??
        (await repos.budgets.getByServerId(budgetId));
      if (local) return { budget: { ...local, id: local.id ?? local.serverId ?? local.localId }, source: "local-indexeddb" };
    }
    throw error;
  }
}

export async function createBudget(payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return createOfflineRecord(repos.budgets, {
      ...payload,
      isArchived: false
    });
  }
  const data = await requestJson(API_ROUTES.BUDGETS, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.budget;
}

export async function updateBudget(budgetId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return updateOfflineRecord(repos.budgets, budgetId, payload);
  }
  const data = await requestJson(
    `${API_ROUTES.BUDGETS}/${encodeURIComponent(budgetId)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.budget;
}

export async function archiveBudget(budgetId, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return updateOfflineRecord(repos.budgets, budgetId, { isArchived: true });
  }
  return requestJson(`${API_ROUTES.BUDGETS}/${encodeURIComponent(budgetId)}`, {
    method: "DELETE",
    headers: { [CSRF_HEADER_NAME]: csrfToken }
  });
}

export async function deleteArchivedBudget(budgetId, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return deleteOfflineRecord(repos.budgets, budgetId);
  }
  return requestJson(
    `${API_ROUTES.BUDGETS}/${encodeURIComponent(budgetId)}?permanent=true`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
}
