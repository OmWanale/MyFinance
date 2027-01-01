import { Router } from "express";
import { z } from "zod";
import {
  computeBasisPoints,
  formatBasisPointsAsPercent,
  getTodayInIst,
  nonNegativePaiseStringSchema,
  positivePaiseStringSchema
} from "@my-finance/shared";
import { prisma } from "../lib/prisma.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { AppError } from "../middleware/error-handler.js";
import { validateBody } from "../middleware/validate.js";
import { formatDateOnly, parseDateOnly } from "../repositories/finance-serializers.js";
import { computeAccountBalance } from "../services/balance.js";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const investmentTypes = ["STOCK", "MUTUAL_FUND", "FIXED_DEPOSIT", "GOLD", "BOND", "OTHER"];
const liabilityTypes = ["LOAN", "CREDIT_CARD", "PERSONAL_DEBT", "EDUCATION_LOAN", "VEHICLE_LOAN", "OTHER"];

const createInvestmentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(investmentTypes),
  unitsMilli: z.string().regex(/^\d+$/).default("0"),
  investedAmountPaise: nonNegativePaiseStringSchema,
  currentValuePaise: nonNegativePaiseStringSchema,
  purchaseDate: isoDate,
  notes: z.string().trim().max(500).nullable().optional(),
  accountId: z.string().trim().min(1).nullable().optional()
});

const updateInvestmentSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  type: z.enum(investmentTypes).optional(),
  unitsMilli: z.string().regex(/^\d+$/).optional(),
  investedAmountPaise: nonNegativePaiseStringSchema.optional(),
  currentValuePaise: nonNegativePaiseStringSchema.optional(),
  valuationDate: isoDate.optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  isArchived: z.boolean().optional()
}).refine((d) => Object.keys(d).length > 0);

const investmentTxSchema = z.object({
  type: z.enum(["BUY", "SELL"]),
  unitsMilli: z.string().regex(/^\d+$/).default("0"),
  amountPaise: positivePaiseStringSchema,
  date: isoDate,
  accountId: z.string().trim().min(1).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional()
});

const createLiabilitySchema = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(liabilityTypes),
  principalPaise: positivePaiseStringSchema,
  outstandingPaise: nonNegativePaiseStringSchema,
  interestRateBps: z.coerce.number().int().min(0).max(100000).default(0),
  rateType: z.enum(["FIXED", "VARIABLE"]).default("FIXED"),
  emiPaise: nonNegativePaiseStringSchema.nullable().optional(),
  dueDayOfMonth: z.coerce.number().int().min(1).max(31).nullable().optional(),
  startDate: isoDate,
  endDate: isoDate.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional()
});

const updateLiabilitySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  type: z.enum(liabilityTypes).optional(),
  outstandingPaise: nonNegativePaiseStringSchema.optional(),
  interestRateBps: z.coerce.number().int().min(0).max(100000).optional(),
  rateType: z.enum(["FIXED", "VARIABLE"]).optional(),
  emiPaise: nonNegativePaiseStringSchema.nullable().optional(),
  dueDayOfMonth: z.coerce.number().int().min(1).max(31).nullable().optional(),
  endDate: isoDate.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  isArchived: z.boolean().optional()
}).refine((d) => Object.keys(d).length > 0);

const liabilityPaymentSchema = z.object({
  amountPaise: positivePaiseStringSchema,
  date: isoDate,
  accountId: z.string().trim().min(1).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional()
});

function serializeInvestment(inv) {
  const invested = BigInt(inv.investedAmountPaise);
  const current = BigInt(inv.currentValuePaise);
  const gainLoss = current - invested;
  const gainLossBps = computeBasisPoints(gainLoss, invested);
  return {
    id: inv.id,
    name: inv.name,
    type: inv.type,
    unitsMilli: BigInt(inv.unitsMilli).toString(),
    investedAmountPaise: invested.toString(),
    currentValuePaise: current.toString(),
    gainLossPaise: gainLoss.toString(),
    gainLossBps,
    gainLossDisplay: formatBasisPointsAsPercent(gainLossBps),
    purchaseDate: formatDateOnly(inv.purchaseDate),
    notes: inv.notes ?? null,
    isArchived: inv.isArchived,
    transactions: (inv.transactions ?? []).map((t) => ({
      id: t.id,
      type: t.type,
      unitsMilli: BigInt(t.unitsMilli).toString(),
      amountPaise: BigInt(t.amountPaise).toString(),
      date: formatDateOnly(t.date),
      accountId: t.accountId ?? null,
      transactionId: t.transactionId ?? null,
      notes: t.notes ?? null
    })),
    valuations: (inv.valuations ?? []).map((v) => ({
      id: v.id,
      valuePaise: BigInt(v.valuePaise).toString(),
      asOfDate: formatDateOnly(v.asOfDate),
      notes: v.notes ?? null
    })),
    createdAt: inv.createdAt.toISOString(),
    updatedAt: inv.updatedAt.toISOString()
  };
}

