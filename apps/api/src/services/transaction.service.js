import { AppError } from "../middleware/error-handler.js";
import {
  formatDateOnly,
  serializeTransactionDto,
  serializeTransactionSnapshot
} from "../repositories/finance-serializers.js";
import { computeAccountBalance, getTransactionDeltaForAccount } from "./balance.js";

function assertValidTransactionShape(candidate) {
  if (candidate.amountPaise <= 0n) {
    throw new AppError(
      400,
      "INVALID_AMOUNT",
      "Transaction amount must be greater than zero."
    );
  }

  if (candidate.type === "TRANSFER") {
    if (!candidate.toAccountId) {
      throw new AppError(
        400,
        "DESTINATION_ACCOUNT_REQUIRED",
        "Destination account is required for transfers."
      );
    }
    if (candidate.toAccountId === candidate.accountId) {
      throw new AppError(
        400,
        "SAME_ACCOUNT_TRANSFER",
        "Source and destination accounts must be different."
      );
    }
    if (candidate.categoryId) {
      throw new AppError(
        400,
        "TRANSFER_CATEGORY_FORBIDDEN",
        "Transfers cannot be assigned a category."
      );
    }
  } else {
    if (!candidate.categoryId) {
      throw new AppError(
        400,
        "CATEGORY_REQUIRED",
        "Category is required for income and expense transactions."
      );
    }
    if (candidate.toAccountId) {
      throw new AppError(
        400,
        "INVALID_TRANSFER_ACCOUNT",
        "Destination account is only allowed for transfers."
      );
    }
  }
}

async function assertAccountUsable(tx, userId, accountId, label = "Account", { allowArchived = false } = {}) {
  const account = await tx.accounts.findByIdForUser(userId, accountId);
  if (!account) {
    throw new AppError(404, "ACCOUNT_NOT_FOUND", `${label} not found.`);
  }
  if (!allowArchived && account.isArchived) {
    throw new AppError(
      400,
      "ACCOUNT_ARCHIVED",
      `${label} is archived and cannot be used for new transactions.`
    );
  }
  return account;
}

async function assertCategoryUsable(tx, userId, categoryId, expectedType, { allowArchived = false } = {}) {
  const category = await tx.categories.findByIdForUser(userId, categoryId);
  if (!category) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.");
  }
  if (category.type !== expectedType) {
    throw new AppError(
      400,
      "CATEGORY_TYPE_MISMATCH",
      `Selected category must be an ${expectedType.toLowerCase()} category.`
    );
  }
  if (!allowArchived && category.isArchived) {
    throw new AppError(
      400,
      "CATEGORY_ARCHIVED",
      "Selected category is archived and cannot be used."
    );
  }
  return category;
}

async function assertNonNegativeBalances(tx, userId, accountIds, deltaAdjustments) {
  const uniqueIds = [...new Set(accountIds.filter(Boolean))];
  for (const accountId of uniqueIds) {
    const account = await tx.accounts.findByIdForUser(userId, accountId);
    if (!account) continue;

    const activeTxs = await tx.transactions.listActiveForAccountBalance(
      userId,
      accountId
    );
    const current = computeAccountBalance(account, activeTxs).currentBalancePaise;
    const adjustment = deltaAdjustments.get(accountId) ?? 0n;
    if (current + adjustment < 0n) {
      throw new AppError(
        409,
        "INSUFFICIENT_BALANCE",
        `Insufficient balance in "${account.name}" for this operation.`
      );
    }
  }
}

