import {
  computeBasisPoints,
  computeBudgetEndDate,
  formatBasisPointsAsPercent
} from "@my-finance/shared";
import { AppError } from "../middleware/error-handler.js";
import {
  formatDateOnly,
  serializeBudgetSnapshot,
  serializeTransactionDto
} from "../repositories/finance-serializers.js";
import { computeBudgetMetrics, computeBudgetsSummary } from "./budget-math.js";

async function assertExpenseCategoryIfProvided(tx, userId, categoryId, { allowArchived = false } = {}) {
  if (!categoryId) return null;
  const category = await tx.categories.findByIdForUser(userId, categoryId);
  if (!category) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.");
  }
  if (category.type !== "EXPENSE") {
    throw new AppError(
      400,
      "BUDGET_CATEGORY_TYPE_INVALID",
      "Budgets can only be linked to expense categories."
    );
  }
  if (!allowArchived && category.isArchived) {
    throw new AppError(
      400,
      "CATEGORY_ARCHIVED",
      "Selected category is archived and cannot be used for a new budget."
    );
  }
  return category;
}

async function assertNoOverlap(tx, userId, { categoryId, startDate, endDate, excludeBudgetId = null }) {
  const overlap = await tx.budgets.findOverlappingActive(userId, {
    categoryId: categoryId ?? null,
    startDate,
    endDate,
    excludeBudgetId
  });

  if (overlap) {
    throw new AppError(
      409,
      "BUDGET_OVERLAP",
      `Overlaps with active budget "${overlap.name}" (${formatDateOnly(overlap.startDate)} to ${formatDateOnly(overlap.endDate)}).`
    );
  }
}

