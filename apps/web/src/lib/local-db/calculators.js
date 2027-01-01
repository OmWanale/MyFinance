import {
  computeBasisPoints,
  formatBasisPointsAsPercent,
  formatMonthKeyLabel,
  getTodayInIst,
  resolveDashboardDateRange
} from "@my-finance/shared";

function toBigInt(value) {
  if (value === null || value === undefined || value === "") return 0n;
  return BigInt(value);
}

/**
 * Pure integer-paise account balance calculation matching backend semantics.
 * Transfers decrease source account and increase destination account without
 * counting as income or expense. Soft-deleted transactions are excluded.
 */
export function computeLocalAccountBalance(account, transactions = []) {
  const opening = toBigInt(account?.openingBalancePaise);
  const accIds = new Set(
    [account?.localId, account?.serverId, account?.id].filter(Boolean)
  );
  let delta = 0n;

  for (const tx of transactions) {
    if (!tx || tx.deletedAt) continue;
    const amt = toBigInt(tx.amountPaise);
    const primaryMatch =
      accIds.has(tx.accountLocalId) || accIds.has(tx.accountId);
    const destMatch =
      accIds.has(tx.toAccountLocalId) || accIds.has(tx.toAccountId);

    if (tx.type === "INCOME" && primaryMatch) delta += amt;
    else if (tx.type === "EXPENSE" && primaryMatch) delta -= amt;
    else if (tx.type === "TRANSFER") {
      if (primaryMatch) delta -= amt;
      if (destMatch) delta += amt;
    }
  }

  return {
    openingBalancePaise: opening,
    currentBalancePaise: opening + delta
  };
}

/**
 * Pure integer-paise budget metrics matching backend computeBudgetMetrics.
 */
export function computeLocalBudgetMetrics(budget, activeExpenses = []) {
  const budgetPaise = toBigInt(budget?.amountPaise);
  const start = budget?.startDate ?? "0000-01-01";
  const end = budget?.endDate ?? "9999-12-31";
  const thresholdBps = Number(budget?.warningThresholdBps ?? 8000);
  let spentPaise = 0n;

  for (const tx of activeExpenses) {
    if (!tx || tx.deletedAt || tx.type !== "EXPENSE") continue;
    const dateStr = String(tx.date ?? "").slice(0, 10);
    if (dateStr < start || dateStr > end) continue;
    if (budget.categoryId && tx.categoryId !== budget.categoryId) continue;
    spentPaise += toBigInt(tx.amountPaise);
  }

  const remainingPaise = budgetPaise - spentPaise;
  const percentageSpentBps = computeBasisPoints(spentPaise, budgetPaise);
  const progressBarPercent =
    budgetPaise === 0n
      ? spentPaise > 0n
        ? 100
        : 0
      : Math.min(100, Math.max(0, Math.round((percentageSpentBps ?? 0) / 100)));

  let status = "ON_TRACK";
  if (budgetPaise === 0n) {
    status = spentPaise > 0n ? "EXCEEDED" : "ON_TRACK";
  } else if (spentPaise > budgetPaise) {
    status = "EXCEEDED";
  } else if ((percentageSpentBps ?? 0) >= thresholdBps) {
    status = "NEAR_LIMIT";
  }

  return {
    ...budget,
    id: budget.id ?? budget.serverId ?? budget.localId,
    amountPaise: budgetPaise.toString(),
    spentPaise: spentPaise.toString(),
    remainingPaise: remainingPaise.toString(),
    overspentPaise: spentPaise > budgetPaise ? (spentPaise - budgetPaise).toString() : "0",
    percentageSpentBps: percentageSpentBps ?? 0,
    percentageSpentDisplay: formatBasisPointsAsPercent(percentageSpentBps),
    progressBarPercent,
    status
  };
}

/**
 * Pure integer-paise Net Worth = (Active Cash/Bank + Active Investments) - Active Liabilities.
 * Savings goals are earmarks and are never double-counted as extra assets.
 */
