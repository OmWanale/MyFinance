import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import {
  OPERATION_STATUSES,
  closeActiveDatabase,
  createLocalRepositories,
  createMyFinanceDb,
  createOfflineRecord,
  deleteOfflineRecord,
  getDatabaseNameForUser,
  isBrowserOffline,
  resolveSyncConflict,
  runBidirectionalSync,
  saveOfflinePreferences,
  subscribeSyncStateChange,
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

describe("Phase 5 Reactive Sync Status & Offline UX", () => {
  test("emits reactive sync state events immediately across all 8 financial modules", async () => {
    const userId = "user-p5-events";
    const { db } = openTestDb(userId, "events");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const events = [];
    const unsubscribe = subscribeSyncStateChange((detail) => {
      if (detail.userId === userId) events.push(detail);
    });

    try {
      const acc = await createOfflineRecord(repos.accounts, {
        name: "Reactive Bank",
        type: "BANK",
        openingBalancePaise: "50000",
        isArchived: false
      });
      await createOfflineRecord(repos.transactions, {
        type: "INCOME",
        amountPaise: "10000",
        accountLocalId: acc.localId,
        date: "2027-01-01",
        description: "Test"
      });
      await createOfflineRecord(repos.budgets, {
        name: "Food",
        amountPaise: "50000",
        period: "MONTHLY",
        startDate: "2027-01-01",
        endDate: "2027-01-31",
        isArchived: false
      });
      await createOfflineRecord(repos.savingsGoals, {
        name: "Emergency",
        targetAmountPaise: "500000",
        status: "ACTIVE"
      });
      await createOfflineRecord(repos.recurringTransactions, {
        name: "Internet",
        type: "EXPENSE",
        amountPaise: "79900",
        accountLocalId: acc.localId,
        categoryId: "cat_util",
        frequency: "MONTHLY",
        startDate: "2027-01-01",
        status: "ACTIVE"
      });
      await createOfflineRecord(repos.investments, {
        name: "FD",
        type: "FIXED_DEPOSIT",
        investedAmountPaise: "100000",
        currentValuePaise: "105000",
        purchaseDate: "2027-01-01",
        isArchived: false
      });
      await createOfflineRecord(repos.liabilities, {
        name: "Phone EMI",
        type: "OTHER",
        principalPaise: "200000",
        outstandingPaise: "100000",
        startDate: "2027-01-01",
        isArchived: false
      });
      await saveOfflinePreferences(repos, { theme: "dark" });
      await updateOfflineRecord(repos.accounts, acc.localId, { name: "Updated Bank" });
      await deleteOfflineRecord(repos.accounts, acc.localId);

      const enqueued = events.filter((e) => e.kind === "op_enqueued");
      assert.equal(enqueued.length, 10);
      assert.equal(await repos.pendingOperations.countPending(), 10);
    } finally {
      unsubscribe();
      db.close();
    }
  });

  test("tracks pending, failed, conflict resolution, and last sync persistence across reload", async () => {
    const userId = "user-p5-counts";
    const { name, db } = openTestDb(userId, "counts");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const events = [];
    const unsubscribe = subscribeSyncStateChange((d) => {
      if (d.userId === userId) events.push(d.kind);
    });

    try {
      await createOfflineRecord(repos.accounts, {
        name: "Good Bank",
        type: "BANK",
        openingBalancePaise: "10000",
        isArchived: false
      });
      await createOfflineRecord(repos.accounts, {
        name: "",
        type: "BANK",
        openingBalancePaise: "0",
        isArchived: false
      });

      const syncRes = await runBidirectionalSync(userId, {
        repos,
        getCsrfToken: async () => "csrf",
        fetchJson: async (url, opts) => {
          if (url.includes("/sync/push")) {
            const ops = JSON.parse(opts.body).operations;
            return {
              results: [
                {
                  opId: ops[0].opId,
                  localId: ops[0].localId,
                  serverId: "srv_good",
                  entityType: "account",
                  status: "synced",
                  serverRecord: {
                    id: "srv_good",
                    name: "Good Bank",
                    type: "BANK",
                    openingBalancePaise: "10000",
                    isArchived: false,
                    updatedAt: "2027-01-01T12:00:00.000Z"
                  }
                },
                {
                  opId: ops[1].opId,
                  localId: ops[1].localId,
                  entityType: "account",
                  status: "failed",
                  retryable: false,
                  message: "Name required."
                }
              ]
            };
          }
          return { cursor: "2027-01-01T12:05:00.000Z", changes: {} };
        }
      });

      assert.equal(syncRes.pendingCount, 0);
      assert.equal((await repos.pendingOperations.listByStatus(OPERATION_STATUSES.FAILED)).length, 1);
      assert.ok(events.includes("op_status"));

      // Conflict event + resolution flow
      const c = await repos.syncConflicts.create({
        entityType: "account",
        localId: "loc_x",
        serverId: "srv_good",
        localVersion: { name: "Local X" },
        serverVersion: { id: "srv_good", name: "Good Bank", type: "BANK", openingBalancePaise: "10000", isArchived: false, updatedAt: "2027-01-01T12:06:00.000Z" }
      });
      assert.ok(events.includes("conflict_created"));
      await resolveSyncConflict(repos, c.conflictId, "keep_server");
      assert.ok(events.includes("conflict_resolved"));
      assert.equal(await repos.syncConflicts.countUnresolved(), 0);
      db.close();

      // Reload simulation verifies lastSyncedAt cursor persists
      const reopened = createMyFinanceDb(userId, { name, indexedDB, IDBKeyRange });
      await reopened.open();
      const r2 = createLocalRepositories(reopened, userId);
      const cursorMeta = await r2.syncMetadata.get("global_pull_cursor");
      assert.equal(cursorMeta.lastSyncedAt, "2027-01-01T12:05:00.000Z");
      assert.equal((await r2.pendingOperations.listByStatus(OPERATION_STATUSES.FAILED)).length, 1);
      reopened.close();
    } finally {
      unsubscribe();
    }
  });

  test("isBrowserOffline detects explicit offline state cleanly", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    try {
      Object.defineProperty(globalThis, "navigator", {
        value: { onLine: false },
        configurable: true
      });
      assert.equal(isBrowserOffline(), true);

      Object.defineProperty(globalThis, "navigator", {
        value: { onLine: true },
        configurable: true
      });
      assert.equal(isBrowserOffline(), false);
    } finally {
      if (original) {
        Object.defineProperty(globalThis, "navigator", original);
      }
    }
  });
});
