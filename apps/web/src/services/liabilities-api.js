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
  readOfflineLiabilities,
  recordOfflineLiabilityPayment,
  updateOfflineRecord
} from "@/lib/local-db/index.js";

export async function listLiabilities(signal) {
  const repos = getActiveLocalRepos();
  if (
    repos &&
    (isBrowserOffline() ||
      (await hasPendingEntityOps(repos, ["liability", "liabilityPayment"])))
  ) {
    return readOfflineLiabilities(repos);
  }
  try {
    const data = await requestJson(API_ROUTES.LIABILITIES, {
      method: "GET",
      signal
    });
    if (repos && Array.isArray(data?.items)) {
      await cacheServerSnapshot(
        repos.liabilities,
        repos.syncMetadata,
        "liabilities",
        data.items
      ).catch(() => {});
      const items = await mergeLocalPendingIntoServerList(repos.liabilities, data.items);
      return { ...data, items };
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readOfflineLiabilities(repos);
    }
    throw error;
  }
}

export async function createLiability(payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return createOfflineRecord(repos.liabilities, {
      ...payload,
      isArchived: false,
      payments: []
    });
  }
  const data = await requestJson(API_ROUTES.LIABILITIES, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data?.liability ?? data;
}

export async function updateLiability(liabilityId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return updateOfflineRecord(repos.liabilities, liabilityId, payload);
  }
  const data = await requestJson(
    `${API_ROUTES.LIABILITIES}/${encodeURIComponent(liabilityId)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data?.liability ?? data;
}

export async function deleteLiability(liabilityId, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return deleteOfflineRecord(repos.liabilities, liabilityId);
  }
  return requestJson(
    `${API_ROUTES.LIABILITIES}/${encodeURIComponent(liabilityId)}`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
}

export async function recordLiabilityPayment(liabilityId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return recordOfflineLiabilityPayment(repos, liabilityId, payload);
  }
  return requestJson(
    `${API_ROUTES.LIABILITIES}/${encodeURIComponent(liabilityId)}/payments`,
    {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
}
