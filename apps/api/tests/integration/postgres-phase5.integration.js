import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import {
  API_ROUTES,
  CSRF_HEADER_NAME,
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

describe("Phase 5 Live PostgreSQL Budgets Integration", () => {
  const runId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const createdUserIds = [];

  let server;
  let baseUrl;
  let userA;
  let userB;

  before(async () => {
    assert.ok(env.DATABASE_URL, "DATABASE_URL must be configured");
    await prisma.$connect();

    const app = createApp({
      authRepo: createPrismaAuthRepository(prisma),
      financeRepos: createPrismaFinanceRepositories(prisma),
      corsOrigins: ["http://localhost:5173"],
      enableRequestLogger: false,
      rateLimitConfig: { windowMs: 60_000, authMax: 100, generalMax: 500 }
    });

    server = await new Promise((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const reg = async (label) => {
      const res = await fetch(`${baseUrl}${API_ROUTES.AUTH_REGISTER}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `PG Budget ${label} (${runId})`,
          email: `pg-budget-${label.toLowerCase()}-${runId}@integration-test.local`,
          password: "StrongPassword123"
        })
      });
      assert.equal(res.status, 201);
      const body = await res.json();
      createdUserIds.push(body.data.user.id);
      return {
        user: body.data.user,
        cookie: `${SESSION_COOKIE_NAME}=${extractCookieValue(res, SESSION_COOKIE_NAME)}`,
        csrfToken: body.data.csrfToken
      };
    };

    userA = await reg("A");
    userB = await reg("B");
  });

  after(async () => {
    try {
      if (createdUserIds.length > 0) {
        await prisma.$transaction(async (tx) => {
          await tx.financialAuditLog.deleteMany({
            where: { userId: { in: createdUserIds } }
          });
          await tx.budget.deleteMany({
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

  test("persists BIGINT budgets, tracks expenses accurately, updates dashboard, and isolates users in PostgreSQL", async () => {
    const post = async (path, payload, user = userA) => {
      const res = await fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: user.cookie,
          [CSRF_HEADER_NAME]: user.csrfToken
        },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 201);
      return (await res.json()).data;
    };

    const { account: bank } = await post(API_ROUTES.ACCOUNTS, {
      name: `Budget Bank ${runId}`,
      type: "BANK",
      openingBalancePaise: "50000000"
    });
    const { account: savings } = await post(API_ROUTES.ACCOUNTS, {
      name: `Budget Savings ${runId}`,
      type: "SAVINGS",
      openingBalancePaise: "10000000"
    });

    const cats = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.CATEGORIES}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.items;
    const salary = cats.find((c) => c.type === "INCOME" && c.name === "Salary");
    const food = cats.find((c) => c.type === "EXPENSE" && c.name === "Food");
    const rent = cats.find((c) => c.type === "EXPENSE" && c.name === "Rent");

    const { budget: overall } = await post(API_ROUTES.BUDGETS, {
      name: `Overall Jan ${runId}`,
      amountPaise: "2500000", // ₹25,000
      period: "MONTHLY",
      startDate: "2027-01-01"
    });
    const { budget: foodBudget } = await post(API_ROUTES.BUDGETS, {
      name: `Food Jan ${runId}`,
      amountPaise: "400000", // ₹4,000
      period: "MONTHLY",
      startDate: "2027-01-01",
      categoryId: food.id
    });

    // Record INCOME, TRANSFER, and EXPENSES
    await post(API_ROUTES.TRANSACTIONS, {
      type: "INCOME",
      amountPaise: "6000000",
      accountId: bank.id,
      categoryId: salary.id,
      date: "2027-01-02",
      description: "[PG-BDG] Salary"
    });
    await post(API_ROUTES.TRANSACTIONS, {
      type: "TRANSFER",
      amountPaise: "1500000",
      accountId: bank.id,
      toAccountId: savings.id,
      date: "2027-01-03",
      description: "[PG-BDG] Transfer"
    });
    await post(API_ROUTES.TRANSACTIONS, {
      type: "EXPENSE",
      amountPaise: "1500000",
      accountId: bank.id,
      categoryId: rent.id,
      date: "2027-01-04",
      description: "[PG-BDG] Rent"
    });
    await post(API_ROUTES.TRANSACTIONS, {
      type: "EXPENSE",
      amountPaise: "450000", // Exceeds Food budget by ₹500
      accountId: bank.id,
      categoryId: food.id,
      date: "2027-01-05",
      description: "[PG-BDG] Groceries"
    });

    // Confirm real BigInt persisted in PostgreSQL
    const dbBudget = await prisma.budget.findUnique({
      where: { id: overall.id }
    });
    assert.equal(typeof dbBudget.amountPaise, "bigint");
    assert.equal(dbBudget.amountPaise, 2500000n);

    // Fetch budgets API & verify calculations
    const listData = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data;
    const foodRow = listData.items.find((b) => b.id === foodBudget.id);
    const overallRow = listData.items.find((b) => b.id === overall.id);
    assert.equal(foodRow.status, "EXCEEDED");
    assert.equal(foodRow.overspentPaise, "50000");
    assert.equal(overallRow.spentPaise, "1950000");
    assert.equal(listData.summary.totalSpentPaise, "1950000"); // deduplicated!

    // Verify Dashboard integration
    const dashData = (
      await (
        await fetch(
          `${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}?preset=this_month`,
          { headers: { Cookie: userA.cookie } }
        )
      ).json()
    ).data;
    assert.equal(dashData.budgetOverview.summary.exceededCount, 1);
    assert.equal(dashData.budgetOverview.summary.totalSpentPaise, "1950000");

    // Verify cross-user isolation
    const otherRes = await fetch(
      `${baseUrl}${API_ROUTES.BUDGETS}/${overall.id}`,
      { headers: { Cookie: userB.cookie } }
    );
    assert.equal(otherRes.status, 404);
  });
});
