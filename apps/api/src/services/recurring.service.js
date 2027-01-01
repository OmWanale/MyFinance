import {
  advanceOccurrenceDate,
  computeDueOccurrences,
  getTodayInIst
} from "@my-finance/shared";
import { AppError } from "../middleware/error-handler.js";
import { formatDateOnly, toIsoString } from "../repositories/finance-serializers.js";
import { computeAccountBalance } from "./balance.js";

function serializeRecurring(item) {
  return {
    id: item.id,
    name: item.name,
    type: item.type,
    amountPaise: BigInt(item.amountPaise).toString(),
    accountId: item.accountId,
    account: item.account ?? null,
    categoryId: item.categoryId,
    category: item.category ?? null,
    description: item.description,
    notes: item.notes ?? null,
    paymentMethod: item.paymentMethod,
    frequency: item.frequency,
    startDate: formatDateOnly(item.startDate),
    endDate: item.endDate ? formatDateOnly(item.endDate) : null,
    nextOccurrenceDate: formatDateOnly(item.nextOccurrenceDate),
    lastOccurrenceDate: item.lastOccurrenceDate
      ? formatDateOnly(item.lastOccurrenceDate)
      : null,
    status: item.status,
    executions: (item.executions ?? []).map((ex) => ({
      id: ex.id,
      occurrenceDate: formatDateOnly(ex.occurrenceDate),
      status: ex.status,
      transactionId: ex.transactionId ?? null,
      createdAt: toIsoString(ex.createdAt)
    })),
    createdAt: toIsoString(item.createdAt),
    updatedAt: toIsoString(item.updatedAt)
  };
}

