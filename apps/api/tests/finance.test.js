import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  API_ROUTES,
  CSRF_HEADER_NAME,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  SESSION_COOKIE_NAME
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

describe("Phase 3 Financial Core API", () => {
  let server;
  let baseUrl;
  let financeRepos;
  let userA;
  let userB;
  let bankAccount;
  let savingsAccount;
  let salaryCategory;
  let foodCategory;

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
      name: "Meera Patel",
      email: "meera@example.com",
      password: "StrongPassword123"
    });
    userB = await registerUser(baseUrl, {
      name: "Rohan Das",
      email: "rohan@example.com",
      password: "StrongPassword456"
    });
  });

  after(async () => {
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  test("blocks unauthenticated requests and enforces CSRF on mutations", async () => {
    const noAuth = await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`);
    assert.equal(noAuth.status, 401);

    const noCsrf = await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie
      },
      body: JSON.stringify({
        name: "No CSRF",
        type: "CASH",
        openingBalancePaise: "0"
      })
    });
    assert.equal(noCsrf.status, 403);
  });

  test("creates accounts with exact integer paise and rejects duplicates", async () => {
    const res1 = await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: "Primary Bank",
        type: "BANK",
        openingBalancePaise: "1000000" // ₹10,000.00
      })
    });
    assert.equal(res1.status, 201);
    bankAccount = (await res1.json()).data.account;
    assert.equal(bankAccount.openingBalancePaise, "1000000");
    assert.equal(bankAccount.currentBalancePaise, "1000000");

    const res2 = await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: "Emergency Savings",
        type: "SAVINGS",
        openingBalancePaise: "250050" // ₹2,500.50
      })
    });
    assert.equal(res2.status, 201);
    savingsAccount = (await res2.json()).data.account;

    // Duplicate name rejected
    const dupRes = await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        name: "Primary Bank",
        type: "BANK",
        openingBalancePaise: "0"
      })
    });
    assert.equal(dupRes.status, 409);
  });

  test("seeds default categories per user and supports custom category CRUD", async () => {
    const listRes = await fetch(`${baseUrl}${API_ROUTES.CATEGORIES}`, {
      headers: { Cookie: userA.cookie }
    });
    assert.equal(listRes.status, 200);
    const categories = (await listRes.json()).data.items;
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
    assert.ok(salaryCategory);
    assert.ok(foodCategory);

    // Create custom category
    const createRes = await fetch(`${baseUrl}${API_ROUTES.CATEGORIES}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({ name: "Subscriptions", type: "EXPENSE" })
    });
    assert.equal(createRes.status, 201);
    const customCat = (await createRes.json()).data.category;

    // Rename & archive custom category
    const patchRes = await fetch(
      `${baseUrl}${API_ROUTES.CATEGORIES}/${customCat.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: userA.cookie,
          [CSRF_HEADER_NAME]: userA.csrfToken
        },
        body: JSON.stringify({ name: "Streaming" })
      }
    );
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).data.category.name, "Streaming");

    const delRes = await fetch(
      `${baseUrl}${API_ROUTES.CATEGORIES}/${customCat.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: userA.cookie,
          [CSRF_HEADER_NAME]: userA.csrfToken
        }
      }
    );
    assert.equal(delRes.status, 200);
    assert.equal((await delRes.json()).data.category.isArchived, true);
  });

  test("records income, expense, and transfer with strict integer-paise math", async () => {
    // 1. Income: +₹5,000.10 (500010 paise) -> Bank = 1500010
    const incomeRes = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "INCOME",
        amountPaise: "500010",
        accountId: bankAccount.id,
        categoryId: salaryCategory.id,
        date: "2027-01-01",
        description: "Monthly Salary",
        paymentMethod: "BANK_TRANSFER"
      })
    });
    assert.equal(incomeRes.status, 201);

    // 2. Expense: -₹250.20 (25020 paise) -> Bank = 1474990
    const expenseRes = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "EXPENSE",
        amountPaise: "25020",
        accountId: bankAccount.id,
        categoryId: foodCategory.id,
        date: "2027-01-02",
        description: "Groceries",
        notes: "Fresh vegetables",
        paymentMethod: "UPI"
      })
    });
    assert.equal(expenseRes.status, 201);
    const expenseTx = (await expenseRes.json()).data.transaction;

    // 3. Transfer: ₹3,000.00 (300000 paise) Bank -> Savings
    // Bank = 1174990, Savings = 550050
    const transferRes = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "TRANSFER",
        amountPaise: "300000",
        accountId: bankAccount.id,
        toAccountId: savingsAccount.id,
        date: "2027-01-03",
        description: "Monthly savings transfer",
        paymentMethod: "BANK_TRANSFER"
      })
    });
    assert.equal(transferRes.status, 201);

    // Verify derived account balances
    const accRes = await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}`, {
      headers: { Cookie: userA.cookie }
    });
    const accBody = (await accRes.json()).data;
    const bankAfter = accBody.items.find((a) => a.id === bankAccount.id);
    const savingsAfter = accBody.items.find((a) => a.id === savingsAccount.id);

    assert.equal(bankAfter.currentBalancePaise, "1174990");
    assert.equal(savingsAfter.currentBalancePaise, "550050");
    assert.equal(accBody.summary.totalBalancePaise, "1725040");

    // Verify transfers NEVER count as income or expense
    const txListRes = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      headers: { Cookie: userA.cookie }
    });
    const txListBody = (await txListRes.json()).data;
    assert.equal(txListBody.totals.incomePaise, "500010");
    assert.equal(txListBody.totals.expensePaise, "25020");
    assert.equal(txListBody.pagination.totalCount, 3);

    // Search & filter verification
    const searchRes = await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}?search=vegetables&type=EXPENSE`,
      { headers: { Cookie: userA.cookie } }
    );
    const searchBody = (await searchRes.json()).data;
    assert.equal(searchBody.items.length, 1);
    assert.equal(searchBody.items[0].id, expenseTx.id);

    // Edit expense (₹250.20 -> ₹450.20 => delta -20000 on Bank => 1154990)
    const editRes = await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}/${expenseTx.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: userA.cookie,
          [CSRF_HEADER_NAME]: userA.csrfToken
        },
        body: JSON.stringify({ amountPaise: "45020" })
      }
    );
    assert.equal(editRes.status, 200);

    const bankAfterEdit = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account;
    assert.equal(bankAfterEdit.currentBalancePaise, "1154990");

    // Delete (soft-delete reversal) expense => Bank returns to 1200010
    const deleteRes = await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}/${expenseTx.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: userA.cookie,
          [CSRF_HEADER_NAME]: userA.csrfToken
        }
      }
    );
    assert.equal(deleteRes.status, 200);

    const bankAfterDelete = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account;
    assert.equal(bankAfterDelete.currentBalancePaise, "1200010");

    // Verify audit trail recorded CREATE, UPDATE, and DELETE
    const txAuditActions = financeRepos
      ._state()
      .auditLogs.filter((l) => l.entityId === expenseTx.id)
      .map((l) => l.action);
    assert.deepEqual(txAuditActions, ["CREATE", "UPDATE", "DELETE"]);
  });

  test("rejects invalid amounts, same-account transfers, overdrafts, and category mismatches", async () => {
    const floatAmount = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "EXPENSE",
        amountPaise: "10.50",
        accountId: bankAccount.id,
        categoryId: foodCategory.id,
        date: "2027-01-04",
        description: "Invalid float"
      })
    });
    assert.equal(floatAmount.status, 400);

    const zeroAmount = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "INCOME",
        amountPaise: "0",
        accountId: bankAccount.id,
        categoryId: salaryCategory.id,
        date: "2027-01-04",
        description: "Zero income"
      })
    });
    assert.equal(zeroAmount.status, 400);

    const sameAccount = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "TRANSFER",
        amountPaise: "1000",
        accountId: bankAccount.id,
        toAccountId: bankAccount.id,
        date: "2027-01-04",
        description: "Self transfer"
      })
    });
    assert.equal(sameAccount.status, 400);

    const categoryMismatch = await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: userA.cookie,
          [CSRF_HEADER_NAME]: userA.csrfToken
        },
        body: JSON.stringify({
          type: "INCOME",
          amountPaise: "1000",
          accountId: bankAccount.id,
          categoryId: foodCategory.id, // EXPENSE category used for INCOME
          date: "2027-01-04",
          description: "Wrong category"
        })
      }
    );
    assert.equal(categoryMismatch.status, 400);
    assert.equal(
      (await categoryMismatch.json()).error.code,
      "CATEGORY_TYPE_MISMATCH"
    );

    const overdraft = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "EXPENSE",
        amountPaise: "999999999999",
        accountId: bankAccount.id,
        categoryId: foodCategory.id,
        date: "2027-01-04",
        description: "Too large"
      })
    });
    assert.equal(overdraft.status, 409);
    assert.equal((await overdraft.json()).error.code, "INSUFFICIENT_BALANCE");

    const invalidAccount = await fetch(`${baseUrl}${API_ROUTES.TRANSACTIONS}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userA.cookie,
        [CSRF_HEADER_NAME]: userA.csrfToken
      },
      body: JSON.stringify({
        type: "EXPENSE",
        amountPaise: "500",
        accountId: "nonexistent-account-id",
        categoryId: foodCategory.id,
        date: "2027-01-04",
        description: "Bad account"
      })
    });
    assert.equal(invalidAccount.status, 404);
  });

  test("rolls back transfer atomically on simulated database failure", async () => {
    const beforeBank = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account.currentBalancePaise;
    const beforeSavings = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${savingsAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account.currentBalancePaise;
    const txCountBefore = financeRepos._state().transactions.size;

    // Trigger failure inside audit step AFTER transaction row insertion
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
        description: "Should roll back"
      })
    });
    assert.equal(res.status, 500);

    // Confirm ZERO partial changes persisted
    assert.equal(financeRepos._state().transactions.size, txCountBefore);
    const afterBank = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account.currentBalancePaise;
    const afterSavings = (
      await (
        await fetch(`${baseUrl}${API_ROUTES.ACCOUNTS}/${savingsAccount.id}`, {
          headers: { Cookie: userA.cookie }
        })
      ).json()
    ).data.account.currentBalancePaise;
    assert.equal(afterBank, beforeBank);
    assert.equal(afterSavings, beforeSavings);
  });

  test("enforces strict cross-user isolation on accounts, categories, and transactions", async () => {
    const viewOtherAccount = await fetch(
      `${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`,
      { headers: { Cookie: userB.cookie } }
    );
    assert.equal(viewOtherAccount.status, 404);

    const archiveOtherAccount = await fetch(
      `${baseUrl}${API_ROUTES.ACCOUNTS}/${bankAccount.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: userB.cookie,
          [CSRF_HEADER_NAME]: userB.csrfToken
        }
      }
    );
    assert.equal(archiveOtherAccount.status, 404);

    const editOtherCategory = await fetch(
      `${baseUrl}${API_ROUTES.CATEGORIES}/${foodCategory.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: userB.cookie,
          [CSRF_HEADER_NAME]: userB.csrfToken
        },
        body: JSON.stringify({ name: "Hacked" })
      }
    );
    assert.equal(editOtherCategory.status, 404);

    const transactWithOtherAccount = await fetch(
      `${baseUrl}${API_ROUTES.TRANSACTIONS}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: userB.cookie,
          [CSRF_HEADER_NAME]: userB.csrfToken
        },
        body: JSON.stringify({
          type: "INCOME",
          amountPaise: "50000",
          accountId: bankAccount.id,
          categoryId: salaryCategory.id,
          date: "2027-01-05",
          description: "Unauthorized attempt"
        })
      }
    );
    assert.equal(transactWithOtherAccount.status, 404);
  });
});