function serializeLiability(lib) {
  const principal = BigInt(lib.principalPaise);
  const outstanding = BigInt(lib.outstandingPaise);
  const repaid = principal > outstanding ? principal - outstanding : 0n;
  const progressBps = computeBasisPoints(repaid, principal);
  return {
    id: lib.id,
    name: lib.name,
    type: lib.type,
    principalPaise: principal.toString(),
    outstandingPaise: outstanding.toString(),
    repaidPaise: repaid.toString(),
    repaymentProgressBps: progressBps ?? 0,
    repaymentProgressDisplay: formatBasisPointsAsPercent(progressBps),
    interestRateBps: lib.interestRateBps,
    interestRateDisplay: formatBasisPointsAsPercent(lib.interestRateBps),
    rateType: lib.rateType,
    emiPaise: lib.emiPaise !== null ? BigInt(lib.emiPaise).toString() : null,
    dueDayOfMonth: lib.dueDayOfMonth ?? null,
    startDate: formatDateOnly(lib.startDate),
    endDate: lib.endDate ? formatDateOnly(lib.endDate) : null,
    notes: lib.notes ?? null,
    isArchived: lib.isArchived,
    payments: (lib.payments ?? []).map((p) => ({
      id: p.id,
      amountPaise: BigInt(p.amountPaise).toString(),
      date: formatDateOnly(p.date),
      accountId: p.accountId ?? null,
      transactionId: p.transactionId ?? null,
      notes: p.notes ?? null
    })),
    createdAt: lib.createdAt.toISOString(),
    updatedAt: lib.updatedAt.toISOString()
  };
}

export async function computeNetWorthForUser(prismaClient, userId) {
  const [accounts, activeTxs, investments, liabilities] = await Promise.all([
    prismaClient.account.findMany({ where: { userId, isArchived: false } }),
    prismaClient.transaction.findMany({
      where: { userId, deletedAt: null },
      select: { type: true, amountPaise: true, accountId: true, toAccountId: true }
    }),
    prismaClient.investment.findMany({ where: { userId, isArchived: false } }),
    prismaClient.liability.findMany({ where: { userId, isArchived: false } })
  ]);

  let cashAndBankAssetsPaise = 0n;
  for (const acc of accounts) {
    cashAndBankAssetsPaise += computeAccountBalance(acc, activeTxs).currentBalancePaise;
  }

  let investmentValuePaise = 0n;
  let totalInvestedPaise = 0n;
  for (const inv of investments) {
    investmentValuePaise += BigInt(inv.currentValuePaise);
    totalInvestedPaise += BigInt(inv.investedAmountPaise);
  }

  let totalLiabilitiesPaise = 0n;
  for (const lib of liabilities) {
    totalLiabilitiesPaise += BigInt(lib.outstandingPaise);
  }

  const totalAssetsPaise = cashAndBankAssetsPaise + investmentValuePaise;
  const netWorthPaise = totalAssetsPaise - totalLiabilitiesPaise;
  const gainLossPaise = investmentValuePaise - totalInvestedPaise;

  return {
    cashAndBankAssetsPaise: cashAndBankAssetsPaise.toString(),
    investmentValuePaise: investmentValuePaise.toString(),
    totalInvestedPaise: totalInvestedPaise.toString(),
    investmentGainLossPaise: gainLossPaise.toString(),
    totalAssetsPaise: totalAssetsPaise.toString(),
    totalLiabilitiesPaise: totalLiabilitiesPaise.toString(),
    netWorthPaise: netWorthPaise.toString()
  };
}