export function createRecurringService(repos) {
  return {
    async listSchedules(userId) {
      const rows = await repos.recurring.listByUser(userId);
      const today = getTodayInIst();
      const items = rows.map(serializeRecurring);
      const upcoming = items
        .filter((item) => item.status === "ACTIVE")
        .sort((a, b) => a.nextOccurrenceDate.localeCompare(b.nextOccurrenceDate));
      const dueCount = upcoming.filter((i) => i.nextOccurrenceDate <= today).length;

      return {
        items,
        summary: {
          activeCount: upcoming.length,
          pausedCount: items.filter((i) => i.status === "PAUSED").length,
          cancelledCount: items.filter((i) => i.status === "CANCELLED").length,
          completedCount: items.filter((i) => i.status === "COMPLETED").length,
          dueCount
        }
      };
    },

    async getScheduleById(userId, id) {
      const item = await repos.recurring.findByIdForUser(userId, id);
      if (!item) {
        throw new AppError(404, "RECURRING_NOT_FOUND", "Recurring schedule not found.");
      }
      return serializeRecurring(item);
    },

    async createSchedule(userId, input) {
      return repos.runInTransaction(async (tx) => {
        await tx.categories.ensureDefaultsForUser(userId);
        const account = await tx.accounts.findByIdForUser(userId, input.accountId);
        if (!account) {
          throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
        }
        if (account.isArchived) {
          throw new AppError(400, "ACCOUNT_ARCHIVED", "Account is archived.");
        }

        const category = await tx.categories.findByIdForUser(userId, input.categoryId);
        if (!category) {
          throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.");
        }
        if (category.type !== input.type) {
          throw new AppError(
            400,
            "CATEGORY_TYPE_MISMATCH",
            `Category must be an ${input.type.toLowerCase()} category.`
          );
        }

        const created = await tx.recurring.create({
          userId,
          ...input,
          amountPaise: BigInt(input.amountPaise)
        });

        await tx.audit.record({
          userId,
          entityType: "RECURRING_TRANSACTION",
          entityId: created.id,
          action: "CREATE",
          beforeState: null,
          afterState: {
            id: created.id,
            name: created.name,
            frequency: created.frequency,
            amountPaise: created.amountPaise.toString()
          }
        });

        return serializeRecurring(created);
      });
    },

    async updateSchedule(userId, id, input) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.recurring.findByIdForUser(userId, id);
        if (!existing) {
          throw new AppError(404, "RECURRING_NOT_FOUND", "Recurring schedule not found.");
        }

        if (input.accountId) {
          const acc = await tx.accounts.findByIdForUser(userId, input.accountId);
          if (!acc) throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
        }
        if (input.categoryId) {
          const cat = await tx.categories.findByIdForUser(userId, input.categoryId);
          if (!cat) throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.");
          if (cat.type !== existing.type) {
            throw new AppError(
              400,
              "CATEGORY_TYPE_MISMATCH",
              `Category must be an ${existing.type.toLowerCase()} category.`
            );
          }
        }

        const updateData = { ...input };
        if (input.amountPaise !== undefined) {
          updateData.amountPaise = BigInt(input.amountPaise);
        }
        const updated = await tx.recurring.update(userId, existing.id, updateData);

        await tx.audit.record({
          userId,
          entityType: "RECURRING_TRANSACTION",
          entityId: updated.id,
          action: input.status === "CANCELLED" ? "ARCHIVE" : "UPDATE",
          beforeState: { status: existing.status, name: existing.name },
          afterState: { status: updated.status, name: updated.name }
        });

        return serializeRecurring(updated);
      });
    },

    async cancelSchedule(userId, id) {
      return this.updateSchedule(userId, id, { status: "CANCELLED" });
    },

    async skipNextOccurrence(userId, id) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.recurring.findByIdForUser(userId, id);
        if (!existing) {
          throw new AppError(404, "RECURRING_NOT_FOUND", "Recurring schedule not found.");
        }
        if (existing.status !== "ACTIVE") {
          throw new AppError(
            400,
            "RECURRING_NOT_ACTIVE",
            "Only active schedules can skip an occurrence."
          );
        }

        const occDate = formatDateOnly(existing.nextOccurrenceDate);
        const already = await tx.recurring.findExecution(existing.id, occDate);
        if (!already) {
          await tx.recurring.recordExecution({
            userId,
            recurringId: existing.id,
            occurrenceDate: occDate,
            status: "SKIPPED",
            transactionId: null
          });
        }

        const nextDate = advanceOccurrenceDate(occDate, existing.frequency);
        const endDate = existing.endDate ? formatDateOnly(existing.endDate) : null;
        const reachedEnd = Boolean(endDate && nextDate > endDate);

        const updated = await tx.recurring.update(userId, existing.id, {
          nextOccurrenceDate: nextDate,
          lastOccurrenceDate: occDate,
          ...(reachedEnd ? { status: "COMPLETED" } : {})
        });

        return serializeRecurring(updated);
      });
    },

    async processDueSchedules(userId, asOfDate = getTodayInIst()) {
      const dueSchedules = await repos.recurring.listDueActiveByUser(
        userId,
        asOfDate
      );

      let generatedCount = 0;
      let skippedDuplicates = 0;
      const errors = [];

      for (const schedule of dueSchedules) {
        const nextStr = formatDateOnly(schedule.nextOccurrenceDate);
        const endStr = schedule.endDate ? formatDateOnly(schedule.endDate) : null;
        const { due, nextAfterBatch, reachedEnd } = computeDueOccurrences(
          nextStr,
          endStr,
          schedule.frequency,
          asOfDate
        );

        for (const occDate of due) {
          try {
            await repos.runInTransaction(async (tx) => {
              // Database-level idempotency check prevents duplicate generation.
              const existingExec = await tx.recurring.findExecution(
                schedule.id,
                occDate
              );
              if (existingExec) {
                skippedDuplicates += 1;
                await tx.recurring.update(userId, schedule.id, {
                  nextOccurrenceDate: advanceOccurrenceDate(
                    occDate,
                    schedule.frequency
                  ),
                  ...(reachedEnd && occDate === due[due.length - 1]
                    ? { status: "COMPLETED" }
                    : {})
                });
                return;
              }

              if (schedule.type === "EXPENSE") {
                const account = await tx.accounts.findByIdForUser(
                  userId,
                  schedule.accountId
                );
                if (!account || account.isArchived) {
                  throw new AppError(
                    400,
                    "ACCOUNT_UNAVAILABLE",
                    `Account for "${schedule.name}" is missing or archived.`
                  );
                }
                const activeTxs =
                  await tx.transactions.listActiveForAccountBalance(
                    userId,
                    schedule.accountId
                  );
                const bal = computeAccountBalance(
                  account,
                  activeTxs
                ).currentBalancePaise;
                if (bal < BigInt(schedule.amountPaise)) {
                  throw new AppError(
                    409,
                    "INSUFFICIENT_BALANCE",
                    `Insufficient balance for "${schedule.name}" on ${occDate}.`
                  );
                }
              }

              const createdTx = await tx.transactions.create({
                userId,
                type: schedule.type,
                amountPaise: BigInt(schedule.amountPaise),
                accountId: schedule.accountId,
                toAccountId: null,
                categoryId: schedule.categoryId,
                date: occDate,
                description: schedule.description,
                notes: schedule.notes
                  ? `${schedule.notes} (Recurring: ${schedule.name})`
                  : `Recurring: ${schedule.name}`,
                paymentMethod: schedule.paymentMethod
              });

              await tx.recurring.recordExecution({
                userId,
                recurringId: schedule.id,
                occurrenceDate: occDate,
                status: "GENERATED",
                transactionId: createdTx.id
              });

              await tx.recurring.update(userId, schedule.id, {
                lastOccurrenceDate: occDate,
                nextOccurrenceDate: advanceOccurrenceDate(
                  occDate,
                  schedule.frequency
                ),
                ...(reachedEnd && occDate === due[due.length - 1]
                  ? { status: "COMPLETED" }
                  : {})
              });

              generatedCount += 1;
            });
          } catch (err) {
            if (err && typeof err === "object" && err.code === "P2002") {
              skippedDuplicates += 1;
            } else {
              errors.push({
                scheduleId: schedule.id,
                scheduleName: schedule.name,
                occurrenceDate: occDate,
                message: err instanceof Error ? err.message : "Failed to generate."
              });
              break;
            }
          }
        }

        // Handle case where all occurrences in batch already existed
        if (due.length > 0 && reachedEnd && errors.every((e) => e.scheduleId !== schedule.id)) {
          await repos.recurring.update(userId, schedule.id, {
            nextOccurrenceDate: nextAfterBatch,
            status: "COMPLETED"
          });
        }
      }

      return {
        asOfDate,
        processedSchedules: dueSchedules.length,
        generatedCount,
        skippedDuplicates,
        errors
      };
    }
  };
}
