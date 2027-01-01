import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";

export async function listBudgets({ includeArchived = true, signal } = {}) {
  const params = new URLSearchParams();
  if (!includeArchived) params.set("includeArchived", "false");
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return requestJson(`${API_ROUTES.BUDGETS}${suffix}`, {
    method: "GET",
    signal
  });
}

export async function getBudgetDetails(budgetId, signal) {
  return requestJson(`${API_ROUTES.BUDGETS}/${encodeURIComponent(budgetId)}`, {
    method: "GET",
    signal
  });
}

export async function createBudget(payload, csrfToken) {
  const data = await requestJson(API_ROUTES.BUDGETS, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.budget;
}

export async function updateBudget(budgetId, payload, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.BUDGETS}/${encodeURIComponent(budgetId)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.budget;
}

export async function archiveBudget(budgetId, csrfToken) {
  return requestJson(`${API_ROUTES.BUDGETS}/${encodeURIComponent(budgetId)}`, {
    method: "DELETE",
    headers: { [CSRF_HEADER_NAME]: csrfToken }
  });
}

export async function deleteArchivedBudget(budgetId, csrfToken) {
  return requestJson(
    `${API_ROUTES.BUDGETS}/${encodeURIComponent(budgetId)}?permanent=true`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
}
