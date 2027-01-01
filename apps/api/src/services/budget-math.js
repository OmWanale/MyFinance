import {
  computeBasisPoints,
  formatBasisPointsAsPercent
} from "@my-finance/shared";
import { formatDateOnly, toIsoString } from "../repositories/finance-serializers.js";

/**
 * Computes exact BigInt paise tracking metrics for a single budget.
 * Strictly counts only non-deleted EXPENSE transactions within [startDate, endDate]
 * matching the budget's category scope (or all expenses when categoryId is null).
 */
export function computeBudgetMetrics(budget, candidateExpenses) {
  const startDate = formatDateOnly(budget.startDate);
  const endDate = formatDateOnly(budget.endDate);
  const amountPaise = BigInt(budget.amountPaise);
  const warningThresholdBps = budget.warningThresholdBps ?? 8000;

  let spentPaise = 0n;
  const matchedTransactions = [];

  for (const tx of candidateExpenses) {
    // Defensive guard: never count INCOME, TRANSFER, or soft-deleted records.
    if (tx.type !== "EXPENSE" || tx.deletedAt) {
      continue;
    }
    const txDate = formatDateOnly(tx.date);
    if (txDate < startDate || txDate > endDate) {
      continue;
    }
    if (budget.categoryId && tx.categoryId !== budget.categoryId) {
      continue;
    }
    spentPaise += BigInt(tx.amountPaise);
    matchedTransactions.push(tx);
  }

  const remainingPaise = amountPaise - spentPaise;
  const overspentPaise = spentPaise > amountPaise ? spentPaise - amountPaise : 0n;

  let percentageSpentBps;
  let percentageRemainingBps;
  if (amountPaise === 0n) {
    percentageSpentBps = spentPaise === 0n ? 0 : null;
    percentageRemainingBps = spentPaise === 0n ? 0 : null;
  } else {
    percentageSpentBps = computeBasisPoints(spentPaise, amountPaise);
    percentageRemainingBps =
      spentPaise >= amountPaise
        ? 0
        : computeBasisPoints(remainingPaise, amountPaise);
  }

  let status = "ON_TRACK";
  if (spentPaise > amountPaise) {
    status = "EXCEEDED";
  } else if (
    amountPaise > 0n &&
    percentageSpentBps !== null &&
    percentageSpentBps >= warningThresholdBps
  ) {
    status = "NEAR_LIMIT";
  }

  const progressBarPercent =
    amountPaise === 0n
      ? spentPaise > 0n
        ? 100
        : 0
      : Math.min(100, Math.max(0, Math.round((percentageSpentBps ?? 0) / 100)));

  return {
    dto: {
      id: budget.id,
      name: budget.name,
      description: budget.description ?? null,
      amountPaise: amountPaise.toString(),
      spentPaise: spentPaise.toString(),
      remainingPaise: remainingPaise.toString(),
      overspentPaise: overspentPaise.toString(),
      percentageSpentBps,
      percentageSpentDisplay:
        amountPaise === 0n && spentPaise > 0n
          ? "Over ₹0"
          : formatBasisPointsAsPercent(percentageSpentBps),
      percentageRemainingBps,
      percentageRemainingDisplay: formatBasisPointsAsPercent(
        percentageRemainingBps
      ),
      progressBarPercent,
      warningThresholdBps,
      status,
      period: budget.period,
      startDate,
      endDate,
      categoryId: budget.categoryId ?? null,
      category: budget.category
        ? {
            id: budget.category.id,
            name: budget.category.name,
            type: budget.category.type,
            isArchived: budget.category.isArchived
          }
        : null,
      transactionCount: matchedTransactions.length,
      isArchived: budget.isArchived,
      createdAt: toIsoString(budget.createdAt),
      updatedAt: toIsoString(budget.updatedAt)
    },
    raw: {
      amountPaise,
      spentPaise,
      status,
      isArchived: budget.isArchived,
      categoryId: budget.categoryId ?? null,
      matchedTransactions
    }
  };
}

/**
 * Computes deduplicated portfolio-level budget summary across budgets.
 * - Counts each unique matched EXPENSE transaction AT MOST ONCE in totalSpentPaise
 *   so overlapping overall + category budgets never double-count spending.
 * - When active overall budgets exist, totalBudgetedPaise sums overall budgets and
 *   exposes categoryAllocatedPaise separately for clarity.
 */
export function computeBudgetsSummary(computedBudgets) {
  let activeCount = 0;
  let archivedCount = 0;
  let onTrackCount = 0;
  let nearLimitCount = 0;
  let exceededCount = 0;

  let overallBudgetedPaise = 0n;
  let categoryBudgetedPaise = 0n;
  let hasActiveOverall = false;

  const uniqueExpenseById = new Map();

  for (const item of computedBudgets) {
    if (item.raw.isArchived) {
      archivedCount += 1;
      continue;
    }

    activeCount += 1;
    if (item.raw.status === "EXCEEDED") exceededCount += 1;
    else if (item.raw.status === "NEAR_LIMIT") nearLimitCount += 1;
    else onTrackCount += 1;

    if (item.raw.categoryId === null) {
      hasActiveOverall = true;
      overallBudgetedPaise += item.raw.amountPaise;
    } else {
      categoryBudgetedPaise += item.raw.amountPaise;
    }

    for (const tx of item.raw.matchedTransactions) {
      if (tx.id && !uniqueExpenseById.has(tx.id)) {
        uniqueExpenseById.set(tx.id, BigInt(tx.amountPaise));
      }
    }
  }

  let totalSpentPaise = 0n;
  for (const amount of uniqueExpenseById.values()) {
    totalSpentPaise += amount;
  }

  const totalBudgetedPaise = hasActiveOverall
    ? overallBudgetedPaise
    : categoryBudgetedPaise;
  const totalRemainingPaise = totalBudgetedPaise - totalSpentPaise;

  return {
    activeCount,
    archivedCount,
    onTrackCount,
    nearLimitCount,
    exceededCount,
    hasActiveOverall,
    totalBudgetedPaise: totalBudgetedPaise.toString(),
    categoryAllocatedPaise: categoryBudgetedPaise.toString(),
    totalSpentPaise: totalSpentPaise.toString(),
    totalRemainingPaise: totalRemainingPaise.toString()
  };
}
