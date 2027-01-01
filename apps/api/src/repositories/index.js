import { prisma } from "../lib/prisma.js";
import { createPrismaAccountRepository } from "./account.repository.js";
import { createPrismaAuditRepository } from "./audit.repository.js";
import { createPrismaBudgetRepository } from "./budget.repository.js";
import { createPrismaCategoryRepository } from "./category.repository.js";
import { createPrismaDashboardRepository } from "./dashboard.repository.js";
import { createPrismaRecurringRepository } from "./recurring.repository.js";
import { createPrismaSavingsRepository } from "./savings.repository.js";
import { createPrismaTransactionRepository } from "./transaction.repository.js";

function buildRepoBundle(client) {
  return {
    accounts: createPrismaAccountRepository(client),
    categories: createPrismaCategoryRepository(client),
    transactions: createPrismaTransactionRepository(client),
    budgets: createPrismaBudgetRepository(client),
    savings: createPrismaSavingsRepository(client),
    recurring: createPrismaRecurringRepository(client),
    dashboard: createPrismaDashboardRepository(client),
    audit: createPrismaAuditRepository(client)
  };
}

export function createPrismaFinanceRepositories(prismaClient = prisma) {
  const base = buildRepoBundle(prismaClient);
  return {
    ...base,
    async runInTransaction(callback) {
      return prismaClient.$transaction(async (tx) => callback(buildRepoBundle(tx)));
    }
  };
}
