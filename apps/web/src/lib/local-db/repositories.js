import {
  OPERATION_STATUSES,
  OPERATION_TYPES,
  SYNC_STATUSES,
  TABLE_NAMES,
  assertNoSecrets,
  createLocalId
} from "./schema.js";
import { emitSyncStateChange } from "./sync-events.js";

function nowIso() {
  return new Date().toISOString();
}

function assertPaiseStrings(record) {
  if (!record || typeof record !== "object") return;
  for (const [key, value] of Object.entries(record)) {
    if (key.endsWith("Paise") && value !== null && value !== undefined) {
      if (typeof value !== "string" || !/^-?\d+$/.test(value)) {
        throw new Error(
          `Monetary field "${key}" must be an integer-paise string (got ${typeof value}).`
        );
      }
    }
  }
}

function assertUserOwnership(record, userId) {
  if (!record) return null;
  if (record.userId !== userId) {
    return null;
  }
  return record;
}

export function createIdMappingRepository(db, userId) {
  const table = db.table(TABLE_NAMES.ID_MAPPINGS);

  function buildKey(entityType, serverId) {
    return `${userId}:${entityType}:${serverId}`;
  }

  return {
    async map(entityType, localId, serverId) {
      if (!entityType || !localId || !serverId) {
        throw new Error("entityType, localId, and serverId are required.");
      }
      const record = {
        mappingKey: buildKey(entityType, serverId),
        userId,
        entityType,
        localId,
        serverId,
        updatedAt: nowIso()
      };
      await table.put(record);
      return record;
    },

    async getLocalId(entityType, serverId) {
      const row = await table.get(buildKey(entityType, serverId));
      return assertUserOwnership(row, userId)?.localId ?? null;
    },

    async getServerId(entityType, localId) {
      const row = await table
        .where("userId")
        .equals(userId)
        .filter((r) => r.entityType === entityType && r.localId === localId)
        .first();
      return row?.serverId ?? null;
    }
  };
}

