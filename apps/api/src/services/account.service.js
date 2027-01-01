import { AppError } from "../middleware/error-handler.js";
import {
  serializeAccountDto,
  serializeAccountSnapshot,
  serializeTransactionDto
} from "../repositories/finance-serializers.js";
import { computeAccountBalance } from "./balance.js";

export function createAccountService(repos) {
  return {
    async listAccounts(userId, { includeArchived = true } = {}) {
      const [accounts, transactions] = await Promise.all([
        repos.accounts.listByUser(userId, { includeArchived }),
        repos.transactions.listAllActiveForBalance(userId)
      ]);

      let totalBalancePaise = 0n;
      const items = accounts.map((account) => {
        const balance = computeAccountBalance(account, transactions);
        if (!account.isArchived) {
          totalBalancePaise += balance.currentBalancePaise;
        }
        return serializeAccountDto(account, balance);
      });

      return {
        items,
        summary: {
          activeCount: accounts.filter((a) => !a.isArchived).length,
          archivedCount: accounts.filter((a) => a.isArchived).length,
          totalBalancePaise: totalBalancePaise.toString()
        }
      };
    },

    async getAccountDetails(userId, accountId) {
      const account = await repos.accounts.findByIdForUser(userId, accountId);
      if (!account) {
        throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
      }

      const [balanceTransactions, recentTransactions] = await Promise.all([
        repos.transactions.listActiveForAccountBalance(userId, account.id),
        repos.transactions.listRecentForAccount(userId, account.id, 50)
      ]);

      const balance = computeAccountBalance(account, balanceTransactions);

      return {
        account: serializeAccountDto(account, balance),
        transactions: recentTransactions.map(serializeTransactionDto)
      };
    },

    async createAccount(userId, input) {
      const existing = await repos.accounts.findByNameForUser(userId, input.name);
      if (existing) {
        throw new AppError(
          409,
          "ACCOUNT_NAME_EXISTS",
          "An account with this name already exists."
        );
      }

      const openingBalancePaise = BigInt(input.openingBalancePaise ?? "0");

      return repos.runInTransaction(async (tx) => {
        let created;
        try {
          created = await tx.accounts.create({
            userId,
            name: input.name,
            type: input.type,
            openingBalancePaise
          });
        } catch (err) {
          if (err && typeof err === "object" && err.code === "P2002") {
            throw new AppError(
              409,
              "ACCOUNT_NAME_EXISTS",
              "An account with this name already exists."
            );
          }
          throw err;
        }

        await tx.audit.record({
          userId,
          entityType: "ACCOUNT",
          entityId: created.id,
          action: "CREATE",
          beforeState: null,
          afterState: serializeAccountSnapshot(created)
        });

        const balance = computeAccountBalance(created, []);
        return serializeAccountDto(created, balance);
      });
    },

    async updateAccount(userId, accountId, input) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.accounts.findByIdForUser(userId, accountId);
        if (!existing) {
          throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
        }

        if (input.name && input.name !== existing.name) {
          const duplicate = await tx.accounts.findByNameForUser(userId, input.name);
          if (duplicate && duplicate.id !== existing.id) {
            throw new AppError(
              409,
              "ACCOUNT_NAME_EXISTS",
              "An account with this name already exists."
            );
          }
        }

        const nextOpeningBalance =
          input.openingBalancePaise !== undefined
            ? BigInt(input.openingBalancePaise)
            : existing.openingBalancePaise;

        const balanceTransactions =
          await tx.transactions.listActiveForAccountBalance(userId, existing.id);

        if (input.openingBalancePaise !== undefined) {
          const projected = computeAccountBalance(
            { ...existing, openingBalancePaise: nextOpeningBalance },
            balanceTransactions
          );
          if (projected.currentBalancePaise < 0n) {
            throw new AppError(
              409,
              "INSUFFICIENT_BALANCE",
              "Opening balance change would result in a negative account balance."
            );
          }
        }

        const updateData = {};
        if (input.name !== undefined) updateData.name = input.name;
        if (input.type !== undefined) updateData.type = input.type;
        if (input.openingBalancePaise !== undefined) {
          updateData.openingBalancePaise = nextOpeningBalance;
        }
        if (input.isArchived !== undefined) {
          updateData.isArchived = input.isArchived;
        }

        const updated = await tx.accounts.update(userId, existing.id, updateData);

        await tx.audit.record({
          userId,
          entityType: "ACCOUNT",
          entityId: updated.id,
          action:
            input.isArchived === true && !existing.isArchived
              ? "ARCHIVE"
              : "UPDATE",
          beforeState: serializeAccountSnapshot(existing),
          afterState: serializeAccountSnapshot(updated)
        });

        const balance = computeAccountBalance(updated, balanceTransactions);
        return serializeAccountDto(updated, balance);
      });
    },

    async archiveAccount(userId, accountId) {
      return repos.runInTransaction(async (tx) => {
        const existing = await tx.accounts.findByIdForUser(userId, accountId);
        if (!existing) {
          throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
        }

        if (existing.isArchived) {
          const balanceTransactions =
            await tx.transactions.listActiveForAccountBalance(userId, existing.id);
          return serializeAccountDto(
            existing,
            computeAccountBalance(existing, balanceTransactions)
          );
        }

        const updated = await tx.accounts.update(userId, existing.id, {
          isArchived: true
        });

        await tx.audit.record({
          userId,
          entityType: "ACCOUNT",
          entityId: updated.id,
          action: "ARCHIVE",
          beforeState: serializeAccountSnapshot(existing),
          afterState: serializeAccountSnapshot(updated)
        });

        const balanceTransactions =
          await tx.transactions.listActiveForAccountBalance(userId, existing.id);
        return serializeAccountDto(
          updated,
          computeAccountBalance(updated, balanceTransactions)
        );
      });
    }
  };
}
