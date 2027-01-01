import Dexie from "dexie";

export const DATABASE_PREFIX = "myfinance_u_";
export const DATABASE_VERSION = 3;

export const SYNC_STATUSES = Object.freeze({
  SYNCED: "synced",
  PENDING_CREATE: "pending_create",
  PENDING_UPDATE: "pending_update",
  PENDING_DELETE: "pending_delete",
  CONFLICT: "conflict",
  ERROR: "error"
});

export const OPERATION_TYPES = Object.freeze({
  CREATE: "CREATE",
  UPDATE: "UPDATE",
  DELETE: "DELETE",
  ARCHIVE: "ARCHIVE"
});

export const OPERATION_STATUSES = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in_flight",
  SYNCED: "synced",
  CONFLICT: "conflict",
  FAILED: "failed"
});

export const TABLE_NAMES = Object.freeze({
  ACCOUNTS: "accounts",
  TRANSACTIONS: "transactions",
  BUDGETS: "budgets",
  SAVINGS_GOALS: "savingsGoals",
  RECURRING_TRANSACTIONS: "recurringTransactions",
  INVESTMENTS: "investments",
  LIABILITIES: "liabilities",
  USER_PREFERENCES: "userPreferences",
  SYNC_METADATA: "syncMetadata",
  PENDING_OPERATIONS: "pendingOperations",
  ID_MAPPINGS: "idMappings",
  SYNC_CONFLICTS: "syncConflicts"
});

const FORBIDDEN_SECRET_KEYS = new Set([
  "password",
  "passwordhash",
  "currentpassword",
  "newpassword",
  "sessiontoken",
  "rawsessiontoken",
  "tokenhash",
  "csrftoken",
  "csrftokenhash",
  "apikey",
  "gemini_api_key",
  "ai_api_key",
  "database_url",
  "direct_url"
]);

/**
 * Generates a stable local UUID identifier (never collides with backend CUIDs).
 */
export function createLocalId(prefix = "loc") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Sanitizes and builds an isolated IndexedDB database name per authenticated user.
 */
