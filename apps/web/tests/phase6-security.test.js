import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, describe, test } from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import {
  MAX_SYNC_RETRIES,
  OPERATION_STATUSES,
  abortUserSync,
  closeActiveDatabase,
  createLocalRepositories,
  createMyFinanceDb,
  createOfflineRecord,
  decryptLocalPayload,
  deriveKeyFromPassphrase,
  encryptLocalPayload,
  generateAesGcmKey,
  generateSalt,
  getDatabaseNameForUser,
  isEncryptedEnvelope,
  recoverInterruptedOperations,
  runBidirectionalSync,
  tryRegisterBackgroundSync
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

describe("Phase 6 Offline Security, Isolation & Background Sync Recovery", () => {
  test("encrypts and decrypts payloads with AES-256-GCM and rejects wrong keys / tampering", async () => {
    const keyA = await generateAesGcmKey();
    const keyB = await generateAesGcmKey();
    const payload = { description: "Salary", amountPaise: "5000000" };

    const envelope = await encryptLocalPayload(keyA, payload);
    assert.equal(isEncryptedEnvelope(envelope), true);
    assert.equal(isEncryptedEnvelope(payload), false);

    const decrypted = await decryptLocalPayload(keyA, envelope);
    assert.deepEqual(decrypted, payload);

    // Wrong key MUST fail authenticated decryption
    await assert.rejects(() => decryptLocalPayload(keyB, envelope));

    // Tampered ciphertext MUST fail GCM authentication tag verification
    const tamperedCt = `${envelope.ct.slice(0, -2)}${envelope.ct.endsWith("AA") ? "BB" : "AA"}`;
    await assert.rejects(() => decryptLocalPayload(keyA, { ...envelope, ct: tamperedCt }));

    // Tampered IV MUST fail GCM authentication tag verification
    const tamperedIv = `${envelope.iv.slice(0, -2)}${envelope.iv.endsWith("AA") ? "BB" : "AA"}`;
    await assert.rejects(() => decryptLocalPayload(keyA, { ...envelope, iv: tamperedIv }));
  });

  test("derives non-extractable AES-256-GCM key from user passphrase via PBKDF2", async () => {
    const salt = generateSalt(16);
    const key = await deriveKeyFromPassphrase("StrongVaultPass!99", salt, 1000);
    assert.equal(key.extractable, false);

    const envelope = await encryptLocalPayload(key, { account: "Savings", balancePaise: "123456" });
    const roundTrip = await decryptLocalPayload(key, envelope);
    assert.equal(roundTrip.balancePaise, "123456");

    await assert.rejects(() => deriveKeyFromPassphrase("short", salt, 1000));
  });

  test("recovers interrupted in_flight operations back to pending after restart", async () => {
    const userId = "user-p6-recover";
    const { db } = openTestDb(userId, "recover");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const op = await repos.pendingOperations.enqueue({
      entityType: "account",
      localId: "loc_stuck",
      operation: "CREATE",
      payload: { name: "Stuck Bank", type: "BANK", openingBalancePaise: "0" }
    });
    await repos.pendingOperations.markStatus(op.opId, OPERATION_STATUSES.IN_FLIGHT);
    assert.equal(await repos.pendingOperations.countPending(), 0);

    const recoveredCount = await recoverInterruptedOperations(repos);
    assert.equal(recoveredCount, 1);
    assert.equal(await repos.pendingOperations.countPending(), 1);
    db.close();
  });

  test("aborts in-flight sync on logout without overwriting local state or discarding pending ops", async () => {
    const userId = "user-p6-logout";
    const { db } = openTestDb(userId, "logout");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    await createOfflineRecord(repos.accounts, {
      name: "Logout Safe Bank",
      type: "BANK",
      openingBalancePaise: "250000",
      isArchived: false
    });

    const result = await runBidirectionalSync(userId, {
      repos,
      getCsrfToken: async () => "csrf",
      fetchJson: async (url, opts) => {
        // Simulate user logging out mid-request
        abortUserSync(userId);
        const op = JSON.parse(opts.body).operations[0];
        return {
          results: [
            {
              opId: op.opId,
              localId: op.localId,
              serverId: "srv_should_not_apply",
              entityType: "account",
              status: "synced",
              serverRecord: {
                id: "srv_should_not_apply",
                name: "Logout Safe Bank",
                type: "BANK",
                openingBalancePaise: "250000",
                isArchived: false,
                updatedAt: "2027-01-01T12:00:00.000Z"
              }
            }
          ]
        };
      }
    });

    assert.equal(result.aborted, true);
    assert.equal(await repos.idMappings.getServerId("account", (await repos.accounts.list())[0].localId), null);
    db.close();
  });

  test("stops infinite retry loops after MAX_SYNC_RETRIES and preserves ops as failed", async () => {
    const userId = "user-p6-cap";
    const { db } = openTestDb(userId, "cap");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const op = await repos.pendingOperations.enqueue({
      entityType: "account",
      localId: "loc_cap",
      operation: "CREATE",
      payload: { name: "Flaky Bank", type: "BANK", openingBalancePaise: "0" }
    });
    // Advance retryCount to MAX_SYNC_RETRIES - 1
    for (let i = 0; i < MAX_SYNC_RETRIES - 1; i += 1) {
      await repos.pendingOperations.markStatus(op.opId, OPERATION_STATUSES.PENDING, {
        incrementRetry: true
      });
    }

    const res = await runBidirectionalSync(userId, {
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
                entityType: "account",
                status: "retryable",
                retryable: true,
                message: "Still failing"
              }
            ]
          };
        }
        return { cursor: "2027-01-01T12:00:00.000Z", changes: {} };
      }
    });

    assert.equal(res.push.failed, 1);
    assert.equal(await repos.pendingOperations.countPending(), 0);
    const failed = await repos.pendingOperations.listByStatus(OPERATION_STATUSES.FAILED);
    assert.equal(failed.length, 1);
    assert.equal(failed[0].retryCount, MAX_SYNC_RETRIES);
    db.close();
  });

  test("preserves pending ops on 401 expired session and handles unsupported Background Sync safely", async () => {
    const userId = "user-p6-401";
    const { db } = openTestDb(userId, "401");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    await createOfflineRecord(repos.accounts, {
      name: "Expired Session Bank",
      type: "BANK",
      openingBalancePaise: "1000",
      isArchived: false
    });

    await assert.rejects(() =>
      runBidirectionalSync(userId, {
        repos,
        getCsrfToken: async () => "csrf",
        fetchJson: async () => {
          const err = new Error("Unauthorized");
          err.status = 401;
          throw err;
        }
      })
    );

    // Pending op MUST still be intact and recovered back to pending (never lost!)
    assert.equal(await repos.pendingOperations.countPending(), 1);
    // Must not throw when serviceWorker/BackgroundSync is unavailable
    assert.doesNotThrow(() => tryRegisterBackgroundSync());
    db.close();
  });

  test("verifies Workbox service worker config never caches /api/ responses", async () => {
    const configSource = await readFile(new URL("../vite.config.js", import.meta.url), "utf8");
    assert.ok(configSource.includes("navigateFallbackDenylist: [/^\\/api\\//]"));
    assert.ok(configSource.includes('url.pathname.startsWith("/api/")'));
    assert.ok(configSource.includes('handler: "NetworkOnly"'));
  });
});
