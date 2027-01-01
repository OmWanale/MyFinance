import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";

export async function listTransactions(query = {}, signal) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return requestJson(`${API_ROUTES.TRANSACTIONS}${suffix}`, {
    method: "GET",
    signal
  });
}

export async function getTransactionById(transactionId, signal) {
  const data = await requestJson(
    `${API_ROUTES.TRANSACTIONS}/${encodeURIComponent(transactionId)}`,
    { method: "GET", signal }
  );
  return data.transaction;
}

export async function createTransaction(payload, csrfToken) {
  const data = await requestJson(API_ROUTES.TRANSACTIONS, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.transaction;
}

export async function updateTransaction(transactionId, payload, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.TRANSACTIONS}/${encodeURIComponent(transactionId)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.transaction;
}

export async function deleteTransaction(transactionId, csrfToken) {
  return requestJson(
    `${API_ROUTES.TRANSACTIONS}/${encodeURIComponent(transactionId)}`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
}
