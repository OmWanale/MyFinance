import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";

export async function listCategories({
  type,
  includeArchived = true,
  signal
} = {}) {
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  if (!includeArchived) params.set("includeArchived", "false");
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const data = await requestJson(`${API_ROUTES.CATEGORIES}${suffix}`, {
    method: "GET",
    signal
  });
  return data.items;
}

export async function createCategory(payload, csrfToken) {
  const data = await requestJson(API_ROUTES.CATEGORIES, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
  return data.category;
}

export async function updateCategory(categoryId, payload, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.CATEGORIES}/${encodeURIComponent(categoryId)}`,
    {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    }
  );
  return data.category;
}

export async function archiveCategory(categoryId, csrfToken) {
  const data = await requestJson(
    `${API_ROUTES.CATEGORIES}/${encodeURIComponent(categoryId)}`,
    {
      method: "DELETE",
      headers: { [CSRF_HEADER_NAME]: csrfToken }
    }
  );
  return data.category;
}
