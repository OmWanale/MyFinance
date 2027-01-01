import { API_ROUTES } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  getActiveLocalRepos,
  hasPendingEntityOps,
  isBrowserOffline,
  isNetworkError,
  readOfflineAnalytics
} from "@/lib/local-db/index.js";

export async function getAnalyticsReport(query = { preset: "this_year" }, signal) {
  const params = new URLSearchParams({ preset: query.preset ?? "this_year" });
  if (query.preset === "custom" && query.startDate && query.endDate) {
    params.set("startDate", query.startDate);
    params.set("endDate", query.endDate);
  }
  const repos = getActiveLocalRepos();

  if (
    repos &&
    (isBrowserOffline() ||
      (await hasPendingEntityOps(repos, ["account", "transaction", "budget"])))
  ) {
    return readOfflineAnalytics(repos, query);
  }

  try {
    return await requestJson(`${API_ROUTES.ANALYTICS_REPORT}?${params.toString()}`, {
      method: "GET",
      signal
    });
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readOfflineAnalytics(repos, query);
    }
    throw error;
  }
}
