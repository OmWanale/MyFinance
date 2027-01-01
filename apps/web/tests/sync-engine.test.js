import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import {
  OPERATION_STATUSES,
  SYNC_STATUSES,
  closeActiveDatabase,
  computeBackoffMs,
  createLocalRepositories,
  createMyFinanceDb,
  createOfflineRecord,
  deleteOfflineRecord,
  getDatabaseNameForUser,
  pullServerChanges,
  resolveSyncConflict,
  runBidirectionalSync,
  updateOfflineRecord
} from "../src/lib/local-db/index.js";

const dbs = [];
function openTestDb(userId, tag) {
  const name = `${getDatabaseNameForUser(userId)}_${tag}`;
  dbs.push(name);
  return { name, db: createMyFinanceDb(userId, { name, indexedDB, IDBKeyRange }) };
}

afterEach(async () => {
  await closeActiveDatabase();
  while (dbs.length > 0) {
    const name = dbs.pop();
    await new Dexie(name, { indexedDB, IDBKeyRange }).delete();
  }
});

describe("Phase 4 Bidirectional Sync Engine", () => {
  test("uploads offline records in dependency order, maps server IDs, and pulls incremental changes", async () => {
    const userId = "user-p4-order";
    const { db } = openTestDb(userId, "order");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const acc = await createOfflineRecord(repos.accounts, {
      name: "Offline Bank",
      type: "BANK",
      openingBalancePaise: "100000",
      isArchived: false
    });
    const tx = await createOfflineRecord(repos.transactions, {
      type: "INCOME",
      amountPaise: "50000",
      accountLocalId: acc.localId,
      categoryId: "cat_salary",
      date: "2027-01-01",
      description: "Freelance"
    });

    const receivedOrder = [];
    const fetchJson = async (url, opts) => {
      if (url.includes("/sync/push")) {
        const body = JSON.parse(opts.body);
        body.operations.forEach((o) => receivedOrder.push(o.entityType));
        return {
          results: [
            {
              opId: body.operations[0].opId,
              localId: acc.localId,
              serverId: "srv_acc_1",
              entityType: "account",
              status: "synced",
              serverRecord: {
                id: "srv_acc_1",
                name: "Offline Bank",
                type: "BANK",
                openingBalancePaise: "100000",
                isArchived: false,
                updatedAt: "2027-01-01T10:00:00.000Z"
              }
            },
            {
              opId: body.operations[1].opId,
              localId: tx.localId,
              serverId: "srv_tx_1",
              entityType: "transaction",
              status: "duplicate",
              serverRecord: {
                id: "srv_tx_1",
                type: "INCOME",
                amountPaise: "50000",
                accountId: "srv_acc_1",
                date: "2027-01-01",
                description: "Freelance",
                deletedAt: null,
                updatedAt: "2027-01-01T10:00:01.000Z"
              }
            }
          ]
        };
      }
      if (url.includes("/sync/changes")) {
        return {
          cursor: "2027-01-01T10:05:00.000Z",
          changes: {
            accounts: [],
            transactions: [
              {
                id: "srv_tx_other_device",
                type: "EXPENSE",
                amountPaise: "12000",
                accountId: "srv_acc_1",
                date: "2027-01-01",
                description: "Coffee from Phone",
                deletedAt: null,
                updatedAt: "2027-01-01T10:04:00.000Z"
              }
            ],
            budgets: [],
            savingsGoals: [],
            recurringTransactions: [],
            investments: [],
            liabilities: [],
            preferences: null
          }
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const result = await runBidirectionalSync(userId, {
      repos,
      fetchJson,
      getCsrfToken: async () => "csrf-test"
    });

    assert.deepEqual(receivedOrder, ["account", "transaction"]);
    assert.equal(result.push.synced, 2);
    assert.equal(result.pull.applied, 1);
    assert.equal(result.pendingCount, 0);
    assert.equal(await repos.idMappings.getServerId("account", acc.localId), "srv_acc_1");
    assert.equal(await repos.idMappings.getServerId("transaction", tx.localId), "srv_tx_1");
    assert.equal((await repos.transactions.getByServerId("srv_tx_other_device")).description, "Coffee from Phone");
    assert.equal((await repos.syncMetadata.get("global_pull_cursor")).cursor, "2027-01-01T10:05:00.000Z");
    db.close();
  });

  test("handles retryable errors with backoff and preserves permanent failures", async () => {
    const userId = "user-p4-retry";
    const { db } = openTestDb(userId, "retry");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    await createOfflineRecord(repos.accounts, {
      name: "Retry Bank",
      type: "BANK",
      openingBalancePaise: "0",
      isArchived: false
    });
    await createOfflineRecord(repos.accounts, {
      name: "",
      type: "BANK",
      openingBalancePaise: "0",
      isArchived: false
    });

    const fetchJson = async (url, opts) => {
      if (url.includes("/sync/push")) {
        const ops = JSON.parse(opts.body).operations;
        return {
          results: [
            { opId: ops[0].opId, localId: ops[0].localId, entityType: "account", status: "retryable", retryable: true, message: "DB timeout" },
            { opId: ops[1].opId, localId: ops[1].localId, entityType: "account", status: "failed", retryable: false, message: "Account name is required." }
          ]
        };
      }
      return { cursor: "2027-01-01T11:00:00.000Z", changes: {} };
    };

    const res = await runBidirectionalSync(userId, {
      repos,
      fetchJson,
      getCsrfToken: async () => "csrf-test"
    });

    assert.equal(res.push.retryable, 1);
    assert.equal(res.push.failed, 1);
    const allOps = await repos.pendingOperations.listAll();
    const retryOp = allOps.find((o) => o.lastError === "DB timeout");
    const failedOp = allOps.find((o) => o.lastError === "Account name is required.");
    assert.equal(retryOp.status, OPERATION_STATUSES.PENDING);
    assert.equal(retryOp.retryCount, 1);
    assert.equal(failedOp.status, OPERATION_STATUSES.FAILED);
    assert.ok(computeBackoffMs(retryOp.retryCount) >= 2000);
    db.close();
  });

  test("detects concurrent modification conflicts on push and pull, and resolves keep_local vs keep_server", async () => {
    const userId = "user-p4-conflict";
    const { db } = openTestDb(userId, "conflict");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const synced = await repos.accounts.upsertFromServer({
      id: "srv_acc_c1",
      name: "Initial Name",
      type: "BANK",
      openingBalancePaise: "500000",
      isArchived: false,
      updatedAt: "2027-01-01T08:00:00.000Z"
    });
    await updateOfflineRecord(repos.accounts, synced.localId, { name: "Local Edit" });

    // Pull sees newer server timestamp while local record is pending -> MUST create conflict, NOT overwrite!
    await pullServerChanges(repos, {
      fetchJson: async () => ({
        cursor: "2027-01-01T09:00:00.000Z",
        changes: {
          accounts: [
            {
              id: "srv_acc_c1",
              name: "Remote Edit",
              type: "BANK",
              openingBalancePaise: "500000",
              isArchived: false,
              updatedAt: "2027-01-01T08:30:00.000Z"
            }
          ]
        }
      })
    });

    const conflicts = await repos.syncConflicts.listUnresolved();
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].localVersion.name, "Local Edit");
    assert.equal(conflicts[0].serverVersion.name, "Remote Edit");
    assert.equal((await repos.accounts.getByLocalId(synced.localId)).syncStatus, SYNC_STATUSES.CONFLICT);

    // Resolve with keep_local -> re-enqueues UPDATE with latest serverUpdatedAt
    await resolveSyncConflict(repos, conflicts[0].conflictId, "keep_local");
    assert.equal(await repos.syncConflicts.countUnresolved(), 0);
    assert.equal((await repos.accounts.getByLocalId(synced.localId)).name, "Local Edit");

    // Second conflict resolved with keep_server
    const c2 = await repos.syncConflicts.create({
      entityType: "account",
      localId: synced.localId,
      serverId: "srv_acc_c1",
      localVersion: { name: "Local Edit 2" },
      serverVersion: {
        id: "srv_acc_c1",
        name: "Server Wins",
        type: "BANK",
        openingBalancePaise: "500000",
        isArchived: false,
        updatedAt: "2027-01-01T10:00:00.000Z"
      }
    });
    await resolveSyncConflict(repos, c2.conflictId, "keep_server");
    assert.equal((await repos.accounts.getByLocalId(synced.localId)).name, "Server Wins");
    assert.equal((await repos.accounts.getByLocalId(synced.localId)).syncStatus, SYNC_STATUSES.SYNCED);
    db.close();
  });

  test("prevents concurrent single-flight sync executions and handles offline delete + restart", async () => {
    const userId = "user-p4-lock";
    const { name, db } = openTestDb(userId, "lock");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const tx = await repos.transactions.upsertFromServer({
      id: "srv_tx_del",
      type: "EXPENSE",
      amountPaise: "25000",
      accountId: "srv_acc_1",
      date: "2027-01-01",
      description: "To delete",
      updatedAt: "2027-01-01T08:00:00.000Z"
    });
    await deleteOfflineRecord(repos.transactions, tx.localId);
    db.close();

    // Reopen simulating restart with pending delete
    const reopened = createMyFinanceDb(userId, { name, indexedDB, IDBKeyRange });
    await reopened.open();
    const r2 = createLocalRepositories(reopened, userId);
    assert.equal(await r2.pendingOperations.countPending(), 1);

    let pushCalls = 0;
    const fetchJson = async (url, opts) => {
      if (url.includes("/sync/push")) {
        pushCalls += 1;
        await new Promise((r) => setTimeout(r, 25));
        const op = JSON.parse(opts.body).operations[0];
        return {
          results: [
            {
              opId: op.opId,
              localId: op.localId,
              serverId: "srv_tx_del",
              entityType: "transaction",
              status: "synced",
              serverRecord: {
                id: "srv_tx_del",
                type: "EXPENSE",
                amountPaise: "25000",
                accountId: "srv_acc_1",
                date: "2027-01-01",
                description: "To delete",
                deletedAt: "2027-01-01T12:00:00.000Z",
                updatedAt: "2027-01-01T12:00:00.000Z"
              }
            }
          ]
        };
      }
      return { cursor: "2027-01-01T12:00:01.000Z", changes: {} };
    };

    const [a, b] = await Promise.all([
      runBidirectionalSync(userId, { repos: r2, fetchJson, getCsrfToken: async () => "t" }),
      runBidirectionalSync(userId, { repos: r2, fetchJson, getCsrfToken: async () => "t" })
    ]);
    assert.equal(pushCalls, 1);
    assert.equal(a.push.synced, 1);
    assert.equal(b.push.synced, 1);
    assert.equal(await r2.pendingOperations.countPending(), 0);
    reopened.close();
  });

  test("isolates sync state strictly between users", async () => {
    const userA = "user-p4-iso-a";
    const userB = "user-p4-iso-b";
    const { db: dbA } = openTestDb(userA, "isoA");
    const { db: dbB } = openTestDb(userB, "isoB");
    await Promise.all([dbA.open(), dbB.open()]);
    const reposA = createLocalRepositories(dbA, userA);
    const reposB = createLocalRepositories(dbB, userB);

    await createOfflineRecord(reposA.accounts, {
      name: "User A Secret Bank",
      type: "BANK",
      openingBalancePaise: "999900",
      isArchived: false
    });
    assert.equal(await reposA.pendingOperations.countPending(), 1);
    assert.equal(await reposB.pendingOperations.countPending(), 0);
    assert.equal((await reposB.accounts.list()).length, 0);

    dbA.close();
    dbB.close();
  });
});
