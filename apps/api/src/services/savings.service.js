import {
  computeBasisPoints,
  formatBasisPointsAsPercent
} from "@my-finance/shared";
import { AppError } from "../middleware/error-handler.js";
import { formatDateOnly, toIsoString } from "../repositories/finance-serializers.js";
import { computeAccountBalance } from "./balance.js";

function computeGoalDto(goal) {
  let savedPaise = 0n;
  const entries = goal.entries ?? [];

  for (const entry of entries) {
    const amt = BigInt(entry.amountPaise);
    if (entry.type === "CONTRIBUTION") savedPaise += amt;
    else savedPaise -= amt;
  }

  const targetPaise = BigInt(goal.targetAmountPaise);
  const remainingPaise = targetPaise > savedPaise ? targetPaise - savedPaise : 0n;
  const percentageBps = computeBasisPoints(savedPaise, targetPaise);
  const progressBarPercent = Math.min(
    100,
    Math.max(0, Math.round((percentageBps ?? 0) / 100))
  );

  // Build chronological timeline
  let running = 0n;
  const timeline = [...entries]
    .sort(
      (a, b) =>
        formatDateOnly(a.date).localeCompare(formatDateOnly(b.date)) ||
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    )
    .map((entry) => {
      const amt = BigInt(entry.amountPaise);
      running += entry.type === "CONTRIBUTION" ? amt : -amt;
      return {
        date: formatDateOnly(entry.date),
        type: entry.type,
        amountPaise: amt.toString(),
        cumulativePaise: running.toString()
      };
    });

  return {
    id: goal.id,
    name: goal.name,
    description: goal.description ?? null,
    category: goal.category ?? null,
    targetAmountPaise: targetPaise.toString(),
    savedAmountPaise: savedPaise.toString(),
    remainingAmountPaise: remainingPaise.toString(),
    percentageBps: percentageBps ?? 0,
    percentageDisplay: formatBasisPointsAsPercent(percentageBps),
    progressBarPercent,
    targetDate: goal.targetDate ? formatDateOnly(goal.targetDate) : null,
    linkedAccountId: goal.linkedAccountId ?? null,
    linkedAccount: goal.linkedAccount ?? null,
    status: goal.status,
    completedAt: goal.completedAt ? toIsoString(goal.completedAt) : null,
    entryCount: entries.length,
    entries: entries.map((e) => ({
      id: e.id,
      type: e.type,
      amountPaise: BigInt(e.amountPaise).toString(),
      date: formatDateOnly(e.date),
      notes: e.notes ?? null,
      accountId: e.accountId ?? null,
      transactionId: e.transactionId ?? null,
      createdAt: toIsoString(e.createdAt)
    })),
    timeline,
    createdAt: toIsoString(goal.createdAt),
    updatedAt: toIsoString(goal.updatedAt)
  };
}

