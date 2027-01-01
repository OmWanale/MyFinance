import { parseDateOnly } from "./finance-serializers.js";

const GOAL_INCLUDE = Object.freeze({
  linkedAccount: { select: { id: true, name: true, type: true, isArchived: true } },
  entries: {
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      type: true,
      amountPaise: true,
      date: true,
      notes: true,
      accountId: true,
      transactionId: true,
      createdAt: true
    }
  }
});

export function createPrismaSavingsRepository(prismaClient) {
  return {
    async listByUser(userId, { includeArchived = true } = {}) {
      return prismaClient.savingsGoal.findMany({
        where: {
          userId,
          ...(includeArchived ? {} : { status: { not: "ARCHIVED" } })
        },
        include: GOAL_INCLUDE,
        orderBy: [{ status: "asc" }, { createdAt: "desc" }]
      });
    },

    async findByIdForUser(userId, goalId) {
      return prismaClient.savingsGoal.findFirst({
        where: { id: goalId, userId },
        include: GOAL_INCLUDE
      });
    },

    async create({ userId, name, description, category, targetAmountPaise, targetDate, linkedAccountId }) {
      return prismaClient.savingsGoal.create({
        data: {
          userId,
          name,
          description: description ?? null,
          category: category ?? null,
          targetAmountPaise,
          targetDate: targetDate ? parseDateOnly(targetDate) : null,
          linkedAccountId: linkedAccountId ?? null
        },
        include: GOAL_INCLUDE
      });
    },

    async update(userId, goalId, data) {
      const existing = await prismaClient.savingsGoal.findFirst({
        where: { id: goalId, userId }
      });
      if (!existing) return null;

      return prismaClient.savingsGoal.update({
        where: { id: existing.id },
        data: {
          ...data,
          ...(data.targetDate !== undefined
            ? { targetDate: data.targetDate ? parseDateOnly(data.targetDate) : null }
            : {})
        },
        include: GOAL_INCLUDE
      });
    },

    async deleteArchived(userId, goalId) {
      const existing = await prismaClient.savingsGoal.findFirst({
        where: { id: goalId, userId, status: "ARCHIVED" }
      });
      if (!existing) return null;
      await prismaClient.savingsGoal.delete({ where: { id: existing.id } });
      return existing;
    },

    async createEntry({ userId, goalId, type, amountPaise, date, notes, accountId, transactionId }) {
      return prismaClient.savingsGoalEntry.create({
        data: {
          userId,
          goalId,
          type,
          amountPaise,
          date: parseDateOnly(date),
          notes: notes ?? null,
          accountId: accountId ?? null,
          transactionId: transactionId ?? null
        }
      });
    }
  };
}
