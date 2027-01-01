export function createPrismaAuditRepository(prismaClient) {
  return {
    async record({ userId, entityType, entityId, action, beforeState, afterState }) {
      return prismaClient.financialAuditLog.create({
        data: {
          userId,
          entityType,
          entityId,
          action,
          beforeState: beforeState ?? undefined,
          afterState: afterState ?? undefined
        }
      });
    }
  };
}