export function computeLocalNetWorth({
  accounts = [],
  transactions = [],
  investments = [],
  liabilities = []
}) {
  const activeTxs = transactions.filter((t) => t && !t.deletedAt);
  let cashAndBankAssetsPaise = 0n;
  for (const acc of accounts) {
    if (!acc || acc.deletedAt || acc.isArchived) continue;
    cashAndBankAssetsPaise += computeLocalAccountBalance(
      acc,
      activeTxs
    ).currentBalancePaise;
  }

  let investmentValuePaise = 0n;
  let totalInvestedPaise = 0n;
  for (const inv of investments) {
    if (!inv || inv.deletedAt || inv.isArchived) continue;
    investmentValuePaise += toBigInt(inv.currentValuePaise);
    totalInvestedPaise += toBigInt(inv.investedAmountPaise);
  }

  let totalLiabilitiesPaise = 0n;
  for (const lib of liabilities) {
    if (!lib || lib.deletedAt || lib.isArchived) continue;
    totalLiabilitiesPaise += toBigInt(lib.outstandingPaise);
  }

  const totalAssetsPaise = cashAndBankAssetsPaise + investmentValuePaise;
  const netWorthPaise = totalAssetsPaise - totalLiabilitiesPaise;

  return {
    cashAndBankAssetsPaise: cashAndBankAssetsPaise.toString(),
    investmentValuePaise: investmentValuePaise.toString(),
    totalInvestedPaise: totalInvestedPaise.toString(),
    investmentGainLossPaise: (investmentValuePaise - totalInvestedPaise).toString(),
    totalAssetsPaise: totalAssetsPaise.toString(),
    totalLiabilitiesPaise: totalLiabilitiesPaise.toString(),
    netWorthPaise: netWorthPaise.toString()
  };
}

/**
 * Pure integer-paise dashboard overview calculated from local Dexie records.
 */