export function getDatabaseNameForUser(userId) {
  if (typeof userId !== "string" || userId.trim().length === 0) {
    throw new Error("A non-empty authenticated userId is required to open the local database.");
  }
  const safeId = userId.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${DATABASE_PREFIX}${safeId}`;
}

/**
 * Recursively rejects credentials, tokens, hashes, or API keys before writing to IndexedDB.
 */
export function assertNoSecrets(value, path = "record") {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoSecrets(item, `${path}[${idx}]`));
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_SECRET_KEYS.has(key.toLowerCase())) {
      throw new Error(`Refusing to persist sensitive field "${path}.${key}" in IndexedDB.`);
    }
    if (nested && typeof nested === "object") {
      assertNoSecrets(nested, `${path}.${key}`);
    }
  }
}

/**
 * Defines all schema versions and safe forward migrations for a user's Dexie database.
 * Keep historical versions intact so existing installs upgrade cleanly without data loss.
 */
export function applySchemaVersions(db) {
  // Version 1: Baseline offline-first schema (10 domain/sync tables + idMappings).
  db.version(1).stores({
    accounts: "localId, serverId, userId, name, type, isArchived, syncStatus, updatedAt, deletedAt, [userId+isArchived]",
    transactions: "localId, serverId, userId, type, accountLocalId, toAccountLocalId, categoryId, date, clientRequestId, syncStatus, updatedAt, deletedAt, [userId+date], [userId+type]",
    budgets: "localId, serverId, userId, categoryId, period, startDate, endDate, isArchived, syncStatus, updatedAt, deletedAt",
    savingsGoals: "localId, serverId, userId, linkedAccountLocalId, status, syncStatus, updatedAt, deletedAt",
    recurringTransactions: "localId, serverId, userId, type, accountLocalId, categoryId, status, nextOccurrenceDate, syncStatus, updatedAt, deletedAt",
    investments: "localId, serverId, userId, type, isArchived, syncStatus, updatedAt, deletedAt",
    liabilities: "localId, serverId, userId, type, isArchived, syncStatus, updatedAt, deletedAt",
    userPreferences: "localId, serverId, userId, theme, syncStatus, updatedAt",
    syncMetadata: "key, userId, entityType, lastSyncedAt, status, updatedAt",
    pendingOperations: "opId, userId, entityType, localId, serverId, operation, clientRequestId, status, retryCount, createdAt, updatedAt, [userId+status]",
    idMappings: "mappingKey, userId, entityType, localId, serverId, updatedAt, &[userId+entityType+serverId]"
  });

  // Version 2: Adds sync-status compound indexes and backfills missing sync metadata defaults.
  db.version(2)
    .stores({
      accounts: "localId, serverId, userId, name, type, isArchived, syncStatus, updatedAt, deletedAt, [userId+isArchived], [userId+syncStatus]",
      transactions: "localId, serverId, userId, type, accountLocalId, toAccountLocalId, categoryId, date, clientRequestId, syncStatus, updatedAt, deletedAt, [userId+date], [userId+type], [userId+syncStatus]",
      budgets: "localId, serverId, userId, categoryId, period, startDate, endDate, isArchived, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
      savingsGoals: "localId, serverId, userId, linkedAccountLocalId, status, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
      recurringTransactions: "localId, serverId, userId, type, accountLocalId, categoryId, status, nextOccurrenceDate, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
      investments: "localId, serverId, userId, type, isArchived, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
      liabilities: "localId, serverId, userId, type, isArchived, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
      userPreferences: "localId, serverId, userId, theme, syncStatus, updatedAt",
      syncMetadata: "key, userId, entityType, lastSyncedAt, status, schemaVersion, updatedAt",
      pendingOperations: "opId, userId, entityType, localId, serverId, operation, clientRequestId, status, retryCount, createdAt, updatedAt, [userId+status]",
      idMappings: "mappingKey, userId, entityType, localId, serverId, updatedAt, &[userId+entityType+serverId]"
    })
    .upgrade(async (tx) => {
      await tx.table("syncMetadata").toCollection().modify((row) => {
        if (row.schemaVersion === undefined) {
          row.schemaVersion = 2;
        }
      });
      for (const tableName of [
        "accounts",
        "transactions",
        "budgets",
        "savingsGoals",
        "recurringTransactions",
        "investments",
        "liabilities"
      ]) {
        await tx.table(tableName).toCollection().modify((row) => {
          if (!row.syncStatus) row.syncStatus = SYNC_STATUSES.SYNCED;
          if (row.deletedAt === undefined) row.deletedAt = null;
          if (row.serverUpdatedAt === undefined) row.serverUpdatedAt = null;
        });
      }
    });

  // Version 3: Adds syncConflicts table to preserve both local and server versions for user resolution.
  db.version(3).stores({
    accounts: "localId, serverId, userId, name, type, isArchived, syncStatus, updatedAt, deletedAt, [userId+isArchived], [userId+syncStatus]",
    transactions: "localId, serverId, userId, type, accountLocalId, toAccountLocalId, categoryId, date, clientRequestId, syncStatus, updatedAt, deletedAt, [userId+date], [userId+type], [userId+syncStatus]",
    budgets: "localId, serverId, userId, categoryId, period, startDate, endDate, isArchived, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
    savingsGoals: "localId, serverId, userId, linkedAccountLocalId, status, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
    recurringTransactions: "localId, serverId, userId, type, accountLocalId, categoryId, status, nextOccurrenceDate, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
    investments: "localId, serverId, userId, type, isArchived, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
    liabilities: "localId, serverId, userId, type, isArchived, syncStatus, updatedAt, deletedAt, [userId+syncStatus]",
    userPreferences: "localId, serverId, userId, theme, syncStatus, updatedAt",
    syncMetadata: "key, userId, entityType, lastSyncedAt, status, schemaVersion, updatedAt",
    pendingOperations: "opId, userId, entityType, localId, serverId, operation, clientRequestId, status, retryCount, createdAt, updatedAt, [userId+status]",
    idMappings: "mappingKey, userId, entityType, localId, serverId, updatedAt, &[userId+entityType+serverId]",
    syncConflicts: "conflictId, userId, entityType, localId, serverId, status, createdAt, updatedAt, [userId+status]"
  });
}

/**
 * Instantiates a versioned Dexie database scoped to a single authenticated user.
 * Optional `indexedDB` and `IDBKeyRange` allow deterministic testing in Node.js.
 */
export function createMyFinanceDb(userId, options = {}) {
  const name = options.name ?? getDatabaseNameForUser(userId);
  const dexieOptions = {};
  if (options.indexedDB) dexieOptions.indexedDB = options.indexedDB;
  if (options.IDBKeyRange) dexieOptions.IDBKeyRange = options.IDBKeyRange;

  const db = new Dexie(name, dexieOptions);
  applySchemaVersions(db);
  return db;
}

// Active singleton session manager for safe account switching in the browser.
let activeUserId = null;
let activeDb = null;

export async function openUserDatabase(userId, options = {}) {
  if (activeDb && activeUserId === userId && activeDb.isOpen()) {
    return activeDb;
  }
  await closeActiveDatabase();
  const db = createMyFinanceDb(userId, options);
  await db.open();
  activeUserId = userId;
  activeDb = db;
  return db;
}

export async function switchUserDatabase(nextUserId, options = {}) {
  return openUserDatabase(nextUserId, options);
}

export function getActiveDatabase() {
  return activeDb;
}

export function getActiveDatabaseUserId() {
  return activeUserId;
}

export async function closeActiveDatabase() {
  if (activeDb) {
    activeDb.close();
    activeDb = null;
    activeUserId = null;
  }
}

export async function deleteUserDatabase(userId, options = {}) {
  const name = options.name ?? getDatabaseNameForUser(userId);
  if (activeUserId === userId) {
    await closeActiveDatabase();
  }
  const dexieOptions = {};
  if (options.indexedDB) dexieOptions.indexedDB = options.indexedDB;
  if (options.IDBKeyRange) dexieOptions.IDBKeyRange = options.IDBKeyRange;
  await new Dexie(name, dexieOptions).delete();
}
