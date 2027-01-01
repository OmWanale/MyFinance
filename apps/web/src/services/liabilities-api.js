import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  cacheServerSnapshot,
  createOfflineRecord,
  deleteOfflineRecord,
  getActiveLocalRepos,
  isBrowserOffline,
  isNetworkError,
  readOfflineLiabilities,
  recordOfflineLiabilityPayment,
  updateOfflineRecord
} from "@/lib/local-db/index.js";

export async function listLiabilities(signal) {
  const repos = getActiveLocalRepos();
  if (repos && isBrowserOffline()) {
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
  if (repos && isBrowserOffline()) {
    return createOfflineRecord(repos.liabilities, {
      ...payload,
      isArchived: false,
      payments: []
    });
  }
  try {
    const data = await requestJson(API_ROUTES.LIABILITIES, {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    });
    const record = data?.liability ?? data;
    if (repos && record?.id) {
      await repos.liabilities.upsertFromServer(record).catch(() => {});
    }
    return record;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return createOfflineRecord(repos.liabilities, {
        ...payload,
        isArchived: false,
        payments: []
      });
    }
    throw error;
  }
}

export async function updateLiability(liabilityId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  try {
    const data = await requestJson(
      `${API_ROUTES.LIABILITIES}/${encodeURIComponent(liabilityId)}`,
      {
        method: "PATCH",
        headers: { [CSRF_HEADER_NAME]: csrfToken },
        body: JSON.stringify(payload)
      }
    );
    const record = data?.liability ?? data;
    if (repos && record?.id) {
      await repos.liabilities.upsertFromServer(record).catch(() => {});
    }
    return record;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return updateOfflineRecord(repos.liabilities, liabilityId, payload);
    }
    throw error;
  }
}

export async function deleteLiability(liabilityId, csrfToken) {
  const repos = getActiveLocalRepos();
  try {
    const data = await requestJson(
      `${API_ROUTES.LIABILITIES}/${encodeURIComponent(liabilityId)}`,
      {
        method: "DELETE",
        headers: { [CSRF_HEADER_NAME]: csrfToken }
      }
    );
    if (repos) {
      const local =
        (await repos.liabilities.getByLocalId(liabilityId)) ??
        (await repos.liabilities.getByServerId(liabilityId));
      if (local) {
        await repos.liabilities.softDeleteLocal(local.localId).catch(() => {});
      }
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return deleteOfflineRecord(repos.liabilities, liabilityId);
    }
    throw error;
  }
}

export async function recordLiabilityPayment(liabilityId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos && isBrowserOffline()) {
    return recordOfflineLiabilityPayment(repos, liabilityId, payload);
  }
  try {
    const data = await requestJson(
      `${API_ROUTES.LIABILITIES}/${encodeURIComponent(liabilityId)}/payments`,
      {
        method: "POST",
        headers: { [CSRF_HEADER_NAME]: csrfToken },
        body: JSON.stringify(payload)
      }
    );
    const record = data?.liability;
    if (repos && record?.id) {
      await repos.liabilities.upsertFromServer(record).catch(() => {});
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return recordOfflineLiabilityPayment(repos, liabilityId, payload);
    }
    throw error;
  }
}