export function createBudgetService(repos) {
  return {
    async listBudgets(userId, { includeArchived = true } = {}) {
      const budgets = await repos.budgets.listByUser(userId, { includeArchived });

      let candidateExpenses = [];
      if (budgets.length > 0) {
        let minStart = formatDateOnly(budgets[0].startDate);
        let maxEnd = formatDateOnly(budgets[0].endDate);
        for (const budget of budgets) {
          const s = formatDateOnly(budget.startDate);
          const e = formatDateOnly(budget.endDate);
          if (s < minStart) minStart = s;
          if (e > maxEnd) maxEnd = e;
        }
        candidateExpenses = await repos.budgets.listExpensesInRange(userId, {
          startDate: minStart,
          endDate: maxEnd,
          includeDetails: false
        });
      }

      const computed = budgets.map((budget) =>
        computeBudgetMetrics(budget, candidateExpenses)
      );

      return {
        items: computed.map((item) => item.dto),
        summary: computeBudgetsSummary(computed)
      };
    },

    async getBudgetDetails(userId, budgetId) {
      const budget = await repos.budgets.findByIdForUser(userId, budgetId);
      if (!budget) {
        throw new AppError(404, "BUDGET_NOT_FOUND", "Budget not found.");
      }

      const startDate = formatDateOnly(budget.startDate);
      const endDate = formatDateOnly(budget.endDate);

      const expenses = await repos.budgets.listExpensesInRange(userId, {
        startDate,
        endDate,
        categoryId: budget.categoryId ?? null,
        includeDetails: true
      });

      const computed = computeBudgetMetrics(budget, expenses);
      const totalSpentPaise = computed.raw.spentPaise;

      // Category breakdown (meaningful especially for overall budgets)
      const categoryMap = new Map();
      const dailyMap = new Map();

      for (const tx of computed.raw.matchedTransactions) {
        const amt = BigInt(tx.amountPaise);
        const dateKey = formatDateOnly(tx.date);

        dailyMap.set(dateKey, (dailyMap.get(dateKey) ?? 0n) + amt);

        const catKey = tx.categoryId ?? "__uncategorized__";
        if (!categoryMap.has(catKey)) {
          categoryMap.set(catKey, {
            categoryId: tx.categoryId ?? null,
            name: tx.category?.name ?? "Uncategorized",
            amountPaise: 0n,
            transactionCount: 0
          });
        }
        const catEntry = categoryMap.get(catKey);
        catEntry.amountPaise += amt;
        catEntry.transactionCount += 1;
      }

      const categoryBreakdown = [...categoryMap.values()]
        .sort((a, b) =>
          a.amountPaise === b.amountPaise
            ? a.name.localeCompare(b.name)
            : a.amountPaise > b.amountPaise
              ? -1
              : 1
        )
        .map((entry) => {
          const bps = computeBasisPoints(entry.amountPaise, totalSpentPaise);
          return {
            categoryId: entry.categoryId,
            name: entry.name,
            amountPaise: entry.amountPaise.toString(),
            percentageBps: bps ?? 0,
            percentageDisplay: formatBasisPointsAsPercent(bps),
            transactionCount: entry.transactionCount
          };
        });

      let runningPaise = 0n;
      const spendingTimeline = [...dailyMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, dailyPaise]) => {
          runningPaise += dailyPaise;
          return {
            date,
            spentPaise: dailyPaise.toString(),
            cumulativePaise: runningPaise.toString()
          };
        });

      return {
        budget: computed.dto,
        transactions: computed.raw.matchedTransactions.map(serializeTransactionDto),
        categoryBreakdown,
        spendingTimeline
      };
    },

    async createBudget(userId, input) {
      const endDate = computeBudgetEndDate(
        input.period,
        input.startDate,
        input.endDate
      );

      if (!endDate || endDate < input.startDate) {
        throw new AppError(
          400,
          "INVALID_DATE_RANGE",
          "End date cannot be earlier than start date."
        );
      }

      const amountPaise = BigInt(input.amountPaise);
      const categoryId = input.categoryId ?? null;

      return repos.runInTransaction(async (tx) => {
        await tx.categories.ensureDefaultsForUser(userId);
        await assertExpenseCategoryIfProvided(tx, userId, categoryId);
        await assertNoOverlap(tx, userId, {
          categoryId,
          startDate: input.startDate,
          endDate
        });

        const created = await tx.budgets.create({
          userId,
          name: input.name,
          description: input.description ?? null,
          amountPaise,
          period: input.period,
          startDate: input.startDate,
          endDate,
          categoryId,
          warningThresholdBps: input.warningThresholdBps ?? 8000
        });

        await tx.audit.record({
          userId,
          entityType: "BUDGET",
          entityId: created.id,
          action: "CREATE",
          beforeState: null,
          afterState: serializeBudgetSnapshot(created)
        });

        const expenses = await tx.budgets.listExpensesInRange(userId, {
          startDate: input.startDate,
          endDate,
          categoryId,
          includeDetails: false
        });

        return computeBudgetMetrics(created, expenses).dto;
      });
    },

    async updateBudget(userId, budgetId, input) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.budgets.findByIdForUser(userId, budgetId);
        if (!existing) {
          throw new AppError(404, "BUDGET_NOT_FOUND", "Budget not found.");
        }

        const nextPeriod = input.period ?? existing.period;
        const nextStartDate = input.startDate ?? formatDateOnly(existing.startDate);
        const requestedEndDate =
          input.endDate !== undefined
            ? input.endDate
            : formatDateOnly(existing.endDate);
        const nextEndDate = computeBudgetEndDate(
          nextPeriod,
          nextStartDate,
          requestedEndDate
        );

        if (!nextEndDate || nextEndDate < nextStartDate) {
          throw new AppError(
            400,
            "INVALID_DATE_RANGE",
            "End date cannot be earlier than start date."
          );
        }

        const nextCategoryId =
          input.categoryId !== undefined ? input.categoryId : existing.categoryId;
        const nextIsArchived =
          input.isArchived !== undefined ? input.isArchived : existing.isArchived;

        await assertExpenseCategoryIfProvided(tx, userId, nextCategoryId, {
          allowArchived: nextCategoryId === existing.categoryId
        });

        // Active budgets cannot overlap another active budget with identical scope.
        if (!nextIsArchived) {
          await assertNoOverlap(tx, userId, {
            categoryId: nextCategoryId,
            startDate: nextStartDate,
            endDate: nextEndDate,
            excludeBudgetId: existing.id
          });
        }

        const updateData = {
          period: nextPeriod,
          startDate: nextStartDate,
          endDate: nextEndDate,
          categoryId: nextCategoryId,
          isArchived: nextIsArchived
        };
        if (input.name !== undefined) updateData.name = input.name;
        if (input.description !== undefined) {
          updateData.description = input.description;
        }
        if (input.amountPaise !== undefined) {
          updateData.amountPaise = BigInt(input.amountPaise);
        }
        if (input.warningThresholdBps !== undefined) {
          updateData.warningThresholdBps = input.warningThresholdBps;
        }

        const updated = await tx.budgets.update(userId, existing.id, updateData);

        await tx.audit.record({
          userId,
          entityType: "BUDGET",
          entityId: updated.id,
          action:
            input.isArchived === true && !existing.isArchived
              ? "ARCHIVE"
              : "UPDATE",
          beforeState: serializeBudgetSnapshot(existing),
          afterState: serializeBudgetSnapshot(updated)
        });

        const expenses = await tx.budgets.listExpensesInRange(userId, {
          startDate: nextStartDate,
          endDate: nextEndDate,
          categoryId: nextCategoryId,
          includeDetails: false
        });

        return computeBudgetMetrics(updated, expenses).dto;
      });
    },

    async deleteOrArchiveBudget(userId, budgetId, { permanent = false } = {}) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.budgets.findByIdForUser(userId, budgetId);
        if (!existing) {
          throw new AppError(404, "BUDGET_NOT_FOUND", "Budget not found.");
        }

        if (permanent) {
          if (!existing.isArchived) {
            throw new AppError(
              409,
              "ARCHIVE_REQUIRED_BEFORE_DELETE",
              "Archive the budget first before permanently deleting it."
            );
          }

          await tx.budgets.deleteArchived(userId, existing.id);
          await tx.audit.record({
            userId,
            entityType: "BUDGET",
            entityId: existing.id,
            action: "DELETE",
            beforeState: serializeBudgetSnapshot(existing),
            afterState: null
          });

          return { deleted: true, id: existing.id };
        }

        if (existing.isArchived) {
          const expenses = await tx.budgets.listExpensesInRange(userId, {
            startDate: formatDateOnly(existing.startDate),
            endDate: formatDateOnly(existing.endDate),
            categoryId: existing.categoryId,
            includeDetails: false
          });
          return {
            archived: true,
            budget: computeBudgetMetrics(existing, expenses).dto
          };
        }

        const updated = await tx.budgets.update(userId, existing.id, {
          isArchived: true
        });

        await tx.audit.record({
          userId,
          entityType: "BUDGET",
          entityId: updated.id,
          action: "ARCHIVE",
          beforeState: serializeBudgetSnapshot(existing),
          afterState: serializeBudgetSnapshot(updated)
        });

        const expenses = await tx.budgets.listExpensesInRange(userId, {
          startDate: formatDateOnly(updated.startDate),
          endDate: formatDateOnly(updated.endDate),
          categoryId: updated.categoryId,
          includeDetails: false
        });

        return {
          archived: true,
          budget: computeBudgetMetrics(updated, expenses).dto
        };
      });
    }
  };
}
