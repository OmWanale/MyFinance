export function formatDateOnly(value) {
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
}

export function parseDateOnly(dateString) {
  const [y, m, d] = dateString.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toIsoString(value) {
  return value instanceof Date ? value.toISOString() : value;
}

export function serializeAccountSnapshot(account) {
  if (!account) return null;
  return {
    id: account.id,
    name: account.name,
    type: account.type,
    openingBalancePaise: account.openingBalancePaise.toString(),
    isArchived: account.isArchived
  };
}

export function serializeCategorySnapshot(category) {
  if (!category) return null;
  return {
    id: category.id,
    name: category.name,
    type: category.type,
    isDefault: category.isDefault,
    isArchived: category.isArchived
  };
}

export function serializeBudgetSnapshot(budget) {
  if (!budget) return null;
  return {
    id: budget.id,
    name: budget.name,
    description: budget.description ?? null,
    amountPaise: budget.amountPaise.toString(),
    period: budget.period,
    startDate: formatDateOnly(budget.startDate),
    endDate: formatDateOnly(budget.endDate),
    categoryId: budget.categoryId ?? null,
    warningThresholdBps: budget.warningThresholdBps,
    isArchived: budget.isArchived
  };
}

export function serializeTransactionSnapshot(tx) {
  if (!tx) return null;
  return {
    id: tx.id,
    type: tx.type,
    amountPaise: tx.amountPaise.toString(),
    accountId: tx.accountId,
    toAccountId: tx.toAccountId ?? null,
    categoryId: tx.categoryId ?? null,
    date: formatDateOnly(tx.date),
    description: tx.description,
    notes: tx.notes ?? null,
    paymentMethod: tx.paymentMethod,
    deletedAt: tx.deletedAt ? toIsoString(tx.deletedAt) : null
  };
}

export function serializeAccountDto(account, balance = null) {
  const base = {
    id: account.id,
    name: account.name,
    type: account.type,
    openingBalancePaise: account.openingBalancePaise.toString(),
    currentBalancePaise: (balance?.currentBalancePaise ?? account.openingBalancePaise).toString(),
    isArchived: account.isArchived,
    createdAt: toIsoString(account.createdAt),
    updatedAt: toIsoString(account.updatedAt)
  };

  if (balance) {
    base.incomePaise = balance.incomePaise.toString();
    base.expensePaise = balance.expensePaise.toString();
    base.transferInPaise = balance.transferInPaise.toString();
    base.transferOutPaise = balance.transferOutPaise.toString();
    base.transactionCount = balance.transactionCount;
  }

  return base;
}

export function serializeCategoryDto(category) {
  return {
    id: category.id,
    name: category.name,
    type: category.type,
    isDefault: category.isDefault,
    isArchived: category.isArchived,
    createdAt: toIsoString(category.createdAt),
    updatedAt: toIsoString(category.updatedAt)
  };
}

export function serializeTransactionDto(tx) {
  return {
    id: tx.id,
    type: tx.type,
    amountPaise: tx.amountPaise.toString(),
    accountId: tx.accountId,
    ...(tx.account
      ? {
          account: {
            id: tx.account.id,
            name: tx.account.name,
            type: tx.account.type
          }
        }
      : {}),
    toAccountId: tx.toAccountId ?? null,
    ...(tx.toAccount !== undefined
      ? {
          toAccount: tx.toAccount
            ? {
                id: tx.toAccount.id,
                name: tx.toAccount.name,
                type: tx.toAccount.type
              }
            : null
        }
      : {}),
    categoryId: tx.categoryId ?? null,
    ...(tx.category !== undefined
      ? {
          category: tx.category
            ? {
                id: tx.category.id,
                name: tx.category.name,
                type: tx.category.type
              }
            : null
        }
      : {}),
    date: formatDateOnly(tx.date),
    description: tx.description,
    notes: tx.notes ?? null,
    paymentMethod: tx.paymentMethod,
    createdAt: toIsoString(tx.createdAt),
    updatedAt: toIsoString(tx.updatedAt)
  };
}
