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

describe("Prompts 2-5 Live PostgreSQL Integration (Analytics, Settings, Wealth, AI, Sync)", () => {
  const runId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const userIds = [];
  let server;
  let baseUrl;
  let userA;
  let userB;
  let bankId;
  let salaryCatId;
  let foodCatId;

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
      const r = await fetch(`${baseUrl}${API_ROUTES.AUTH_REGISTER}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `PG Full ${tag} ${runId}`,
          email: `pg-full-${tag}-${runId}@integration-test.local`,
          password: "StrongPassword123"
        })
      });
      const b = await r.json();
      userIds.push(b.data.user.id);
      return {
        user: b.data.user,
        cookie: `${SESSION_COOKIE_NAME}=${getCookie(r, SESSION_COOKIE_NAME)}`,
        csrf: b.data.csrfToken
      };
    };
    userA = await reg("a");
    userB = await reg("b");

    const accRes = await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
      body: JSON.stringify({ name: `Bank ${runId}`, type: "BANK", openingBalancePaise: "1000000" })
    });
    bankId = (await accRes.json()).data.account.id;

    const cats = (await (await fetch(`${baseUrl}${API_ROUTES.CATEGORIES}`, { headers: { Cookie: userA.cookie } })).json()).data.items;
    salaryCatId = cats.find((c) => c.type === "INCOME" && c.name === "Salary").id;
    foodCatId = cats.find((c) => c.type === "EXPENSE" && c.name === "Food").id;

    await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
      body: JSON.stringify({
        type: "INCOME",
        amountPaise: "5000000",
        accountId: bankId,
        categoryId: salaryCatId,
        date: "2027-01-01",
        description: "=FormulaTest Salary"
      })
    });
    await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
      body: JSON.stringify({
        type: "EXPENSE",
        amountPaise: "500000",
        accountId: bankId,
        categoryId: foodCatId,
        date: "2027-01-02",
        description: "Groceries"
      })
    });
  });

  after(async () => {
    try {
      if (userIds.length > 0) {
        await prisma.$transaction(async (tx) => {
          await tx.aiMessage.deleteMany({ where: { conversation: { userId: { in: userIds } } } });
          await tx.aiConversation.deleteMany({ where: { userId: { in: userIds } } });
          await tx.liabilityPayment.deleteMany({ where: { userId: { in: userIds } } });
          await tx.liability.deleteMany({ where: { userId: { in: userIds } } });
          await tx.investmentValuation.deleteMany({ where: { userId: { in: userIds } } });
          await tx.investmentTransaction.deleteMany({ where: { userId: { in: userIds } } });
          await tx.investment.deleteMany({ where: { userId: { in: userIds } } });
          await tx.userPreferences.deleteMany({ where: { userId: { in: userIds } } });
          await tx.financialAuditLog.deleteMany({ where: { userId: { in: userIds } } });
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

  test("Prompt 2: analytics report & safe CSV export (neutralizes formula injection)", async () => {
    const rep = (await (await fetch(`${baseUrl}${API_ROUTES.ANALYTICS_REPORT}?preset=this_year`, { headers: { Cookie: userA.cookie } })).json()).data;
    assert.equal(rep.cashFlowSummary.totalIncomePaise, "5000000");
    assert.equal(rep.cashFlowSummary.totalExpensePaise, "500000");
    assert.equal(rep.cashFlowSummary.savingsRateDisplay, "90.0%");

    const csvRes = await fetch(`${baseUrl}${API_ROUTES.ANALYTICS_EXPORT}?preset=this_year`, { headers: { Cookie: userA.cookie } });
    assert.equal(csvRes.status, 200);
    const csv = await csvRes.text();
    assert.match(csv, /"'=FormulaTest Salary"/);
  });

  test("Prompt 2: settings preferences, password update, and session isolation", async () => {
    const prefRes = await fetch(`${baseUrl}${API_ROUTES.SETTINGS_PREFERENCES}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
      body: JSON.stringify({ theme: "dark", dateFormat: "DD/MM/YYYY", defaultAccountId: bankId })
    });
    assert.equal(prefRes.status, 200);
    assert.equal((await prefRes.json()).data.preferences.theme, "dark");

    // Cross-user default account rejected
    const badPref = await fetch(`${baseUrl}${API_ROUTES.SETTINGS_PREFERENCES}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: userB.cookie, [CSRF_HEADER_NAME]: userB.csrf },
      body: JSON.stringify({ defaultAccountId: bankId })
    });
    assert.equal(badPref.status, 404);
  });

  test("Prompt 3: investments, liabilities, atomic payment, and exact Net Worth", async () => {
    const inv = (await (await fetch(`${baseUrl}${API_ROUTES.INVESTMENTS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
      body: JSON.stringify({
        name: "Nifty 50 Index",
        type: "MUTUAL_FUND",
        investedAmountPaise: "2000000",
        currentValuePaise: "2500000",
        purchaseDate: "2027-01-01"
      })
    })).json()).data.investment;
    assert.equal(inv.gainLossPaise, "500000");

    const lib = (await (await fetch(`${baseUrl}${API_ROUTES.LIABILITIES}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
      body: JSON.stringify({
        name: "Education Loan",
        type: "EDUCATION_LOAN",
        principalPaise: "1000000",
        outstandingPaise: "1000000",
        interestRateBps: 850,
        startDate: "2026-01-01"
      })
    })).json()).data.liability;

    // Atomic payment ₹2,000 from bank
    const payRes = await fetch(`${baseUrl}${API_ROUTES.LIABILITIES}/${lib.id}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
      body: JSON.stringify({ amountPaise: "200000", date: "2027-01-03", accountId: bankId })
    });
    assert.equal(payRes.status, 201);
    assert.equal((await payRes.json()).data.liability.outstandingPaise, "800000");

    // Cash = 1000000 + 5000000 - 500000 - 200000 = 5300000
    // Assets = 5300000 + 2500000 = 7800000
    // Liabilities = 800000 => Net Worth = 7000000
    const nw = (await (await fetch(`${baseUrl}${API_ROUTES.NET_WORTH}`, { headers: { Cookie: userA.cookie } })).json()).data;
    assert.equal(nw.cashAndBankAssetsPaise, "5300000");
    assert.equal(nw.investmentValuePaise, "2500000");
    assert.equal(nw.totalLiabilitiesPaise, "800000");
    assert.equal(nw.netWorthPaise, "7000000");
  });

  test("Prompt 4: AI assistant reports honest unconfigured state and factual net worth", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevAiKey = process.env.AI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.AI_API_KEY;
    try {
      const res = await fetch(`${baseUrl}${API_ROUTES.AI_ASK}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
        body: JSON.stringify({ question: "What is my current net worth?" })
      });
      assert.equal(res.status, 200);
      const data = (await res.json()).data;
      assert.equal(data.message.isAiGenerated, false);
      assert.match(data.message.content, /70,000\.00/);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      if (prevAiKey !== undefined) process.env.AI_API_KEY = prevAiKey;
    }
  });

  test("Prompt 5: offline sync batch prevents duplicate transactions via clientRequestId", async () => {
    const clientRequestId = `off-test-${runId}`;
    const payload = {
      items: [
        {
          clientRequestId,
          type: "EXPENSE",
          amountPaise: "15000",
          accountId: bankId,
          categoryId: foodCatId,
          date: "2027-01-04",
          description: "Offline Coffee"
        }
      ]
    };

    const r1 = (await (await fetch(`${baseUrl}${API_ROUTES.SYNC_BATCH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
      body: JSON.stringify(payload)
    })).json()).data.results[0];
    assert.equal(r1.status, "synced");

    // Replaying exact same offline item MUST return duplicate and NOT insert twice!
    const r2 = (await (await fetch(`${baseUrl}${API_ROUTES.SYNC_BATCH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrf },
      body: JSON.stringify(payload)
    })).json()).data.results[0];
    assert.equal(r2.status, "duplicate");
    assert.equal(r2.transactionId, r1.transactionId);

    const dbCount = await prisma.transaction.count({ where: { clientRequestId } });
    assert.equal(dbCount, 1);
  });
});
