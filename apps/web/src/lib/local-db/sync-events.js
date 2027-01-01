const listeners = new Set();

/**
 * Emits a lightweight reactive notification whenever local pending operations
 * or sync conflicts change, keeping the global sync counter accurate across
 * every financial module without per-page manual refresh calls.
 */
export function emitSyncStateChange(detail = {}) {
  for (const listener of listeners) {
    try {
      listener(detail);
    } catch {
      // Never let a UI subscriber break an atomic IndexedDB transaction.
    }
  }
}

export function subscribeSyncStateChange(listener) {
  if (typeof listener !== "function") {
    return () => {};
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
