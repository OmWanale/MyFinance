import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  API_ROUTES,
  CSRF_HEADER_NAME,
  SESSION_COOKIE_NAME,
  computeBasisPoints,
  formatBasisPointsAsPercent,
  getTodayInIst,
  resolveDashboardDateRange
} from "@my-finance/shared";
import { createApp } from "../src/app.js";
import {
  createInMemoryAuthRepository,
  createInMemoryFinanceRepositories
} from "./in-memory-repos.js";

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

describe("Shared dashboard date range (Asia/Kolkata) & BigInt percentages", () => {
  test("computes Asia/Kolkata date across UTC midnight boundary", () => {
    // 2027-01-31 19:00:00Z is already 2027-02-01 00:30:00 IST
    const utcMoment = new Date("2027-01-31T19:00:00.000Z");
    assert.equal(getTodayInIst(utcMoment), "2027-02-01");

    const thisMonth = resolveDashboardDateRange({ preset: "this_month" }, utcMoment);
    assert.equal(thisMonth.startDate, "2027-02-01");
    assert.equal(thisMonth.endDate, "2027-02-28");
    assert.equal(thisMonth.timezone, "Asia/Kolkata");

    const lastMonth = resolveDashboardDateRange({ preset: "last_month" }, utcMoment);
    assert.equal(lastMonth.startDate, "2027-01-01");
    assert.equal(lastMonth.endDate, "2027-01-31");

    const last3 = resolveDashboardDateRange({ preset: "last_3_months" }, utcMoment);
    assert.equal(last3.startDate, "2026-12-01");
    assert.equal(last3.endDate, "2027-02-01");

    const thisYear = resolveDashboardDateRange({ preset: "this_year" }, utcMoment);
    assert.equal(thisYear.startDate, "2027-01-01");
    assert.equal(thisYear.endDate, "2027-12-31");

    const allTime = resolveDashboardDateRange({ preset: "all_time" }, utcMoment);
    assert.equal(allTime.startDate, null);
    assert.equal(allTime.endDate, null);
  });

  test("computes exact basis points and handles zero denominator safely", () => {
    assert.equal(computeBasisPoints(0n, 0n), null);
    assert.equal(computeBasisPoints(-500n, 0n), null);
    assert.equal(formatBasisPointsAsPercent(null), "—");

    assert.equal(computeBasisPoints(2500n, 10000n), 2500);
    assert.equal(formatBasisPointsAsPercent(2500), "25.0%");

    // BigInt precision beyond Number.MAX_SAFE_INTEGER
    const largeIncome = 900719925474099300n;
    const largeSavings = 450359962737049650n;
    assert.equal(computeBasisPoints(largeSavings, largeIncome), 5000);
    assert.equal(formatBasisPointsAsPercent(5000), "50.0%");

    // Negative savings rate
    assert.equal(computeBasisPoints(-1255n, 10000n), -1255);
    assert.equal(formatBasisPointsAsPercent(-1255), "-12.6%");
  });
});

