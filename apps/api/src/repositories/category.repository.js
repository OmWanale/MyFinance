import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES
} from "@my-finance/shared";

export function createPrismaCategoryRepository(prismaClient) {
  return {
    async ensureDefaultsForUser(userId) {
      const count = await prismaClient.category.count({ where: { userId } });
      if (count > 0) return;

      const rows = [
        ...DEFAULT_INCOME_CATEGORIES.map((name) => ({
          userId,
          name,
          type: "INCOME",
          isDefault: true,
          isArchived: false
        })),
        ...DEFAULT_EXPENSE_CATEGORIES.map((name) => ({
          userId,
          name,
          type: "EXPENSE",
          isDefault: true,
          isArchived: false
        }))
      ];

      await prismaClient.category.createMany({
        data: rows,
        skipDuplicates: true
      });
    },

    async listByUser(userId, { type, includeArchived = true } = {}) {
      return prismaClient.category.findMany({
        where: {
          userId,
          ...(type ? { type } : {}),
          ...(includeArchived ? {} : { isArchived: false })
        },
        orderBy: [
          { isArchived: "asc" },
          { isDefault: "desc" },
          { name: "asc" }
        ]
      });
    },

    async findByIdForUser(userId, categoryId) {
      return prismaClient.category.findFirst({
        where: { id: categoryId, userId }
      });
    },

    async findByTypeAndNameForUser(userId, type, name) {
      return prismaClient.category.findFirst({
        where: { userId, type, name }
      });
    },

    async create({ userId, name, type }) {
      return prismaClient.category.create({
        data: {
          userId,
          name,
          type,
          isDefault: false,
          isArchived: false
        }
      });
    },

    async update(userId, categoryId, data) {
      const existing = await prismaClient.category.findFirst({
        where: { id: categoryId, userId }
      });
      if (!existing) return null;

      return prismaClient.category.update({
        where: { id: existing.id },
        data
      });
    }
  };
}
