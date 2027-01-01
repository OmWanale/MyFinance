import {
  formatDateOnly,
  parseDateOnly,
  serializeAccountDto,
  serializeTransactionDto,
  toIsoString
} from "../repositories/finance-serializers.js";
import { computeAccountBalance } from "./balance.js";

function toOptionalDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const s = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? parseDateOnly(s) : null;
}

function isTimestampConflict(recordUpdatedAt, expectedServerUpdatedAt) {
  if (!expectedServerUpdatedAt || !recordUpdatedAt) return false;
  const actualMs = new Date(recordUpdatedAt).getTime();
  const expectedMs = new Date(expectedServerUpdatedAt).getTime();
  if (Number.isNaN(actualMs) || Number.isNaN(expectedMs)) return false;
  // Server record was modified strictly after the revision the client based its edit on.
  return actualMs > expectedMs;
}

function serializeBudget(b) {
  return {
    id: b.id,
    name: b.name,
    description: b.description ?? null,
    amountPaise: b.amountPaise.toString(),
    period: b.period,
    startDate: formatDateOnly(b.startDate),
    endDate: formatDateOnly(b.endDate),
    categoryId: b.categoryId ?? null,
    warningThresholdBps: b.warningThresholdBps,
    isArchived: b.isArchived,
    createdAt: toIsoString(b.createdAt),
    updatedAt: toIsoString(b.updatedAt)
  };
}

function serializeGoal(g) {
  return {
    id: g.id,
    name: g.name,
    description: g.description ?? null,
    category: g.category ?? null,
    targetAmountPaise: g.targetAmountPaise.toString(),
    targetDate: g.targetDate ? formatDateOnly(g.targetDate) : null,
    linkedAccountId: g.linkedAccountId ?? null,
    status: g.status,
    completedAt: g.completedAt ? toIsoString(g.completedAt) : null,
    createdAt: toIsoString(g.createdAt),
    updatedAt: toIsoString(g.updatedAt)
  };
}

function serializeRecurring(r) {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    amountPaise: r.amountPaise.toString(),
    accountId: r.accountId,
    categoryId: r.categoryId,
    description: r.description,
    notes: r.notes ?? null,
    paymentMethod: r.paymentMethod,
    frequency: r.frequency,
    startDate: formatDateOnly(r.startDate),
    endDate: r.endDate ? formatDateOnly(r.endDate) : null,
    nextOccurrenceDate: formatDateOnly(r.nextOccurrenceDate),
    lastOccurrenceDate: r.lastOccurrenceDate ? formatDateOnly(r.lastOccurrenceDate) : null,
    status: r.status,
    createdAt: toIsoString(r.createdAt),
    updatedAt: toIsoString(r.updatedAt)
  };
}

function serializeInvestment(inv) {
  return {
    id: inv.id,
    name: inv.name,
    type: inv.type,
    unitsMilli: inv.unitsMilli.toString(),
    investedAmountPaise: inv.investedAmountPaise.toString(),
    currentValuePaise: inv.currentValuePaise.toString(),
    purchaseDate: formatDateOnly(inv.purchaseDate),
    notes: inv.notes ?? null,
    isArchived: inv.isArchived,
    valuations: Array.isArray(inv.valuations)
      ? inv.valuations.map((v) => ({
          id: v.id,
          valuePaise: v.valuePaise.toString(),
          asOfDate: formatDateOnly(v.asOfDate),
          notes: v.notes ?? null
        }))
      : [],
    createdAt: toIsoString(inv.createdAt),
    updatedAt: toIsoString(inv.updatedAt)
  };
}

function serializeLiability(lib) {
  return {
    id: lib.id,
    name: lib.name,
    type: lib.type,
    principalPaise: lib.principalPaise.toString(),
    outstandingPaise: lib.outstandingPaise.toString(),
    interestRateBps: lib.interestRateBps,
    rateType: lib.rateType,
    emiPaise: lib.emiPaise !== null && lib.emiPaise !== undefined ? lib.emiPaise.toString() : null,
    dueDayOfMonth: lib.dueDayOfMonth ?? null,
    startDate: formatDateOnly(lib.startDate),
    endDate: lib.endDate ? formatDateOnly(lib.endDate) : null,
    notes: lib.notes ?? null,
    isArchived: lib.isArchived,
    payments: Array.isArray(lib.payments)
      ? lib.payments.map((p) => ({
          id: p.id,
          amountPaise: p.amountPaise.toString(),
          date: formatDateOnly(p.date),
          accountId: p.accountId ?? null,
          notes: p.notes ?? null
        }))
      : [],
    createdAt: toIsoString(lib.createdAt),
    updatedAt: toIsoString(lib.updatedAt)
  };
}

