import {
  computeBasisPoints,
  formatBasisPointsAsPercent,
  formatMonthKeyLabel,
  generateMonthKeys,
  getTodayInIst,
  resolveDashboardDateRange
} from "@my-finance/shared";
import {
  formatDateOnly,
  serializeAccountDto,
  serializeTransactionDto
} from "../repositories/finance-serializers.js";
import { computeBudgetMetrics, computeBudgetsSummary } from "./budget-math.js";

function buildAccountBalanceMap(primaryGroups, incomingTransferGroups) {
  const map = new Map();

  function ensure(accountId) {
    if (!map.has(accountId)) {
      map.set(accountId, {
        incomePaise: 0n,
        expensePaise: 0n,
        transferInPaise: 0n,
        transferOutPaise: 0n,
        transactionCount: 0
      });
    }
    return map.get(accountId);
  }

  for (const row of primaryGroups) {
    const entry = ensure(row.accountId);
    const sum = BigInt(row._sum.amountPaise ?? 0n);
    const count = row._count._all ?? 0;

    if (row.type === "INCOME") {
      entry.incomePaise += sum;
      entry.transactionCount += count;
    } else if (row.type === "EXPENSE") {
      entry.expensePaise += sum;
      entry.transactionCount += count;
    } else if (row.type === "TRANSFER") {
      entry.transferOutPaise += sum;
      entry.transactionCount += count;
    }
  }

  for (const row of incomingTransferGroups) {
    if (!row.toAccountId) continue;
    const entry = ensure(row.toAccountId);
    entry.transferInPaise += BigInt(row._sum.amountPaise ?? 0n);
    entry.transactionCount += row._count._all ?? 0;
  }

  return map;
}

