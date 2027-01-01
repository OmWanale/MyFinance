import { formatDateOnly, parseDateOnly } from "./finance-serializers.js";

const RECENT_TRANSACTION_INCLUDE = Object.freeze({
  account: { select: { id: true, name: true, type: true } },
  toAccount: { select: { id: true, name: true, type: true } },
  category: { select: { id: true, name: true, type: true } }
});

const BUDGET_INCLUDE = Object.freeze({
  category: { select: { id: true, name: true, type: true, isArchived: true } }
});

export function createPrismaDashboardRepository(prismaClient) {
  return {
    async getOverviewRaw(userId, { startDate, endDate, recentLimit = 8 }) {
      const periodWhere = {
        userId,
        deletedAt: null,
        type: { in: ["INCOME", "EXPENSE"] }
      };

      if (startDate || endDate) {
        periodWhere.date = {};
        if (startDate) {
          periodWhere.date.gte = parseDateOnly(startDate);
        }
        if (endDate) {
          periodWhere.date.lte = parseDateOnly(endDate);
        }
      }

      // Batched, flat Prisma queries — zero N+1 queries.
      const [
        accounts,
        primaryBalanceGroups,
        incomingTransferGroups,
        categories,
        periodTransactions,
        recentTransactions,
        totalTransactionCount,
        activeBudgets
      ] = await Promise.all([
        prismaClient.account.findMany({
          where: { userId },
          orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }]
        }),
        prismaClient.transaction.groupBy({
          by: ["accountId", "type"],
          where: { userId, deletedAt: null },
          _sum: { amountPaise: true },
          _count: { _all: true }
        }),
        prismaClient.transaction.groupBy({
          by: ["toAccountId"],
          where: {
            userId,
            deletedAt: null,
            type: "TRANSFER",
            toAccountId: { not: null }
          },
          _sum: { amountPaise: true },
          _count: { _all: true }
        }),
        prismaClient.category.findMany({
          where: { userId },
          select: { id: true, name: true, type: true, isArchived: true }
        }),
        prismaClient.transaction.findMany({
          where: periodWhere,
          select: {
            type: true,
            amountPaise: true,
            categoryId: true,
            date: true
          },
          orderBy: [{ date: "asc" }]
        }),
        prismaClient.transaction.findMany({
          where: { userId, deletedAt: null },
          include: RECENT_TRANSACTION_INCLUDE,
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          take: recentLimit
        }),
        prismaClient.transaction.count({
          where: { userId, deletedAt: null }
        }),
        prismaClient.budget.findMany({
          where: { userId, isArchived: false },
          include: BUDGET_INCLUDE,
          orderBy: [{ startDate: "desc" }, { createdAt: "desc" }]
        })
      ]);

      // Fetch expenses spanning all active budgets in ONE single query (no N+1).
      let budgetExpenses = [];
      if (activeBudgets.length > 0) {
        let minStart = formatDateOnly(activeBudgets[0].startDate);
        let maxEnd = formatDateOnly(activeBudgets[0].endDate);
        for (const budget of activeBudgets) {
          const s = formatDateOnly(budget.startDate);
          const e = formatDateOnly(budget.endDate);
          if (s < minStart) minStart = s;
          if (e > maxEnd) maxEnd = e;
        }
        budgetExpenses = await prismaClient.transaction.findMany({
          where: {
            userId,
            deletedAt: null,
            type: "EXPENSE",
            date: {
              gte: parseDateOnly(minStart),
              lte: parseDateOnly(maxEnd)
            }
          },
          select: {
            id: true,
            type: true,
            amountPaise: true,
            categoryId: true,
            date: true
          }
        });
      }

      return {
        accounts,
        primaryBalanceGroups,
        incomingTransferGroups,
        categories,
        periodTransactions,
        recentTransactions,
        totalTransactionCount,
        activeBudgets,
        budgetExpenses
      };
    }
  };
}
