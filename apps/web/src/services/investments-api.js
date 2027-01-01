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
  readOfflineInvestments,
  readOfflineNetWorth,
  updateOfflineRecord
} from "@/lib/local-db/index.js";

export async function listInvestments(signal) {
  const repos = getActiveLocalRepos();
  if (repos && (isBrowserOffline() || (await hasPendingEntityOps(repos, ["investment"])))) {
    return readOfflineInvestments(repos);
  }
  try {
    const data = await requestJson(API_ROUTES.INVESTMENTS, {
      method: "GET",
      signal
    });
    if (repos && Array.isArray(data?.items)) {
      await cacheServerSnapshot(
        repos.investments,
        repos.syncMetadata,
        "investments",
        data.items
      ).catch(() => {});
      const items = await mergeLocalPendingIntoServerList(repos.investments, data.items);
      return { ...data, items };
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readOfflineInvestments(repos);
    }
    throw error;
  }
}

export async function getNetWorth(signal) {
  const repos = getActiveLocalRepos();
  if (
    repos &&
    (isBrowserOffline() ||
      (await hasPendingEntityOps(repos, ["account", "transaction", "investment", "liability"])))
  ) {
    return readOfflineNetWorth(repos);
  }
  try {
    return await requestJson(API_ROUTES.NET_WORTH, {
      method: "GET",
      signal
    });
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readOfflineNetWorth(repos);
    }
    throw error;
  }
}

export async function createInvestment(payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return createOfflineRecord(repos.investments, {
      ...payload,
      isArchived: false,
      valuations: [
        {
          valuePaise: payload.currentValuePaise,
          valuationDate: payload.purchaseDate
        }
      ]
    });
  }
  const data = await requestJson(API_ROUTES.INVESTMENTS, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data?.investment ?? data;
}

export async function updateInvestment(investmentId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return updateOfflineRecord(repos.investments, investmentId, payload);
  }
  const data = await requestJson(
    `${API_ROUTES.INVESTMENTS}/${encodeURIComponent(investmentId)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data?.investment ?? data;
}

export async function deleteInvestment(investmentId, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return deleteOfflineRecord(repos.investments, investmentId);
  }
  return requestJson(
    `${API_ROUTES.INVESTMENTS}/${encodeURIComponent(investmentId)}`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
}