export function createSyncConflictsRepository(db, userId) {
  const table = db.table(TABLE_NAMES.SYNC_CONFLICTS);

  return {
    async create({
      entityType,
      localId,
      serverId = null,
      localVersion,
      serverVersion,
      message = "Concurrent modification detected."
    }) {
      assertNoSecrets(localVersion);
      assertNoSecrets(serverVersion);
      const timestamp = nowIso();
      const conflict = {
        conflictId: createLocalId("cnf"),
        userId,
        entityType,
        localId,
        serverId,
        localVersion,
        serverVersion,
        message,
        status: "unresolved",
        resolution: null,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      await table.put(conflict);
      emitSyncStateChange({ kind: "conflict_created", userId, entityType });
      return conflict;
    },

    async listUnresolved() {
      return table
        .where("[userId+status]")
        .equals([userId, "unresolved"])
        .sortBy("createdAt");
    },

    async countUnresolved() {
      return table
        .where("[userId+status]")
        .equals([userId, "unresolved"])
        .count();
    },

    async getById(conflictId) {
      return assertUserOwnership(await table.get(conflictId), userId);
    },

    async markResolved(conflictId, resolution) {
      const existing = assertUserOwnership(await table.get(conflictId), userId);
      if (!existing) return null;
      const updated = {
        ...existing,
        status: "resolved",
        resolution,
        updatedAt: nowIso()
      };
      await table.put(updated);
      emitSyncStateChange({ kind: "conflict_resolved", userId, conflictId });
      return updated;
    }
  };
}

export function createSyncMetadataRepository(db, userId) {
  const table = db.table(TABLE_NAMES.SYNC_METADATA);

  return {
    async get(key) {
      const row = await table.get(`${userId}:${key}`);
      return assertUserOwnership(row, userId);
    },

    async set(key, patch = {}) {
      assertNoSecrets(patch);
      const fullKey = `${userId}:${key}`;
      const existing = await table.get(fullKey);
      const next = {
        ...existing,
        ...patch,
        key: fullKey,
        userId,
        updatedAt: nowIso()
      };
      await table.put(next);
      return next;
    },

    async list() {
      return table.where("userId").equals(userId).toArray();
    },

    async remove(key) {
      await table.delete(`${userId}:${key}`);
    }
  };
}

export function createPendingOperationsRepository(db, userId) {
  const table = db.table(TABLE_NAMES.PENDING_OPERATIONS);

  return {
    async enqueue({
      entityType,
      localId,
      serverId = null,
      operation,
      payload = null,
      clientRequestId = null
    }) {
      assertNoSecrets(payload);
      assertPaiseStrings(payload);
      const timestamp = nowIso();
      const op = {
        opId: createLocalId("op"),
        userId,
        entityType,
        localId,
        serverId,
        operation,
        clientRequestId: clientRequestId ?? createLocalId("req"),
        payload,
        status: OPERATION_STATUSES.PENDING,
        retryCount: 0,
        lastError: null,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      await table.put(op);
      emitSyncStateChange({ kind: "op_enqueued", userId, entityType, operation });
      return op;
    },

    async listAll() {
      return table.where("userId").equals(userId).sortBy("createdAt");
    },

    async listByStatus(status) {
      return table
        .where("[userId+status]")
        .equals([userId, status])
        .sortBy("createdAt");
    },

    async markStatus(opId, status, { lastError = null, incrementRetry = false } = {}) {
      const existing = assertUserOwnership(await table.get(opId), userId);
      if (!existing) return null;
      const updated = {
        ...existing,
        status,
        lastError,
        retryCount: incrementRetry
          ? (existing.retryCount ?? 0) + 1
          : (existing.retryCount ?? 0),
        updatedAt: nowIso()
      };
      await table.put(updated);
      emitSyncStateChange({ kind: "op_status", userId, opId, status });
      return updated;
    },

    async remove(opId) {
      const existing = assertUserOwnership(await table.get(opId), userId);
      if (!existing) return false;
      await table.delete(opId);
      emitSyncStateChange({ kind: "op_removed", userId, opId });
      return true;
    },

    async countPending() {
      return table
        .where("[userId+status]")
        .equals([userId, OPERATION_STATUSES.PENDING])
        .count();
    }
  };
}

export function createEntityRepository(db, tableName, { userId, entityType }) {
  const table = db.table(tableName);
  const idMappings = createIdMappingRepository(db, userId);
  const pendingOps = createPendingOperationsRepository(db, userId);

  return {
    async list({ includeDeleted = false } = {}) {
      const rows = await table.where("userId").equals(userId).toArray();
      return includeDeleted ? rows : rows.filter((row) => !row.deletedAt);
    },

    async getByLocalId(localId, { includeDeleted = false } = {}) {
      const row = assertUserOwnership(await table.get(localId), userId);
      if (!row) return null;
      if (!includeDeleted && row.deletedAt) return null;
      return row;
    },

    async getByServerId(serverId, { includeDeleted = false } = {}) {
      const mappedLocalId = await idMappings.getLocalId(entityType, serverId);
      if (mappedLocalId) {
        return this.getByLocalId(mappedLocalId, { includeDeleted });
      }
      const row = await table
        .where("userId")
        .equals(userId)
        .filter((r) => r.serverId === serverId)
        .first();
      if (!row) return null;
      if (!includeDeleted && row.deletedAt) return null;
      return row;
    },

    async count({ includeDeleted = false } = {}) {
      const rows = await this.list({ includeDeleted });
      return rows.length;
    },

    async putLocal(input, { enqueueOperation = false } = {}) {
      assertNoSecrets(input);
      assertPaiseStrings(input);
      const timestamp = nowIso();
      const localId = input.localId ?? createLocalId(entityType.slice(0, 3));
      const record = {
        ...input,
        localId,
        serverId: input.serverId ?? null,
        userId,
        syncStatus: input.syncStatus ?? SYNC_STATUSES.PENDING_CREATE,
        createdAt: input.createdAt ?? timestamp,
        updatedAt: timestamp,
        serverUpdatedAt: input.serverUpdatedAt ?? null,
        deletedAt: input.deletedAt ?? null
      };

      const tables = enqueueOperation
        ? [table, db.table(TABLE_NAMES.PENDING_OPERATIONS), db.table(TABLE_NAMES.ID_MAPPINGS)]
        : [table, db.table(TABLE_NAMES.ID_MAPPINGS)];

      await db.transaction("rw", tables, async () => {
        await table.put(record);
        if (record.serverId) {
          await idMappings.map(entityType, record.localId, record.serverId);
        }
        if (enqueueOperation) {
          await pendingOps.enqueue({
            entityType,
            localId: record.localId,
            serverId: record.serverId,
            operation: OPERATION_TYPES.CREATE,
            payload: record,
            clientRequestId: record.clientRequestId ?? null
          });
        }
      });

      return record;
    },

    async upsertFromServer(serverRecord, { localId: explicitLocalId } = {}) {
      assertNoSecrets(serverRecord);
      assertPaiseStrings(serverRecord);
      const serverId = serverRecord.id ?? serverRecord.serverId;
      if (!serverId) {
        throw new Error(`Server record for "${entityType}" must include an id.`);
      }

      const timestamp = nowIso();
      let saved = null;

      await db.transaction(
        "rw",
        [table, db.table(TABLE_NAMES.ID_MAPPINGS)],
        async () => {
          const existingLocalId =
            explicitLocalId ?? (await idMappings.getLocalId(entityType, serverId));
          const existing = existingLocalId
            ? assertUserOwnership(await table.get(existingLocalId), userId)
            : null;
          const localId = existing?.localId ?? existingLocalId ?? createLocalId(entityType.slice(0, 3));

          saved = {
            ...existing,
            ...serverRecord,
            localId,
            serverId,
            userId,
            syncStatus: SYNC_STATUSES.SYNCED,
            createdAt: existing?.createdAt ?? serverRecord.createdAt ?? timestamp,
            updatedAt: timestamp,
            serverUpdatedAt: serverRecord.updatedAt ?? serverRecord.serverUpdatedAt ?? timestamp,
            deletedAt: serverRecord.deletedAt ?? null
          };

          await table.put(saved);
          await idMappings.map(entityType, localId, serverId);
        }
      );

      return saved;
    },

    async updateLocal(localId, patch, { enqueueOperation = false } = {}) {
      assertNoSecrets(patch);
      assertPaiseStrings(patch);
      const tables = enqueueOperation
        ? [table, db.table(TABLE_NAMES.PENDING_OPERATIONS)]
        : [table];

      return db.transaction("rw", tables, async () => {
        const existing = assertUserOwnership(await table.get(localId), userId);
        if (!existing) return null;

        const nextSyncStatus =
          existing.syncStatus === SYNC_STATUSES.PENDING_CREATE
            ? SYNC_STATUSES.PENDING_CREATE
            : (patch.syncStatus ?? SYNC_STATUSES.PENDING_UPDATE);

        const updated = {
          ...existing,
          ...patch,
          localId: existing.localId,
          serverId: existing.serverId,
          userId,
          syncStatus: nextSyncStatus,
          updatedAt: nowIso()
        };

        await table.put(updated);
        if (enqueueOperation) {
          await pendingOps.enqueue({
            entityType,
            localId: updated.localId,
            serverId: updated.serverId,
            operation: OPERATION_TYPES.UPDATE,
            payload: patch
          });
        }
        return updated;
      });
    },

    async softDeleteLocal(localId, { enqueueOperation = false } = {}) {
      const tables = enqueueOperation
        ? [table, db.table(TABLE_NAMES.PENDING_OPERATIONS)]
        : [table];

      return db.transaction("rw", tables, async () => {
        const existing = assertUserOwnership(await table.get(localId), userId);
        if (!existing) return null;

        const timestamp = nowIso();
        const deleted = {
          ...existing,
          deletedAt: timestamp,
          syncStatus: SYNC_STATUSES.PENDING_DELETE,
          updatedAt: timestamp
        };

        await table.put(deleted);
        if (enqueueOperation) {
          await pendingOps.enqueue({
            entityType,
            localId: deleted.localId,
            serverId: deleted.serverId,
            operation: OPERATION_TYPES.DELETE,
            payload: { deletedAt: timestamp }
          });
        }
        return deleted;
      });
    },

    async hardDeleteLocal(localId) {
      const existing = assertUserOwnership(await table.get(localId), userId);
      if (!existing) return false;
      await table.delete(localId);
      return true;
    }
  };
}

/**
 * Creates all user-scoped local Dexie repositories plus an atomic transaction helper.
 */
export function createLocalRepositories(db, userId) {
  if (!db || !userId) {
    throw new Error("Both db and authenticated userId are required.");
  }

  return {
    accounts: createEntityRepository(db, TABLE_NAMES.ACCOUNTS, {
      userId,
      entityType: "account"
    }),
    transactions: createEntityRepository(db, TABLE_NAMES.TRANSACTIONS, {
      userId,
      entityType: "transaction"
    }),
    budgets: createEntityRepository(db, TABLE_NAMES.BUDGETS, {
      userId,
      entityType: "budget"
    }),
    savingsGoals: createEntityRepository(db, TABLE_NAMES.SAVINGS_GOALS, {
      userId,
      entityType: "savingsGoal"
    }),
    recurringTransactions: createEntityRepository(
      db,
      TABLE_NAMES.RECURRING_TRANSACTIONS,
      { userId, entityType: "recurringTransaction" }
    ),
    investments: createEntityRepository(db, TABLE_NAMES.INVESTMENTS, {
      userId,
      entityType: "investment"
    }),
    liabilities: createEntityRepository(db, TABLE_NAMES.LIABILITIES, {
      userId,
      entityType: "liability"
    }),
    userPreferences: createEntityRepository(db, TABLE_NAMES.USER_PREFERENCES, {
      userId,
      entityType: "userPreferences"
    }),
    syncMetadata: createSyncMetadataRepository(db, userId),
    pendingOperations: createPendingOperationsRepository(db, userId),
    idMappings: createIdMappingRepository(db, userId),
    syncConflicts: createSyncConflictsRepository(db, userId),

    async runTransaction(tableKeys, callback) {
      const tables = tableKeys.map((key) => db.table(key));
      return db.transaction("rw", tables, callback);
    }
  };
}
