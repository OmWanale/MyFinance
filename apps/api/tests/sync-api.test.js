import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  API_ROUTES,
  CSRF_HEADER_NAME,
  SESSION_COOKIE_NAME
} from "@my-finance/shared";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

function extractCookieValue(response, cookieName) {
  const headers =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie")].filter(Boolean);
  for (const header of headers) {
    if (header.startsWith(`${cookieName}=`)) {
      return header.split(";")[0].slice(cookieName.length + 1);
    }
  }
  return null;
}

async function registerUser(baseUrl, { name, email, password }) {
  const res = await fetch(`${baseUrl}${API_ROUTES.AUTH_REGISTER}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password })
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  return {
    user: body.data.user,
    cookie: `${SESSION_COOKIE_NAME}=${extractCookieValue(res, SESSION_COOKIE_NAME)}`,
    csrfToken: body.data.csrfToken
  };
}

describe("Phase 4 Bidirectional Sync API (Live PostgreSQL)", () => {
  let server;
  let baseUrl;
  let userA;
  let userB;
  let createdAccountId;
  let createdTxId;
  const password = "SyncTestPassword!123";

  before(async () => {
    const app = createApp({ enableRequestLogger: false });
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const ts = Date.now();
    userA = await registerUser(baseUrl, {
      name: "Sync User A",
      email: `sync-e2e-a-${ts}@integration-test.local`,
      password
    });
    userB = await registerUser(baseUrl, {
      name: "Sync User B",
      email: `sync-e2e-b-${ts}@integration-test.local`,
      password
    });
  });

  after(async () => {
    if (userA?.user?.id) {
      await prisma.user.deleteMany({ where: { id: userA.user.id } });
    }
    if (userB?.user?.id) {
      await prisma.user.deleteMany({ where: { id: userB.user.id } });
    }
    await new Promise((resolve) => server?.close(resolve) ?? resolve());
    await prisma.$disconnect();
  });

  test("enforces auth and CSRF on sync endpoints", async () => {
    const unauth = await fetch(`${baseUrl}${API_ROUTES.SYNC_CHANGES}`);
    assert.equal(unauth.status, 401);

    const noCsrf = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie
      },
      body: JSON.stringify({ operations: [] })
    });
    assert.equal(noCsrf.status, 403);
  });

  test("pushes offline account and transaction in dependency order with idempotency", async () => {
    const cat = await prisma.category.create({
      data: {
        userId: userA.user.id,
        name: "Sync Salary",
        type: "INCOME",
        isDefault: false
      }
    });

    const clientRequestId = `e2e_tx_${Date.now()}`;
    const res = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        operations: [
          {
            opId: "op_acc_1",
            entityType: "account",
            localId: "loc_acc_1",
            operation: "CREATE",
            payload: {
              name: "E2E Sync Bank",
              type: "BANK",
              openingBalancePaise: "1000000"
            }
          },
          {
            opId: "op_tx_1",
            entityType: "transaction",
            localId: "loc_tx_1",
            operation: "CREATE",
            clientRequestId,
            payload: {
              type: "INCOME",
              amountPaise: "250000",
              accountLocalId: "loc_acc_1",
              categoryId: cat.id,
              date: "2027-01-01",
              description: "Offline Sync Salary"
            }
          }
        ]
      })
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    const [accRes, txRes] = body.data.results;
    assert.equal(accRes.status, "synced");
    assert.equal(txRes.status, "synced");
    createdAccountId = accRes.serverId;
    createdTxId = txRes.serverId;

    // Replay same transaction op -> MUST return duplicate and create zero extra DB rows
    const replayRes = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        operations: [
          {
            opId: "op_tx_1_retry",
            entityType: "transaction",
            localId: "loc_tx_1",
            operation: "CREATE",
            clientRequestId,
            payload: {
              type: "INCOME",
              amountPaise: "250000",
              accountId: createdAccountId,
              categoryId: cat.id,
              date: "2027-01-01",
              description: "Offline Sync Salary"
            }
          }
        ]
      })
    });
    assert.equal(replayRes.status, 200);
    const replayBody = await replayRes.json();
    assert.equal(replayBody.data.results[0].status, "duplicate");
    assert.equal(replayBody.data.results[0].serverId, createdTxId);

    const txCount = await prisma.transaction.count({
      where: { userId: userA.user.id, clientRequestId }
    });
    assert.equal(txCount, 1);
  });

  test("detects stale revision conflicts instead of overwriting", async () => {
    const res = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        operations: [
          {
            opId: "op_acc_stale",
            entityType: "account",
            localId: "loc_acc_1",
            serverId: createdAccountId,
            operation: "UPDATE",
            expectedServerUpdatedAt: "2020-01-01T00:00:00.000Z",
            payload: { name: "Should Conflict" }
          }
        ]
      })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.results[0].status, "conflict");
    assert.equal(body.data.results[0].serverRecord.name, "E2E Sync Bank");
  });

  test("syncs soft delete, incremental changes, and enforces cross-user isolation", async () => {
    const delRes = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        operations: [
          {
            opId: "op_tx_del",
            entityType: "transaction",
            localId: "loc_tx_1",
            serverId: createdTxId,
            operation: "DELETE",
            payload: {}
          }
        ]
      })
    });
    assert.equal(delRes.status, 200);
    const delBody = await delRes.json();
    assert.equal(delBody.data.results[0].status, "synced");
    assert.ok(delBody.data.results[0].serverRecord.deletedAt);

    // User A incremental pull sees their deleted transaction
    const pullARes = await fetch(`${baseUrl}${API_ROUTES.SYNC_CHANGES}`, {
      headers: { Cookie: userA.cookie }
    });
    assert.equal(pullARes.status, 200);
    const pullA = await pullARes.json();
    assert.ok(pullA.data.changes.transactions.some((t) => t.id === createdTxId && t.deletedAt));

    // User B incremental pull MUST NEVER see User A's records
    const pullBRes = await fetch(`${baseUrl}${API_ROUTES.SYNC_CHANGES}`, {
      headers: { Cookie: userB.cookie }
    });
    assert.equal(pullBRes.status, 200);
    const pullB = await pullBRes.json();
    assert.equal(pullB.data.changes.accounts.some((a) => a.id === createdAccountId), false);
    assert.equal(pullB.data.changes.transactions.some((t) => t.id === createdTxId), false);

    // Future cursor returns empty delta
    const emptyRes = await fetch(
      `${baseUrl}${API_ROUTES.SYNC_CHANGES}?since=${encodeURIComponent(pullA.data.cursor)}`,
      { headers: { Cookie: userA.cookie } }
    );
    assert.equal(emptyRes.status, 200);
    const emptyBody = await emptyRes.json();
    assert.equal(emptyBody.data.changes.transactions.length, 0);
  });

  test("syncs recurring transactions (CREATE/duplicate/UPDATE/conflict/DELETE) with full validation", async () => {
    const expCat = await prisma.category.create({
      data: {
        userId: userA.user.id,
        name: "Sync Rent",
        type: "EXPENSE",
        isDefault: false
      }
    });

    // CREATE
    const createRes = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        operations: [
          {
            opId: "op_rec_create",
            entityType: "recurringTransaction",
            localId: "loc_rec_1",
            operation: "CREATE",
            payload: {
              name: "Monthly Rent",
              type: "EXPENSE",
              amountPaise: "1500000",
              accountId: createdAccountId,
              categoryId: expCat.id,
              description: "Apartment rent",
              frequency: "MONTHLY",
              startDate: "2027-01-01"
            }
          }
        ]
      })
    });
    assert.equal(createRes.status, 200);
    const createBody = await createRes.json();
    assert.equal(createBody.data.results[0].status, "synced");
    const recServerId = createBody.data.results[0].serverId;

    // Duplicate CREATE replay -> returns duplicate without extra row
    const dupRes = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        operations: [
          {
            opId: "op_rec_dup",
            entityType: "recurringTransaction",
            localId: "loc_rec_1",
            operation: "CREATE",
            payload: {
              name: "Monthly Rent",
              type: "EXPENSE",
              amountPaise: "1500000",
              accountId: createdAccountId,
              categoryId: expCat.id,
              description: "Apartment rent",
              frequency: "MONTHLY",
              startDate: "2027-01-01"
            }
          }
        ]
      })
    });
    const dupBody = await dupRes.json();
    assert.equal(dupBody.data.results[0].status, "duplicate");
    assert.equal(dupBody.data.results[0].serverId, recServerId);

    // UPDATE
    const updRes = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        operations: [
          {
            opId: "op_rec_upd",
            entityType: "recurringTransaction",
            localId: "loc_rec_1",
            serverId: recServerId,
            operation: "UPDATE",
            payload: { amountPaise: "1600000", status: "PAUSED" }
          }
        ]
      })
    });
    const updBody = await updRes.json();
    assert.equal(updBody.data.results[0].status, "synced");
    assert.equal(updBody.data.results[0].serverRecord.amountPaise, "1600000");
    assert.equal(updBody.data.results[0].serverRecord.status, "PAUSED");

    // Stale conflict
    const staleRes = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        operations: [
          {
            opId: "op_rec_stale",
            entityType: "recurringTransaction",
            localId: "loc_rec_1",
            serverId: recServerId,
            operation: "UPDATE",
            expectedServerUpdatedAt: "2020-01-01T00:00:00.000Z",
            payload: { name: "Stale Rename" }
          }
        ]
      })
    });
    const staleBody = await staleRes.json();
    assert.equal(staleBody.data.results[0].status, "conflict");

    // DELETE -> marks CANCELLED
    const delRes = await fetch(`${baseUrl}${API_ROUTES.SYNC_PUSH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        operations: [
          {
            opId: "op_rec_del",
            entityType: "recurringTransaction",
            localId: "loc_rec_1",
            serverId: recServerId,
            operation: "DELETE",
            payload: {}
          }
        ]
      })
    });
    const delBody = await delRes.json();
    assert.equal(delBody.data.results[0].status, "synced");
    assert.equal(delBody.data.results[0].serverRecord.status, "CANCELLED");

    // Verify incremental pull includes cancelled schedule for User A and NOT User B
    const pullA = await (
      await fetch(`${baseUrl}${API_ROUTES.SYNC_CHANGES}`, {
        headers: { Cookie: userA.cookie }
      })
    ).json();
    assert.ok(pullA.data.changes.recurringTransactions.some((r) => r.id === recServerId && r.status === "CANCELLED"));

    const pullB = await (
      await fetch(`${baseUrl}${API_ROUTES.SYNC_CHANGES}`, {
        headers: { Cookie: userB.cookie }
      })
    ).json();
    assert.equal(pullB.data.changes.recurringTransactions.some((r) => r.id === recServerId), false);
  });

  test("does not skip records sharing the exact same updatedAt timestamp at cursor boundary", async () => {
    const sharedTs = new Date("2027-06-15T10:00:00.500Z");
    const acc1 = await prisma.account.create({
      data: {
        userId: userA.user.id,
        name: "Tie Timestamp A",
        type: "CASH",
        openingBalancePaise: 100n,
        updatedAt: sharedTs
      }
    });
    const acc2 = await prisma.account.create({
      data: {
        userId: userA.user.id,
        name: "Tie Timestamp B",
        type: "CASH",
        openingBalancePaise: 200n,
        updatedAt: sharedTs
      }
    });

    const res = await fetch(
      `${baseUrl}${API_ROUTES.SYNC_CHANGES}?since=${encodeURIComponent(sharedTs.toISOString())}`,
      { headers: { Cookie: userA.cookie } }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    const ids = body.data.changes.accounts.map((a) => a.id);
    assert.ok(ids.includes(acc1.id));
    assert.ok(ids.includes(acc2.id));
  });
});
