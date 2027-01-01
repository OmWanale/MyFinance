import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  cacheServerSnapshot,
  createOfflineRecord,
  deleteOfflineRecord,
  getActiveLocalRepos,
  isBrowserOffline,
  isNetworkError,
  readOfflineInvestments,
  readOfflineNetWorth,
  updateOfflineRecord
} from "@/lib/local-db/index.js";

export async function listInvestments(signal) {
  const repos = getActiveLocalRepos();
  if (repos && isBrowserOffline()) {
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
  if (repos && isBrowserOffline()) {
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
  try {
    const data = await requestJson(API_ROUTES.INVESTMENTS, {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    });
    const record = data?.investment ?? data;
    if (repos && record?.id) {
      await repos.investments.upsertFromServer(record).catch(() => {});
    }
    return record;
  } catch (error) {
    if (repos && isNetworkError(error)) {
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
    throw error;
  }
}

export async function updateInvestment(investmentId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  try {
    const data = await requestJson(
      `${API_ROUTES.INVESTMENTS}/${encodeURIComponent(investmentId)}`,
      {
        method: "PATCH",
        headers: { [CSRF_HEADER_NAME]: csrfToken },
        body: JSON.stringify(payload)
      }
    );
    const record = data?.investment ?? data;
    if (repos && record?.id) {
      await repos.investments.upsertFromServer(record).catch(() => {});
    }
    return record;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return updateOfflineRecord(repos.investments, investmentId, payload);
    }
    throw error;
  }
}

export async function deleteInvestment(investmentId, csrfToken) {
  const repos = getActiveLocalRepos();
  try {
    const data = await requestJson(
      `${API_ROUTES.INVESTMENTS}/${encodeURIComponent(investmentId)}`,
      {
        method: "DELETE",
        headers: { [CSRF_HEADER_NAME]: csrfToken }
      }
    );
    if (repos) {
      const local =
        (await repos.investments.getByLocalId(investmentId)) ??
        (await repos.investments.getByServerId(investmentId));
      if (local) {
        await repos.investments.softDeleteLocal(local.localId).catch(() => {});
      }
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return deleteOfflineRecord(repos.investments, investmentId);
    }
    throw error;
  }
}