function serializePreferences(p) {
  return {
    id: p.id,
    currency: p.currency,
    dateFormat: p.dateFormat,
    timezone: p.timezone,
    theme: p.theme,
    dashboardPrefs: p.dashboardPrefs ?? null,
    notificationPrefs: p.notificationPrefs ?? null,
    defaultAccountId: p.defaultAccountId ?? null,
    defaultIncomeCategoryId: p.defaultIncomeCategoryId ?? null,
    defaultExpenseCategoryId: p.defaultExpenseCategoryId ?? null,
    trackingStartDate: p.trackingStartDate ? formatDateOnly(p.trackingStartDate) : null,
    createdAt: toIsoString(p.createdAt),
    updatedAt: toIsoString(p.updatedAt)
  };
}

export async function getIncrementalChanges(prismaClient, userId, sinceIso = null) {
  const sinceDate = sinceIso ? new Date(sinceIso) : null;
  const hasCursor = Boolean(sinceDate && !Number.isNaN(sinceDate.getTime()));
  // Capture serverTime BEFORE querying and use inclusive `gte` so rows sharing
  // the exact same updatedAt millisecond or committed mid-query are never skipped.
  const serverTime = new Date().toISOString();
  const updatedFilter = hasCursor ? { updatedAt: { gte: sinceDate } } : {};

  const [
    accounts,
    transactions,
    budgets,
    savingsGoals,
    recurringTransactions,
    investments,
    liabilities,
    preferences
  ] = await Promise.all([
    prismaClient.account.findMany({ where: { userId, ...updatedFilter }, orderBy: { updatedAt: "asc" } }),
    prismaClient.transaction.findMany({
      where: { userId, ...updatedFilter },
      include: {
        account: { select: { id: true, name: true, type: true } },
        toAccount: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, type: true } }
      },
      orderBy: { updatedAt: "asc" }
    }),
    prismaClient.budget.findMany({ where: { userId, ...updatedFilter }, orderBy: { updatedAt: "asc" } }),
    prismaClient.savingsGoal.findMany({ where: { userId, ...updatedFilter }, orderBy: { updatedAt: "asc" } }),
    prismaClient.recurringTransaction.findMany({ where: { userId, ...updatedFilter }, orderBy: { updatedAt: "asc" } }),
    prismaClient.investment.findMany({
      where: { userId, ...updatedFilter },
      include: { valuations: { orderBy: { asOfDate: "desc" }, take: 20 } },
      orderBy: { updatedAt: "asc" }
    }),
    prismaClient.liability.findMany({
      where: { userId, ...updatedFilter },
      include: { payments: { orderBy: { date: "desc" }, take: 50 } },
      orderBy: { updatedAt: "asc" }
    }),
    prismaClient.userPreferences.findFirst({ where: { userId, ...updatedFilter } })
  ]);

  return {
    serverTime,
    cursor: serverTime,
    changes: {
      accounts: accounts.map((a) => serializeAccountDto(a)),
      transactions: transactions.map((t) => ({
        ...serializeTransactionDto(t),
        deletedAt: t.deletedAt ? toIsoString(t.deletedAt) : null
      })),
      budgets: budgets.map(serializeBudget),
      savingsGoals: savingsGoals.map(serializeGoal),
      recurringTransactions: recurringTransactions.map(serializeRecurring),
      investments: investments.map(serializeInvestment),
      liabilities: liabilities.map(serializeLiability),
      preferences: preferences ? serializePreferences(preferences) : null
    }
  };
}

function permanentError(op, message) {
  return {
    opId: op.opId,
    localId: op.localId,
    entityType: op.entityType,
    status: "failed",
    retryable: false,
    message
  };
}

function conflictResult(op, serverRecord) {
  return {
    opId: op.opId,
    localId: op.localId,
    serverId: serverRecord.id,
    entityType: op.entityType,
    status: "conflict",
    retryable: false,
    serverRecord,
    message: "Remote record was updated after this offline edit."
  };
}