export function createSavingsService(repos) {
  return {
    async listGoals(userId, { includeArchived = true } = {}) {
      const goals = await repos.savings.listByUser(userId, { includeArchived });
      const items = goals.map(computeGoalDto);

      let totalTargetPaise = 0n;
      let totalSavedPaise = 0n;
      let activeCount = 0;
      let completedCount = 0;

      for (const item of items) {
        if (item.status === "ARCHIVED") continue;
        if (item.status === "COMPLETED") completedCount += 1;
        else activeCount += 1;
        totalTargetPaise += BigInt(item.targetAmountPaise);
        totalSavedPaise += BigInt(item.savedAmountPaise);
      }

      return {
        items,
        summary: {
          activeCount,
          completedCount,
          archivedCount: items.length - activeCount - completedCount,
          totalTargetPaise: totalTargetPaise.toString(),
          totalSavedPaise: totalSavedPaise.toString(),
          totalRemainingPaise: (totalTargetPaise > totalSavedPaise
            ? totalTargetPaise - totalSavedPaise
            : 0n
          ).toString()
        }
      };
    },

    async getGoalById(userId, goalId) {
      const goal = await repos.savings.findByIdForUser(userId, goalId);
      if (!goal) {
        throw new AppError(404, "GOAL_NOT_FOUND", "Savings goal not found.");
      }
      return computeGoalDto(goal);
    },

    async createGoal(userId, input) {
      return repos.runInTransaction(async (tx) => {
        if (input.linkedAccountId) {
          const account = await tx.accounts.findByIdForUser(
            userId,
            input.linkedAccountId
          );
          if (!account) {
            throw new AppError(404, "ACCOUNT_NOT_FOUND", "Linked account not found.");
          }
          if (account.isArchived) {
            throw new AppError(
              400,
              "ACCOUNT_ARCHIVED",
              "Cannot link a new goal to an archived account."
            );
          }
        }

        const created = await tx.savings.create({
          userId,
          name: input.name,
          description: input.description ?? null,
          category: input.category ?? null,
          targetAmountPaise: BigInt(input.targetAmountPaise),
          targetDate: input.targetDate ?? null,
          linkedAccountId: input.linkedAccountId ?? null
        });

        await tx.audit.record({
          userId,
          entityType: "SAVINGS_GOAL",
          entityId: created.id,
          action: "CREATE",
          beforeState: null,
          afterState: {
            id: created.id,
            name: created.name,
            targetAmountPaise: created.targetAmountPaise.toString(),
            status: created.status
          }
        });

        return computeGoalDto(created);
      });
    },

    async updateGoal(userId, goalId, input) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.savings.findByIdForUser(userId, goalId);
        if (!existing) {
          throw new AppError(404, "GOAL_NOT_FOUND", "Savings goal not found.");
        }

        if (input.linkedAccountId) {
          const account = await tx.accounts.findByIdForUser(
            userId,
            input.linkedAccountId
          );
          if (!account) {
            throw new AppError(404, "ACCOUNT_NOT_FOUND", "Linked account not found.");
          }
        }

        const updateData = {};
        if (input.name !== undefined) updateData.name = input.name;
        if (input.description !== undefined) updateData.description = input.description;
        if (input.category !== undefined) updateData.category = input.category;
        if (input.targetAmountPaise !== undefined) {
          updateData.targetAmountPaise = BigInt(input.targetAmountPaise);
        }
        if (input.targetDate !== undefined) updateData.targetDate = input.targetDate;
        if (input.linkedAccountId !== undefined) {
          updateData.linkedAccountId = input.linkedAccountId;
        }
        if (input.status !== undefined) {
          updateData.status = input.status;
          updateData.completedAt =
            input.status === "COMPLETED" ? new Date() : null;
        }

        const updated = await tx.savings.update(userId, existing.id, updateData);

        await tx.audit.record({
          userId,
          entityType: "SAVINGS_GOAL",
          entityId: updated.id,
          action: input.status === "ARCHIVED" ? "ARCHIVE" : "UPDATE",
          beforeState: { name: existing.name, status: existing.status },
          afterState: { name: updated.name, status: updated.status }
        });

        return computeGoalDto(updated);
      });
    },

    async deleteOrArchiveGoal(userId, goalId, { permanent = false } = {}) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.savings.findByIdForUser(userId, goalId);
        if (!existing) {
          throw new AppError(404, "GOAL_NOT_FOUND", "Savings goal not found.");
        }

        if (permanent) {
          if (existing.status !== "ARCHIVED") {
            throw new AppError(
              409,
              "ARCHIVE_REQUIRED_BEFORE_DELETE",
              "Archive the savings goal before permanently deleting it."
            );
          }
          await tx.savings.deleteArchived(userId, existing.id);
          await tx.audit.record({
            userId,
            entityType: "SAVINGS_GOAL",
            entityId: existing.id,
            action: "DELETE",
            beforeState: { id: existing.id, name: existing.name },
            afterState: null
          });
          return { deleted: true, id: existing.id };
        }

        const updated = await tx.savings.update(userId, existing.id, {
          status: "ARCHIVED"
        });
        await tx.audit.record({
          userId,
          entityType: "SAVINGS_GOAL",
          entityId: updated.id,
          action: "ARCHIVE",
          beforeState: { status: existing.status },
          afterState: { status: "ARCHIVED" }
        });
        return { archived: true, goal: computeGoalDto(updated) };
      });
    },

    async recordEntry(userId, goalId, input) {
      return repos.runInTransaction(async (tx) => {
        const goal = await tx.savings.findByIdForUser(userId, goalId);
        if (!goal) {
          throw new AppError(404, "GOAL_NOT_FOUND", "Savings goal not found.");
        }
        if (goal.status === "ARCHIVED") {
          throw new AppError(
            400,
            "GOAL_ARCHIVED",
            "Cannot modify entries of an archived savings goal."
          );
        }

        const amountPaise = BigInt(input.amountPaise);
        const current = computeGoalDto(goal);
        const currentSaved = BigInt(current.savedAmountPaise);

        if (input.type === "WITHDRAWAL" && amountPaise > currentSaved) {
          throw new AppError(
            409,
            "INSUFFICIENT_GOAL_BALANCE",
            "Withdrawal amount exceeds the current saved amount for this goal."
          );
        }

        let linkedTransactionId = null;

        // If user requests moving actual money from `fromAccountId` into `goal.linkedAccountId`,
        // execute an atomic TRANSFER inside the same Prisma transaction so balances never drift.
        if (input.fromAccountId && goal.linkedAccountId) {
          if (input.fromAccountId === goal.linkedAccountId) {
            throw new AppError(
              400,
              "SAME_ACCOUNT_TRANSFER",
              "Source account and goal linked account must be different."
            );
          }

          const srcId =
            input.type === "CONTRIBUTION"
              ? input.fromAccountId
              : goal.linkedAccountId;
          const dstId =
            input.type === "CONTRIBUTION"
              ? goal.linkedAccountId
              : input.fromAccountId;

          const srcAccount = await tx.accounts.findByIdForUser(userId, srcId);
          const dstAccount = await tx.accounts.findByIdForUser(userId, dstId);
          if (!srcAccount || !dstAccount) {
            throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
          }
          if (srcAccount.isArchived || dstAccount.isArchived) {
            throw new AppError(
              400,
              "ACCOUNT_ARCHIVED",
              "Cannot transfer using an archived account."
            );
          }

          const activeTxs = await tx.transactions.listActiveForAccountBalance(
            userId,
            srcAccount.id
          );
          const srcBalance = computeAccountBalance(srcAccount, activeTxs)
            .currentBalancePaise;
          if (srcBalance < amountPaise) {
            throw new AppError(
              409,
              "INSUFFICIENT_BALANCE",
              `Insufficient balance in "${srcAccount.name}" for this contribution.`
            );
          }

          const transfer = await tx.transactions.create({
            userId,
            type: "TRANSFER",
            amountPaise,
            accountId: srcAccount.id,
            toAccountId: dstAccount.id,
            categoryId: null,
            date: input.date,
            description: `Savings Goal: ${goal.name} (${input.type === "CONTRIBUTION" ? "Contribution" : "Withdrawal"})`,
            notes: input.notes ?? null,
            paymentMethod: "BANK_TRANSFER"
          });
          linkedTransactionId = transfer.id;
        }

        await tx.savings.createEntry({
          userId,
          goalId: goal.id,
          type: input.type,
          amountPaise,
          date: input.date,
          notes: input.notes ?? null,
          accountId: goal.linkedAccountId ?? null,
          transactionId: linkedTransactionId
        });

        await tx.audit.record({
          userId,
          entityType: "SAVINGS_GOAL_ENTRY",
          entityId: goal.id,
          action: "CREATE",
          beforeState: { savedAmountPaise: currentSaved.toString() },
          afterState: {
            type: input.type,
            amountPaise: amountPaise.toString(),
            transactionId: linkedTransactionId
          }
        });

        const refreshed = await tx.savings.findByIdForUser(userId, goal.id);
        return computeGoalDto(refreshed);
      });
    }
  };
}