export function computeLocalDashboardOverview(
  { accounts = [], transactions = [], budgets = [] },
  query = { preset: "this_month" }
) {
  const range = resolveDashboardDateRange(query);
  const activeTxs = transactions.filter((t) => t && !t.deletedAt);
  const periodTxs = activeTxs.filter((tx) => {
    const d = String(tx.date ?? "").slice(0, 10);
    if (range.startDate && d < range.startDate) return false;
    if (range.endDate && d > range.endDate) return false;
    return true;
  });

  const enrichedAccounts = accounts
    .filter((a) => a && !a.deletedAt)
    .map((acc) => {
      const bal = computeLocalAccountBalance(acc, activeTxs);
      return {
        ...acc,
        id: acc.id ?? acc.serverId ?? acc.localId,
        currentBalancePaise: bal.currentBalancePaise.toString()
      };
    });

  let totalBalancePaise = 0n;
  let activeAccountCount = 0;
  let archivedAccountCount = 0;
  for (const acc of enrichedAccounts) {
    if (acc.isArchived) {
      archivedAccountCount += 1;
    } else {
      activeAccountCount += 1;
      totalBalancePaise += toBigInt(acc.currentBalancePaise);
    }
  }

  let totalIncomePaise = 0n;
  let totalExpensePaise = 0n;
  const monthlyMap = new Map();
  const expenseCatMap = new Map();

  for (const tx of periodTxs) {
    if (tx.type !== "INCOME" && tx.type !== "EXPENSE") continue;
    const amt = toBigInt(tx.amountPaise);
    const dateStr = String(tx.date ?? "").slice(0, 10);
    const mKey = dateStr.slice(0, 7);

    if (!monthlyMap.has(mKey)) {
      monthlyMap.set(mKey, { income: 0n, expense: 0n });
    }

    if (tx.type === "INCOME") {
      totalIncomePaise += amt;
      monthlyMap.get(mKey).income += amt;
    } else {
      totalExpensePaise += amt;
      monthlyMap.get(mKey).expense += amt;
      const catKey = tx.categoryId ?? "uncategorized";
      const catName = tx.category?.name ?? "Uncategorized";
      const cur = expenseCatMap.get(catKey) ?? {
        categoryId: tx.categoryId ?? null,
        name: catName,
        amountPaise: 0n,
        transactionCount: 0
      };
      cur.amountPaise += amt;
      cur.transactionCount += 1;
      expenseCatMap.set(catKey, cur);
    }
  }

  const netSavingsPaise = totalIncomePaise - totalExpensePaise;
  const savingsRateBps = computeBasisPoints(netSavingsPaise, totalIncomePaise);

  const monthlySeries = [...monthlyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, m]) => ({
      monthKey,
      label: formatMonthKeyLabel(monthKey),
      incomePaise: m.income.toString(),
      expensePaise: m.expense.toString(),
      netPaise: (m.income - m.expense).toString()
    }));

  const expenseBreakdown = [...expenseCatMap.values()]
    .sort((a, b) =>
      a.amountPaise === b.amountPaise ? 0 : a.amountPaise > b.amountPaise ? -1 : 1
    )
    .map((entry) => {
      const bps = computeBasisPoints(entry.amountPaise, totalExpensePaise);
      return {
        categoryId: entry.categoryId,
        name: entry.name,
        amountPaise: entry.amountPaise.toString(),
        percentageBps: bps ?? 0,
        percentageDisplay: formatBasisPointsAsPercent(bps),
        transactionCount: entry.transactionCount
      };
    });

  const recentTransactions = [...activeTxs]
    .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")))
    .slice(0, 8)
    .map((tx) => ({ ...tx, id: tx.id ?? tx.serverId ?? tx.localId }));

  const activeExpenses = activeTxs.filter((t) => t.type === "EXPENSE");
  const budgetItems = budgets
    .filter((b) => b && !b.deletedAt && !b.isArchived)
    .map((b) => computeLocalBudgetMetrics(b, activeExpenses));

  const budgetSummary = budgetItems.reduce(
    (acc, item) => {
      acc.activeCount += 1;
      acc.totalBudgetedPaise += toBigInt(item.amountPaise);
      acc.totalSpentPaise += toBigInt(item.spentPaise);
      if (item.status === "EXCEEDED") acc.exceededCount += 1;
      else if (item.status === "NEAR_LIMIT") acc.nearLimitCount += 1;
      return acc;
    },
    {
      activeCount: 0,
      exceededCount: 0,
      nearLimitCount: 0,
      totalBudgetedPaise: 0n,
      totalSpentPaise: 0n
    }
  );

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
      archivedAccountCount
    },
    monthlySeries,
    expenseBreakdown,
    recentTransactions,
    accounts: enrichedAccounts,
    budgetOverview: {
      items: budgetItems,
      summary: {
        activeCount: budgetSummary.activeCount,
        exceededCount: budgetSummary.exceededCount,
        nearLimitCount: budgetSummary.nearLimitCount,
        totalBudgetedPaise: budgetSummary.totalBudgetedPaise.toString(),
        totalSpentPaise: budgetSummary.totalSpentPaise.toString()
      }
    },
    source: "local-indexeddb"
  };
}

/**
 * Pure integer-paise analytics report computed from local Dexie records.
 */
