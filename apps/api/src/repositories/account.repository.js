export function createPrismaAccountRepository(prismaClient) {
  return {
    async listByUser(userId, { includeArchived = true } = {}) {
      return prismaClient.account.findMany({
        where: {
          userId,
          ...(includeArchived ? {} : { isArchived: false })
        },
        orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }]
      });
    },

    async findByIdForUser(userId, accountId) {
      return prismaClient.account.findFirst({
        where: { id: accountId, userId }
      });
    },

    async findByNameForUser(userId, name) {
      return prismaClient.account.findFirst({
        where: { userId, name }
      });
    },

    async create({ userId, name, type, openingBalancePaise }) {
      return prismaClient.account.create({
        data: {
          userId,
          name,
          type,
          openingBalancePaise
        }
      });
    },

    async update(userId, accountId, data) {
      const existing = await prismaClient.account.findFirst({
        where: { id: accountId, userId }
      });
      if (!existing) return null;

      return prismaClient.account.update({
        where: { id: existing.id },
        data
      });
    }
  };
}
