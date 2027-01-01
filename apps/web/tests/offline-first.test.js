import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import {
  SYNC_STATUSES,
  cacheServerPreferences,
  cacheServerSnapshot,
  closeActiveDatabase,
  computeLocalAnalyticsReport,
  computeLocalDashboardOverview,
  computeLocalNetWorth,
  createLocalRepositories,
  createMyFinanceDb,
  createOfflineRecord,
  deleteOfflineRecord,
  getDatabaseNameForUser,
  readOfflineAccounts,
  readOfflineBudgets,
  readOfflineInvestments,
  readOfflineLiabilities,
  readOfflinePreferences,
  readOfflineTransactions,
  recordOfflineLiabilityPayment,
  saveOfflinePreferences,
  updateOfflineRecord
} from "../src/lib/local-db/index.js";

const dbs = [];
function openTestDb(userId, tag) {
  const name = `${getDatabaseNameForUser(userId)}_${tag}`;
  dbs.push(name);
  return { name, db: createMyFinanceDb(userId, { name, indexedDB, IDBKeyRange }) };
}

afterEach(async () => {
  await closeActiveDatabase();
  while (dbs.length > 0) {
    const name = dbs.pop();
    await new Dexie(name, { indexedDB, IDBKeyRange }).delete();
  }
});

