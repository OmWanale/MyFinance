import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  cacheServerSnapshot,
  createOfflineRecord,
  getActiveLocalRepos,
  hasPendingEntityOps,
  isBrowserOffline,
  isNetworkError,
  mergeLocalPendingIntoServerList,
  readOfflineAccounts,
  updateOfflineRecord
} from "@/lib/local-db/index.js";

export async function listAccounts({ includeArchived = true, signal } = {}) {
  const params = new URLSearchParams();
  if (!includeArchived) params.set("includeArchived", "false");
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const repos = getActiveLocalRepos();

  if (repos && (isBrowserOffline() || (await hasPendingEntityOps(repos, ["account", "transaction"])))) {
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
      const items = await mergeLocalPendingIntoServerList(repos.accounts, data.items);
      return { ...data, items };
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
  // Local-first write: commits atomically to Dexie (~10ms), updates UI immediately,
  // and triggers debounced silent background sync via AuthProvider.
  if (repos) {
    return createOfflineRecord(repos.accounts, {
      ...payload,
      isArchived: false
    });
  }
  const data = await requestJson(API_ROUTES.ACCOUNTS, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.account;
}

export async function updateAccount(accountId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return updateOfflineRecord(repos.accounts, accountId, payload);
  }
  const data = await requestJson(
    `${API_ROUTES.ACCOUNTS}/${encodeURIComponent(accountId)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.account;
}

export async function archiveAccount(accountId, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos) {
    return updateOfflineRecord(repos.accounts, accountId, { isArchived: true });
  }
  const data = await requestJson(
    `${API_ROUTES.ACCOUNTS}/${encodeURIComponent(accountId)}`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
  return data.account;
}
