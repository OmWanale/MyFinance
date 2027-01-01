import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, describe, test } from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import {
  clearAllFormDraftsForUser,
  clearFormDraft,
  loadFormDraft,
  saveFormDraft
} from "../src/lib/form-drafts.js";
import {
  closeActiveDatabase,
  createLocalRepositories,
  createMyFinanceDb,
  createOfflineRecord,
  deleteOfflineRecord,
  emitSyncStateChange,
  getDatabaseNameForUser,
  hasPendingEntityOps,
  mergeLocalPendingIntoServerList,
  subscribeSyncStateChange,
  updateOfflineRecord
} from "../src/lib/local-db/index.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key: (i) => Array.from(map.keys())[i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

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

describe("Stability, Anti-Reload, Draft Preservation & Local-First Speed Audit", () => {
  test("preserves non-secret form drafts across remounts, rejects secrets, and isolates users", () => {
    const storage = createMemoryStorage();

    assert.equal(
      saveFormDraft(
        "tx_EXPENSE",
        { amount: "450", description: "Dinner" },
        { userId: "user-a", storage }
      ),
      true
    );

    // Rejects forbidden credential fields cleanly
    assert.equal(
      saveFormDraft(
        "bad_draft",
        { amount: "100", password: "secret-password" },
        { userId: "user-a", storage }
      ),
      false
    );

    // User A sees their draft; User B MUST NOT
    assert.deepEqual(
      loadFormDraft("tx_EXPENSE", { userId: "user-a", storage }),
      { amount: "450", description: "Dinner" }
    );
    assert.equal(
      loadFormDraft("tx_EXPENSE", { userId: "user-b", storage }),
      null
    );

    clearFormDraft("tx_EXPENSE", { userId: "user-a", storage });
    assert.equal(loadFormDraft("tx_EXPENSE", { userId: "user-a", storage }), null);

    saveFormDraft("tx_INCOME", { amount: "5000" }, { userId: "user-a", storage });
    saveFormDraft("tx_INCOME", { amount: "9000" }, { userId: "user-b", storage });
    clearAllFormDraftsForUser("user-a", storage);
    assert.equal(loadFormDraft("tx_INCOME", { userId: "user-a", storage }), null);
    assert.deepEqual(
      loadFormDraft("tx_INCOME", { userId: "user-b", storage }),
      { amount: "9000" }
    );
  });

  test("merges pending creates/updates and hides pending deletes cleanly without flicker", async () => {
    const userId = "user-stab-merge";
    const { db } = openTestDb(userId, "merge");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const syncedKeep = await repos.accounts.upsertFromServer({
      id: "srv_1",
      name: "Keep Bank",
      type: "BANK",
      openingBalancePaise: "1000",
      isArchived: false,
      updatedAt: "2027-01-01T00:00:00.000Z"
    });
    const syncedEdit = await repos.accounts.upsertFromServer({
      id: "srv_2",
      name: "Old Name",
      type: "BANK",
      openingBalancePaise: "2000",
      isArchived: false,
      updatedAt: "2027-01-01T00:00:00.000Z"
    });
    const syncedDel = await repos.accounts.upsertFromServer({
      id: "srv_3",
      name: "Deleted Bank",
      type: "CASH",
      openingBalancePaise: "3000",
      isArchived: false,
      updatedAt: "2027-01-01T00:00:00.000Z"
    });

    await updateOfflineRecord(repos.accounts, syncedEdit.localId, { name: "Renamed Local" });
    await deleteOfflineRecord(repos.accounts, syncedDel.localId);
    const localNew = await createOfflineRecord(repos.accounts, {
      name: "Brand New Local",
      type: "SAVINGS",
      openingBalancePaise: "5000",
      isArchived: false
    });

    assert.equal(await hasPendingEntityOps(repos, ["account"]), true);
    assert.equal(await hasPendingEntityOps(repos, ["budget"]), false);

    const merged = await mergeLocalPendingIntoServerList(repos.accounts, [
      { id: syncedKeep.serverId, name: "Keep Bank" },
      { id: syncedEdit.serverId, name: "Old Name" },
      { id: syncedDel.serverId, name: "Deleted Bank" }
    ]);

    assert.equal(merged.length, 3);
    assert.equal(merged[0].localId, localNew.localId);
    assert.equal(merged.find((a) => a.id === "srv_2").name, "Renamed Local");
    assert.equal(merged.some((a) => a.id === "srv_3"), false);
    db.close();
  });

  test("persists local-first financial writes atomically in milliseconds with zero network wait", async () => {
    const userId = "user-stab-speed";
    const { db } = openTestDb(userId, "speed");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const start = performance.now();
    await createOfflineRecord(repos.transactions, {
      type: "EXPENSE",
      amountPaise: "25000",
      accountId: "acc_1",
      categoryId: "cat_food",
      date: "2027-01-01",
      description: "Instant local write test"
    });
    const elapsedMs = performance.now() - start;

    assert.ok(elapsedMs < 250, `Expected fast local write, took ${elapsedMs.toFixed(1)}ms`);
    assert.equal(await repos.pendingOperations.countPending(), 1);
    db.close();
  });

  test("unsubscribing sync listeners prevents duplicate callbacks and leaks", () => {
    let count = 0;
    const unsub = subscribeSyncStateChange(() => {
      count += 1;
    });
    emitSyncStateChange({ kind: "test" });
    unsub();
    emitSyncStateChange({ kind: "test" });
    assert.equal(count, 1);
  });

  test("guarantees service worker never forces unprompted auto-reload or clientsClaim", async () => {
    const bannerSrc = await readFile(
      new URL("../src/components/pwa/pwa-status-banner.jsx", import.meta.url),
      "utf8"
    );
    const viteSrc = await readFile(
      new URL("../vite.config.js", import.meta.url),
      "utf8"
    );

    assert.ok(viteSrc.includes('registerType: "prompt"'));
    assert.equal(viteSrc.includes("clientsClaim: true"), false);
    assert.equal(viteSrc.includes("skipWaiting: true"), false);
    assert.ok(bannerSrc.includes("if (refreshingRef.current)"));
    assert.ok(bannerSrc.includes("hasActiveFormDrafts()"));
  });
});
