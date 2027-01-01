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

function getCookie(res, name) {
  const list = res.headers.getSetCookie?.() ?? [res.headers.get("set-cookie")].filter(Boolean);
  for (const h of list) {
    if (h.startsWith(`${name}=`)) return h.split(";")[0].slice(name.length + 1);
  }
  return null;
}

describe("Prompt 1 Live PostgreSQL: Savings Goals + Recurring Transactions", () => {
  const runId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const userIds = [];
  let server;
  let baseUrl;
  let userA;
  let userB;

  before(async () => {
    assert.ok(env.DATABASE_URL);
    await prisma.$connect();
    const app = createApp({
      authRepo: createPrismaAuthRepository(prisma),
      financeRepos: createPrismaFinanceRepositories(prisma),
      corsOrigins: ["http://localhost:5173"],
      enableRequestLogger: false,
      rateLimitConfig: { windowMs: 60_000, authMax: 100, generalMax: 500 }
    });
    server = await new Promise((resolve) => {
      const l = app.listen(0, "127.0.0.1", () => resolve(l));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const reg = async (tag) => {
      const res = await fetch(`${baseUrl}${API_ROUTES.AUTH_REGISTER}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `PG P1 ${tag} ${runId}`,
          email: `pg-p1-${tag}-${runId}@integration-test.local`,
          password: "StrongPassword123"
        })
      });
      const body = await res.json();
      userIds.push(body.data.user.id);
      return {
        user: body.data.user,
        cookie: `${SESSION_COOKIE_NAME}=${getCookie(res, SESSION_COOKIE_NAME)}`,
        csrf: body.data.csrfToken
      };
    };
    userA = await reg("a");
    userB = await reg("b");
  });

  after(async () => {
    try {
      if (userIds.length > 0) {
        await prisma.$transaction(async (tx) => {
          await tx.financialAuditLog.deleteMany({ where: { userId: { in: userIds } } });
          await tx.recurringExecution.deleteMany({ where: { userId: { in: userIds } } });
          await tx.recurringTransaction.deleteMany({ where: { userId: { in: userIds } } });
          await tx.savingsGoalEntry.deleteMany({ where: { userId: { in: userIds } } });
          await tx.savingsGoal.deleteMany({ where: { userId: { in: userIds } } });
          await tx.transaction.deleteMany({ where: { userId: { in: userIds } } });
          await tx.category.deleteMany({ where: { userId: { in: userIds } } });
          await tx.account.deleteMany({ where: { userId: { in: userIds } } });
          await tx.session.deleteMany({ where: { userId: { in: userIds } } });
          await tx.user.deleteMany({ where: { id: { in: userIds } } });
        });
      }
    } finally {
      await new Promise((r, j) => server?.close((e) => (e ? j(e) : r())));
      await disconnectDatabase();
    }
  });

  test("tracks savings goal with atomic bank transfer without double-counting assets", async () => {
    const post = async (url, body, u = userA) => {
      const r = await fetch(`${baseUrl}${url}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: u.cookie, [CSRF_HEADER_NAME]: u.csrf },
        body: JSON.stringify(body)
      });
      return { status: r.status, json: await r.json() };
    };

    const bank = (await post(API_ROUTES.ACCOUNTS, { name: `Checking ${runId}`, type: "BANK", openingBalancePaise: "2000000" })).json.data.account;
    const vault = (await post(API_ROUTES.ACCOUNTS, { name: `Vault ${runId}`, type: "SAVINGS", openingBalancePaise: "500000" })).json.data.account;

    const goal = (await post(API_ROUTES.SAVINGS_GOALS, {
      name: `Emergency Fund ${runId}`,
      targetAmountPaise: "1000000",
      linkedAccountId: vault.id
    })).json.data.goal;

    // Contribute ₹4,000 moving real money Checking -> Vault atomically
    const contrib = await post(`${API_ROUTES.SAVINGS_GOALS}/${goal.id}/entries`, {
      type: "CONTRIBUTION",
      amountPaise: "400000",
      date: "2027-01-01",
      fromAccountId: bank.id
    });
    assert.equal(contrib.status, 201);
    assert.equal(contrib.json.data.goal.savedAmountPaise, "400000");
    assert.equal(contrib.json.data.goal.percentageDisplay, "40.0%");

    // Verify account balances moved atomically & total balance did NOT double-count!
    const accList = (await (await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, { headers: { Cookie: userA.cookie } })).json()).data;
    assert.equal(accList.items.find((a) => a.id === bank.id).currentBalancePaise, "1600000");
    assert.equal(accList.items.find((a) => a.id === vault.id).currentBalancePaise, "900000");
    assert.equal(accList.summary.totalBalancePaise, "2500000");

    // Cross-user isolation
    const otherGoal = await fetch(`${baseUrl}${API_ROUTES.SAVINGS_GOALS}/${goal.id}`, { headers: { Cookie: userB.cookie } });
    assert.equal(otherGoal.status, 404);
  });

  test("generates due recurring transactions idempotently and handles catch-up & skip", async () => {
    const post = async (url, body, u = userA) => {
      const r = await fetch(`${baseUrl}${url}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: u.cookie, [CSRF_HEADER_NAME]: u.csrf },
        body: JSON.stringify(body)
      });
      return { status: r.status, json: await r.json() };
    };

    const acc = (await (await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, { headers: { Cookie: userA.cookie } })).json()).data.items[0];
    const cats = (await (await fetch(`${baseUrl}${API_ROUTES.CATEGORIES}`, { headers: { Cookie: userA.cookie } })).json()).data.items;
    const rent = cats.find((c) => c.type === "EXPENSE" && c.name === "Rent");

    const schedule = (await post(API_ROUTES.RECURRING, {
      name: `Rent ${runId}`,
      type: "EXPENSE",
      amountPaise: "100000",
      accountId: acc.id,
      categoryId: rent.id,
      description: "Monthly rent",
      frequency: "MONTHLY",
      startDate: "2026-11-01"
    })).json.data.schedule;

    // First run catches up Nov, Dec, Jan (3 missed occurrences!)
    const run1 = await post(`${API_ROUTES.RECURRING}/process-due`, { asOfDate: "2027-01-01" });
    assert.equal(run1.status, 200);
    assert.equal(run1.json.data.generatedCount, 3);

    // Second run MUST generate 0 duplicates (idempotency!)
    const run2 = await post(`${API_ROUTES.RECURRING}/process-due`, { asOfDate: "2027-01-01" });
    assert.equal(run2.status, 200);
    assert.equal(run2.json.data.generatedCount, 0);

    const execCount = await prisma.recurringExecution.count({ where: { recurringId: schedule.id } });
    assert.equal(execCount, 3);

    // Skip Feb occurrence -> advances nextOccurrenceDate to Mar
    const skipped = await post(`${API_ROUTES.RECURRING}/${schedule.id}/skip`, {});
    assert.equal(skipped.status, 200);
    assert.equal(skipped.json.data.schedule.nextOccurrenceDate, "2027-03-01");
  });
});
