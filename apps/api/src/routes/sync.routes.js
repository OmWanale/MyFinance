import { Router } from "express";
import { z } from "zod";
import {
  PAYMENT_METHODS,
  positivePaiseStringSchema
} from "@my-finance/shared";
import { prisma } from "../lib/prisma.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { validateBody } from "../middleware/validate.js";
import { parseDateOnly } from "../repositories/finance-serializers.js";
import { computeAccountBalance } from "../services/balance.js";

const syncItemSchema = z.object({
  clientRequestId: z.string().trim().min(8).max(120),
  type: z.enum(["INCOME", "EXPENSE"]),
  amountPaise: positivePaiseStringSchema,
  accountId: z.string().trim().min(1),
  categoryId: z.string().trim().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(1000).nullable().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).default("OTHER")
});

const syncBatchSchema = z.object({
  items: z.array(syncItemSchema).min(1).max(50)
});

export function createSyncRouter({ authRepo, prismaClient = prisma }) {
  const router = Router();
  router.use(createRequireAuth(authRepo));

  router.post("/transactions", requireCsrfToken, validateBody(syncBatchSchema), async (req, res) => {
    const userId = req.user.id;
    const results = [];

    for (const item of req.validatedBody.items) {
      try {
        const outcome = await prismaClient.$transaction(async (tx) => {
          // Idempotency check via unique clientRequestId
          const duplicate = await tx.transaction.findUnique({
            where: { clientRequestId: item.clientRequestId }
          });
          if (duplicate) {
            if (duplicate.userId !== userId) {
              throw new Error("Idempotency key conflict.");
            }
            return { clientRequestId: item.clientRequestId, status: "duplicate", transactionId: duplicate.id };
          }

          const account = await tx.account.findFirst({ where: { id: item.accountId, userId } });
          if (!account || account.isArchived) {
            throw new Error("Account not found or archived.");
          }
          const category = await tx.category.findFirst({
            where: { id: item.categoryId, userId, type: item.type }
          });
          if (!category) {
            throw new Error("Category not found or type mismatch.");
          }

          const amt = BigInt(item.amountPaise);
          if (item.type === "EXPENSE") {
            const activeTxs = await tx.transaction.findMany({
              where: { userId, deletedAt: null, OR: [{ accountId: account.id }, { toAccountId: account.id }] }
            });
            const bal = computeAccountBalance(account, activeTxs).currentBalancePaise;
            if (bal < amt) {
              throw new Error(`Insufficient balance in "${account.name}".`);
            }
          }

          const created = await tx.transaction.create({
            data: {
              userId,
              type: item.type,
              amountPaise: amt,
              accountId: account.id,
              categoryId: category.id,
              date: parseDateOnly(item.date),
              description: item.description,
              notes: item.notes ?? null,
              paymentMethod: item.paymentMethod,
              clientRequestId: item.clientRequestId
            }
          });

          return { clientRequestId: item.clientRequestId, status: "synced", transactionId: created.id };
        });
        results.push(outcome);
      } catch (err) {
        results.push({
          clientRequestId: item.clientRequestId,
          status: "error",
          message: err instanceof Error ? err.message : "Sync failed."
        });
      }
    }

    res.json({
      success: true,
      data: { results },
      timestamp: new Date().toISOString()
    });
  });

  return router;
}
