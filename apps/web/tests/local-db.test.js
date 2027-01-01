import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import {
  DATABASE_VERSION,
  OPERATION_STATUSES,
  OPERATION_TYPES,
  SYNC_STATUSES,
  TABLE_NAMES,
  assertNoSecrets,
  closeActiveDatabase,
  createLocalRepositories,
  createMyFinanceDb,
  deleteUserDatabase,
  getActiveDatabaseUserId,
  getDatabaseNameForUser,
  openUserDatabase,
  switchUserDatabase
} from "../src/lib/local-db/index.js";

const createdDbNames = [];

function trackDb(userId, suffix = "") {
  const name = `${getDatabaseNameForUser(userId)}${suffix ? `_${suffix}` : ""}`;
  createdDbNames.push(name);
  const db = createMyFinanceDb(userId, { name, indexedDB, IDBKeyRange });
  return { db, name };
}

afterEach(async () => {
  await closeActiveDatabase();
  while (createdDbNames.length > 0) {
    const name = createdDbNames.pop();
    await new Dexie(name, { indexedDB, IDBKeyRange }).delete();
  }
});

describe("Phase 2 Local IndexedDB (Dexie.js)", () => {
  test("initializes version 2 schema with all required tables", async () => {
    const { db } = trackDb("user-init", "1");
    await db.open();
    assert.equal(db.verno, DATABASE_VERSION);
    const names = new Set(db.tables.map((t) => t.name));
    for (const expected of Object.values(TABLE_NAMES)) {
      assert.equal(names.has(expected), true, `Missing table: ${expected}`);
    }
    db.close();
  });

  test("supports CRUD, idMappings, and pending operation queueing for every table", async () => {
    const userId = "user-crud";
    const { db } = trackDb(userId, "1");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const acc = await repos.accounts.putLocal(
      { name: "Primary Bank", type: "BANK", openingBalancePaise: "1000000" },
      { enqueueOperation: true }
    );
    assert.equal(acc.syncStatus, SYNC_STATUSES.PENDING_CREATE);
    assert.equal(await repos.accounts.count(), 1);
    assert.equal(await repos.pendingOperations.countPending(), 1);

    const updatedAcc = await repos.accounts.updateLocal(acc.localId, {
      name: "HDFC Bank"
    });
    assert.equal(updatedAcc.name, "HDFC Bank");
    assert.equal(updatedAcc.syncStatus, SYNC_STATUSES.PENDING_CREATE);

    const serverTx = await repos.transactions.upsertFromServer({
      id: "srv_tx_1",
      type: "EXPENSE",
      amountPaise: "25000",
      accountId: "srv_acc_1",
      accountLocalId: acc.localId,
      date: "2027-01-01",
      description: "Coffee",
      updatedAt: "2027-01-01T10:00:00.000Z"
    });
    assert.equal(serverTx.syncStatus, SYNC_STATUSES.SYNCED);
    assert.equal(
      await repos.idMappings.getLocalId("transaction", "srv_tx_1"),
      serverTx.localId
    );
    assert.equal(
      await repos.idMappings.getServerId("transaction", serverTx.localId),
      "srv_tx_1"
    );
    assert.equal(
      (await repos.transactions.getByServerId("srv_tx_1")).localId,
      serverTx.localId
    );

    const budget = await repos.budgets.putLocal({
      name: "Food",
      amountPaise: "500000",
      period: "MONTHLY",
      startDate: "2027-01-01",
      endDate: "2027-01-31"
    });
    const goal = await repos.savingsGoals.putLocal({
      name: "Emergency",
      targetAmountPaise: "10000000",
      linkedAccountLocalId: acc.localId,
      status: "ACTIVE"
    });
    const rec = await repos.recurringTransactions.putLocal({
      name: "Rent",
      type: "EXPENSE",
      amountPaise: "1500000",
      accountLocalId: acc.localId,
      status: "ACTIVE",
      nextOccurrenceDate: "2027-02-01"
    });
    const inv = await repos.investments.putLocal({
      name: "Nifty 50",
      type: "MUTUAL_FUND",
      investedAmountPaise: "5000000",
      currentValuePaise: "6200000"
    });
    const lib = await repos.liabilities.putLocal({
      name: "Car Loan",
      type: "VEHICLE_LOAN",
      principalPaise: "3000000",
      outstandingPaise: "2000000"
    });
    const pref = await repos.userPreferences.putLocal({
      currency: "INR",
      theme: "light"
    });
    const meta = await repos.syncMetadata.set("accounts", {
      entityType: "account",
      lastSyncedAt: "2027-01-01T10:00:00.000Z",
      status: "ok"
    });
    const op = await repos.pendingOperations.enqueue({
      entityType: "budget",
      localId: budget.localId,
      operation: OPERATION_TYPES.CREATE,
      payload: { name: "Food", amountPaise: "500000" }
    });

    assert.equal(await repos.budgets.count(), 1);
    assert.equal((await repos.savingsGoals.getByLocalId(goal.localId)).name, "Emergency");
    assert.equal((await repos.recurringTransactions.getByLocalId(rec.localId)).name, "Rent");
    assert.equal((await repos.investments.getByLocalId(inv.localId)).currentValuePaise, "6200000");
    assert.equal((await repos.liabilities.getByLocalId(lib.localId)).outstandingPaise, "2000000");
    assert.equal((await repos.userPreferences.getByLocalId(pref.localId)).theme, "light");
    assert.equal((await repos.syncMetadata.get("accounts")).status, meta.status);

    await repos.pendingOperations.markStatus(op.opId, OPERATION_STATUSES.FAILED, {
      lastError: "Offline",
      incrementRetry: true
    });
    const failedOps = await repos.pendingOperations.listByStatus(OPERATION_STATUSES.FAILED);
    assert.equal(failedOps.length, 1);
    assert.equal(failedOps[0].retryCount, 1);

    // Soft delete hides record from default list while preserving history
    await repos.transactions.softDeleteLocal(serverTx.localId, {
      enqueueOperation: true
    });
    assert.equal(await repos.transactions.count(), 0);
    assert.equal(await repos.transactions.count({ includeDeleted: true }), 1);

    assert.equal(await repos.budgets.hardDeleteLocal(budget.localId), true);
    assert.equal(await repos.budgets.count(), 0);

    db.close();
  });

  test("upgrades cleanly from schema version 1 to version 2 without losing data", async () => {
    const dbName = `myfinance_u_upgrade_test_${Date.now()}`;
    createdDbNames.push(dbName);

    // Seed a v1 database
    const v1 = new Dexie(dbName, { indexedDB, IDBKeyRange });
    v1.version(1).stores({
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
    await v1.open();
    await v1.table("accounts").put({
      localId: "loc_v1_acc",
      serverId: "srv_v1_acc",
      userId: "user-up",
      name: "Legacy Bank",
      type: "BANK",
      openingBalancePaise: "500000",
      isArchived: false,
      updatedAt: "2026-12-01T00:00:00.000Z"
    });
    await v1.table("syncMetadata").put({
      key: "user-up:accounts",
      userId: "user-up",
      entityType: "account",
      lastSyncedAt: "2026-12-01T00:00:00.000Z",
      status: "ok",
      updatedAt: "2026-12-01T00:00:00.000Z"
    });
    v1.close();

    // Open with v2 schema and verify upgrade hook backfilled metadata
    const v2 = createMyFinanceDb("user-up", {
      name: dbName,
      indexedDB,
      IDBKeyRange
    });
    await v2.open();
    assert.equal(v2.verno, 3);
    assert.ok(v2.tables.some((t) => t.name === "syncConflicts"));
    const migratedAcc = await v2.table("accounts").get("loc_v1_acc");
    assert.equal(migratedAcc.name, "Legacy Bank");
    assert.equal(migratedAcc.syncStatus, SYNC_STATUSES.SYNCED);
    assert.equal(migratedAcc.deletedAt, null);
    assert.equal(migratedAcc.serverUpdatedAt, null);

    const migratedMeta = await v2.table("syncMetadata").get("user-up:accounts");
    assert.equal(migratedMeta.schemaVersion, 2);
    v2.close();
  });

  test("isolates databases strictly per authenticated user on account switch", async () => {
    const dbA = await openUserDatabase("alice", { indexedDB, IDBKeyRange });
    const reposA = createLocalRepositories(dbA, "alice");
    await reposA.accounts.putLocal({
      name: "Alice Vault",
      type: "BANK",
      openingBalancePaise: "999900"
    });
    assert.equal(getActiveDatabaseUserId(), "alice");

    const dbB = await switchUserDatabase("bob", { indexedDB, IDBKeyRange });
    const reposB = createLocalRepositories(dbB, "bob");
    assert.equal(getActiveDatabaseUserId(), "bob");
    assert.equal(await reposB.accounts.count(), 0);
    await reposB.accounts.putLocal({
      name: "Bob Cash",
      type: "CASH",
      openingBalancePaise: "10000"
    });
    assert.equal(await reposB.accounts.count(), 1);

    // Switch back to Alice and confirm her data is isolated and intact
    const dbA2 = await switchUserDatabase("alice", { indexedDB, IDBKeyRange });
    const aliceAccounts = await createLocalRepositories(dbA2, "alice").accounts.list();
    assert.equal(aliceAccounts.length, 1);
    assert.equal(aliceAccounts[0].name, "Alice Vault");

    await deleteUserDatabase("alice", { indexedDB, IDBKeyRange });
    await deleteUserDatabase("bob", { indexedDB, IDBKeyRange });
  });

  test("rolls back atomic multi-table transactions on failure", async () => {
    const userId = "user-atomic";
    const { db } = trackDb(userId, "1");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    await assert.rejects(
      () =>
        repos.runTransaction(
          [TABLE_NAMES.ACCOUNTS, TABLE_NAMES.TRANSACTIONS],
          async () => {
            await db.table(TABLE_NAMES.ACCOUNTS).put({
              localId: "loc_acc_rollback",
              userId,
              name: "Should Rollback",
              type: "BANK",
              openingBalancePaise: "100000",
              deletedAt: null
            });
            throw new Error("Simulated write failure");
          }
        ),
      /Simulated write failure/
    );

    assert.equal(await repos.accounts.count(), 0);
    assert.equal(await repos.transactions.count(), 0);
    db.close();
  });

  test("rejects secrets and non-integer paise monetary values", async () => {
    assert.throws(() => assertNoSecrets({ passwordHash: "abc" }), /sensitive field/i);
    assert.throws(() => assertNoSecrets({ nested: { GEMINI_API_KEY: "x" } }), /sensitive field/i);

    const userId = "user-guard";
    const { db } = trackDb(userId, "1");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    await assert.rejects(
      () =>
        repos.transactions.putLocal({
          type: "EXPENSE",
          amountPaise: 12.34,
          description: "Bad float money"
        }),
      /integer-paise string/i
    );
    await assert.rejects(
      () =>
        repos.accounts.putLocal({
          name: "Bad",
          type: "BANK",
          csrfToken: "secret-value"
        }),
      /sensitive field/i
    );
    db.close();
  });
});
