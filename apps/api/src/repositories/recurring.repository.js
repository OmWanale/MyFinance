import { parseDateOnly } from "./finance-serializers.js";

const RECURRING_INCLUDE = Object.freeze({
  account: { select: { id: true, name: true, type: true, isArchived: true } },
  category: { select: { id: true, name: true, type: true, isArchived: true } },
  executions: {
    orderBy: [{ occurrenceDate: "desc" }],
    take: 25,
    select: {
      id: true,
      occurrenceDate: true,
      status: true,
      transactionId: true,
      createdAt: true
    }
  }
});

export function createPrismaRecurringRepository(prismaClient) {
  return {
    async listByUser(userId) {
      return prismaClient.recurringTransaction.findMany({
        where: { userId },
        include: RECURRING_INCLUDE,
        orderBy: [{ status: "asc" }, { nextOccurrenceDate: "asc" }]
      });
    },

    async findByIdForUser(userId, recurringId) {
      return prismaClient.recurringTransaction.findFirst({
        where: { id: recurringId, userId },
        include: RECURRING_INCLUDE
      });
    },

    async listDueActiveByUser(userId, asOfDate) {
      return prismaClient.recurringTransaction.findMany({
        where: {
          userId,
          status: "ACTIVE",
          nextOccurrenceDate: { lte: parseDateOnly(asOfDate) }
        },
        include: {
          account: { select: { id: true, name: true, isArchived: true } },
          category: { select: { id: true, name: true, type: true, isArchived: true } }
        },
        orderBy: [{ nextOccurrenceDate: "asc" }]
      });
    },

    async create({
      userId,
      name,
      type,
      amountPaise,
      accountId,
      categoryId,
      description,
      notes,
      paymentMethod,
      frequency,
      startDate,
      endDate
    }) {
      return prismaClient.recurringTransaction.create({
        data: {
          userId,
          name,
          type,
          amountPaise,
          accountId,
          categoryId,
          description,
          notes: notes ?? null,
          paymentMethod,
          frequency,
          startDate: parseDateOnly(startDate),
          endDate: endDate ? parseDateOnly(endDate) : null,
          nextOccurrenceDate: parseDateOnly(startDate),
          status: "ACTIVE"
        },
        include: RECURRING_INCLUDE
      });
    },

    async update(userId, recurringId, data) {
      const existing = await prismaClient.recurringTransaction.findFirst({
        where: { id: recurringId, userId }
      });
      if (!existing) return null;

      return prismaClient.recurringTransaction.update({
        where: { id: existing.id },
        data: {
          ...data,
          ...(data.endDate !== undefined
            ? { endDate: data.endDate ? parseDateOnly(data.endDate) : null }
            : {}),
          ...(data.nextOccurrenceDate
            ? { nextOccurrenceDate: parseDateOnly(data.nextOccurrenceDate) }
            : {}),
          ...(data.lastOccurrenceDate
            ? { lastOccurrenceDate: parseDateOnly(data.lastOccurrenceDate) }
            : {})
        },
        include: RECURRING_INCLUDE
      });
    },

    async findExecution(recurringId, occurrenceDate) {
      return prismaClient.recurringExecution.findUnique({
        where: {
          recurringId_occurrenceDate: {
            recurringId,
            occurrenceDate: parseDateOnly(occurrenceDate)
          }
        }
      });
    },

    async recordExecution({ userId, recurringId, occurrenceDate, status, transactionId = null }) {
      return prismaClient.recurringExecution.create({
        data: {
          userId,
          recurringId,
          occurrenceDate: parseDateOnly(occurrenceDate),
          status,
          transactionId
        }
      });
    }
  };
}
