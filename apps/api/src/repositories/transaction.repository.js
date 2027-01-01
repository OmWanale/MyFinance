import { parseDateOnly } from "./finance-serializers.js";

const TRANSACTION_INCLUDE = Object.freeze({
  account: { select: { id: true, name: true, type: true } },
  toAccount: { select: { id: true, name: true, type: true } },
  category: { select: { id: true, name: true, type: true } }
});

function buildWhereClause(userId, filters = {}) {
  const where = {
    userId,
    deletedAt: null
  };

  if (filters.type) {
    where.type = filters.type;
  }

  if (filters.categoryId) {
    where.categoryId = filters.categoryId;
  }

  if (filters.accountId) {
    where.OR = [
      { accountId: filters.accountId },
      { toAccountId: filters.accountId }
    ];
  }

  if (filters.startDate || filters.endDate) {
    where.date = {};
    if (filters.startDate) {
      where.date.gte = parseDateOnly(filters.startDate);
    }
    if (filters.endDate) {
      where.date.lte = parseDateOnly(filters.endDate);
    }
  }

  if (filters.search) {
    const searchCondition = [
      { description: { contains: filters.search, mode: "insensitive" } },
      { notes: { contains: filters.search, mode: "insensitive" } }
    ];
    if (where.OR) {
      where.AND = [{ OR: where.OR }, { OR: searchCondition }];
      delete where.OR;
    } else {
      where.OR = searchCondition;
    }
  }

  return where;
}

export function createPrismaTransactionRepository(prismaClient) {
  return {
    async listAllActiveForBalance(userId) {
      return prismaClient.transaction.findMany({
        where: { userId, deletedAt: null },
        select: {
          id: true,
          type: true,
          amountPaise: true,
          accountId: true,
          toAccountId: true
        }
      });
    },

    async listActiveForAccountBalance(userId, accountId) {
      return prismaClient.transaction.findMany({
        where: {
          userId,
          deletedAt: null,
          OR: [{ accountId }, { toAccountId: accountId }]
        },
        select: {
          id: true,
          type: true,
          amountPaise: true,
          accountId: true,
          toAccountId: true
        }
      });
    },

    async listByUser(userId, filters = {}) {
      const where = buildWhereClause(userId, filters);
      const page = filters.page ?? 1;
      const limit = filters.limit ?? 20;
      const skip = (page - 1) * limit;
      const sortBy = filters.sortBy ?? "date";
      const sortOrder = filters.sortOrder ?? "desc";

      const orderBy =
        sortBy === "amountPaise"
          ? [{ amountPaise: sortOrder }, { createdAt: "desc" }]
          : sortBy === "createdAt"
            ? [{ createdAt: sortOrder }]
            : [{ date: sortOrder }, { createdAt: "desc" }];

      const [items, totalCount, totalsRows] = await Promise.all([
        prismaClient.transaction.findMany({
          where,
          include: TRANSACTION_INCLUDE,
          orderBy,
          skip,
          take: limit
        }),
        prismaClient.transaction.count({ where }),
        prismaClient.transaction.groupBy({
          by: ["type"],
          where,
          _sum: { amountPaise: true }
        })
      ]);

      let incomePaise = 0n;
      let expensePaise = 0n;
      for (const row of totalsRows) {
        if (row.type === "INCOME") {
          incomePaise = row._sum.amountPaise ?? 0n;
        } else if (row.type === "EXPENSE") {
          expensePaise = row._sum.amountPaise ?? 0n;
        }
        // TRANSFER deliberately never counts as income or expense.
      }

      return { items, totalCount, incomePaise, expensePaise };
    },

    async listRecentForAccount(userId, accountId, limit = 50) {
      return prismaClient.transaction.findMany({
        where: {
          userId,
          deletedAt: null,
          OR: [{ accountId }, { toAccountId: accountId }]
        },
        include: TRANSACTION_INCLUDE,
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        take: limit
      });
    },

    async findByIdForUser(userId, transactionId) {
      return prismaClient.transaction.findFirst({
        where: { id: transactionId, userId, deletedAt: null },
        include: TRANSACTION_INCLUDE
      });
    },

    async create({
      userId,
      type,
      amountPaise,
      accountId,
      toAccountId,
      categoryId,
      date,
      description,
      notes,
      paymentMethod
    }) {
      return prismaClient.transaction.create({
        data: {
          userId,
          type,
          amountPaise,
          accountId,
          toAccountId: toAccountId ?? null,
          categoryId: categoryId ?? null,
          date: parseDateOnly(date),
          description,
          notes: notes ?? null,
          paymentMethod
        },
        include: TRANSACTION_INCLUDE
      });
    },

    async update(userId, transactionId, data) {
      const existing = await prismaClient.transaction.findFirst({
        where: { id: transactionId, userId, deletedAt: null }
      });
      if (!existing) return null;

      return prismaClient.transaction.update({
        where: { id: existing.id },
        data: {
          ...data,
          ...(data.date ? { date: parseDateOnly(data.date) } : {})
        },
        include: TRANSACTION_INCLUDE
      });
    },

    async softDelete(userId, transactionId) {
      const existing = await prismaClient.transaction.findFirst({
        where: { id: transactionId, userId, deletedAt: null }
      });
      if (!existing) return null;

      return prismaClient.transaction.update({
        where: { id: existing.id },
        data: { deletedAt: new Date() },
        include: TRANSACTION_INCLUDE
      });
    }
  };
}