export function createDashboardService(repos) {
  return {
    async getOverview(userId, query = {}, referenceDate = new Date()) {
      const range = resolveDashboardDateRange(query, referenceDate);

      const raw = await repos.dashboard.getOverviewRaw(userId, {
        startDate: range.startDate,
        endDate: range.endDate,
        recentLimit: 8
      });

      // 1. Live account balances (independent of date filter; active-only for totalBalancePaise).
      const balanceMap = buildAccountBalanceMap(
        raw.primaryBalanceGroups,
        raw.incomingTransferGroups
      );

      let totalBalancePaise = 0n;
      let activeAccountCount = 0;
      let archivedAccountCount = 0;

      const accounts = raw.accounts.map((account) => {
        const agg = balanceMap.get(account.id) ?? {
          incomePaise: 0n,
          expensePaise: 0n,
          transferInPaise: 0n,
          transferOutPaise: 0n,
          transactionCount: 0
        };
        const opening = BigInt(account.openingBalancePaise);
        const currentBalancePaise =
          opening +
          agg.incomePaise -
          agg.expensePaise +
          agg.transferInPaise -
          agg.transferOutPaise;

        if (account.isArchived) {
          archivedAccountCount += 1;
        } else {
          activeAccountCount += 1;
          totalBalancePaise += currentBalancePaise;
        }

        return serializeAccountDto(account, {
          ...agg,
          currentBalancePaise
        });
      });

      // 2. Date-filtered income, expenses, monthly series, and expense category breakdown.
      const categoryById = new Map(
        raw.categories.map((category) => [category.id, category])
      );

      let totalIncomePaise = 0n;
      let totalExpensePaise = 0n;
      const monthlyMap = new Map();
      const expenseCategoryMap = new Map();

      let earliestDate = null;
      let latestDate = null;

      for (const tx of raw.periodTransactions) {
        // Defensive guard: never count TRANSFER in income or expense stats.
        if (tx.type !== "INCOME" && tx.type !== "EXPENSE") {
          continue;
        }

        const amount = BigInt(tx.amountPaise);
        const dateStr = formatDateOnly(tx.date);
        const monthKey = dateStr.slice(0, 7);

        if (!earliestDate || dateStr < earliestDate) earliestDate = dateStr;
        if (!latestDate || dateStr > latestDate) latestDate = dateStr;

        if (!monthlyMap.has(monthKey)) {
          monthlyMap.set(monthKey, { incomePaise: 0n, expensePaise: 0n });
        }
        const monthEntry = monthlyMap.get(monthKey);

        if (tx.type === "INCOME") {
          totalIncomePaise += amount;
          monthEntry.incomePaise += amount;
        } else {
          totalExpensePaise += amount;
          monthEntry.expensePaise += amount;

          const catKey = tx.categoryId ?? "__uncategorized__";
          if (!expenseCategoryMap.has(catKey)) {
            const category = tx.categoryId
              ? categoryById.get(tx.categoryId)
              : null;
            expenseCategoryMap.set(catKey, {
              categoryId: tx.categoryId ?? null,
              name: category?.name ?? "Uncategorized",
              amountPaise: 0n,
              transactionCount: 0
            });
          }
          const catEntry = expenseCategoryMap.get(catKey);
          catEntry.amountPaise += amount;
          catEntry.transactionCount += 1;
        }
      }

      const netSavingsPaise = totalIncomePaise - totalExpensePaise;
      const savingsRateBps = computeBasisPoints(
        netSavingsPaise,
        totalIncomePaise
      );

      // 3. Zero-filled consecutive monthly series in Asia/Kolkata calendar bounds.
      let seriesStart = range.startDate;
      let seriesEnd = range.endDate;
      if (!seriesStart || !seriesEnd) {
        if (earliestDate && latestDate) {
          const todayIst = getTodayInIst(referenceDate);
          seriesStart = earliestDate;
          seriesEnd = latestDate > todayIst ? latestDate : todayIst;
        }
      }

      const monthlySeries =
        seriesStart && seriesEnd
          ? generateMonthKeys(seriesStart, seriesEnd).map((monthKey) => {
              const bucket = monthlyMap.get(monthKey) ?? {
                incomePaise: 0n,
                expensePaise: 0n
              };
              const netPaise = bucket.incomePaise - bucket.expensePaise;
              return {
                monthKey,
                label: formatMonthKeyLabel(monthKey),
                incomePaise: bucket.incomePaise.toString(),
                expensePaise: bucket.expensePaise.toString(),
                netPaise: netPaise.toString()
              };
            })
          : [];

      // 4. Expense category breakdown sorted descending by exact BigInt amount.
      const expenseBreakdown = [...expenseCategoryMap.values()]
        .sort((a, b) =>
          a.amountPaise === b.amountPaise
            ? a.name.localeCompare(b.name)
            : a.amountPaise > b.amountPaise
              ? -1
              : 1
        )
        .map((entry) => {
          const percentageBps = computeBasisPoints(
            entry.amountPaise,
            totalExpensePaise
          );
          return {
            categoryId: entry.categoryId,
            name: entry.name,
            amountPaise: entry.amountPaise.toString(),
            percentageBps: percentageBps ?? 0,
            percentageDisplay: formatBasisPointsAsPercent(percentageBps),
            transactionCount: entry.transactionCount
          };
        });

      const activeBudgets = raw.activeBudgets ?? [];
      const budgetExpenses = raw.budgetExpenses ?? [];
      const computedBudgets = activeBudgets.map((budget) =>
        computeBudgetMetrics(budget, budgetExpenses)
      );
      const budgetSummary = computeBudgetsSummary(computedBudgets);
      const budgetItems = computedBudgets.map((item) => item.dto);

      return {
        range,
        summary: {
          totalBalancePaise: totalBalancePaise.toString(),
          totalIncomePaise: totalIncomePaise.toString(),
          totalExpensePaise: totalExpensePaise.toString(),
          netSavingsPaise: netSavingsPaise.toString(),
          savingsRateBps,
          savingsRateDisplay: formatBasisPointsAsPercent(savingsRateBps),
          activeAccountCount,
          archivedAccountCount,
          totalTransactionCount: raw.totalTransactionCount,
          periodTransactionCount: raw.periodTransactions.length
        },
        monthlySeries,
        expenseBreakdown,
        accounts,
        recentTransactions: raw.recentTransactions.map(serializeTransactionDto),
        budgetOverview: {
          summary: budgetSummary,
          items: budgetItems,
          alerts: budgetItems.filter(
            (b) => b.status === "EXCEEDED" || b.status === "NEAR_LIMIT"
          )
        }
      };
    }
  };
}
