import { prisma } from "./prisma.js";

export const PUBLIC_USER_SELECT = Object.freeze({
  id: true,
  name: true,
  email: true,
  createdAt: true,
  updatedAt: true
});

export function toPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt:
      user.createdAt instanceof Date
        ? user.createdAt.toISOString()
        : user.createdAt,
    updatedAt:
      user.updatedAt instanceof Date
        ? user.updatedAt.toISOString()
        : user.updatedAt
  };
}

export function createPrismaAuthRepository(prismaClient = prisma) {
  return {
    async findUserByEmailForAuth(email) {
      return prismaClient.user.findUnique({
        where: { email },
        select: {
          ...PUBLIC_USER_SELECT,
          passwordHash: true
        }
      });
    },

    async createUserWithSession({
      name,
      email,
      passwordHash,
      tokenHash,
      csrfTokenHash,
      expiresAt,
      userAgent,
      ipAddress
    }) {
      return prismaClient.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            name,
            email,
            passwordHash
          },
          select: PUBLIC_USER_SELECT
        });

        const session = await tx.session.create({
          data: {
            tokenHash,
            csrfTokenHash,
            userId: user.id,
            expiresAt,
            userAgent: userAgent ?? null,
            ipAddress: ipAddress ?? null
          },
          select: {
            id: true,
            expiresAt: true
          }
        });

        return { user, session };
      });
    },

    async createSession({
      userId,
      tokenHash,
      csrfTokenHash,
      expiresAt,
      userAgent,
      ipAddress
    }) {
      return prismaClient.session.create({
        data: {
          userId,
          tokenHash,
          csrfTokenHash,
          expiresAt,
          userAgent: userAgent ?? null,
          ipAddress: ipAddress ?? null
        },
        select: {
          id: true,
          expiresAt: true
        }
      });
    },

    async findSessionWithUserByTokenHash(tokenHash) {
      return prismaClient.session.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          csrfTokenHash: true,
          expiresAt: true,
          user: {
            select: PUBLIC_USER_SELECT
          }
        }
      });
    },

    async updateSessionCsrfToken(sessionId, csrfTokenHash) {
      return prismaClient.session.update({
        where: { id: sessionId },
        data: {
          csrfTokenHash,
          lastActiveAt: new Date()
        },
        select: {
          id: true
        }
      });
    },

    async deleteSessionById(sessionId) {
      try {
        await prismaClient.session.delete({
          where: { id: sessionId }
        });
      } catch (err) {
        if (err && typeof err === "object" && err.code === "P2025") {
          return;
        }
        throw err;
      }
    }
  };
}
