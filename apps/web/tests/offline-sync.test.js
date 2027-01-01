import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createClientRequestId,
  enqueueOfflineTransaction,
  listPendingOfflineTransactions,
  removeSyncedOfflineTransaction
} from "../src/lib/offline-sync.js";

describe("Offline transaction sync queue (memory fallback)", () => {
  test("enqueues, lists, and removes pending items with unique idempotency keys", async () => {
    const id1 = createClientRequestId();
    const id2 = createClientRequestId();
    assert.notEqual(id1, id2);

    await enqueueOfflineTransaction({
      clientRequestId: id1,
      type: "EXPENSE",
      amountPaise: "2500",
      description: "Offline lunch"
    });

    const list = await listPendingOfflineTransactions();
    assert.equal(list.some((i) => i.clientRequestId === id1), true);

    await removeSyncedOfflineTransaction(id1);
    const after = await listPendingOfflineTransactions();
    assert.equal(after.some((i) => i.clientRequestId === id1), false);
  });
});
