import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  getActiveLocalRepos,
  isBrowserOffline,
  isNetworkError
} from "@/lib/local-db/index.js";

const CATEGORIES_CACHE_KEY = "categories_cache";

function filterCategories(items = [], { type, includeArchived = true } = {}) {
  return items.filter((cat) => {
    if (type && cat.type !== type) return false;
    if (!includeArchived && cat.isArchived) return false;
    return true;
  });
}

async function readCachedCategories(repos, opts) {
  const meta = await repos.syncMetadata.get(CATEGORIES_CACHE_KEY);
  const items = Array.isArray(meta?.items) ? meta.items : [];
  return filterCategories(items, opts);
}

export async function listCategories({
  type,
  includeArchived = true,
  signal
} = {}) {
  const repos = getActiveLocalRepos();
  if (repos && isBrowserOffline()) {
    return readCachedCategories(repos, { type, includeArchived });
  }

  const params = new URLSearchParams();
  if (type) params.set("type", type);
  if (!includeArchived) params.set("includeArchived", "false");
  const suffix = params.toString() ? `?${params.toString()}` : "";

  try {
    const data = await requestJson(`${API_ROUTES.CATEGORIES}${suffix}`, {
      method: "GET",
      signal
    });
    const items = Array.isArray(data?.items) ? data.items : [];
    // Only cache unfiltered full category lists so subset calls never shrink cache.
    if (repos && !type && includeArchived) {
      await repos.syncMetadata
        .set(CATEGORIES_CACHE_KEY, {
          entityType: "categories",
          items,
          lastSyncedAt: new Date().toISOString(),
          status: "cached"
        })
        .catch(() => {});
    }
    return items;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      return readCachedCategories(repos, { type, includeArchived });
    }
    throw error;
  }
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