export async function processSyncOperation(prismaClient, userId, op, serverIdMap = {}) {
  const payload = op.payload ?? {};
  const resolveRefId = (localOrServerId) => {
    if (!localOrServerId) return null;
    return serverIdMap[localOrServerId] ?? localOrServerId;
  };
  const targetServerId = resolveRefId(op.serverId ?? op.localId);

  switch (op.entityType) {
    case "account": {
      if (op.operation === "CREATE") {
        const name = String(payload.name ?? "").trim();
        if (!name) return permanentError(op, "Account name is required.");
        const existing = await prismaClient.account.findUnique({
          where: { userId_name: { userId, name } }
        });
        if (existing) {
          const dto = serializeAccountDto(existing);
          serverIdMap[op.localId] = existing.id;
          return { opId: op.opId, localId: op.localId, serverId: existing.id, entityType: op.entityType, status: "duplicate", serverRecord: dto };
        }
        const created = await prismaClient.account.create({
          data: {
            userId,
            name,
            type: payload.type ?? "BANK",
            openingBalancePaise: BigInt(payload.openingBalancePaise ?? "0"),
            isArchived: Boolean(payload.isArchived)
          }
        });
        const dto = serializeAccountDto(created);
        serverIdMap[op.localId] = created.id;
        return { opId: op.opId, localId: op.localId, serverId: created.id, entityType: op.entityType, status: "synced", serverRecord: dto };
      }

      const existing = await prismaClient.account.findFirst({ where: { id: targetServerId, userId } });
      if (!existing) return permanentError(op, "Account not found.");
      if (isTimestampConflict(existing.updatedAt, op.expectedServerUpdatedAt)) {
        return conflictResult(op, serializeAccountDto(existing));
      }

      if (op.operation === "DELETE" || op.operation === "ARCHIVE") {
        const updated = await prismaClient.account.update({
          where: { id: existing.id },
          data: { isArchived: true }
        });
        return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeAccountDto(updated) };
      }

      const data = {};
      if (payload.name !== undefined) data.name = String(payload.name).trim();
      if (payload.type !== undefined) data.type = payload.type;
      if (payload.openingBalancePaise !== undefined) data.openingBalancePaise = BigInt(payload.openingBalancePaise);
      if (payload.isArchived !== undefined) data.isArchived = Boolean(payload.isArchived);
      const updated = await prismaClient.account.update({ where: { id: existing.id }, data });
      return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeAccountDto(updated) };
    }

    case "transaction": {
      if (op.operation === "CREATE") {
        const clientRequestId = op.clientRequestId ?? payload.clientRequestId ?? op.opId;
        return prismaClient.$transaction(async (tx) => {
          const dup = await tx.transaction.findUnique({
            where: { clientRequestId },
            include: {
              account: { select: { id: true, name: true, type: true } },
              toAccount: { select: { id: true, name: true, type: true } },
              category: { select: { id: true, name: true, type: true } }
            }
          });
          if (dup) {
            if (dup.userId !== userId) return permanentError(op, "Idempotency key conflict.");
            serverIdMap[op.localId] = dup.id;
            return {
              opId: op.opId,
              localId: op.localId,
              serverId: dup.id,
              entityType: op.entityType,
              status: "duplicate",
              serverRecord: { ...serializeTransactionDto(dup), deletedAt: dup.deletedAt ? toIsoString(dup.deletedAt) : null }
            };
          }

          const accId = resolveRefId(payload.accountId ?? payload.accountLocalId);
          const account = await tx.account.findFirst({ where: { id: accId, userId } });
          if (!account || account.isArchived) return permanentError(op, "Account not found or archived.");

          const amt = BigInt(payload.amountPaise ?? "0");
          if (amt <= 0n) return permanentError(op, "Transaction amount must be positive.");

          const txType = payload.type;
          let toAccountId = null;
          let categoryId = null;

          if (txType === "TRANSFER") {
            const destId = resolveRefId(payload.toAccountId ?? payload.toAccountLocalId);
            if (!destId || destId === account.id) return permanentError(op, "Invalid transfer destination account.");
            const dest = await tx.account.findFirst({ where: { id: destId, userId } });
            if (!dest || dest.isArchived) return permanentError(op, "Destination account not found or archived.");
            toAccountId = dest.id;
          } else {
            if (!payload.categoryId) return permanentError(op, "Category is required.");
            const cat = await tx.category.findFirst({ where: { id: payload.categoryId, userId, type: txType } });
            if (!cat) return permanentError(op, "Category not found or type mismatch.");
            categoryId = cat.id;
          }

          if (txType === "EXPENSE" || txType === "TRANSFER") {
            const activeTxs = await tx.transaction.findMany({
              where: { userId, deletedAt: null, OR: [{ accountId: account.id }, { toAccountId: account.id }] }
            });
            const bal = computeAccountBalance(account, activeTxs).currentBalancePaise;
            if (bal < amt) return permanentError(op, `Insufficient balance in "${account.name}".`);
          }

          const created = await tx.transaction.create({
            data: {
              userId,
              type: txType,
              amountPaise: amt,
              accountId: account.id,
              toAccountId,
              categoryId,
              date: parseDateOnly(String(payload.date).slice(0, 10)),
              description: String(payload.description ?? "").trim(),
              notes: payload.notes ?? null,
              paymentMethod: payload.paymentMethod ?? "OTHER",
              clientRequestId
            },
            include: {
              account: { select: { id: true, name: true, type: true } },
              toAccount: { select: { id: true, name: true, type: true } },
              category: { select: { id: true, name: true, type: true } }
            }
          });
          serverIdMap[op.localId] = created.id;
          return {
            opId: op.opId,
            localId: op.localId,
            serverId: created.id,
            entityType: op.entityType,
            status: "synced",
            serverRecord: { ...serializeTransactionDto(created), deletedAt: null }
          };
        });
      }

      const existing = await prismaClient.transaction.findFirst({
        where: { id: targetServerId, userId },
        include: {
          account: { select: { id: true, name: true, type: true } },
          toAccount: { select: { id: true, name: true, type: true } },
          category: { select: { id: true, name: true, type: true } }
        }
      });
      if (!existing) return permanentError(op, "Transaction not found.");
      if (isTimestampConflict(existing.updatedAt, op.expectedServerUpdatedAt)) {
        return conflictResult(op, { ...serializeTransactionDto(existing), deletedAt: existing.deletedAt ? toIsoString(existing.deletedAt) : null });
      }

      if (op.operation === "DELETE") {
        const deleted = await prismaClient.transaction.update({
          where: { id: existing.id },
          data: { deletedAt: existing.deletedAt ?? new Date() },
          include: {
            account: { select: { id: true, name: true, type: true } },
            toAccount: { select: { id: true, name: true, type: true } },
            category: { select: { id: true, name: true, type: true } }
          }
        });
        return {
          opId: op.opId,
          localId: op.localId,
          serverId: deleted.id,
          entityType: op.entityType,
          status: "synced",
          serverRecord: { ...serializeTransactionDto(deleted), deletedAt: toIsoString(deleted.deletedAt) }
        };
      }

      const data = {};
      if (payload.amountPaise !== undefined) {
        const amt = BigInt(payload.amountPaise);
        if (amt <= 0n) return permanentError(op, "Transaction amount must be positive.");
        data.amountPaise = amt;
      }
      if (payload.date !== undefined) data.date = parseDateOnly(String(payload.date).slice(0, 10));
      if (payload.description !== undefined) data.description = String(payload.description).trim();
      if (payload.notes !== undefined) data.notes = payload.notes ?? null;
      if (payload.paymentMethod !== undefined) data.paymentMethod = payload.paymentMethod;
      if (payload.categoryId !== undefined && existing.type !== "TRANSFER") data.categoryId = payload.categoryId;

      const updated = await prismaClient.transaction.update({
        where: { id: existing.id },
        data,
        include: {
          account: { select: { id: true, name: true, type: true } },
          toAccount: { select: { id: true, name: true, type: true } },
          category: { select: { id: true, name: true, type: true } }
        }
      });
      return {
        opId: op.opId,
        localId: op.localId,
        serverId: updated.id,
        entityType: op.entityType,
        status: "synced",
        serverRecord: { ...serializeTransactionDto(updated), deletedAt: updated.deletedAt ? toIsoString(updated.deletedAt) : null }
      };
    }

    case "budget": {
      if (op.operation === "CREATE") {
        const created = await prismaClient.budget.create({
          data: {
            userId,
            name: String(payload.name ?? "").trim(),
            description: payload.description ?? null,
            amountPaise: BigInt(payload.amountPaise ?? "0"),
            period: payload.period ?? "MONTHLY",
            startDate: parseDateOnly(String(payload.startDate).slice(0, 10)),
            endDate: parseDateOnly(String(payload.endDate).slice(0, 10)),
            categoryId: payload.categoryId ?? null,
            warningThresholdBps: Number(payload.warningThresholdBps ?? 8000),
            isArchived: Boolean(payload.isArchived)
          }
        });
        serverIdMap[op.localId] = created.id;
        return { opId: op.opId, localId: op.localId, serverId: created.id, entityType: op.entityType, status: "synced", serverRecord: serializeBudget(created) };
      }

      const existing = await prismaClient.budget.findFirst({ where: { id: targetServerId, userId } });
      if (!existing) return permanentError(op, "Budget not found.");
      if (isTimestampConflict(existing.updatedAt, op.expectedServerUpdatedAt)) {
        return conflictResult(op, serializeBudget(existing));
      }
      if (op.operation === "DELETE" || op.operation === "ARCHIVE") {
        const updated = await prismaClient.budget.update({ where: { id: existing.id }, data: { isArchived: true } });
        return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeBudget(updated) };
      }
      const data = {};
      if (payload.name !== undefined) data.name = String(payload.name).trim();
      if (payload.description !== undefined) data.description = payload.description ?? null;
      if (payload.amountPaise !== undefined) data.amountPaise = BigInt(payload.amountPaise);
      if (payload.isArchived !== undefined) data.isArchived = Boolean(payload.isArchived);
      if (payload.warningThresholdBps !== undefined) data.warningThresholdBps = Number(payload.warningThresholdBps);
      const updated = await prismaClient.budget.update({ where: { id: existing.id }, data });
      return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeBudget(updated) };
    }

    case "savingsGoal": {
      if (op.operation === "CREATE") {
        const created = await prismaClient.savingsGoal.create({
          data: {
            userId,
            name: String(payload.name ?? "").trim(),
            description: payload.description ?? null,
            category: payload.category ?? null,
            targetAmountPaise: BigInt(payload.targetAmountPaise ?? "0"),
            targetDate: toOptionalDate(payload.targetDate),
            linkedAccountId: resolveRefId(payload.linkedAccountId ?? payload.linkedAccountLocalId),
            status: payload.status ?? "ACTIVE"
          }
        });
        serverIdMap[op.localId] = created.id;
        return { opId: op.opId, localId: op.localId, serverId: created.id, entityType: op.entityType, status: "synced", serverRecord: serializeGoal(created) };
      }
      const existing = await prismaClient.savingsGoal.findFirst({ where: { id: targetServerId, userId } });
      if (!existing) return permanentError(op, "Savings goal not found.");
      if (isTimestampConflict(existing.updatedAt, op.expectedServerUpdatedAt)) {
        return conflictResult(op, serializeGoal(existing));
      }
      if (op.operation === "DELETE" || op.operation === "ARCHIVE") {
        const updated = await prismaClient.savingsGoal.update({ where: { id: existing.id }, data: { status: "ARCHIVED" } });
        return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeGoal(updated) };
      }
      const data = {};
      if (payload.name !== undefined) data.name = String(payload.name).trim();
      if (payload.description !== undefined) data.description = payload.description ?? null;
      if (payload.targetAmountPaise !== undefined) data.targetAmountPaise = BigInt(payload.targetAmountPaise);
      if (payload.status !== undefined) data.status = payload.status;
      const updated = await prismaClient.savingsGoal.update({ where: { id: existing.id }, data });
      return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeGoal(updated) };
    }

    case "recurringTransaction": {
      if (op.operation === "CREATE") {
        const name = String(payload.name ?? "").trim();
        if (!name) return permanentError(op, "Schedule name is required.");
        const txType = payload.type;
        if (txType !== "INCOME" && txType !== "EXPENSE") {
          return permanentError(op, "Recurring schedules support INCOME or EXPENSE only.");
        }
        const amt = BigInt(payload.amountPaise ?? "0");
        if (amt <= 0n) return permanentError(op, "Recurring amount must be positive.");

        const accId = resolveRefId(payload.accountId ?? payload.accountLocalId);
        const account = await prismaClient.account.findFirst({ where: { id: accId, userId } });
        if (!account || account.isArchived) {
          return permanentError(op, "Account not found or archived.");
        }
        const category = await prismaClient.category.findFirst({
          where: { id: payload.categoryId, userId, type: txType }
        });
        if (!category) {
          return permanentError(op, "Category not found or type mismatch.");
        }

        const startDateStr = String(payload.startDate ?? "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) {
          return permanentError(op, "Valid startDate (YYYY-MM-DD) is required.");
        }
        const startDate = parseDateOnly(startDateStr);
        const endDate = toOptionalDate(payload.endDate);
        if (endDate && endDate < startDate) {
          return permanentError(op, "endDate cannot be before startDate.");
        }

        const frequency = payload.frequency ?? "MONTHLY";
        const duplicate = await prismaClient.recurringTransaction.findFirst({
          where: {
            userId,
            name,
            type: txType,
            accountId: account.id,
            categoryId: category.id,
            frequency,
            amountPaise: amt,
            startDate
          }
        });
        if (duplicate) {
          serverIdMap[op.localId] = duplicate.id;
          return {
            opId: op.opId,
            localId: op.localId,
            serverId: duplicate.id,
            entityType: op.entityType,
            status: "duplicate",
            serverRecord: serializeRecurring(duplicate)
          };
        }

        const nextOccStr = payload.nextOccurrenceDate
          ? String(payload.nextOccurrenceDate).slice(0, 10)
          : startDateStr;
        const created = await prismaClient.recurringTransaction.create({
          data: {
            userId,
            name,
            type: txType,
            amountPaise: amt,
            accountId: account.id,
            categoryId: category.id,
            description: String(payload.description ?? name).trim(),
            notes: payload.notes ?? null,
            paymentMethod: payload.paymentMethod ?? "OTHER",
            frequency,
            startDate,
            endDate,
            nextOccurrenceDate: parseDateOnly(nextOccStr),
            lastOccurrenceDate: toOptionalDate(payload.lastOccurrenceDate),
            status: payload.status ?? "ACTIVE"
          }
        });
        serverIdMap[op.localId] = created.id;
        return {
          opId: op.opId,
          localId: op.localId,
          serverId: created.id,
          entityType: op.entityType,
          status: "synced",
          serverRecord: serializeRecurring(created)
        };
      }

      const existing = await prismaClient.recurringTransaction.findFirst({
        where: { id: targetServerId, userId }
      });
      if (!existing) return permanentError(op, "Recurring schedule not found.");
      if (isTimestampConflict(existing.updatedAt, op.expectedServerUpdatedAt)) {
        return conflictResult(op, serializeRecurring(existing));
      }

      if (op.operation === "DELETE" || op.operation === "ARCHIVE") {
        const updated = await prismaClient.recurringTransaction.update({
          where: { id: existing.id },
          data: { status: "CANCELLED" }
        });
        return {
          opId: op.opId,
          localId: op.localId,
          serverId: updated.id,
          entityType: op.entityType,
          status: "synced",
          serverRecord: serializeRecurring(updated)
        };
      }

      const data = {};
      if (payload.name !== undefined) data.name = String(payload.name).trim();
      if (payload.amountPaise !== undefined) {
        const amt = BigInt(payload.amountPaise);
        if (amt <= 0n) return permanentError(op, "Recurring amount must be positive.");
        data.amountPaise = amt;
      }
      if (payload.accountId !== undefined || payload.accountLocalId !== undefined) {
        const nextAccId = resolveRefId(payload.accountId ?? payload.accountLocalId);
        const acc = await prismaClient.account.findFirst({ where: { id: nextAccId, userId } });
        if (!acc || acc.isArchived) return permanentError(op, "Account not found or archived.");
        data.accountId = acc.id;
      }
      if (payload.categoryId !== undefined) {
        const cat = await prismaClient.category.findFirst({
          where: { id: payload.categoryId, userId, type: existing.type }
        });
        if (!cat) return permanentError(op, "Category not found or type mismatch.");
        data.categoryId = cat.id;
      }
      if (payload.description !== undefined) data.description = String(payload.description).trim();
      if (payload.notes !== undefined) data.notes = payload.notes ?? null;
      if (payload.paymentMethod !== undefined) data.paymentMethod = payload.paymentMethod;
      if (payload.frequency !== undefined) data.frequency = payload.frequency;
      if (payload.endDate !== undefined) {
        const nextEnd = toOptionalDate(payload.endDate);
        if (nextEnd && nextEnd < existing.startDate) {
          return permanentError(op, "endDate cannot be before startDate.");
        }
        data.endDate = nextEnd;
      }
      if (payload.nextOccurrenceDate !== undefined) {
        data.nextOccurrenceDate = parseDateOnly(String(payload.nextOccurrenceDate).slice(0, 10));
      }
      if (payload.status !== undefined) data.status = payload.status;

      const updated = await prismaClient.recurringTransaction.update({
        where: { id: existing.id },
        data
      });
      return {
        opId: op.opId,
        localId: op.localId,
        serverId: updated.id,
        entityType: op.entityType,
        status: "synced",
        serverRecord: serializeRecurring(updated)
      };
    }

    case "investment": {
      if (op.operation === "CREATE") {
        const created = await prismaClient.investment.create({
          data: {
            userId,
            name: String(payload.name ?? "").trim(),
            type: payload.type ?? "OTHER",
            unitsMilli: BigInt(payload.unitsMilli ?? "0"),
            investedAmountPaise: BigInt(payload.investedAmountPaise ?? "0"),
            currentValuePaise: BigInt(payload.currentValuePaise ?? "0"),
            purchaseDate: parseDateOnly(String(payload.purchaseDate).slice(0, 10)),
            notes: payload.notes ?? null,
            isArchived: Boolean(payload.isArchived)
          },
          include: { valuations: { orderBy: { asOfDate: "desc" }, take: 20 } }
        });
        serverIdMap[op.localId] = created.id;
        return { opId: op.opId, localId: op.localId, serverId: created.id, entityType: op.entityType, status: "synced", serverRecord: serializeInvestment(created) };
      }
      const existing = await prismaClient.investment.findFirst({
        where: { id: targetServerId, userId },
        include: { valuations: { orderBy: { asOfDate: "desc" }, take: 20 } }
      });
      if (!existing) return permanentError(op, "Investment not found.");
      if (isTimestampConflict(existing.updatedAt, op.expectedServerUpdatedAt)) {
        return conflictResult(op, serializeInvestment(existing));
      }
      if (op.operation === "DELETE" || op.operation === "ARCHIVE") {
        const updated = await prismaClient.investment.update({
          where: { id: existing.id },
          data: { isArchived: true },
          include: { valuations: { orderBy: { asOfDate: "desc" }, take: 20 } }
        });
        return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeInvestment(updated) };
      }
      const data = {};
      if (payload.name !== undefined) data.name = String(payload.name).trim();
      if (payload.currentValuePaise !== undefined) data.currentValuePaise = BigInt(payload.currentValuePaise);
      if (payload.investedAmountPaise !== undefined) data.investedAmountPaise = BigInt(payload.investedAmountPaise);
      if (payload.isArchived !== undefined) data.isArchived = Boolean(payload.isArchived);
      const updated = await prismaClient.investment.update({
        where: { id: existing.id },
        data,
        include: { valuations: { orderBy: { asOfDate: "desc" }, take: 20 } }
      });
      return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeInvestment(updated) };
    }

    case "liability": {
      if (op.operation === "CREATE") {
        const created = await prismaClient.liability.create({
          data: {
            userId,
            name: String(payload.name ?? "").trim(),
            type: payload.type ?? "OTHER",
            principalPaise: BigInt(payload.principalPaise ?? "0"),
            outstandingPaise: BigInt(payload.outstandingPaise ?? payload.principalPaise ?? "0"),
            interestRateBps: Number(payload.interestRateBps ?? 0),
            rateType: payload.rateType ?? "FIXED",
            dueDayOfMonth: payload.dueDayOfMonth ? Number(payload.dueDayOfMonth) : null,
            startDate: parseDateOnly(String(payload.startDate).slice(0, 10)),
            notes: payload.notes ?? null,
            isArchived: Boolean(payload.isArchived)
          },
          include: { payments: { orderBy: { date: "desc" }, take: 50 } }
        });
        serverIdMap[op.localId] = created.id;
        return { opId: op.opId, localId: op.localId, serverId: created.id, entityType: op.entityType, status: "synced", serverRecord: serializeLiability(created) };
      }
      const existing = await prismaClient.liability.findFirst({
        where: { id: targetServerId, userId },
        include: { payments: { orderBy: { date: "desc" }, take: 50 } }
      });
      if (!existing) return permanentError(op, "Liability not found.");
      if (isTimestampConflict(existing.updatedAt, op.expectedServerUpdatedAt)) {
        return conflictResult(op, serializeLiability(existing));
      }
      if (op.operation === "DELETE" || op.operation === "ARCHIVE") {
        const updated = await prismaClient.liability.update({
          where: { id: existing.id },
          data: { isArchived: true },
          include: { payments: { orderBy: { date: "desc" }, take: 50 } }
        });
        return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeLiability(updated) };
      }
      const data = {};
      if (payload.name !== undefined) data.name = String(payload.name).trim();
      if (payload.outstandingPaise !== undefined) data.outstandingPaise = BigInt(payload.outstandingPaise);
      if (payload.isArchived !== undefined) data.isArchived = Boolean(payload.isArchived);
      const updated = await prismaClient.liability.update({
        where: { id: existing.id },
        data,
        include: { payments: { orderBy: { date: "desc" }, take: 50 } }
      });
      return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializeLiability(updated) };
    }

    case "liabilityPayment": {
      const libId = resolveRefId(payload.liabilityId ?? op.serverId ?? op.localId);
      const amt = BigInt(payload.amountPaise ?? "0");
      if (amt <= 0n) return permanentError(op, "Payment amount must be positive.");
      return prismaClient.$transaction(async (tx) => {
        const lib = await tx.liability.findFirst({ where: { id: libId, userId } });
        if (!lib) return permanentError(op, "Liability not found.");
        const nextOutstanding = lib.outstandingPaise > amt ? lib.outstandingPaise - amt : 0n;
        await tx.liabilityPayment.create({
          data: {
            userId,
            liabilityId: lib.id,
            amountPaise: amt,
            date: parseDateOnly(String(payload.date).slice(0, 10)),
            accountId: resolveRefId(payload.accountId),
            notes: payload.notes ?? null
          }
        });
        const updated = await tx.liability.update({
          where: { id: lib.id },
          data: { outstandingPaise: nextOutstanding },
          include: { payments: { orderBy: { date: "desc" }, take: 50 } }
        });
        return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: "liability", status: "synced", serverRecord: serializeLiability(updated) };
      });
    }

    case "userPreferences": {
      const existing = await prismaClient.userPreferences.findUnique({ where: { userId } });
      const data = {};
      if (payload.currency !== undefined) data.currency = payload.currency;
      if (payload.dateFormat !== undefined) data.dateFormat = payload.dateFormat;
      if (payload.timezone !== undefined) data.timezone = payload.timezone;
      if (payload.theme !== undefined) data.theme = payload.theme;
      if (payload.notificationPrefs !== undefined) data.notificationPrefs = payload.notificationPrefs;
      if (payload.defaultAccountId !== undefined) data.defaultAccountId = resolveRefId(payload.defaultAccountId);
      if (payload.defaultIncomeCategoryId !== undefined) data.defaultIncomeCategoryId = payload.defaultIncomeCategoryId;
      if (payload.defaultExpenseCategoryId !== undefined) data.defaultExpenseCategoryId = payload.defaultExpenseCategoryId;
      if (payload.trackingStartDate !== undefined) data.trackingStartDate = toOptionalDate(payload.trackingStartDate);

      if (existing) {
        const updated = await prismaClient.userPreferences.update({ where: { userId }, data });
        return { opId: op.opId, localId: op.localId, serverId: updated.id, entityType: op.entityType, status: "synced", serverRecord: serializePreferences(updated) };
      }
      const created = await prismaClient.userPreferences.create({ data: { userId, ...data } });
      return { opId: op.opId, localId: op.localId, serverId: created.id, entityType: op.entityType, status: "synced", serverRecord: serializePreferences(created) };
    }

    default:
      return permanentError(op, `Unsupported sync entity type: ${op.entityType}`);
  }
}