describe("Phase 4 Dashboard Overview API", () => {
  let server;
  let baseUrl;
  let userA;
  let userB;
  let bankAcc;
  let savingsAcc;
  let archivedAcc;
  let salaryCat;
  let foodCat;
  let rentCat;

  before(async () => {
    const authRepo = createInMemoryAuthRepository();
    const financeRepos = createInMemoryFinanceRepositories();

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

    userA = await registerUser(baseUrl, {
      name: "Kavya Menon",
      email: "kavya@example.com",
      password: "StrongPassword123"
    });
    userB = await registerUser(baseUrl, {
      name: "Empty User",
      email: "empty@example.com",
      password: "StrongPassword456"
    });

    const postJson = async (url, payload, user = userA) => {
      const res = await fetch(`${baseUrl}${url}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: user.cookie,
          [CSRF_HEADER_NAME]: user.csrfToken
        },
        body: JSON.stringify(payload)
      });
      return { status: res.status, json: await res.json() };
    };

    bankAcc = (
      await postJson(API_ROUTES.ACCOUNTS, {
        name: "Main Bank",
        type: "BANK",
        openingBalancePaise: "500000" // ₹5,000.00
      })
    ).json.data.account;

    savingsAcc = (
      await postJson(API_ROUTES.ACCOUNTS, {
        name: "Savings Vault",
        type: "SAVINGS",
        openingBalancePaise: "100000" // ₹1,000.00
      })
    ).json.data.account;

    archivedAcc = (
      await postJson(API_ROUTES.ACCOUNTS, {
        name: "Old Wallet",
        type: "CASH",
        openingBalancePaise: "999900" // ₹9,999.00 (should be excluded once archived!)
      })
    ).json.data.account;

    await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${archivedAcc.id}`, {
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
    salaryCat = cats.find((c) => c.type === "INCOME" && c.name === "Salary");
    foodCat = cats.find((c) => c.type === "EXPENSE" && c.name === "Food");
    rentCat = cats.find((c) => c.type === "EXPENSE" && c.name === "Rent");

    // 2026-11: Income ₹10,000.00
    await postJson(API_ROUTES.TRANSACTIONS, {
      type: "INCOME",
      amountPaise: "1000000",
      accountId: bankAcc.id,
      categoryId: salaryCat.id,
      date: "2026-11-10",
      description: "Nov Salary"
    });

    // 2026-12: (no transactions — tests zero-filled gap month!)

    // 2027-01: Income ₹20,000.00, Rent ₹5,000.00, Food ₹2,500.00, Transfer ₹3,000.00
    await postJson(API_ROUTES.TRANSACTIONS, {
      type: "INCOME",
      amountPaise: "2000000",
      accountId: bankAcc.id,
      categoryId: salaryCat.id,
      date: "2027-01-01",
      description: "Jan Salary"
    });
    await postJson(API_ROUTES.TRANSACTIONS, {
      type: "EXPENSE",
      amountPaise: "500000",
      accountId: bankAcc.id,
      categoryId: rentCat.id,
      date: "2027-01-02",
      description: "Jan Rent"
    });
    await postJson(API_ROUTES.TRANSACTIONS, {
      type: "EXPENSE",
      amountPaise: "250000",
      accountId: bankAcc.id,
      categoryId: foodCat.id,
      date: "2027-01-03",
      description: "Jan Groceries"
    });
    await postJson(API_ROUTES.TRANSACTIONS, {
      type: "TRANSFER",
      amountPaise: "300000",
      accountId: bankAcc.id,
      toAccountId: savingsAcc.id,
      date: "2027-01-04",
      description: "Transfer to Savings"
    });

    // Soft-deleted expense (must be excluded everywhere!)
    const deletedRes = await postJson(API_ROUTES.TRANSACTIONS, {
      type: "EXPENSE",
      amountPaise: "400000",
      accountId: bankAcc.id,
      categoryId: foodCat.id,
      date: "2027-01-05",
      description: "Deleted Duplicate"
    });
    await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}/${deletedRes.json.data.transaction.id}`,
      {
        method: "DELETE",
        headers: { Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrfToken }
      }
    );
  });

  after(async () => {
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  test("requires authentication", async () => {
    const res = await fetch(`${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}`);
    assert.equal(res.status, 401);
  });

  test("validates custom date range query parameters", async () => {
    const missingDates = await fetch(
      `${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}?preset=custom`,
      { headers: { Cookie: userA.cookie } }
    );
    assert.equal(missingDates.status, 400);

    const invertedDates = await fetch(
      `${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}?preset=custom&startDate=2027-02-01&endDate=2027-01-01`,
      { headers: { Cookie: userA.cookie } }
    );
    assert.equal(invertedDates.status, 400);
  });

  test("returns accurate totals, excludes archived/transfers/deleted, and breaks down expenses", async () => {
    const res = await fetch(
      `${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}?preset=custom&startDate=2026-11-01&endDate=2027-01-31`,
      { headers: { Cookie: userA.cookie } }
    );
    assert.equal(res.status, 200);
    const data = (await res.json()).data;

    // Active accounts only:
    // Bank: opening(500000) + income(1000000+2000000) - exp(500000+250000) - transferOut(300000) = 2450000
    // Savings: opening(100000) + transferIn(300000) = 400000
    // Total active balance = 2850000 (archived 999900 EXCLUDED!)
    assert.equal(data.summary.totalBalancePaise, "2850000");
    assert.equal(data.summary.activeAccountCount, 2);
    assert.equal(data.summary.archivedAccountCount, 1);

    // Filtered income/expenses (transfer & soft-deleted EXCLUDED)
    assert.equal(data.summary.totalIncomePaise, "3000000");
    assert.equal(data.summary.totalExpensePaise, "750000");
    assert.equal(data.summary.netSavingsPaise, "2250000");
    assert.equal(data.summary.savingsRateBps, 7500);
    assert.equal(data.summary.savingsRateDisplay, "75.0%");

    // Monthly series includes zero-filled gap month 2026-12!
    assert.equal(data.monthlySeries.length, 3);
    assert.deepEqual(
      data.monthlySeries.map((m) => m.monthKey),
      ["2026-11", "2026-12", "2027-01"]
    );
    assert.equal(data.monthlySeries[1].incomePaise, "0");
    assert.equal(data.monthlySeries[1].expensePaise, "0");

    // Expense breakdown sorted descending: Rent (500000 = 66.7%), Food (250000 = 33.3%)
    assert.equal(data.expenseBreakdown.length, 2);
    assert.equal(data.expenseBreakdown[0].name, "Rent");
    assert.equal(data.expenseBreakdown[0].amountPaise, "500000");
    assert.equal(data.expenseBreakdown[0].percentageDisplay, "66.7%");
    assert.equal(data.expenseBreakdown[1].name, "Food");
    assert.equal(data.expenseBreakdown[1].amountPaise, "250000");
    assert.equal(data.expenseBreakdown[1].percentageDisplay, "33.3%");

    // Recent transactions sorted latest first, soft-deleted excluded, transfer included
    assert.equal(data.recentTransactions[0].description, "Transfer to Savings");
    assert.equal(
      data.recentTransactions.some((t) => t.description === "Deleted Duplicate"),
      false
    );
  });

  test("handles zero income safely and isolates empty user completely", async () => {
    const zeroIncomeRes = await fetch(
      `${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}?preset=custom&startDate=2027-01-02&endDate=2027-01-05`,
      { headers: { Cookie: userA.cookie } }
    );
    const zeroIncomeData = (await zeroIncomeRes.json()).data;
    assert.equal(zeroIncomeData.summary.totalIncomePaise, "0");
    assert.equal(zeroIncomeData.summary.totalExpensePaise, "750000");
    assert.equal(zeroIncomeData.summary.netSavingsPaise, "-750000");
    assert.equal(zeroIncomeData.summary.savingsRateBps, null);
    assert.equal(zeroIncomeData.summary.savingsRateDisplay, "—");

    // Cross-user isolation: User B sees strictly empty data
    const emptyRes = await fetch(
      `${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}?preset=all_time`,
      { headers: { Cookie: userB.cookie } }
    );
    assert.equal(emptyRes.status, 200);
    const emptyData = (await emptyRes.json()).data;
    assert.equal(emptyData.summary.totalBalancePaise, "0");
    assert.equal(emptyData.summary.totalIncomePaise, "0");
    assert.equal(emptyData.summary.totalExpensePaise, "0");
    assert.equal(emptyData.summary.netSavingsPaise, "0");
    assert.equal(emptyData.summary.savingsRateBps, null);
    assert.equal(emptyData.summary.savingsRateDisplay, "—");
    assert.equal(emptyData.accounts.length, 0);
    assert.equal(emptyData.recentTransactions.length, 0);
    assert.equal(emptyData.expenseBreakdown.length, 0);
    assert.equal(emptyData.monthlySeries.length, 0);
  });
});