export function computeLocalAnalyticsReport(
  { accounts = [], transactions = [], budgets = [] },
  query = { preset: "this_year" }
) {
  const dash = computeLocalDashboardOverview(
    { accounts, transactions, budgets },
    query
  );
  const activeTxs = transactions.filter((t) => t && !t.deletedAt);
  const periodTxs = activeTxs.filter((tx) => {
    const d = String(tx.date ?? "").slice(0, 10);
    if (dash.range.startDate && d < dash.range.startDate) return false;
    if (dash.range.endDate && d > dash.range.endDate) return false;
    return true;
  });

  const yearlyMap = new Map();
  const incCatMap = new Map();
  const largestExpenses = [];

  for (const tx of periodTxs) {
    if (tx.type !== "INCOME" && tx.type !== "EXPENSE") continue;
    const amt = toBigInt(tx.amountPaise);
    const yKey = String(tx.date ?? "").slice(0, 4);
    if (!yearlyMap.has(yKey)) yearlyMap.set(yKey, { income: 0n, expense: 0n });
    if (tx.type === "INCOME") {
      yearlyMap.get(yKey).income += amt;
      const name = tx.category?.name ?? "Uncategorized";
      const cur = incCatMap.get(name) ?? { name, amountPaise: 0n, count: 0 };
      cur.amountPaise += amt;
      cur.count += 1;
      incCatMap.set(name, cur);
    } else {
      yearlyMap.get(yKey).expense += amt;
      largestExpenses.push(tx);
    }
  }

  const totalInc = toBigInt(dash.summary.totalIncomePaise);
  const incomeByCategory = [...incCatMap.values()]
    .sort((a, b) => (a.amountPaise > b.amountPaise ? -1 : 1))
    .map((e) => {
      const bps = computeBasisPoints(e.amountPaise, totalInc);
      return {
        name: e.name,
        amountPaise: e.amountPaise.toString(),
        percentageBps: bps ?? 0,
        percentageDisplay: formatBasisPointsAsPercent(bps),
        count: e.count
      };
    });

  const today = getTodayInIst();
  const curMonth = today.slice(0, 7);
  const [cy, cm] = curMonth.split("-").map(Number);
  const prevDate = new Date(Date.UTC(cy, cm - 2, 1));
  const prevMonth = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, "0")}`;

  const mom = { curInc: 0n, prevInc: 0n, curExp: 0n, prevExp: 0n };
  for (const tx of activeTxs) {
    if (tx.type !== "INCOME" && tx.type !== "EXPENSE") continue;
    const mk = String(tx.date ?? "").slice(0, 7);
    const amt = toBigInt(tx.amountPaise);
    if (mk === curMonth) {
      if (tx.type === "INCOME") mom.curInc += amt;
      else mom.curExp += amt;
    } else if (mk === prevMonth) {
      if (tx.type === "INCOME") mom.prevInc += amt;
      else mom.prevExp += amt;
    }
  }

  return {
    range: dash.range,
    cashFlowSummary: {
      totalIncomePaise: dash.summary.totalIncomePaise,
      totalExpensePaise: dash.summary.totalExpensePaise,
      netSavingsPaise: dash.summary.netSavingsPaise,
      savingsRateBps: dash.summary.savingsRateBps,
      savingsRateDisplay: dash.summary.savingsRateDisplay
    },
    monthOverMonth: {
      currentMonth: curMonth,
      previousMonth: prevMonth,
      currentIncomePaise: mom.curInc.toString(),
      previousIncomePaise: mom.prevInc.toString(),
      incomeDeltaPaise: (mom.curInc - mom.prevInc).toString(),
      currentExpensePaise: mom.curExp.toString(),
      previousExpensePaise: mom.prevExp.toString(),
      expenseDeltaPaise: (mom.curExp - mom.prevExp).toString()
    },
    monthlyTrends: dash.monthlySeries,
    yearlyTrends: [...yearlyMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([year, y]) => ({
        year,
        incomePaise: y.income.toString(),
        expensePaise: y.expense.toString(),
        netPaise: (y.income - y.expense).toString()
      })),
    expenseByCategory: dash.expenseBreakdown.map((c) => ({
      ...c,
      count: c.transactionCount
    })),
    incomeByCategory,
    accountBalances: dash.accounts,
    budgetPerformance: dash.budgetOverview.items,
    largestExpenses: largestExpenses
      .sort((a, b) => (toBigInt(a.amountPaise) > toBigInt(b.amountPaise) ? -1 : 1))
      .slice(0, 10)
      .map((tx) => ({
        id: tx.id ?? tx.serverId ?? tx.localId,
        date: String(tx.date ?? "").slice(0, 10),
        description: tx.description,
        categoryName: tx.category?.name ?? "Uncategorized",
        accountName: tx.account?.name ?? "—",
        amountPaise: toBigInt(tx.amountPaise).toString()
      })),
    source: "local-indexeddb"
  };
}

/**
 * Pure integer-paise investments overview matching backend response shape.
 */
export function computeLocalInvestmentsOverview(investments = []) {
  const active = investments.filter((inv) => inv && !inv.deletedAt && !inv.isArchived);
  let totalInvestedPaise = 0n;
  let totalValuePaise = 0n;
  const allocMap = new Map();

  const items = active.map((inv) => {
    const invested = toBigInt(inv.investedAmountPaise);
    const current = toBigInt(inv.currentValuePaise);
    const gainLoss = current - invested;
    const gainLossBps = computeBasisPoints(gainLoss, invested);
    totalInvestedPaise += invested;
    totalValuePaise += current;

    const invType = inv.type ?? "OTHER";
    allocMap.set(invType, (allocMap.get(invType) ?? 0n) + current);

    return {
      ...inv,
      id: inv.id ?? inv.serverId ?? inv.localId,
      investedAmountPaise: invested.toString(),
      currentValuePaise: current.toString(),
      gainLossPaise: gainLoss.toString(),
      gainLossBps,
      gainLossDisplay: formatBasisPointsAsPercent(gainLossBps),
      valuations: Array.isArray(inv.valuations) ? inv.valuations : []
    };
  });

  const gainLossPaise = totalValuePaise - totalInvestedPaise;
  const gainLossBps = computeBasisPoints(gainLossPaise, totalInvestedPaise);

  const allocation = [...allocMap.entries()]
    .filter(([, value]) => value > 0n)
    .sort(([, a], [, b]) => (a > b ? -1 : a < b ? 1 : 0))
    .map(([type, valuePaise]) => {
      const bps = computeBasisPoints(valuePaise, totalValuePaise);
      return {
        type,
        valuePaise: valuePaise.toString(),
        percentageBps: bps ?? 0,
        percentageDisplay: formatBasisPointsAsPercent(bps)
      };
    });

  return {
    items,
    allocation,
    summary: {
      activeCount: items.length,
      totalInvestedPaise: totalInvestedPaise.toString(),
      totalValuePaise: totalValuePaise.toString(),
      gainLossPaise: gainLossPaise.toString(),
      gainLossBps,
      gainLossDisplay: formatBasisPointsAsPercent(gainLossBps)
    }
  };
}

/**
 * Pure integer-paise liabilities overview matching backend response shape.
 */
export function computeLocalLiabilitiesOverview(liabilities = []) {
  const active = liabilities.filter((lib) => lib && !lib.deletedAt && !lib.isArchived);
  let totalPrincipalPaise = 0n;
  let totalOutstandingPaise = 0n;

  const items = active.map((lib) => {
    const principal = toBigInt(lib.principalPaise);
    const outstanding = toBigInt(lib.outstandingPaise);
    const repaid = principal > outstanding ? principal - outstanding : 0n;
    const repaymentProgressBps = computeBasisPoints(repaid, principal) ?? 0;
    const rateBps = Number(lib.interestRateBps ?? 0);

    totalPrincipalPaise += principal;
    totalOutstandingPaise += outstanding;

    return {
      ...lib,
      id: lib.id ?? lib.serverId ?? lib.localId,
      principalPaise: principal.toString(),
      outstandingPaise: outstanding.toString(),
      repaymentProgressBps,
      repaymentProgressDisplay: formatBasisPointsAsPercent(repaymentProgressBps),
      interestRateDisplay: formatBasisPointsAsPercent(rateBps),
      payments: Array.isArray(lib.payments) ? lib.payments : []
    };
  });

  const totalRepaidPaise =
    totalPrincipalPaise > totalOutstandingPaise
      ? totalPrincipalPaise - totalOutstandingPaise
      : 0n;

  return {
    items,
    summary: {
      activeCount: items.length,
      totalPrincipalPaise: totalPrincipalPaise.toString(),
      totalOutstandingPaise: totalOutstandingPaise.toString(),
      totalRepaidPaise: totalRepaidPaise.toString()
    }
  };
}
