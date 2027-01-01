/**
 * Stores ONLY minimal non-secret user profile metadata locally so a previously
 * authenticated user can reopen the PWA offline without calling /auth/me or
 * hitting "Failed to fetch".
 *
 * SECURITY:
 * - Never stores passwords, password hashes, session cookies, CSRF tokens,
 *   access tokens, or refresh tokens.
 * - First-time login and registration remain strictly online-only.
 */
const OFFLINE_SESSION_KEY = "my_finance_last_session";

function getStorage(storageOverride) {
  if (storageOverride) return storageOverride;
  if (typeof window !== "undefined" && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function saveOfflineSessionProfile(user, storageOverride = null) {
  if (!user || typeof user.id !== "string" || !user.id.trim()) {
    return null;
  }
  const storage = getStorage(storageOverride);
  const profile = {
    id: user.id.trim(),
    name: typeof user.name === "string" ? user.name : "",
    email: typeof user.email === "string" ? user.email : "",
    lastAuthenticatedAt: new Date().toISOString()
  };
  try {
    storage?.setItem(OFFLINE_SESSION_KEY, JSON.stringify(profile));
  } catch {
    // Ignore restricted storage environments.
  }
  return profile;
}

export function loadOfflineSessionProfile(storageOverride = null) {
  const storage = getStorage(storageOverride);
  if (!storage) return null;
  try {
    const raw = storage.getItem(OFFLINE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.id !== "string" || !parsed.id.trim()) {
      return null;
    }
    return {
      id: parsed.id.trim(),
      name: typeof parsed.name === "string" ? parsed.name : "",
      email: typeof parsed.email === "string" ? parsed.email : "",
      lastAuthenticatedAt:
        typeof parsed.lastAuthenticatedAt === "string"
          ? parsed.lastAuthenticatedAt
          : null
    };
  } catch {
    return null;
  }
}

export function clearOfflineSessionProfile(storageOverride = null) {
  const storage = getStorage(storageOverride);
  try {
    storage?.removeItem(OFFLINE_SESSION_KEY);
  } catch {
    // Ignore restricted storage environments.
  }
}
