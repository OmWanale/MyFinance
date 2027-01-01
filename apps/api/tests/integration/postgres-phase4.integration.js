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

describe("Phase 4 Live PostgreSQL Dashboard Integration", () => {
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
          name: `PG Dash ${label} (${runId})`,
          email: `pg-dash-${label.toLowerCase()}-${runId}@integration-test.local`,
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

  test("aggregates real PostgreSQL balances, charts, categories, and isolates users", async () => {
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
      name: `Dash Bank ${runId}`,
      type: "BANK",
      openingBalancePaise: "1000000"
    });
    const { account: savings } = await post(API_ROUTES.ACCOUNTS, {
      name: `Dash Savings ${runId}`,
      type: "SAVINGS",
      openingBalancePaise: "200000"
    });
    const { account: archived } = await post(API_ROUTES.ACCOUNTS, {
      name: `Dash Archived ${runId}`,
      type: "CASH",
      openingBalancePaise: "777700"
    });
    await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${archived.id}`, {
      method: "DELETE",
      headers: { Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrfToken }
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

    await post(API_ROUTES.TRANSACTIONS, {
      type: "INCOME",
      amountPaise: "5000000",
      accountId: bank.id,
      categoryId: salary.id,
      date: "2027-01-01",
      description: "[PG-DASH] Salary"
    });
    await post(API_ROUTES.TRANSACTIONS, {
      type: "EXPENSE",
      amountPaise: "1500000",
      accountId: bank.id,
      categoryId: rent.id,
      date: "2027-01-02",
      description: "[PG-DASH] Rent"
    });
    await post(API_ROUTES.TRANSACTIONS, {
      type: "EXPENSE",
      amountPaise: "500000",
      accountId: bank.id,
      categoryId: food.id,
      date: "2027-01-03",
      description: "[PG-DASH] Food"
    });
    await post(API_ROUTES.TRANSACTIONS, {
      type: "TRANSFER",
      amountPaise: "1000000",
      accountId: bank.id,
      toAccountId: savings.id,
      date: "2027-01-04",
      description: "[PG-DASH] Transfer"
    });

    // Soft-deleted expense must be excluded from dashboard aggregates
    const { transaction: deleted } = await post(API_ROUTES.TRANSACTIONS, {
      type: "EXPENSE",
      amountPaise: "100000",
      accountId: bank.id,
      categoryId: food.id,
      date: "2027-01-05",
      description: "[PG-DASH] Deleted"
    });
    await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}/${deleted.id}`, {
      method: "DELETE",
      headers: { Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrfToken }
    });

    const dashRes = await fetch(
      `${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}?preset=custom&startDate=2026-12-01&endDate=2027-01-31`,
      { headers: { Cookie: userA.cookie } }
    );
    assert.equal(dashRes.status, 200);
    const data = (await dashRes.json()).data;

    // Total active balance: bank(1000000+5000000-1500000-500000-1000000=3000000) + savings(200000+1000000=1200000) = 4200000
    assert.equal(data.summary.totalBalancePaise, "4200000");
    assert.equal(data.summary.totalIncomePaise, "5000000");
    assert.equal(data.summary.totalExpensePaise, "2000000");
    assert.equal(data.summary.netSavingsPaise, "3000000");
    assert.equal(data.summary.savingsRateDisplay, "60.0%");
    assert.equal(data.monthlySeries.length, 2);
    assert.equal(data.monthlySeries[0].incomePaise, "0");
    assert.equal(data.monthlySeries[1].incomePaise, "5000000");
    assert.equal(data.expenseBreakdown[0].name, "Rent");
    assert.equal(data.expenseBreakdown[0].percentageDisplay, "75.0%");
    assert.equal(data.expenseBreakdown[1].name, "Food");
    assert.equal(data.expenseBreakdown[1].percentageDisplay, "25.0%");
    assert.equal(data.recentTransactions.length, 4);

    // User B sees strictly empty dashboard
    const dashB = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}?preset=all_time`, {
          headers: { Cookie: userB.cookie }
        })
      ).json()
    ).data;
    assert.equal(dashB.summary.totalBalancePaise, "0");
    assert.equal(dashB.accounts.length, 0);
    assert.equal(dashB.recentTransactions.length, 0);
  });
});
