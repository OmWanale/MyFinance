import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import {
  closeActiveDatabase,
  createLocalRepositories,
  createMyFinanceDb,
  createOfflineRecord,
  getDatabaseNameForUser
} from "../src/lib/local-db/index.js";
import {
  clearOfflineSessionProfile,
  loadOfflineSessionProfile,
  saveOfflineSessionProfile
} from "../src/lib/offline-session.js";

function createMemoryStorage() {
  const map = new Map();
  return {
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

describe("Offline Authentication Session Metadata & Isolation", () => {
  test("persists ONLY non-secret profile fields and strips credentials/tokens", () => {
    const storage = createMemoryStorage();
    const saved = saveOfflineSessionProfile(
      {
        id: "user_123",
        name: "Asha",
        email: "asha@example.com",
        password: "secret",
        passwordHash: "hash",
        csrfToken: "csrf-abc",
        sessionToken: "sess-xyz",
        accessToken: "jwt-123"
      },
      storage
    );

    assert.equal(saved.id, "user_123");
    assert.equal(saved.name, "Asha");
    assert.equal(saved.email, "asha@example.com");
    assert.ok(saved.lastAuthenticatedAt);
    assert.equal("password" in saved, false);
    assert.equal("passwordHash" in saved, false);
    assert.equal("csrfToken" in saved, false);
    assert.equal("sessionToken" in saved, false);
    assert.equal("accessToken" in saved, false);

    const loaded = loadOfflineSessionProfile(storage);
    assert.deepEqual(Object.keys(loaded).sort(), [
      "email",
      "id",
      "lastAuthenticatedAt",
      "name"
    ]);
  });

  test("returns null for first-time user or corrupted storage metadata", () => {
    const storage = createMemoryStorage();
    assert.equal(loadOfflineSessionProfile(storage), null);

    storage.setItem("my_finance_last_session", "{not-valid-json");
    assert.equal(loadOfflineSessionProfile(storage), null);

    storage.setItem("my_finance_last_session", JSON.stringify({ name: "No ID" }));
    assert.equal(loadOfflineSessionProfile(storage), null);
  });

  test("clears offline session metadata on logout without deleting pending operations", async () => {
    const storage = createMemoryStorage();
    const userId = "user-off-logout";
    saveOfflineSessionProfile({ id: userId, name: "Dev", email: "dev@example.com" }, storage);

    const { name, db } = openTestDb(userId, "logout");
    await db.open();
    const repos = createLocalRepositories(db, userId);
    await createOfflineRecord(repos.accounts, {
      name: "Pending Offline Bank",
      type: "BANK",
      openingBalancePaise: "50000",
      isArchived: false
    });
    assert.equal(await repos.pendingOperations.countPending(), 1);
    db.close();

    // Explicit logout clears session metadata
    clearOfflineSessionProfile(storage);
    assert.equal(loadOfflineSessionProfile(storage), null);

    // Pending operations MUST remain safely stored for when the user signs back in
    const reopened = createMyFinanceDb(userId, { name, indexedDB, IDBKeyRange });
    await reopened.open();
    const r2 = createLocalRepositories(reopened, userId);
    assert.equal(await r2.pendingOperations.countPending(), 1);
    reopened.close();
  });

  test("isolates per-user Dexie databases strictly on account switch", async () => {
    const storage = createMemoryStorage();
    saveOfflineSessionProfile({ id: "user-a", name: "A", email: "a@example.com" }, storage);
    const { db: dbA } = openTestDb("user-a", "swA");
    const { db: dbB } = openTestDb("user-b", "swB");
    await Promise.all([dbA.open(), dbB.open()]);
    const reposA = createLocalRepositories(dbA, "user-a");
    const reposB = createLocalRepositories(dbB, "user-b");

    await createOfflineRecord(reposA.accounts, {
      name: "User A Private",
      type: "BANK",
      openingBalancePaise: "999900",
      isArchived: false
    });

    // Switch cached user profile to User B
    saveOfflineSessionProfile({ id: "user-b", name: "B", email: "b@example.com" }, storage);
    assert.equal(loadOfflineSessionProfile(storage).id, "user-b");
    assert.equal((await reposB.accounts.list()).length, 0);
    assert.equal(await reposB.pendingOperations.countPending(), 0);
    dbA.close();
    dbB.close();
  });
});
