import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";

export async function listAccounts({ includeArchived = true, signal } = {}) {
  const params = new URLSearchParams();
  if (!includeArchived) params.set("includeArchived", "false");
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return requestJson(`${API_ROUTES.ACCOUNTS}${suffix}`, {
    method: "GET",
    signal
  });
}

export async function getAccountDetails(accountId, signal) {
  return requestJson(`${API_ROUTES.ACCOUNTS}/${encodeURIComponent(accountId)}`, {
    method: "GET",
    signal
  });
}

export async function createAccount(payload, csrfToken) {
  const data = await requestJson(API_ROUTES.ACCOUNTS, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.account;
}

export async function updateAccount(accountId, payload, csrfToken) {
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
  const data = await requestJson(
    `${API_ROUTES.ACCOUNTS}/${encodeURIComponent(accountId)}`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
  return data.account;
}
