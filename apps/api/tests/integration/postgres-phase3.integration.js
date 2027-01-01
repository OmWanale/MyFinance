import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import {
  API_ROUTES,
  CSRF_HEADER_NAME,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  SESSION_COOKIE_NAME
} from "@my-finance/shared";
import { createApp } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { createPrismaAuthRepository } from "../../src/lib/auth-repository.js";
import { disconnectDatabase, prisma } from "../../src/lib/prisma.js";
import { createPrismaFinanceRepositories } from "../../src/repositories/index.js";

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

async function registerTestUser(baseUrl, { name, email, password }) {
  const res = await fetch(`${baseUrl}${API_ROUTES.AUTH_REGISTER}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password })
  });
  assert.equal(res.status, 201, `Expected 201 registering ${email}`);
  const body = await res.json();
  const cookieValue = extractCookieValue(res, SESSION_COOKIE_NAME);
  assert.ok(cookieValue, "Expected HTTP-only session cookie");
  return {
    user: body.data.user,
    cookie: `${SESSION_COOKIE_NAME}=${cookieValue}`,
    csrfToken: body.data.csrfToken
  };
}

function createFaultInjectablePrismaFinanceRepos(prismaClient) {
  let failNextAudit = false;
  const base = createPrismaFinanceRepositories(prismaClient);

  function wrapBundle(txClient) {
    const bundle = createPrismaFinanceRepositories(txClient);
    const realRecord = bundle.audit.record.bind(bundle.audit);
    bundle.audit.record = async (entry) => {
      if (failNextAudit) {
        failNextAudit = false;
        throw new Error("Simulated failure to verify PostgreSQL transaction rollback");
      }
      return realRecord(entry);
    };
    return bundle;
  }

  return {
    ...base,
    _failNextAuditOnce() {
      failNextAudit = true;
    },
    async runInTransaction(callback) {
      return prismaClient.$transaction(async (tx) => callback(wrapBundle(tx)));
    }
  };
}

describe("Phase 3 Live PostgreSQL + Prisma Integration Verification", () => {
  const runId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const createdUserIds = [];

  let server;
  let baseUrl;
  let financeRepos;
  let userA;
  let userB;
  let bankAccount;
  let savingsAccount;
  let salaryCategory;
  let foodCategory;
  let expenseTx;
  let transferTx;

  before(async () => {
    assert.ok(env.DATABASE_URL, "DATABASE_URL must be configured in apps/api/.env");
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;

    const authRepo = createPrismaAuthRepository(prisma);
    financeRepos = createFaultInjectablePrismaFinanceRepos(prisma);

    const app = createApp({
      authRepo,
      financeRepos,
      corsOrigins: ["http://localhost:5173"],
      enableRequestLogger: false,
      rateLimitConfig: { windowMs: 60_000, authMax: 100, generalMax: 500 }
    });

    server = await new Promise((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    userA = await registerTestUser(baseUrl, {
      name: `PG Test User A (${runId})`,
      email: `pg-test-a-${runId}@integration-test.local`,
      password: "StrongPassword123"
    });
    createdUserIds.push(userA.user.id);

    userB = await registerTestUser(baseUrl, {
      name: `PG Test User B (${runId})`,
      email: `pg-test-b-${runId}@integration-test.local`,
      password: "StrongPassword456"
    });
    createdUserIds.push(userB.user.id);
  });

  after(async () => {
    try {
      // Remove ONLY the dedicated test users created during this run.
      if (createdUserIds.length > 0) {
        await prisma.$transaction(async (tx) => {
          await tx.financialAuditLog.deleteMany({
            where: { userId: { in: createdUserIds } }
          });
          await tx.transaction.deleteMany({
            where: { userId: { in: createdUserIds } }
          });
          await tx.category.deleteMany({
            where: { userId: { in: createdUserIds } }
          });
          await tx.account.deleteMany({
            where: { userId: { in: createdUserIds } }
          });
          await tx.session.deleteMany({
            where: { userId: { in: createdUserIds } }
          });
          await tx.user.deleteMany({
            where: { id: { in: createdUserIds } }
          });
        });
      }
    } finally {
      if (server) {
        await new Promise((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        );
      }
      await disconnectDatabase();
    }
  });

  test("1. creates and retrieves accounts persisted in PostgreSQL", async () => {
    const createBankRes = await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: `PG Bank ${runId}`,
        type: "BANK",
        openingBalancePaise: "1000000" // ₹10,000.00
      })
    });
    assert.equal(createBankRes.status, 201);
    bankAccount = (await createBankRes.json()).data.account;
    assert.equal(bankAccount.openingBalancePaise, "1000000");
    assert.equal(bankAccount.currentBalancePaise, "1000000");

    const createSavingsRes = await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: `PG Savings ${runId}`,
        type: "SAVINGS",
        openingBalancePaise: "250050" // ₹2,500.50
      })
    });
    assert.equal(createSavingsRes.status, 201);
    savingsAccount = (await createSavingsRes.json()).data.account;

    const getRes = await fetch(
      `${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`,
      { headers: { Cookie: userA.cookie } }
    );
    assert.equal(getRes.status, 200);
    const retrieved = (await getRes.json()).data.account;
    assert.equal(retrieved.id, bankAccount.id);
    assert.equal(retrieved.currentBalancePaise, "1000000");

    // Seed & fetch default categories via real PostgreSQL
    const catRes = await fetch(`${baseUrl}${API_ROUTES.CATEGORIES}`, {
      headers: { Cookie: userA.cookie }
    });
    assert.equal(catRes.status, 200);
    const categories = (await catRes.json()).data.items;
    assert.equal(
      categories.length,
      DEFAULT_INCOME_CATEGORIES.length + DEFAULT_EXPENSE_CATEGORIES.length
    );
    salaryCategory = categories.find(
      (c) => c.type === "INCOME" && c.name === "Salary"
    );
    foodCategory = categories.find(
      (c) => c.type === "EXPENSE" && c.name === "Food"
    );
    assert.ok(salaryCategory && foodCategory);
  });

  test("2. creates income transaction and verifies updated account balance", async () => {
    const res = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "INCOME",
        amountPaise: "500010", // ₹5,000.10
        accountId: bankAccount.id,
        categoryId: salaryCategory.id,
        date: "2027-01-01",
        description: `[PG-TEST] Salary ${runId}`,
        paymentMethod: "BANK_TRANSFER"
      })
    });
    assert.equal(res.status, 201);

    const acc = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account;
    assert.equal(acc.currentBalancePaise, "1500010");
    assert.equal(acc.incomePaise, "500010");
  });

  test("3. creates expense transaction and verifies updated account balance", async () => {
    const res = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "EXPENSE",
        amountPaise: "25020", // ₹250.20
        accountId: bankAccount.id,
        categoryId: foodCategory.id,
        date: "2027-01-02",
        description: `[PG-TEST] Groceries ${runId}`,
        notes: "Integration verification expense",
        paymentMethod: "UPI"
      })
    });
    assert.equal(res.status, 201);
    expenseTx = (await res.json()).data.transaction;

    const acc = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account;
    assert.equal(acc.currentBalancePaise, "1474990");
    assert.equal(acc.expensePaise, "25020");
  });

  test("4. transfers funds atomically between accounts and excludes from income/expense", async () => {
    const res = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "TRANSFER",
        amountPaise: "300000", // ₹3,000.00
        accountId: bankAccount.id,
        toAccountId: savingsAccount.id,
        date: "2027-01-03",
        description: `[PG-TEST] Savings transfer ${runId}`,
        paymentMethod: "BANK_TRANSFER"
      })
    });
    assert.equal(res.status, 201);
    transferTx = (await res.json()).data.transaction;

    const listAcc = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data;
    const bankAfter = listAcc.items.find((a) => a.id === bankAccount.id);
    const savingsAfter = listAcc.items.find((a) => a.id === savingsAccount.id);
    assert.equal(bankAfter.currentBalancePaise, "1174990");
    assert.equal(savingsAfter.currentBalancePaise, "550050");
    assert.equal(listAcc.summary.totalBalancePaise, "1725040");

    const txList = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data;
    assert.equal(txList.totals.incomePaise, "500010");
    assert.equal(txList.totals.expensePaise, "25020");
  });

  test("5. edits expense transaction and verifies old effect reversed atomically", async () => {
    const res = await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}/${expenseTx.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: userA.cookie,
          [CSRF_HEADER_NAME]: userA.csrfToken
        },
        body: JSON.stringify({
          amountPaise: "45020", // ₹450.20 (delta -20000 on Bank)
          description: `[PG-TEST] Groceries Updated ${runId}`
        })
      }
    );
    assert.equal(res.status, 200);

    const bankAfter = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account;
    assert.equal(bankAfter.currentBalancePaise, "1154990");
    assert.equal(bankAfter.expensePaise, "45020");
  });

  test("6. soft-deletes transaction, reverses balance, and records immutable audit log", async () => {
    const res = await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}/${expenseTx.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: userA.cookie,
          [CSRF_HEADER_NAME]: userA.csrfToken
        }
      }
    );
    assert.equal(res.status, 200);

    // Balance returns to opening(1000000) + income(500010) - transferOut(300000) = 1200010
    const bankAfter = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account;
    assert.equal(bankAfter.currentBalancePaise, "1200010");
    assert.equal(bankAfter.expensePaise, "0");

    // Soft-deleted row still exists in PostgreSQL
    const dbTx = await prisma.transaction.findUnique({
      where: { id: expenseTx.id }
    });
    assert.ok(dbTx);
    assert.ok(dbTx.deletedAt instanceof Date);

    // Audit trail in PostgreSQL has CREATE, UPDATE, DELETE in order
    const auditLogs = await prisma.financialAuditLog.findMany({
      where: {
        userId: userA.user.id,
        entityType: "TRANSACTION",
        entityId: expenseTx.id
      },
      orderBy: { createdAt: "asc" }
    });
    assert.deepEqual(
      auditLogs.map((l) => l.action),
      ["CREATE", "UPDATE", "DELETE"]
    );
    assert.equal(auditLogs[1].beforeState.amountPaise, "25020");
    assert.equal(auditLogs[1].afterState.amountPaise, "45020");
    assert.ok(auditLogs[2].afterState.deletedAt);
  });

  test("7. rejects cross-user access against real PostgreSQL records", async () => {
    const viewAccount = await fetch(
      `${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`,
      { headers: { Cookie: userB.cookie } }
    );
    assert.equal(viewAccount.status, 404);

    const viewTx = await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}/${transferTx.id}`,
      { headers: { Cookie: userB.cookie } }
    );
    assert.equal(viewTx.status, 404);

    const editCat = await fetch(
      `${baseUrl}${API_ROUTES.CATEGORIES}/${foodCategory.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: userB.cookie,
          [CSRF_HEADER_NAME]: userB.csrfToken
        },
        body: JSON.stringify({ name: "Unauthorized" })
      }
    );
    assert.equal(editCat.status, 404);

    const transactOtherAccount = await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: userB.cookie,
          [CSRF_HEADER_NAME]: userB.csrfToken
        },
        body: JSON.stringify({
          type: "TRANSFER",
          amountPaise: "500",
          accountId: bankAccount.id,
          toAccountId: savingsAccount.id,
          date: "2027-01-04",
          description: "Unauthorized transfer"
        })
      }
    );
    assert.equal(transactOtherAccount.status, 404);
  });

  test("8. rolls back failed transfer inside real PostgreSQL transaction", async () => {
    const txCountBefore = await prisma.transaction.count({
      where: { userId: userA.user.id }
    });
    const auditCountBefore = await prisma.financialAuditLog.count({
      where: { userId: userA.user.id }
    });

    financeRepos._failNextAuditOnce();

    const res = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "TRANSFER",
        amountPaise: "100000",
        accountId: bankAccount.id,
        toAccountId: savingsAccount.id,
        date: "2027-01-05",
        description: `[PG-TEST] Rollback transfer ${runId}`
      })
    });
    assert.equal(res.status, 500);

    const txCountAfter = await prisma.transaction.count({
      where: { userId: userA.user.id }
    });
    const auditCountAfter = await prisma.financialAuditLog.count({
      where: { userId: userA.user.id }
    });
    assert.equal(txCountAfter, txCountBefore);
    assert.equal(auditCountAfter, auditCountBefore);

    const bankAfter = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account;
    const savingsAfter = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${savingsAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account;
    assert.equal(bankAfter.currentBalancePaise, "1200010");
    assert.equal(savingsAfter.currentBalancePaise, "550050");
  });

  test("9. confirms persisted BigInt paise and audit records by direct PostgreSQL re-query", async () => {
    const dbBank = await prisma.account.findUnique({
      where: { id: bankAccount.id }
    });
    assert.equal(typeof dbBank.openingBalancePaise, "bigint");
    assert.equal(dbBank.openingBalancePaise, 1000000n);

    const dbTransfer = await prisma.transaction.findUnique({
      where: { id: transferTx.id }
    });
    assert.equal(typeof dbTransfer.amountPaise, "bigint");
    assert.equal(dbTransfer.amountPaise, 300000n);
    assert.equal(dbTransfer.deletedAt, null);
    assert.equal(dbTransfer.categoryId, null);

    const dbAuditCount = await prisma.financialAuditLog.count({
      where: { userId: userA.user.id }
    });
    // 2 account CREATE + 1 income CREATE + 1 expense CREATE/UPDATE/DELETE + 1 transfer CREATE = 7
    assert.equal(dbAuditCount, 7);
  });
});
