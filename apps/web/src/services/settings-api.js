import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";
import {
  cacheServerPreferences,
  getActiveLocalRepos,
  isBrowserOffline,
  isNetworkError,
  readOfflinePreferences,
  saveOfflinePreferences
} from "@/lib/local-db/index.js";

const DEFAULT_PREFERENCES = {
  currency: "INR",
  dateFormat: "YYYY-MM-DD",
  timezone: "Asia/Kolkata",
  theme: "light",
  defaultAccountId: null,
  defaultIncomeCategoryId: null,
  defaultExpenseCategoryId: null,
  trackingStartDate: null,
  notificationPrefs: {
    budgetWarnings: true,
    recurringReminders: true
  }
};

export async function getSettings({ fallbackUser = null, signal } = {}) {
  const repos = getActiveLocalRepos();
  try {
    const data = await requestJson(API_ROUTES.SETTINGS, {
      method: "GET",
      signal
    });
    if (repos && data?.preferences) {
      await cacheServerPreferences(repos, data.preferences).catch(() => {});
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      const cached = await readOfflinePreferences(repos);
      return {
        profile: {
          id: fallbackUser?.id ?? null,
          name: fallbackUser?.name ?? "",
          email: fallbackUser?.email ?? ""
        },
        preferences: cached ? { ...DEFAULT_PREFERENCES, ...cached } : DEFAULT_PREFERENCES,
        sessions: [],
        source: "local-indexeddb"
      };
    }
    throw error;
  }
}

export async function updateProfile(payload, csrfToken) {
  return requestJson(API_ROUTES.SETTINGS_PROFILE, {
    method: "PATCH",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
}

export async function updatePreferences(payload, csrfToken) {
  const repos = getActiveLocalRepos();
  if (repos && isBrowserOffline()) {
    const saved = await saveOfflinePreferences(repos, payload);
    return { preferences: saved, source: "local-indexeddb" };
  }
  try {
    const data = await requestJson(API_ROUTES.SETTINGS_PREFERENCES, {
      method: "PATCH",
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      body: JSON.stringify(payload)
    });
    if (repos && data?.preferences) {
      await cacheServerPreferences(repos, data.preferences).catch(() => {});
    }
    return data;
  } catch (error) {
    if (repos && isNetworkError(error)) {
      const saved = await saveOfflinePreferences(repos, payload);
      return { preferences: saved, source: "local-indexeddb" };
    }
    throw error;
  }
}

export async function changePassword(payload, csrfToken) {
  return requestJson(API_ROUTES.SETTINGS_PASSWORD, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken },
    body: JSON.stringify(payload)
  });
}

export async function logoutAllSessions(csrfToken) {
  return requestJson(API_ROUTES.SETTINGS_LOGOUT_ALL, {
    method: "POST",
    headers: { [CSRF_HEADER_NAME]: csrfToken }
  });
}
