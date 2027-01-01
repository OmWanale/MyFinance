import { API_ROUTES } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  cacheServerSnapshot,
  getActiveLocalRepos,
  hasPendingEntityOps,
  isBrowserOffline,
  isNetworkError,
  readOfflineDashboard
} from "@/lib/local-db/index.js";

export async function fetchDashboardOverview(query = {}, signal) {
  const params = new URLSearchParams();
  if (query.preset) params.set("preset", query.preset);
  if (query.preset === "custom") {
    if (query.startDate) params.set("startDate", query.startDate);
    if (query.endDate) params.set("endDate", query.endDate);
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const repos = getActiveLocalRepos();

  if (
    repos &&
    (isBrowserOffline() ||
      (await hasPendingEntityOps(repos, ["account", "transaction", "budget"])))
  ) {
    return readOfflineDashboard(repos, query);
  }

  try {
    const data = await requestJson(`${API_ROUTES.DASHBOARD_OVERVIEW}${suffix}`, {
      method: "GET",
      signal
    });
    if (repos) {
      await Promise.allSettled([
        cacheServerSnapshot(repos.accounts, repos.syncMetadata, "accounts", data.accounts ?? []),
        cacheServerSnapshot(repos.transactions, null, "transactions", data.recentTransactions ?? []),
        cacheServerSnapshot(repos.budgets, repos.syncMetadata, "budgets", data.budgetOverview?.items ?? [])
      ]);
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readOfflineDashboard(repos, query);
    }
    throw error;
  }
}
