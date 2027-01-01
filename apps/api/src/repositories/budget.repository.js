import { parseDateOnly } from "./finance-serializers.js";

const BUDGET_INCLUDE = Object.freeze({
  category: { select: { id: true, name: true, type: true, isArchived: true } }
});

const TRANSACTION_INCLUDE = Object.freeze({
  account: { select: { id: true, name: true, type: true } },
  toAccount: { select: { id: true, name: true, type: true } },
  category: { select: { id: true, name: true, type: true } }
});

export function createPrismaBudgetRepository(prismaClient) {
  return {
    async listByUser(userId, { includeArchived = true } = {}) {
      return prismaClient.budget.findMany({
        where: {
          userId,
          ...(includeArchived ? {} : { isArchived: false })
        },
        include: BUDGET_INCLUDE,
        orderBy: [
          { isArchived: "asc" },
          { startDate: "desc" },
          { createdAt: "desc" }
        ]
      });
    },

    async findByIdForUser(userId, budgetId) {
      return prismaClient.budget.findFirst({
        where: { id: budgetId, userId },
        include: BUDGET_INCLUDE
      });
    },

    async findOverlappingActive(
      userId,
      { categoryId, startDate, endDate, excludeBudgetId = null }
    ) {
      return prismaClient.budget.findFirst({
        where: {
          userId,
          isArchived: false,
          categoryId: categoryId ?? null,
          ...(excludeBudgetId ? { id: { not: excludeBudgetId } } : {}),
          startDate: { lte: parseDateOnly(endDate) },
          endDate: { gte: parseDateOnly(startDate) }
        },
        select: {
          id: true,
          name: true,
          startDate: true,
          endDate: true
        }
      });
    },

    async listExpensesInRange(userId, { startDate, endDate, categoryId = null, includeDetails = false }) {
      const where = {
        userId,
        deletedAt: null,
        type: "EXPENSE",
        date: {
          gte: parseDateOnly(startDate),
          lte: parseDateOnly(endDate)
        },
        ...(categoryId ? { categoryId } : {})
      };

      if (includeDetails) {
        return prismaClient.transaction.findMany({
          where,
          include: TRANSACTION_INCLUDE,
          orderBy: [{ date: "desc" }, { createdAt: "desc" }]
        });
      }

      return prismaClient.transaction.findMany({
        where,
        select: {
          id: true,
          type: true,
          amountPaise: true,
          categoryId: true,
          date: true
        }
      });
    },

    async create({
      userId,
      name,
      description,
      amountPaise,
      period,
      startDate,
      endDate,
      categoryId,
      warningThresholdBps
    }) {
      return prismaClient.budget.create({
        data: {
          userId,
          name,
          description: description ?? null,
          amountPaise,
          period,
          startDate: parseDateOnly(startDate),
          endDate: parseDateOnly(endDate),
          categoryId: categoryId ?? null,
          warningThresholdBps
        },
        include: BUDGET_INCLUDE
      });
    },

    async update(userId, budgetId, data) {
      const existing = await prismaClient.budget.findFirst({
        where: { id: budgetId, userId }
      });
      if (!existing) return null;

      return prismaClient.budget.update({
        where: { id: existing.id },
        data: {
          ...data,
          ...(data.startDate ? { startDate: parseDateOnly(data.startDate) } : {}),
          ...(data.endDate ? { endDate: parseDateOnly(data.endDate) } : {})
        },
        include: BUDGET_INCLUDE
      });
    },

    async deleteArchived(userId, budgetId) {
      const existing = await prismaClient.budget.findFirst({
        where: { id: budgetId, userId, isArchived: true }
      });
      if (!existing) return null;

      await prismaClient.budget.delete({ where: { id: existing.id } });
      return existing;
    }
  };
}
