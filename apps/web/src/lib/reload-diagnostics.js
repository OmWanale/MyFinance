/**
 * Lightweight, non-secret diagnostic event ring buffer for tracing unexpected
 * reloads, service worker controller changes, auth expirations, and runtime
 * crashes. Never stores financial values, passwords, tokens, or PII.
 */
const DIAGNOSTICS_KEY = "mf_lifecycle_diagnostics";
const MAX_EVENTS = 25;

export function recordDiagnosticEvent(type, detail = "") {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    const raw = window.sessionStorage.getItem(DIAGNOSTICS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];
    safeList.push({
      type: String(type).slice(0, 64),
      detail: String(detail).slice(0, 160),
      at: new Date().toISOString()
    });
    const trimmed = safeList.slice(-MAX_EVENTS);
    window.sessionStorage.setItem(DIAGNOSTICS_KEY, JSON.stringify(trimmed));
  } catch {
    // Never interrupt app behavior due to diagnostics storage issues.
  }
}

export function getDiagnosticEvents() {
  if (typeof window === "undefined" || !window.sessionStorage) return [];
  try {
    const raw = window.sessionStorage.getItem(DIAGNOSTICS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearDiagnosticEvents() {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(DIAGNOSTICS_KEY);
  } catch {
    // Ignore storage errors.
  }
}
