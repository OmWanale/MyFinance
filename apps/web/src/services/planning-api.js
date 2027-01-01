import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";

// ---- Savings Goals ----
export async function listSavingsGoals({ includeArchived = true, signal } = {}) {
  const qs = includeArchived ? "" : "?includeArchived=false";
  return requestJson(`${API_ROUTES.SAVINGS_GOALS}${qs}`, { method: "GET", signal });
}

export async function getSavingsGoal(goalId, signal) {
  const data = await requestJson(
    `${API_ROUTES.SAVINGS_GOALS}/${encodeURIComponent(goalId)}`,
    { method: "GET", signal }
  );
  return data.goal;
}

export async function createSavingsGoal(payload, csrfToken) {
  const data = await requestJson(API_ROUTES.SAVINGS_GOALS, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.goal;
}

export async function updateSavingsGoal(goalId, payload, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.SAVINGS_GOALS}/${encodeURIComponent(goalId)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.goal;
}

export async function archiveSavingsGoal(goalId, csrfToken, { permanent = false } = {}) {
  const qs = permanent ? "?permanent=true" : "";
  return requestJson(
    `${API_ROUTES.SAVINGS_GOALS}/${encodeURIComponent(goalId)}${qs}`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
}

export async function recordGoalEntry(goalId, payload, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.SAVINGS_GOALS}/${encodeURIComponent(goalId)}/entries`,
    {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.goal;
}

// ---- Recurring Transactions ----
export async function listRecurringSchedules(signal) {
  return requestJson(API_ROUTES.RECURRING, { method: "GET", signal });
}

export async function createRecurringSchedule(payload, csrfToken) {
  const data = await requestJson(API_ROUTES.RECURRING, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.schedule;
}

export async function updateRecurringSchedule(id, payload, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.RECURRING}/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.schedule;
}

export async function cancelRecurringSchedule(id, csrfToken) {
  return requestJson(`${API_ROUTES.RECURRING}/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { [CSRF_HEADER_NAME]: csrfToken }
  });
}

export async function skipRecurringOccurrence(id, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.RECURRING}/${encodeURIComponent(id)}/skip`,
    {
      method: "POST",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
  return data.schedule;
}

export async function processDueRecurring(csrfToken, asOfDate) {
  return requestJson(`${API_ROUTES.RECURRING}/process-due`, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(asOfDate ? { asOfDate } : {})
  });
}