export function createTransactionService(repos) {
  return {
    async listTransactions(userId, filters) {
      if (
        filters.startDate &&
        filters.endDate &&
        filters.startDate > filters.endDate
      ) {
        throw new AppError(
          400,
          "INVALID_DATE_RANGE",
          "Start date cannot be after end date."
        );
      }

      const result = await repos.transactions.listByUser(userId, filters);
      const totalPages = Math.max(1, Math.ceil(result.totalCount / filters.limit));

      return {
        items: result.items.map(serializeTransactionDto),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          totalCount: result.totalCount,
          totalPages
        },
        totals: {
          incomePaise: result.incomePaise.toString(),
          expensePaise: result.expensePaise.toString()
        }
      };
    },

    async getTransactionById(userId, transactionId) {
      const tx = await repos.transactions.findByIdForUser(userId, transactionId);
      if (!tx) {
        throw new AppError(404, "TRANSACTION_NOT_FOUND", "Transaction not found.");
      }
      return serializeTransactionDto(tx);
    },

    async createTransaction(userId, input) {
      const candidate = {
        type: input.type,
        amountPaise: BigInt(input.amountPaise),
        accountId: input.accountId,
        toAccountId: input.type === "TRANSFER" ? input.toAccountId ?? null : null,
        categoryId: input.type === "TRANSFER" ? null : input.categoryId ?? null,
        date: input.date,
        description: input.description,
        notes: input.notes ?? null,
        paymentMethod: input.paymentMethod ?? "OTHER"
      };

      assertValidTransactionShape(candidate);

      return repos.runInTransaction(async (tx) => {
        await tx.categories.ensureDefaultsForUser(userId);

        await assertAccountUsable(
          tx,
          userId,
          candidate.accountId,
          candidate.type === "TRANSFER" ? "Source account" : "Account"
        );

        if (candidate.type === "TRANSFER") {
          await assertAccountUsable(
            tx,
            userId,
            candidate.toAccountId,
            "Destination account"
          );
        } else {
          await assertCategoryUsable(
            tx,
            userId,
            candidate.categoryId,
            candidate.type
          );
        }

        // Prevent negative balance on EXPENSE or outgoing TRANSFER.
        const adjustments = new Map();
        adjustments.set(
          candidate.accountId,
          getTransactionDeltaForAccount(candidate, candidate.accountId)
        );
        if (candidate.toAccountId) {
          adjustments.set(
            candidate.toAccountId,
            getTransactionDeltaForAccount(candidate, candidate.toAccountId)
          );
        }

        await assertNonNegativeBalances(
          tx,
          userId,
          [candidate.accountId, candidate.toAccountId],
          adjustments
        );

        const created = await tx.transactions.create({
          userId,
          ...candidate
        });

        await tx.audit.record({
          userId,
          entityType: "TRANSACTION",
          entityId: created.id,
          action: "CREATE",
          beforeState: null,
          afterState: serializeTransactionSnapshot(created)
        });

        return serializeTransactionDto(created);
      });
    },

    async updateTransaction(userId, transactionId, input) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.transactions.findByIdForUser(
          userId,
          transactionId
        );
        if (!existing) {
          throw new AppError(
            404,
            "TRANSACTION_NOT_FOUND",
            "Transaction not found."
          );
        }

        const nextType = input.type ?? existing.type;
        const nextAmountPaise =
          input.amountPaise !== undefined
            ? BigInt(input.amountPaise)
            : BigInt(existing.amountPaise);
        const nextAccountId = input.accountId ?? existing.accountId;

        let nextToAccountId;
        let nextCategoryId;
        if (nextType === "TRANSFER") {
          nextToAccountId =
            input.toAccountId !== undefined
              ? input.toAccountId
              : existing.toAccountId;
          nextCategoryId =
            input.categoryId !== undefined ? input.categoryId : null;
        } else {
          nextToAccountId =
            input.toAccountId !== undefined ? input.toAccountId : null;
          nextCategoryId =
            input.categoryId !== undefined
              ? input.categoryId
              : existing.categoryId;
        }

        const nextCandidate = {
          type: nextType,
          amountPaise: nextAmountPaise,
          accountId: nextAccountId,
          toAccountId: nextToAccountId,
          categoryId: nextCategoryId,
          date: input.date ?? formatDateOnly(existing.date),
          description: input.description ?? existing.description,
          notes: input.notes !== undefined ? input.notes : existing.notes,
          paymentMethod: input.paymentMethod ?? existing.paymentMethod
        };

        assertValidTransactionShape(nextCandidate);

        // Allow keeping an already-assigned archived account/category when unchanged.
        await assertAccountUsable(
          tx,
          userId,
          nextCandidate.accountId,
          nextCandidate.type === "TRANSFER" ? "Source account" : "Account",
          {
            allowArchived:
              nextCandidate.accountId === existing.accountId ||
              nextCandidate.accountId === existing.toAccountId
          }
        );

        if (nextCandidate.type === "TRANSFER") {
          await assertAccountUsable(
            tx,
            userId,
            nextCandidate.toAccountId,
            "Destination account",
            {
              allowArchived:
                nextCandidate.toAccountId === existing.accountId ||
                nextCandidate.toAccountId === existing.toAccountId
            }
          );
        } else {
          await assertCategoryUsable(
            tx,
            userId,
            nextCandidate.categoryId,
            nextCandidate.type,
            {
              allowArchived:
                nextCandidate.categoryId === existing.categoryId &&
                nextCandidate.type === existing.type
            }
          );
        }

        // Compute net reversal (remove old effect) + new effect across every touched account.
        const affectedAccountIds = [
          existing.accountId,
          existing.toAccountId,
          nextCandidate.accountId,
          nextCandidate.toAccountId
        ].filter(Boolean);

        const adjustments = new Map();
        for (const accountId of new Set(affectedAccountIds)) {
          const oldDelta = getTransactionDeltaForAccount(existing, accountId);
          const newDelta = getTransactionDeltaForAccount(nextCandidate, accountId);
          adjustments.set(accountId, newDelta - oldDelta);
        }

        await assertNonNegativeBalances(
          tx,
          userId,
          affectedAccountIds,
          adjustments
        );

        const updated = await tx.transactions.update(
          userId,
          existing.id,
          nextCandidate
        );

        await tx.audit.record({
          userId,
          entityType: "TRANSACTION",
          entityId: updated.id,
          action: "UPDATE",
          beforeState: serializeTransactionSnapshot(existing),
          afterState: serializeTransactionSnapshot(updated)
        });

        return serializeTransactionDto(updated);
      });
    },

    async deleteTransaction(userId, transactionId) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.transactions.findByIdForUser(
          userId,
          transactionId
        );
        if (!existing) {
          throw new AppError(
            404,
            "TRANSACTION_NOT_FOUND",
            "Transaction not found."
          );
        }

        // Reversing an INCOME or incoming TRANSFER reduces the account balance.
        const affectedAccountIds = [
          existing.accountId,
          existing.toAccountId
        ].filter(Boolean);
        const adjustments = new Map();
        for (const accountId of new Set(affectedAccountIds)) {
          adjustments.set(
            accountId,
            -getTransactionDeltaForAccount(existing, accountId)
          );
        }

        await assertNonNegativeBalances(
          tx,
          userId,
          affectedAccountIds,
          adjustments
        );

        const deleted = await tx.transactions.softDelete(userId, existing.id);

        await tx.audit.record({
          userId,
          entityType: "TRANSACTION",
          entityId: deleted.id,
          action: "DELETE",
          beforeState: serializeTransactionSnapshot(existing),
          afterState: serializeTransactionSnapshot(deleted)
        });

        return {
          deleted: true,
          id: deleted.id
        };
      });
    }
  };
}
