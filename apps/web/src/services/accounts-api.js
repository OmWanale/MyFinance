import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  cacheServerSnapshot,
  createOfflineRecord,
  getActiveLocalRepos,
  isBrowserOffline,
  isNetworkError,
  readOfflineAccounts,
  updateOfflineRecord
} from "@/lib/local-db/index.js";

export async function listAccounts({ includeArchived = true, signal } = {}) {
  const params = new URLSearchParams();
  if (!includeArchived) params.set("includeArchived", "false");
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const repos = getActiveLocalRepos();

  if (repos && isBrowserOffline()) {
    return readOfflineAccounts(repos);
  }

  try {
    const data = await requestJson(`${API_ROUTES.ACCOUNTS}${suffix}`, {
      method: "GET",
      signal
    });
    if (repos) {
      await cacheServerSnapshot(
        repos.accounts,
        repos.syncMetadata,
        "accounts",
        data.items
      ).catch(() => {});
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readOfflineAccounts(repos);
    }
    throw error;
  }
}

export async function getAccountDetails(accountId, signal) {
  const repos = getActiveLocalRepos();
  try {
    const data = await requestJson(`${API_ROUTES.ACCOUNTS}/${encodeURIComponent(accountId)}`, {
      method: "GET",
      signal
    });
    if (repos && data?.account) {
      await cacheServerSnapshot(repos.accounts, null, "accounts", [data.account]).catch(() => {});
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      const local =
        (await repos.accounts.getByLocalId(accountId)) ??
        (await repos.accounts.getByServerId(accountId));
      if (local) return { account: { ...local, id: local.id ?? local.serverId ?? local.localId }, source: "local-indexeddb" };
    }
    throw error;
  }
}

export async function createAccount(payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos && isBrowserOffline()) {
    return createOfflineRecord(repos.accounts, {
      ...payload,
      isArchived: false
    });
  }
  try {
    const data = await requestJson(API_ROUTES.ACCOUNTS, {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    });
    if (repos && data?.account) {
      await repos.accounts.upsertFromServer(data.account).catch(() => {});
    }
    return data.account;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return createOfflineRecord(repos.accounts, {
        ...payload,
        isArchived: false
      });
    }
    throw error;
  }
}

export async function updateAccount(accountId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos && isBrowserOffline()) {
    return updateOfflineRecord(repos.accounts, accountId, payload);
  }
  try {
    const data = await requestJson(
      `${API_ROUTES.ACCOUNTS}/${encodeURIComponent(accountId)}`,
      {
        method: "PATCH",
        headers: { [CSRF_HEADER_NAME]: csrfToken },
        body: JSON.stringify(payload)
      }
    );
    if (repos && data?.account) {
      await repos.accounts.upsertFromServer(data.account).catch(() => {});
    }
    return data.account;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return updateOfflineRecord(repos.accounts, accountId, payload);
    }
    throw error;
  }
}

export async function archiveAccount(accountId, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos && isBrowserOffline()) {
    return updateOfflineRecord(repos.accounts, accountId, { isArchived: true });
  }
  try {
    const data = await requestJson(
      `${API_ROUTES.ACCOUNTS}/${encodeURIComponent(accountId)}`,
      {
        method: "DELETE",
        headers: { [CSRF_HEADER_NAME]: csrfToken }
      }
    );
    if (repos && data?.account) {
      await repos.accounts.upsertFromServer(data.account).catch(() => {});
    }
    return data.account;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return updateOfflineRecord(repos.accounts, accountId, { isArchived: true });
    }
    throw error;
  }
}
