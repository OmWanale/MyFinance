import { Router } from "express";
import {
  computeBasisPoints,
  dashboardQuerySchema,
  formatBasisPointsAsPercent,
  formatMonthKeyLabel,
  formatPaiseToInr,
  getTodayInIst,
  resolveDashboardDateRange
} from "@my-finance/shared";
import { createRequireAuth } from "../middleware/auth.js";
import { validateQuery } from "../middleware/validate.js";
import { prisma } from "../lib/prisma.js";
import { formatDateOnly, parseDateOnly } from "../repositories/finance-serializers.js";
import { computeAccountBalance } from "../services/balance.js";
import { computeBudgetMetrics } from "../services/budget-math.js";

function csvCell(value) {
  const str = String(value ?? "");
  // Prevent CSV formula injection in Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function createAnalyticsRouter({ authRepo, prismaClient = prisma }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);

  router.use(requireAuth);

  async function buildReport(userId, query) {
    const range = resolveDashboardDateRange(query);
    const where = { userId, deletedAt: null };
    if (range.startDate || range.endDate) {
      where.date = {};
      if (range.startDate) where.date.gte = parseDateOnly(range.startDate);
      if (range.endDate) where.date.lte = parseDateOnly(range.endDate);
    }

    const [accounts, allActiveForBal, periodTxs, categories, budgets, allExpensesForBudgets] = await Promise.all([
      prismaClient.account.findMany({ where: { userId }, orderBy: [{ isArchived: "asc" }, { name: "asc" }] }),
      prismaClient.transaction.findMany({
        where: { userId, deletedAt: null },
        select: { type: true, amountPaise: true, accountId: true, toAccountId: true }
      }),
      prismaClient.transaction.findMany({
        where,
        include: {
          account: { select: { id: true, name: true } },
          category: { select: { id: true, name: true, type: true } }
        },
        orderBy: [{ date: "asc" }]
      }),
      prismaClient.category.findMany({ where: { userId } }),
      prismaClient.budget.findMany({ where: { userId, isArchived: false }, include: { category: true } }),
      prismaClient.transaction.findMany({
        where: { userId, deletedAt: null, type: "EXPENSE" },
        select: { id: true, type: true, amountPaise: true, categoryId: true, date: true }
      })
    ]);

    const catById = new Map(categories.map((c) => [c.id, c]));

    let incomePaise = 0n;
    let expensePaise = 0n;
    const monthlyMap = new Map();
    const yearlyMap = new Map();
    const expCatMap = new Map();
    const incCatMap = new Map();
    const expensesList = [];

    for (const tx of periodTxs) {
      if (tx.type !== "INCOME" && tx.type !== "EXPENSE") continue;
      const amt = BigInt(tx.amountPaise);
      const dateStr = formatDateOnly(tx.date);
      const mKey = dateStr.slice(0, 7);
      const yKey = dateStr.slice(0, 4);

      if (!monthlyMap.has(mKey)) monthlyMap.set(mKey, { income: 0n, expense: 0n });
      if (!yearlyMap.has(yKey)) yearlyMap.set(yKey, { income: 0n, expense: 0n });

      const catName = tx.category?.name ?? catById.get(tx.categoryId)?.name ?? "Uncategorized";
      if (tx.type === "INCOME") {
        incomePaise += amt;
        monthlyMap.get(mKey).income += amt;
        yearlyMap.get(yKey).income += amt;
        const entry = incCatMap.get(catName) ?? { name: catName, amountPaise: 0n, count: 0 };
        entry.amountPaise += amt;
        entry.count += 1;
        incCatMap.set(catName, entry);
      } else {
        expensePaise += amt;
        monthlyMap.get(mKey).expense += amt;
        yearlyMap.get(yKey).expense += amt;
        const entry = expCatMap.get(catName) ?? { name: catName, amountPaise: 0n, count: 0 };
        entry.amountPaise += amt;
        entry.count += 1;
        expCatMap.set(catName, entry);
        expensesList.push(tx);
      }
    }

    const netSavingsPaise = incomePaise - expensePaise;
    const savingsRateBps = computeBasisPoints(netSavingsPaise, incomePaise);

    const monthlyTrends = [...monthlyMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([monthKey, m]) => {
        const net = m.income - m.expense;
        const rateBps = computeBasisPoints(net, m.income);
        return {
          monthKey,
          label: formatMonthKeyLabel(monthKey),
          incomePaise: m.income.toString(),
          expensePaise: m.expense.toString(),
          netPaise: net.toString(),
          savingsRateDisplay: formatBasisPointsAsPercent(rateBps)
        };
      });

    const yearlyTrends = [...yearlyMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([year, y]) => ({
        year,
        incomePaise: y.income.toString(),
        expensePaise: y.expense.toString(),
        netPaise: (y.income - y.expense).toString()
      }));

    const formatCatBreakdown = (map, total) =>
      [...map.values()]
        .sort((a, b) => (a.amountPaise === b.amountPaise ? 0 : a.amountPaise > b.amountPaise ? -1 : 1))
        .map((e) => {
          const bps = computeBasisPoints(e.amountPaise, total);
          return {
            name: e.name,
            amountPaise: e.amountPaise.toString(),
            percentageBps: bps ?? 0,
            percentageDisplay: formatBasisPointsAsPercent(bps),
            count: e.count
          };
        });

    const largestExpenses = expensesList
      .sort((a, b) => (a.amountPaise === b.amountPaise ? 0 : a.amountPaise > b.amountPaise ? -1 : 1))
      .slice(0, 10)
      .map((tx) => ({
        id: tx.id,
        date: formatDateOnly(tx.date),
        description: tx.description,
        categoryName: tx.category?.name ?? "Uncategorized",
        accountName: tx.account?.name ?? "—",
        amountPaise: BigInt(tx.amountPaise).toString()
      }));

    const accountBalances = accounts.map((acc) => {
      const bal = computeAccountBalance(acc, allActiveForBal);
      return {
        id: acc.id,
        name: acc.name,
        type: acc.type,
        isArchived: acc.isArchived,
        currentBalancePaise: bal.currentBalancePaise.toString()
      };
    });

    const budgetPerformance = budgets.map((b) => computeBudgetMetrics(b, allExpensesForBudgets).dto);

    // Month-over-month comparison in Asia/Kolkata
    const today = getTodayInIst();
    const curMonthKey = today.slice(0, 7);
    const [cy, cm] = curMonthKey.split("-").map(Number);
    const prevDate = new Date(Date.UTC(cy, cm - 2, 1));
    const prevMonthKey = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, "0")}`;
    const momTxs = await prismaClient.transaction.findMany({
      where: {
        userId,
        deletedAt: null,
        type: { in: ["INCOME", "EXPENSE"] },
        date: {
          gte: parseDateOnly(`${prevMonthKey}-01`),
          lte: parseDateOnly(`${curMonthKey}-${String(new Date(Date.UTC(cy, cm, 0)).getUTCDate()).padStart(2, "0")}`)
        }
      },
      select: { type: true, amountPaise: true, date: true }
    });
    const mom = { currentIncome: 0n, currentExpense: 0n, prevIncome: 0n, prevExpense: 0n };
    for (const tx of momTxs) {
      const mk = formatDateOnly(tx.date).slice(0, 7);
      const amt = BigInt(tx.amountPaise);
      if (mk === curMonthKey) {
        if (tx.type === "INCOME") mom.currentIncome += amt;
        else mom.currentExpense += amt;
      } else if (mk === prevMonthKey) {
        if (tx.type === "INCOME") mom.prevIncome += amt;
        else mom.prevExpense += amt;
      }
    }

    return {
      range,
      cashFlowSummary: {
        totalIncomePaise: incomePaise.toString(),
        totalExpensePaise: expensePaise.toString(),
        netSavingsPaise: netSavingsPaise.toString(),
        savingsRateBps,
        savingsRateDisplay: formatBasisPointsAsPercent(savingsRateBps)
      },
      monthOverMonth: {
        currentMonth: curMonthKey,
        previousMonth: prevMonthKey,
        currentIncomePaise: mom.currentIncome.toString(),
        previousIncomePaise: mom.prevIncome.toString(),
        incomeDeltaPaise: (mom.currentIncome - mom.prevIncome).toString(),
        currentExpensePaise: mom.currentExpense.toString(),
        previousExpensePaise: mom.prevExpense.toString(),
        expenseDeltaPaise: (mom.currentExpense - mom.prevExpense).toString()
      },
      monthlyTrends,
      yearlyTrends,
      expenseByCategory: formatCatBreakdown(expCatMap, expensePaise),
      incomeByCategory: formatCatBreakdown(incCatMap, incomePaise),
      accountBalances,
      budgetPerformance,
      largestExpenses,
      rawTransactions: periodTxs
    };
  }

  router.get("/report", validateQuery(dashboardQuerySchema), async (req, res, next) => {
    try {
      const report = await buildReport(req.user.id, req.validatedQuery);
      const { rawTransactions: _unused, ...safeReport } = report;
      res.status(200).json({ success: true, data: safeReport, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.get("/export.csv", validateQuery(dashboardQuerySchema), async (req, res, next) => {
    try {
      const report = await buildReport(req.user.id, req.validatedQuery);
      const lines = [
        ["Date", "Type", "Description", "Category", "Account", "Payment Method", "Amount (INR)", "Amount (Paise)"].map(csvCell).join(",")
      ];
      for (const tx of report.rawTransactions) {
        lines.push(
          [
            formatDateOnly(tx.date),
            tx.type,
            tx.description,
            tx.type === "TRANSFER" ? "Internal Transfer" : (tx.category?.name ?? "Uncategorized"),
            tx.account?.name ?? "—",
            tx.paymentMethod,
            formatPaiseToInr(tx.amountPaise),
            BigInt(tx.amountPaise).toString()
          ].map(csvCell).join(",")
        );
      }

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="my-finance-report.csv"');
      res.setHeader("Cache-Control", "no-store");
      res.status(200).send(lines.join("\r\n"));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
