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
import {
  getIncrementalChanges,
  processSyncOperation
} from "../services/sync.service.js";

const syncPushOpSchema = z.object({
  opId: z.string().trim().min(1).max(120),
  entityType: z.enum([
    "account",
    "transaction",
    "budget",
    "savingsGoal",
    "recurringTransaction",
    "investment",
    "liability",
    "liabilityPayment",
    "userPreferences"
  ]),
  localId: z.string().trim().min(1).max(120),
  serverId: z.string().trim().max(120).nullable().optional(),
  operation: z.enum(["CREATE", "UPDATE", "DELETE", "ARCHIVE"]),
  clientRequestId: z.string().trim().max(120).nullable().optional(),
  expectedServerUpdatedAt: z.string().datetime().nullable().optional(),
  payload: z.record(z.string(), z.unknown()).nullable().optional()
});

const syncPushSchema = z.object({
  operations: z.array(syncPushOpSchema).min(1).max(100),
  serverIdMap: z.record(z.string(), z.string()).optional()
});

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

  router.get("/changes", async (req, res, next) => {
    try {
      const since = typeof req.query.since === "string" ? req.query.since : null;
      const data = await getIncrementalChanges(prismaClient, req.user.id, since);
      res.json({
        success: true,
        data,
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/push", requireCsrfToken, validateBody(syncPushSchema), async (req, res) => {
    const userId = req.user.id;
    const serverIdMap = { ...(req.validatedBody.serverIdMap ?? {}) };
    const results = [];

    for (const op of req.validatedBody.operations) {
      try {
        const outcome = await processSyncOperation(prismaClient, userId, op, serverIdMap);
        results.push(outcome);
      } catch (err) {
        results.push({
          opId: op.opId,
          localId: op.localId,
          entityType: op.entityType,
          status: "retryable",
          retryable: true,
          message: err instanceof Error ? err.message : "Transient sync failure."
        });
      }
    }

    res.json({
      success: true,
      data: { results, serverIdMap, serverTime: new Date().toISOString() },
      timestamp: new Date().toISOString()
    });
  });

  return router;
}