describe("Phase 3 Offline-First Calculators & Dexie Service Layer", () => {
  test("computes exact integer-paise balances, dashboard, analytics, and net worth from local IndexedDB", async () => {
    const userId = "user-p3-calc";
    const { db } = openTestDb(userId, "calc");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const bank = await createOfflineRecord(repos.accounts, {
      name: "HDFC Bank",
      type: "BANK",
      openingBalancePaise: "1000000",
      isArchived: false
    });
    const cash = await createOfflineRecord(repos.accounts, {
      name: "Wallet Cash",
      type: "CASH",
      openingBalancePaise: "200000",
      isArchived: false
    });

    await createOfflineRecord(repos.transactions, {
      type: "INCOME",
      amountPaise: "5000000",
      accountLocalId: bank.localId,
      categoryId: "cat_salary",
      category: { name: "Salary" },
      date: "2027-01-01",
      description: "Salary"
    });
    await createOfflineRecord(repos.transactions, {
      type: "EXPENSE",
      amountPaise: "500000",
      accountLocalId: bank.localId,
      categoryId: "cat_food",
      category: { name: "Food" },
      date: "2027-01-02",
      description: "Groceries"
    });
    // Transfer MUST NOT count as income or expense!
    await createOfflineRecord(repos.transactions, {
      type: "TRANSFER",
      amountPaise: "300000",
      accountLocalId: bank.localId,
      toAccountLocalId: cash.localId,
      date: "2027-01-03",
      description: "ATM"
    });
    // Soft-deleted expense MUST be excluded!
    const deletedTx = await createOfflineRecord(repos.transactions, {
      type: "EXPENSE",
      amountPaise: "999900",
      accountLocalId: bank.localId,
      categoryId: "cat_food",
      category: { name: "Food" },
      date: "2027-01-03",
      description: "Mistake"
    });
    await deleteOfflineRecord(repos.transactions, deletedTx.localId);

    await createOfflineRecord(repos.budgets, {
      name: "Food Budget",
      amountPaise: "1000000",
      period: "MONTHLY",
      startDate: "2027-01-01",
      endDate: "2027-01-31",
      categoryId: "cat_food",
      isArchived: false
    });

    await createOfflineRecord(repos.investments, {
      name: "Nifty 50",
      type: "MUTUAL_FUND",
      investedAmountPaise: "2000000",
      currentValuePaise: "2500000",
      isArchived: false
    });
    await createOfflineRecord(repos.liabilities, {
      name: "Car Loan",
      type: "VEHICLE_LOAN",
      principalPaise: "1000000",
      outstandingPaise: "800000",
      isArchived: false
    });

    const accountsRes = await readOfflineAccounts(repos);
    assert.equal(accountsRes.summary.totalBalancePaise, "5700000");

    const txRes = await readOfflineTransactions(repos);
    assert.equal(txRes.totals.incomePaise, "5000000");
    assert.equal(txRes.totals.expensePaise, "500000");

    const budRes = await readOfflineBudgets(repos);
    assert.equal(budRes.items[0].spentPaise, "500000");
    assert.equal(budRes.items[0].percentageSpentDisplay, "50.0%");
    assert.equal(budRes.items[0].status, "ON_TRACK");

    const dash = computeLocalDashboardOverview(
      {
        accounts: await repos.accounts.list(),
        transactions: await repos.transactions.list(),
        budgets: await repos.budgets.list()
      },
      { preset: "this_month" }
    );
    assert.equal(dash.summary.totalBalancePaise, "5700000");
    assert.equal(dash.summary.totalIncomePaise, "5000000");
    assert.equal(dash.summary.totalExpensePaise, "500000");
    assert.equal(dash.summary.netSavingsPaise, "4500000");
    assert.equal(dash.summary.savingsRateDisplay, "90.0%");
    assert.equal(dash.source, "local-indexeddb");

    const report = computeLocalAnalyticsReport(
      {
        accounts: await repos.accounts.list(),
        transactions: await repos.transactions.list(),
        budgets: await repos.budgets.list()
      },
      { preset: "this_year" }
    );
    assert.equal(report.cashFlowSummary.netSavingsPaise, "4500000");
    assert.equal(report.largestExpenses[0].description, "Groceries");

    // Net Worth = 57,000 + 25,000 - 8,000 = 74,000
    const nw = computeLocalNetWorth({
      accounts: await repos.accounts.list(),
      transactions: await repos.transactions.list(),
      investments: await repos.investments.list(),
      liabilities: await repos.liabilities.list()
    });
    assert.equal(nw.netWorthPaise, "7400000");

    // Pending operations MUST accurately reflect offline mutations (never silently discarded)
    assert.equal(await repos.pendingOperations.countPending(), 10);
    db.close();
  });

  test("preserves pending local edits when mirroring server snapshots and persists across reopen", async () => {
    const userId = "user-p3-persist";
    const { name, db } = openTestDb(userId, "persist");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    const synced = await repos.accounts.upsertFromServer({
      id: "srv_acc_1",
      name: "Original Server Name",
      type: "BANK",
      openingBalancePaise: "500000",
      isArchived: false,
      updatedAt: "2027-01-01T00:00:00.000Z"
    });
    await updateOfflineRecord(repos.accounts, synced.localId, {
      name: "Offline Renamed Bank"
    });

    // Server snapshot arrives BEFORE Phase 4 sync runs — MUST NOT overwrite local pending edit!
    await cacheServerSnapshot(repos.accounts, repos.syncMetadata, "accounts", [
      {
        id: "srv_acc_1",
        name: "Original Server Name",
        type: "BANK",
        openingBalancePaise: "500000",
        isArchived: false,
        updatedAt: "2027-01-01T00:00:00.000Z"
      }
    ]);
    db.close();

    // Reopen database simulating full browser reload/restart
    const reopened = createMyFinanceDb(userId, { name, indexedDB, IDBKeyRange });
    await reopened.open();
    const r2 = createLocalRepositories(reopened, userId);
    const persisted = await r2.accounts.getByServerId("srv_acc_1");
    assert.equal(persisted.name, "Offline Renamed Bank");
    assert.equal(persisted.syncStatus, SYNC_STATUSES.PENDING_UPDATE);
    assert.equal(await r2.pendingOperations.countPending(), 1);
    reopened.close();
  });

  test("supports offline CRUD for investments, liabilities, payments, and analytics", async () => {
    const userId = "user-p3-wealth";
    const { name, db } = openTestDb(userId, "wealth");
    await db.open();
    const repos = createLocalRepositories(db, userId);

    // Investment CREATE + UPDATE + DELETE
    const inv = await createOfflineRecord(repos.investments, {
      name: "Parag Parikh Flexi Cap",
      type: "MUTUAL_FUND",
      investedAmountPaise: "10000000",
      currentValuePaise: "11500000",
      purchaseDate: "2026-06-01",
      isArchived: false,
      valuations: [{ valuePaise: "11500000", valuationDate: "2026-06-01" }]
    });
    const invList1 = await readOfflineInvestments(repos);
    assert.equal(invList1.source, "local-indexeddb");
    assert.equal(invList1.summary.totalValuePaise, "11500000");
    assert.equal(invList1.summary.gainLossPaise, "1500000");
    assert.equal(invList1.summary.gainLossDisplay, "15.0%");
    assert.equal(invList1.allocation[0].type, "MUTUAL_FUND");
    assert.equal(invList1.allocation[0].percentageDisplay, "100.0%");

    await updateOfflineRecord(repos.investments, inv.localId, {
      currentValuePaise: "12000000"
    });
    const invList2 = await readOfflineInvestments(repos);
    assert.equal(invList2.summary.gainLossPaise, "2000000");

    // Second holding that gets deleted offline
    const tempInv = await createOfflineRecord(repos.investments, {
      name: "Temp Gold",
      type: "GOLD",
      investedAmountPaise: "500000",
      currentValuePaise: "500000",
      purchaseDate: "2027-01-01",
      isArchived: false,
      valuations: []
    });
    await deleteOfflineRecord(repos.investments, tempInv.localId);
    const invList3 = await readOfflineInvestments(repos);
    assert.equal(invList3.summary.activeCount, 1);

    // Liability CREATE + atomic offline PAYMENT
    const lib = await createOfflineRecord(repos.liabilities, {
      name: "Education Loan",
      type: "EDUCATION_LOAN",
      principalPaise: "5000000",
      outstandingPaise: "4000000",
      interestRateBps: 850,
      rateType: "FIXED",
      dueDayOfMonth: 5,
      startDate: "2026-01-01",
      isArchived: false,
      payments: []
    });

    await recordOfflineLiabilityPayment(repos, lib.localId, {
      amountPaise: "1000000",
      date: "2027-01-01",
      accountId: null
    });

    const libList = await readOfflineLiabilities(repos);
    assert.equal(libList.source, "local-indexeddb");
    assert.equal(libList.summary.totalOutstandingPaise, "3000000");
    assert.equal(libList.summary.totalRepaidPaise, "2000000");
    assert.equal(libList.items[0].repaymentProgressDisplay, "40.0%");
    assert.equal(libList.items[0].interestRateDisplay, "8.5%");
    assert.equal(libList.items[0].payments.length, 1);

    // 1 inv create + 1 inv update + 1 tempInv create + 1 tempInv delete + 1 lib create + 1 payment = 6
    assert.equal(await repos.pendingOperations.countPending(), 6);
    db.close();

    // Verify persistence after reopening DB
    const reopened = createMyFinanceDb(userId, { name, indexedDB, IDBKeyRange });
    await reopened.open();
    const r2 = createLocalRepositories(reopened, userId);
    assert.equal((await readOfflineInvestments(r2)).summary.totalValuePaise, "12000000");
    assert.equal((await readOfflineLiabilities(r2)).summary.totalOutstandingPaise, "3000000");
    assert.equal(await r2.pendingOperations.countPending(), 6);
    reopened.close();
  });

  test("persists offline preferences, preserves unsynced changes, and isolates users", async () => {
    const userA = "user-p3-pref-a";
    const userB = "user-p3-pref-b";
    const { name: nameA, db: dbA } = openTestDb(userA, "prefA");
    const { db: dbB } = openTestDb(userB, "prefB");
    await Promise.all([dbA.open(), dbB.open()]);
    const reposA = createLocalRepositories(dbA, userA);
    const reposB = createLocalRepositories(dbB, userB);

    await cacheServerPreferences(reposA, {
      id: "pref_a",
      currency: "INR",
      dateFormat: "YYYY-MM-DD",
      timezone: "Asia/Kolkata",
      theme: "light"
    });

    await saveOfflinePreferences(reposA, {
      theme: "dark",
      dateFormat: "DD/MM/YYYY"
    });

    // Stale server preferences MUST NOT overwrite pending local preferences
    await cacheServerPreferences(reposA, {
      id: "pref_a",
      currency: "INR",
      dateFormat: "YYYY-MM-DD",
      timezone: "Asia/Kolkata",
      theme: "light"
    });

    const prefA = await readOfflinePreferences(reposA);
    assert.equal(prefA.theme, "dark");
    assert.equal(prefA.dateFormat, "DD/MM/YYYY");
    assert.equal(prefA.syncStatus, SYNC_STATUSES.PENDING_UPDATE);
    assert.equal(await reposA.pendingOperations.countPending(), 1);

    // User B MUST NOT see User A's preferences
    const prefB = await readOfflinePreferences(reposB);
    assert.equal(prefB, null);
    assert.equal(await reposB.pendingOperations.countPending(), 0);

    dbA.close();
    dbB.close();

    // Reload simulation for User A
    const reopenedA = createMyFinanceDb(userA, { name: nameA, indexedDB, IDBKeyRange });
    await reopenedA.open();
    const rA2 = createLocalRepositories(reopenedA, userA);
    assert.equal((await readOfflinePreferences(rA2)).theme, "dark");
    reopenedA.close();
  });
});
