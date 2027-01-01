import { PrismaClient } from "@prisma/client";
import { env } from "../config/env.js";

const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.__myFinancePrisma ??
  new PrismaClient({
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
  });

if (env.NODE_ENV !== "production") {
  globalForPrisma.__myFinancePrisma = prisma;
}

export async function connectDatabase() {
  if (!env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is not configured. Copy apps/api/.env.example to apps/api/.env and set your PostgreSQL URL."
    );
  }
  await prisma.$connect();
}

export async function disconnectDatabase() {
  await prisma.$disconnect();
}
