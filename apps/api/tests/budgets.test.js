import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  API_ROUTES,
  CSRF_HEADER_NAME,
  SESSION_COOKIE_NAME,
  computeBudgetEndDate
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

describe("Shared budget period date computation", () => {
  test("computes weekly, monthly, quarterly, yearly, and custom end dates accurately", () => {
    assert.equal(computeBudgetEndDate("WEEKLY", "2027-01-01"), "2027-01-07");
    assert.equal(computeBudgetEndDate("MONTHLY", "2027-01-01"), "2027-01-31");
    assert.equal(computeBudgetEndDate("MONTHLY", "2024-01-31"), "2024-02-28"); // leap year clamp
    assert.equal(computeBudgetEndDate("QUARTERLY", "2027-01-01"), "2027-03-31");
    assert.equal(computeBudgetEndDate("YEARLY", "2027-01-01"), "2027-12-31");
    assert.equal(
      computeBudgetEndDate("CUSTOM", "2027-01-10", "2027-02-15"),
      "2027-02-15"
    );
  });
});

describe("Phase 5 Budgets & Budget Tracking API", () => {
  let server;
  let baseUrl;
  let financeRepos;
  let userA;
  let userB;
  let bankAcc;
  let savingsAcc;
  let salaryCat;
  let foodCat;
  let rentCat;
  let overallBudget;
  let foodBudget;

  before(async () => {
    const authRepo = createInMemoryAuthRepository();
    financeRepos = createInMemoryFinanceRepositories();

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
      name: "Budget Tester A",
      email: "budget-a@example.com",
      password: "StrongPassword123"
    });
    userB = await registerUser(baseUrl, {
      name: "Budget Tester B",
      email: "budget-b@example.com",
      password: "StrongPassword456"
    });

    const post = async (url, payload, user = userA) => {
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

    // High opening balances MUST NOT count as budget expenses or income!
    bankAcc = (
      await post(API_ROUTES.ACCOUNTS, {
        name: "Bank Account",
        type: "BANK",
        openingBalancePaise: "50000000" // ₹5,00,000 opening
      })
    ).json.data.account;
    savingsAcc = (
      await post(API_ROUTES.ACCOUNTS, {
        name: "Savings Account",
        type: "SAVINGS",
        openingBalancePaise: "10000000"
      })
    ).json.data.account;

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
  });

  after(async () => {
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  test("enforces auth and CSRF on budget endpoints", async () => {
    const noAuth = await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`);
    assert.equal(noAuth.status, 401);

    const noCsrf = await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie },
      body: JSON.stringify({
        name: "No CSRF",
        amountPaise: "100000",
        period: "MONTHLY",
        startDate: "2027-01-01"
      })
    });
    assert.equal(noCsrf.status, 403);
  });

  test("creates overall and category budgets, rejects overlaps and income categories", async () => {
    const createOverall = await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: "January Overall",
        amountPaise: "2000000", // ₹20,000.00
        period: "MONTHLY",
        startDate: "2027-01-01",
        warningThresholdBps: 8000
      })
    });
    assert.equal(createOverall.status, 201);
    overallBudget = (await createOverall.json()).data.budget;
    assert.equal(overallBudget.endDate, "2027-01-31");
    assert.equal(overallBudget.spentPaise, "0"); // Opening balance excluded!

    // Overlapping active overall budget rejected
    const dupOverall = await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: "Duplicate Overall",
        amountPaise: "1000000",
        period: "CUSTOM",
        startDate: "2027-01-15",
        endDate: "2027-02-10"
      })
    });
    assert.equal(dupOverall.status, 409);
    assert.equal((await dupOverall.json()).error.code, "BUDGET_OVERLAP");

    // Category budget for Food inside same month IS allowed
    const createFood = await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: "January Food",
        amountPaise: "500000", // ₹5,000.00
        period: "MONTHLY",
        startDate: "2027-01-01",
        categoryId: foodCat.id,
        warningThresholdBps: 7500
      })
    });
    assert.equal(createFood.status, 201);
    foodBudget = (await createFood.json()).data.budget;

    // Income category rejected on budget
    const incomeCatBudget = await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: "Invalid Income Budget",
        amountPaise: "500000",
        period: "MONTHLY",
        startDate: "2027-01-01",
        categoryId: salaryCat.id
      })
    });
    assert.equal(incomeCatBudget.status, 400);
    assert.equal(
      (await incomeCatBudget.json()).error.code,
      "BUDGET_CATEGORY_TYPE_INVALID"
    );
  });

  test("tracks only in-range EXPENSE transactions, excludes INCOME/TRANSFER/deleted, and avoids double-counting", async () => {
    const postTx = async (payload) => {
      const res = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: userA.cookie,
          [CSRF_HEADER_NAME]: userA.csrfToken
        },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 201);
      return (await res.json()).data.transaction;
    };

    // INCOME (excluded)
    await postTx({
      type: "INCOME",
      amountPaise: "9000000",
      accountId: bankAcc.id,
      categoryId: salaryCat.id,
      date: "2027-01-02",
      description: "Salary"
    });
    // TRANSFER (excluded)
    await postTx({
      type: "TRANSFER",
      amountPaise: "3000000",
      accountId: bankAcc.id,
      toAccountId: savingsAcc.id,
      date: "2027-01-03",
      description: "Move to savings"
    });
    // Out-of-range EXPENSE (excluded)
    await postTx({
      type: "EXPENSE",
      amountPaise: "100000",
      accountId: bankAcc.id,
      categoryId: foodCat.id,
      date: "2026-12-31",
      description: "Dec dinner"
    });
    // In-range Rent EXPENSE (counts ONLY in overall, NOT in Food)
    await postTx({
      type: "EXPENSE",
      amountPaise: "1000000", // ₹10,000.00
      accountId: bankAcc.id,
      categoryId: rentCat.id,
      date: "2027-01-05",
      description: "Jan Rent"
    });
    // In-range Food EXPENSE (counts in Food AND overall, deduplicated in summary!)
    const foodTx = await postTx({
      type: "EXPENSE",
      amountPaise: "400000", // ₹4,000.00 -> 80% of Food budget (threshold 75% => NEAR_LIMIT!)
      accountId: bankAcc.id,
      categoryId: foodCat.id,
      date: "2027-01-10",
      description: "Groceries"
    });
    // Soft-deleted Food EXPENSE (excluded)
    const deletedFoodTx = await postTx({
      type: "EXPENSE",
      amountPaise: "300000",
      accountId: bankAcc.id,
      categoryId: foodCat.id,
      date: "2027-01-12",
      description: "Duplicate grocery"
    });
    await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}/${deletedFoodTx.id}`, {
      method: "DELETE",
      headers: { Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrfToken }
    });

    const listRes = await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`, {
      headers: { Cookie: userA.cookie }
    });
    const listData = (await listRes.json()).data;

    const overall = listData.items.find((b) => b.id === overallBudget.id);
    const food = listData.items.find((b) => b.id === foodBudget.id);

    assert.equal(overall.spentPaise, "1400000");
    assert.equal(overall.remainingPaise, "600000");
    assert.equal(overall.percentageSpentDisplay, "70.0%");
    assert.equal(overall.status, "ON_TRACK");

    assert.equal(food.spentPaise, "400000");
    assert.equal(food.remainingPaise, "100000");
    assert.equal(food.percentageSpentDisplay, "80.0%");
    assert.equal(food.status, "NEAR_LIMIT");

    // Deduplicated summary totalSpentPaise is 1400000 (NOT 1800000!)
    assert.equal(listData.summary.totalBudgetedPaise, "2000000");
    assert.equal(listData.summary.categoryAllocatedPaise, "500000");
    assert.equal(listData.summary.totalSpentPaise, "1400000");
    assert.equal(listData.summary.totalRemainingPaise, "600000");
    assert.equal(listData.summary.nearLimitCount, 1);

    // Edit Food expense upward to trigger EXCEEDED (₹6,000.00 > ₹5,000.00)
    await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}/${foodTx.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({ amountPaise: "600000" })
    });

    const detailData = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.BUDGETS}/${foodBudget.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data;
    assert.equal(detailData.budget.status, "EXCEEDED");
    assert.equal(detailData.budget.spentPaise, "600000");
    assert.equal(detailData.budget.remainingPaise, "-100000");
    assert.equal(detailData.budget.overspentPaise, "100000");
    assert.equal(detailData.budget.percentageSpentDisplay, "120.0%");
    assert.equal(detailData.transactions.length, 1);
    assert.equal(detailData.spendingTimeline.length, 1);

    // Verify Dashboard budgetOverview integration reflects live exceeded state
    const dashData = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.DASHBOARD_OVERVIEW}?preset=this_month`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data;
    assert.equal(dashData.budgetOverview.summary.exceededCount, 1);
    assert.equal(dashData.budgetOverview.summary.totalSpentPaise, "1600000");
    assert.equal(dashData.budgetOverview.alerts.length, 2); // Overall 80% NEAR_LIMIT + Food 120% EXCEEDED!
  });

  test("handles zero-value budgets safely, BigInt precision, archiving, and permanent delete protection", async () => {
    const zeroRes = await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: "Zero Spend Challenge",
        amountPaise: "0",
        period: "WEEKLY",
        startDate: "2027-02-01"
      })
    });
    assert.equal(zeroRes.status, 201);
    const zeroBudget = (await zeroRes.json()).data.budget;
    assert.equal(zeroBudget.status, "ON_TRACK");
    assert.equal(zeroBudget.percentageSpentDisplay, "0.0%");

    // Cannot permanently delete an active budget
    const hardActive = await fetch(
      `${baseUrl}${API_ROUTES.BUDGETS}/${zeroBudget.id}?permanent=true`,
      {
        method: "DELETE",
        headers: { Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrfToken }
      }
    );
    assert.equal(hardActive.status, 409);

    // Archive first -> then permanent delete succeeds without touching transactions
    const archiveRes = await fetch(
      `${baseUrl}${API_ROUTES.BUDGETS}/${zeroBudget.id}`,
      {
        method: "DELETE",
        headers: { Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrfToken }
      }
    );
    assert.equal(archiveRes.status, 200);
    assert.equal((await archiveRes.json()).data.budget.isArchived, true);

    const txCountBefore = financeRepos._state().transactions.size;
    const hardArchived = await fetch(
      `${baseUrl}${API_ROUTES.BUDGETS}/${zeroBudget.id}?permanent=true`,
      {
        method: "DELETE",
        headers: { Cookie: userA.cookie, [CSRF_HEADER_NAME]: userA.csrfToken }
      }
    );
    assert.equal(hardArchived.status, 200);
    assert.equal(financeRepos._state().transactions.size, txCountBefore);
  });

  test("enforces cross-user isolation on budgets", async () => {
    const viewOther = await fetch(
      `${baseUrl}${API_ROUTES.BUDGETS}/${overallBudget.id}`,
      { headers: { Cookie: userB.cookie } }
    );
    assert.equal(viewOther.status, 404);

    const editOther = await fetch(
      `${baseUrl}${API_ROUTES.BUDGETS}/${overallBudget.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: userB.cookie,
          [CSRF_HEADER_NAME]: userB.csrfToken
        },
        body: JSON.stringify({ name: "Hijack" })
      }
    );
    assert.equal(editOther.status, 404);

    const listB = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.BUDGETS}`, {
          headers: { Cookie: userB.cookie }
        })
      ).json()
    ).data;
    assert.equal(listB.items.length, 0);
  });
});
