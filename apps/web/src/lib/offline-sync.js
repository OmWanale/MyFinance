/**
 * Offline-first transaction queue with unique clientRequestId idempotency keys.
 * Uses IndexedDB in browsers (no passwords/secrets stored here) with memory fallback.
 */
const DB_NAME = "my-finance-offline";
const STORE_NAME = "pending_transactions";
const memoryQueue = [];

function hasIndexedDb() {
  return typeof indexedDB !== "undefined";
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "clientRequestId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function createClientRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `off_${crypto.randomUUID()}`;
  }
  return `off_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export async function enqueueOfflineTransaction(payload) {
  const item = {
    ...payload,
    clientRequestId: payload.clientRequestId ?? createClientRequestId(),
    queuedAt: new Date().toISOString(),
    syncStatus: "pending"
  };

  if (!hasIndexedDb()) {
    memoryQueue.push(item);
    return item;
  }

  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve(item);
    tx.onerror = () => reject(tx.error);
  });
}

export async function listPendingOfflineTransactions() {
  if (!hasIndexedDb()) {
    return [...memoryQueue];
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function removeSyncedOfflineTransaction(clientRequestId) {
  if (!hasIndexedDb()) {
    const idx = memoryQueue.findIndex((i) => i.clientRequestId === clientRequestId);
    if (idx >= 0) memoryQueue.splice(idx, 1);
    return;
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(clientRequestId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