export function createInvestmentRouter({ authRepo, prismaClient = prisma }) {
  const router = Router();
  router.use(createRequireAuth(authRepo));

  router.get("/", async (req, res, next) => {
    try {
      const items = await prismaClient.investment.findMany({
        where: { userId: req.user.id },
        include: {
          transactions: { orderBy: [{ date: "desc" }] },
          valuations: { orderBy: [{ asOfDate: "desc" }] }
        },
        orderBy: [{ isArchived: "asc" }, { createdAt: "desc" }]
      });
      const serialized = items.map(serializeInvestment);
      let totalInvested = 0n;
      let totalValue = 0n;
      const byType = new Map();
      for (const i of serialized) {
        if (i.isArchived) continue;
        totalInvested += BigInt(i.investedAmountPaise);
        totalValue += BigInt(i.currentValuePaise);
        byType.set(i.type, (byType.get(i.type) ?? 0n) + BigInt(i.currentValuePaise));
      }
      const allocation = [...byType.entries()].map(([type, val]) => {
        const bps = computeBasisPoints(val, totalValue);
        return {
          type,
          valuePaise: val.toString(),
          percentageDisplay: formatBasisPointsAsPercent(bps)
        };
      });
      res.json({
        success: true,
        data: {
          items: serialized,
          allocation,
          summary: {
            activeCount: serialized.filter((i) => !i.isArchived).length,
            totalInvestedPaise: totalInvested.toString(),
            totalValuePaise: totalValue.toString(),
            gainLossPaise: (totalValue - totalInvested).toString(),
            gainLossDisplay: formatBasisPointsAsPercent(
              computeBasisPoints(totalValue - totalInvested, totalInvested)
            )
          }
        },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requireCsrfToken, validateBody(createInvestmentSchema), async (req, res, next) => {
    try {
      const d = req.validatedBody;
      const created = await prismaClient.$transaction(async (tx) => {
        const inv = await tx.investment.create({
          data: {
            userId: req.user.id,
            name: d.name,
            type: d.type,
            unitsMilli: BigInt(d.unitsMilli),
            investedAmountPaise: BigInt(d.investedAmountPaise),
            currentValuePaise: BigInt(d.currentValuePaise),
            purchaseDate: parseDateOnly(d.purchaseDate),
            notes: d.notes ?? null
          }
        });
        await tx.investmentValuation.create({
          data: {
            userId: req.user.id,
            investmentId: inv.id,
            valuePaise: BigInt(d.currentValuePaise),
            asOfDate: parseDateOnly(d.purchaseDate),
            notes: "Initial valuation"
          }
        });
        return tx.investment.findUnique({
          where: { id: inv.id },
          include: { transactions: true, valuations: true }
        });
      });
      res.status(201).json({
        success: true,
        data: { investment: serializeInvestment(created) },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", requireCsrfToken, validateBody(updateInvestmentSchema), async (req, res, next) => {
    try {
      const d = req.validatedBody;
      const existing = await prismaClient.investment.findFirst({
        where: { id: req.params.id, userId: req.user.id }
      });
      if (!existing) return next(new AppError(404, "INVESTMENT_NOT_FOUND", "Investment not found."));

      const updated = await prismaClient.$transaction(async (tx) => {
        const data = {};
        if (d.name !== undefined) data.name = d.name;
        if (d.type !== undefined) data.type = d.type;
        if (d.unitsMilli !== undefined) data.unitsMilli = BigInt(d.unitsMilli);
        if (d.investedAmountPaise !== undefined) data.investedAmountPaise = BigInt(d.investedAmountPaise);
        if (d.currentValuePaise !== undefined) data.currentValuePaise = BigInt(d.currentValuePaise);
        if (d.notes !== undefined) data.notes = d.notes;
        if (d.isArchived !== undefined) data.isArchived = d.isArchived;

        const inv = await tx.investment.update({ where: { id: existing.id }, data });
        if (d.currentValuePaise !== undefined) {
          await tx.investmentValuation.create({
            data: {
              userId: req.user.id,
              investmentId: existing.id,
              valuePaise: BigInt(d.currentValuePaise),
              asOfDate: parseDateOnly(d.valuationDate ?? getTodayInIst()),
              notes: "Manual valuation update"
            }
          });
        }
        return tx.investment.findUnique({
          where: { id: inv.id },
          include: {
            transactions: { orderBy: [{ date: "desc" }] },
            valuations: { orderBy: [{ asOfDate: "desc" }] }
          }
        });
      });

      res.json({
        success: true,
        data: { investment: serializeInvestment(updated) },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/transactions", requireCsrfToken, validateBody(investmentTxSchema), async (req, res, next) => {
    try {
      const d = req.validatedBody;
      const updated = await prismaClient.$transaction(async (tx) => {
        const inv = await tx.investment.findFirst({
          where: { id: req.params.id, userId: req.user.id }
        });
        if (!inv) throw new AppError(404, "INVESTMENT_NOT_FOUND", "Investment not found.");

        if (d.accountId) {
          const acc = await tx.account.findFirst({
            where: { id: d.accountId, userId: req.user.id }
          });
          if (!acc) throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
          if (acc.isArchived) throw new AppError(400, "ACCOUNT_ARCHIVED", "Account is archived.");
        }

        const amt = BigInt(d.amountPaise);
        const units = BigInt(d.unitsMilli);
        const nextInvested =
          d.type === "BUY"
            ? BigInt(inv.investedAmountPaise) + amt
            : BigInt(inv.investedAmountPaise) > amt
              ? BigInt(inv.investedAmountPaise) - amt
              : 0n;
        const nextUnits =
          d.type === "BUY"
            ? BigInt(inv.unitsMilli) + units
            : BigInt(inv.unitsMilli) > units
              ? BigInt(inv.unitsMilli) - units
              : 0n;

        await tx.investmentTransaction.create({
          data: {
            userId: req.user.id,
            investmentId: inv.id,
            type: d.type,
            unitsMilli: units,
            amountPaise: amt,
            date: parseDateOnly(d.date),
            accountId: d.accountId ?? null,
            notes: d.notes ?? null
          }
        });

        await tx.investment.update({
          where: { id: inv.id },
          data: { investedAmountPaise: nextInvested, unitsMilli: nextUnits }
        });

        return tx.investment.findUnique({
          where: { id: inv.id },
          include: {
            transactions: { orderBy: [{ date: "desc" }] },
            valuations: { orderBy: [{ asOfDate: "desc" }] }
          }
        });
      });

      res.status(201).json({
        success: true,
        data: { investment: serializeInvestment(updated) },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createLiabilityRouter({ authRepo, prismaClient = prisma }) {
  const router = Router();
  router.use(createRequireAuth(authRepo));

  router.get("/", async (req, res, next) => {
    try {
      const items = await prismaClient.liability.findMany({
        where: { userId: req.user.id },
        include: { payments: { orderBy: [{ date: "desc" }] } },
        orderBy: [{ isArchived: "asc" }, { createdAt: "desc" }]
      });
      const serialized = items.map(serializeLiability);
      let totalOutstanding = 0n;
      let totalPrincipal = 0n;
      for (const l of serialized) {
        if (l.isArchived) continue;
        totalOutstanding += BigInt(l.outstandingPaise);
        totalPrincipal += BigInt(l.principalPaise);
      }
      res.json({
        success: true,
        data: {
          items: serialized,
          summary: {
            activeCount: serialized.filter((l) => !l.isArchived).length,
            totalPrincipalPaise: totalPrincipal.toString(),
            totalOutstandingPaise: totalOutstanding.toString(),
            totalRepaidPaise: (totalPrincipal > totalOutstanding
              ? totalPrincipal - totalOutstanding
              : 0n
            ).toString()
          }
        },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requireCsrfToken, validateBody(createLiabilitySchema), async (req, res, next) => {
    try {
      const d = req.validatedBody;
      const created = await prismaClient.liability.create({
        data: {
          userId: req.user.id,
          name: d.name,
          type: d.type,
          principalPaise: BigInt(d.principalPaise),
          outstandingPaise: BigInt(d.outstandingPaise),
          interestRateBps: d.interestRateBps,
          rateType: d.rateType,
          emiPaise: d.emiPaise ? BigInt(d.emiPaise) : null,
          dueDayOfMonth: d.dueDayOfMonth ?? null,
          startDate: parseDateOnly(d.startDate),
          endDate: d.endDate ? parseDateOnly(d.endDate) : null,
          notes: d.notes ?? null
        },
        include: { payments: true }
      });
      res.status(201).json({
        success: true,
        data: { liability: serializeLiability(created) },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", requireCsrfToken, validateBody(updateLiabilitySchema), async (req, res, next) => {
    try {
      const d = req.validatedBody;
      const existing = await prismaClient.liability.findFirst({
        where: { id: req.params.id, userId: req.user.id }
      });
      if (!existing) return next(new AppError(404, "LIABILITY_NOT_FOUND", "Liability not found."));

      const data = { ...d };
      if (d.outstandingPaise !== undefined) data.outstandingPaise = BigInt(d.outstandingPaise);
      if (d.emiPaise !== undefined) data.emiPaise = d.emiPaise ? BigInt(d.emiPaise) : null;
      if (d.endDate !== undefined) data.endDate = d.endDate ? parseDateOnly(d.endDate) : null;

      const updated = await prismaClient.liability.update({
        where: { id: existing.id },
        data,
        include: { payments: { orderBy: [{ date: "desc" }] } }
      });
      res.json({
        success: true,
        data: { liability: serializeLiability(updated) },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/payments", requireCsrfToken, validateBody(liabilityPaymentSchema), async (req, res, next) => {
    try {
      const d = req.validatedBody;
      const updated = await prismaClient.$transaction(async (tx) => {
        const lib = await tx.liability.findFirst({
          where: { id: req.params.id, userId: req.user.id }
        });
        if (!lib) throw new AppError(404, "LIABILITY_NOT_FOUND", "Liability not found.");
        if (lib.isArchived) {
          throw new AppError(400, "LIABILITY_ARCHIVED", "Cannot record payments for an archived liability.");
        }

        const amt = BigInt(d.amountPaise);
        const curOutstanding = BigInt(lib.outstandingPaise);
        if (amt > curOutstanding) {
          throw new AppError(409, "PAYMENT_EXCEEDS_BALANCE", "Payment cannot exceed outstanding balance.");
        }

        let linkedTxId = null;
        if (d.accountId) {
          const acc = await tx.account.findFirst({
            where: { id: d.accountId, userId: req.user.id }
          });
          if (!acc) throw new AppError(404, "ACCOUNT_NOT_FOUND", "Payment account not found.");
          if (acc.isArchived) throw new AppError(400, "ACCOUNT_ARCHIVED", "Account is archived.");

          const activeTxs = await tx.transaction.findMany({
            where: { userId: req.user.id, deletedAt: null, OR: [{ accountId: acc.id }, { toAccountId: acc.id }] }
          });
          if (computeAccountBalance(acc, activeTxs).currentBalancePaise < amt) {
            throw new AppError(409, "INSUFFICIENT_BALANCE", `Insufficient balance in "${acc.name}".`);
          }

          let cat = await tx.category.findFirst({
            where: { userId: req.user.id, type: "EXPENSE", name: "Other Expenses" }
          });
          if (!cat) {
            cat = await tx.category.create({
              data: { userId: req.user.id, type: "EXPENSE", name: "Other Expenses", isDefault: true }
            });
          }

          const createdTx = await tx.transaction.create({
            data: {
              userId: req.user.id,
              type: "EXPENSE",
              amountPaise: amt,
              accountId: acc.id,
              categoryId: cat.id,
              date: parseDateOnly(d.date),
              description: `Debt Payment: ${lib.name}`,
              notes: d.notes ?? null,
              paymentMethod: "BANK_TRANSFER"
            }
          });
          linkedTxId = createdTx.id;
        }

        await tx.liabilityPayment.create({
          data: {
            userId: req.user.id,
            liabilityId: lib.id,
            amountPaise: amt,
            date: parseDateOnly(d.date),
            accountId: d.accountId ?? null,
            transactionId: linkedTxId,
            notes: d.notes ?? null
          }
        });

        return tx.liability.update({
          where: { id: lib.id },
          data: { outstandingPaise: curOutstanding - amt },
          include: { payments: { orderBy: [{ date: "desc" }] } }
        });
      });

      res.status(201).json({
        success: true,
        data: { liability: serializeLiability(updated) },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createWealthRouter({ authRepo, prismaClient = prisma }) {
  const router = Router();
  router.use(createRequireAuth(authRepo));
  router.get("/net-worth", async (req, res, next) => {
    try {
      const netWorth = await computeNetWorthForUser(prismaClient, req.user.id);
      res.json({ success: true, data: netWorth, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });
  return router;
}
