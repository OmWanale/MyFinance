import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  cacheServerSnapshot,
  createLocalId,
  createOfflineRecord,
  deleteOfflineRecord,
  getActiveLocalRepos,
  isBrowserOffline,
  isNetworkError,
  readOfflineTransactions,
  updateOfflineRecord
} from "@/lib/local-db/index.js";

export async function listTransactions(query = {}, signal) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const repos = getActiveLocalRepos();

  if (repos && isBrowserOffline()) {
    return readOfflineTransactions(repos, query);
  }

  try {
    const data = await requestJson(`${API_ROUTES.TRANSACTIONS}${suffix}`, {
      method: "GET",
      signal
    });
    if (repos) {
      await cacheServerSnapshot(
        repos.transactions,
        repos.syncMetadata,
        "transactions",
        data.items
      ).catch(() => {});
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readOfflineTransactions(repos, query);
    }
    throw error;
  }
}

export async function getTransactionById(transactionId, signal) {
  const repos = getActiveLocalRepos();
  try {
    const data = await requestJson(
      `${API_ROUTES.TRANSACTIONS}/${encodeURIComponent(transactionId)}`,
      { method: "GET", signal }
    );
    if (repos && data?.transaction) {
      await cacheServerSnapshot(repos.transactions, null, "transactions", [
        data.transaction
      ]).catch(() => {});
    }
    return data.transaction;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      const local =
        (await repos.transactions.getByLocalId(transactionId)) ??
        (await repos.transactions.getByServerId(transactionId));
      if (local) return { ...local, id: local.id ?? local.serverId ?? local.localId };
    }
    throw error;
  }
}

export async function createTransaction(payload, csrfToken) {
  const repos = getActiveLocalRepos();
  const clientRequestId = payload.clientRequestId ?? createLocalId("off");
  const body = { ...payload, clientRequestId };

  try {
    const data = await requestJson(API_ROUTES.TRANSACTIONS, {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(body)
    });
    if (repos && data?.transaction) {
      await repos.transactions.upsertFromServer(data.transaction).catch(() => {});
    }
    return data.transaction;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return createOfflineRecord(repos.transactions, {
        ...body,
        accountLocalId: payload.accountId ?? null,
        toAccountLocalId: payload.toAccountId ?? null
      });
    }
    throw error;
  }
}

export async function updateTransaction(transactionId, payload, csrfToken) {
  const repos = getActiveLocalRepos();
  try {
    const data = await requestJson(
      `${API_ROUTES.TRANSACTIONS}/${encodeURIComponent(transactionId)}`,
      {
        method: "PATCH",
        headers: { [CSRF_HEADER_NAME]: csrfToken },
        body: JSON.stringify(payload)
      }
    );
    if (repos && data?.transaction) {
      await repos.transactions.upsertFromServer(data.transaction).catch(() => {});
    }
    return data.transaction;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return updateOfflineRecord(repos.transactions, transactionId, payload);
    }
    throw error;
  }
}

export async function deleteTransaction(transactionId, csrfToken) {
  const repos = getActiveLocalRepos();
  try {
    const result = await requestJson(
      `${API_ROUTES.TRANSACTIONS}/${encodeURIComponent(transactionId)}`,
      {
        method: "DELETE",
        headers: { [CSRF_HEADER_NAME]: csrfToken }
      }
    );
    if (repos) {
      const local =
        (await repos.transactions.getByServerId(transactionId)) ??
        (await repos.transactions.getByLocalId(transactionId));
      if (local) {
        await repos.transactions.hardDeleteLocal(local.localId).catch(() => {});
      }
    }
    return result;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return deleteOfflineRecord(repos.transactions, transactionId);
    }
    throw error;
  }
}
