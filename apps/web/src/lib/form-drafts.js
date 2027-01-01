import { assertNoSecrets } from "./local-db/schema.js";

/**
 * Lightweight draft persistence for active financial forms so entered fields
 * survive harmless re-renders, route switches, or Android tab suspension.
 *
 * SECURITY:
 * - Scoped by userId + formKey (never shared across users).
 * - Rejects forbidden credential/token keys via assertNoSecrets().
 * - Stored only in sessionStorage (cleared on tab close, submit, or cancel).
 */
const DRAFT_PREFIX = "mf_draft_";
const activeDraftKeys = new Set();

function getStorage(override) {
  if (override) return override;
  if (typeof window !== "undefined" && window.sessionStorage) {
    return window.sessionStorage;
  }
  return null;
}

function buildKey(formKey, userId = "anon") {
  const safeUser = String(userId || "anon").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeForm = String(formKey).replace(/[^a-zA-Z0-9_:-]/g, "_");
  return `${DRAFT_PREFIX}${safeUser}_${safeForm}`;
}

export function saveFormDraft(formKey, draftData, { userId = "anon", storage = null } = {}) {
  if (!formKey || !draftData || typeof draftData !== "object") return false;
  try {
    assertNoSecrets(draftData, "formDraft");
    const store = getStorage(storage);
    if (!store) return false;
    const key = buildKey(formKey, userId);
    store.setItem(key, JSON.stringify({ data: draftData, updatedAt: Date.now() }));
    activeDraftKeys.add(key);
    return true;
  } catch {
    return false;
  }
}

export function loadFormDraft(formKey, { userId = "anon", maxAgeMs = 1000 * 60 * 60 * 6, storage = null } = {}) {
  if (!formKey) return null;
  try {
    const store = getStorage(storage);
    if (!store) return null;
    const key = buildKey(formKey, userId);
    const raw = store.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.data) return null;
    if (typeof parsed.updatedAt === "number" && Date.now() - parsed.updatedAt > maxAgeMs) {
      store.removeItem(key);
      activeDraftKeys.delete(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function clearFormDraft(formKey, { userId = "anon", storage = null } = {}) {
  if (!formKey) return;
  try {
    const key = buildKey(formKey, userId);
    activeDraftKeys.delete(key);
    getStorage(storage)?.removeItem(key);
  } catch {
    // Ignore restricted storage environments.
  }
}

export function clearAllFormDraftsForUser(userId, storage = null) {
  if (!userId) return;
  const safeUser = String(userId).replace(/[^a-zA-Z0-9_-]/g, "_");
  const prefix = `${DRAFT_PREFIX}${safeUser}_`;
  const store = getStorage(storage);
  try {
    if (store && typeof store.length === "number" && typeof store.key === "function") {
      const toRemove = [];
      for (let i = 0; i < store.length; i += 1) {
        const k = store.key(i);
        if (k && k.startsWith(prefix)) toRemove.push(k);
      }
      for (const k of toRemove) {
        store.removeItem(k);
        activeDraftKeys.delete(k);
      }
    }
  } catch {
    // Ignore restricted storage environments.
  }
}

export function hasActiveFormDrafts() {
  return activeDraftKeys.size > 0;
}
