import { randomUUID } from "node:crypto";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES
} from "@my-finance/shared";

export function createInMemoryAuthRepository() {
  const usersById = new Map();
  const usersByEmail = new Map();
  const sessionsById = new Map();
  const sessionsByTokenHash = new Map();

  function selectPublicUser(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    };
  }

  return {
    _state: { usersById, usersByEmail, sessionsById, sessionsByTokenHash },

    async findUserByEmailForAuth(email) {
      const user = usersByEmail.get(email);
      return user ? { ...user } : null;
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
      if (usersByEmail.has(email)) {
        const error = new Error("Unique constraint failed on email");
        error.code = "P2002";
        throw error;
      }
      const now = new Date();
      const user = {
        id: `usr_${randomUUID()}`,
        name,
        email,
        passwordHash,
        createdAt: now,
        updatedAt: now
      };
      const session = {
        id: `ses_${randomUUID()}`,
        tokenHash,
        csrfTokenHash,
        userId: user.id,
        expiresAt,
        lastActiveAt: now,
        userAgent: userAgent ?? null,
        ipAddress: ipAddress ?? null,
        createdAt: now
      };
      usersById.set(user.id, user);
      usersByEmail.set(email, user);
      sessionsById.set(session.id, session);
      sessionsByTokenHash.set(tokenHash, session);
      return {
        user: selectPublicUser(user),
        session: { id: session.id, expiresAt: session.expiresAt }
      };
    },

    async createSession({
      userId,
      tokenHash,
      csrfTokenHash,
      expiresAt,
      userAgent,
      ipAddress
    }) {
      const now = new Date();
      const session = {
        id: `ses_${randomUUID()}`,
        tokenHash,
        csrfTokenHash,
        userId,
        expiresAt,
        lastActiveAt: now,
        userAgent: userAgent ?? null,
        ipAddress: ipAddress ?? null,
        createdAt: now
      };
      sessionsById.set(session.id, session);
      sessionsByTokenHash.set(tokenHash, session);
      return { id: session.id, expiresAt: session.expiresAt };
    },

    async findSessionWithUserByTokenHash(tokenHash) {
      const session = sessionsByTokenHash.get(tokenHash);
      if (!session) return null;
      const user = usersById.get(session.userId);
      if (!user) return null;
      return {
        id: session.id,
        userId: session.userId,
        csrfTokenHash: session.csrfTokenHash,
        expiresAt: session.expiresAt,
        user: selectPublicUser(user)
      };
    },

    async updateSessionCsrfToken(sessionId, csrfTokenHash) {
      const session = sessionsById.get(sessionId);
      if (!session) {
        const error = new Error("Session not found");
        error.code = "P2025";
        throw error;
      }
      session.csrfTokenHash = csrfTokenHash;
      session.lastActiveAt = new Date();
      return { id: session.id };
    },

    async deleteSessionById(sessionId) {
      const session = sessionsById.get(sessionId);
      if (!session) return;
      sessionsById.delete(sessionId);
      sessionsByTokenHash.delete(session.tokenHash);
    }
  };
}

function cloneMap(map) {
  const copy = new Map();
  for (const [key, value] of map.entries()) {
    copy.set(key, { ...value });
  }
  return copy;
}

export function createInMemoryFinanceRepositories() {
  let state = {
    accounts: new Map(),
    categories: new Map(),
    transactions: new Map(),
    budgets: new Map(),
    auditLogs: []
  };

  let failNextAudit = false;

  function hydrateTransaction(tx) {
    const account = state.accounts.get(tx.accountId);
    const toAccount = tx.toAccountId ? state.accounts.get(tx.toAccountId) : null;
    const category = tx.categoryId ? state.categories.get(tx.categoryId) : null;
    return {
      ...tx,
      account: account
        ? { id: account.id, name: account.name, type: account.type }
        : undefined,
      toAccount: toAccount
        ? { id: toAccount.id, name: toAccount.name, type: toAccount.type }
        : null,
      category: category
        ? { id: category.id, name: category.name, type: category.type }
        : null
    };
  }

  function hydrateBudget(budget) {
    const category = budget.categoryId
      ? state.categories.get(budget.categoryId)
      : null;
    return {
      ...budget,
      category: category
        ? {
            id: category.id,
            name: category.name,
            type: category.type,
            isArchived: category.isArchived
          }
        : null
    };
  }

  function makeBundle() {
    return {
      accounts: {
        async listByUser(userId, { includeArchived = true } = {}) {
          return [...state.accounts.values()]
            .filter(
              (a) => a.userId === userId && (includeArchived || !a.isArchived)
            )
            .sort((a, b) => Number(a.isArchived) - Number(b.isArchived));
        },
        async findByIdForUser(userId, accountId) {
          const account = state.accounts.get(accountId);
          return account && account.userId === userId ? { ...account } : null;
        },
        async findByNameForUser(userId, name) {
          for (const account of state.accounts.values()) {
            if (account.userId === userId && account.name === name) {
              return { ...account };
            }
          }
          return null;
        },
        async create({ userId, name, type, openingBalancePaise }) {
          for (const account of state.accounts.values()) {
            if (account.userId === userId && account.name === name) {
              const err = new Error("Duplicate account name");
              err.code = "P2002";
              throw err;
            }
          }
          const now = new Date();
          const row = {
            id: `acc_${randomUUID()}`,
            userId,
            name,
            type,
            openingBalancePaise: BigInt(openingBalancePaise),
            isArchived: false,
            createdAt: now,
            updatedAt: now
          };
          state.accounts.set(row.id, row);
          return { ...row };
        },
        async update(userId, accountId, data) {
          const existing = state.accounts.get(accountId);
          if (!existing || existing.userId !== userId) return null;
          const updated = { ...existing, ...data, updatedAt: new Date() };
          state.accounts.set(updated.id, updated);
          return { ...updated };
        }
      },

      categories: {
        async ensureDefaultsForUser(userId) {
          const hasAny = [...state.categories.values()].some(
            (c) => c.userId === userId
          );
          if (hasAny) return;
          const now = new Date();
          for (const name of DEFAULT_INCOME_CATEGORIES) {
            const id = `cat_${randomUUID()}`;
            state.categories.set(id, {
              id,
              userId,
              name,
              type: "INCOME",
              isDefault: true,
              isArchived: false,
              createdAt: now,
              updatedAt: now
            });
          }
          for (const name of DEFAULT_EXPENSE_CATEGORIES) {
            const id = `cat_${randomUUID()}`;
            state.categories.set(id, {
              id,
              userId,
              name,
              type: "EXPENSE",
              isDefault: true,
              isArchived: false,
              createdAt: now,
              updatedAt: now
            });
          }
        },
        async listByUser(userId, { type, includeArchived = true } = {}) {
          return [...state.categories.values()]
            .filter(
              (c) =>
                c.userId === userId &&
                (!type || c.type === type) &&
                (includeArchived || !c.isArchived)
            )
            .sort((a, b) => a.name.localeCompare(b.name));
        },
        async findByIdForUser(userId, categoryId) {
          const category = state.categories.get(categoryId);
          return category && category.userId === userId
            ? { ...category }
            : null;
        },
        async findByTypeAndNameForUser(userId, type, name) {
          for (const c of state.categories.values()) {
            if (c.userId === userId && c.type === type && c.name === name) {
              return { ...c };
            }
          }
          return null;
        },
        async create({ userId, name, type }) {
          const now = new Date();
          const row = {
            id: `cat_${randomUUID()}`,
            userId,
            name,
            type,
            isDefault: false,
            isArchived: false,
            createdAt: now,
            updatedAt: now
          };
          state.categories.set(row.id, row);
          return { ...row };
        },
        async update(userId, categoryId, data) {
          const existing = state.categories.get(categoryId);
          if (!existing || existing.userId !== userId) return null;
          const updated = { ...existing, ...data, updatedAt: new Date() };
          state.categories.set(updated.id, updated);
          return { ...updated };
        }
      },

      transactions: {
        async listAllActiveForBalance(userId) {
          return [...state.transactions.values()].filter(
            (t) => t.userId === userId && !t.deletedAt
          );
        },
        async listActiveForAccountBalance(userId, accountId) {
          return [...state.transactions.values()].filter(
            (t) =>
              t.userId === userId &&
              !t.deletedAt &&
              (t.accountId === accountId || t.toAccountId === accountId)
          );
        },
        async listByUser(userId, filters = {}) {
          let rows = [...state.transactions.values()].filter(
            (t) => t.userId === userId && !t.deletedAt
          );
          if (filters.type) {
            rows = rows.filter((t) => t.type === filters.type);
          }
          if (filters.categoryId) {
            rows = rows.filter((t) => t.categoryId === filters.categoryId);
          }
          if (filters.accountId) {
            rows = rows.filter(
              (t) =>
                t.accountId === filters.accountId ||
                t.toAccountId === filters.accountId
            );
          }
          if (filters.startDate) {
            rows = rows.filter((t) => t.date >= filters.startDate);
          }
          if (filters.endDate) {
            rows = rows.filter((t) => t.date <= filters.endDate);
          }
          if (filters.search) {
            const needle = filters.search.toLowerCase();
            rows = rows.filter(
              (t) =>
                t.description.toLowerCase().includes(needle) ||
                (t.notes && t.notes.toLowerCase().includes(needle))
            );
          }

          let incomePaise = 0n;
          let expensePaise = 0n;
          for (const row of rows) {
            if (row.type === "INCOME") incomePaise += row.amountPaise;
            if (row.type === "EXPENSE") expensePaise += row.amountPaise;
          }

          const sortBy = filters.sortBy ?? "date";
          const dir = filters.sortOrder === "asc" ? 1 : -1;
          rows.sort((a, b) => {
            if (sortBy === "amountPaise") {
              return a.amountPaise === b.amountPaise
                ? 0
                : a.amountPaise > b.amountPaise
                  ? dir
                  : -dir;
            }
            if (sortBy === "createdAt") {
              return (a.createdAt.getTime() - b.createdAt.getTime()) * dir;
            }
            return a.date.localeCompare(b.date) * dir;
          });

          const totalCount = rows.length;
          const page = filters.page ?? 1;
          const limit = filters.limit ?? 20;
          const sliced = rows.slice((page - 1) * limit, page * limit);

          return {
            items: sliced.map(hydrateTransaction),
            totalCount,
            incomePaise,
            expensePaise
          };
        },
        async listRecentForAccount(userId, accountId, limit = 50) {
          return [...state.transactions.values()]
            .filter(
              (t) =>
                t.userId === userId &&
                !t.deletedAt &&
                (t.accountId === accountId || t.toAccountId === accountId)
            )
            .sort((a, b) => b.date.localeCompare(a.date))
            .slice(0, limit)
            .map(hydrateTransaction);
        },
        async findByIdForUser(userId, transactionId) {
          const tx = state.transactions.get(transactionId);
          if (!tx || tx.userId !== userId || tx.deletedAt) return null;
          return hydrateTransaction(tx);
        },
        async create(data) {
          const now = new Date();
          const row = {
            id: `tx_${randomUUID()}`,
            ...data,
            amountPaise: BigInt(data.amountPaise),
            toAccountId: data.toAccountId ?? null,
            categoryId: data.categoryId ?? null,
            notes: data.notes ?? null,
            deletedAt: null,
            createdAt: now,
            updatedAt: now
          };
          state.transactions.set(row.id, row);
          return hydrateTransaction(row);
        },
        async update(userId, transactionId, data) {
          const existing = state.transactions.get(transactionId);
          if (!existing || existing.userId !== userId || existing.deletedAt) {
            return null;
          }
          const updated = {
            ...existing,
            ...data,
            amountPaise:
              data.amountPaise !== undefined
                ? BigInt(data.amountPaise)
                : existing.amountPaise,
            updatedAt: new Date()
          };
          state.transactions.set(updated.id, updated);
          return hydrateTransaction(updated);
        },
        async softDelete(userId, transactionId) {
          const existing = state.transactions.get(transactionId);
          if (!existing || existing.userId !== userId || existing.deletedAt) {
            return null;
          }
          const deleted = {
            ...existing,
            deletedAt: new Date(),
            updatedAt: new Date()
          };
          state.transactions.set(deleted.id, deleted);
          return hydrateTransaction(deleted);
        }
      },

      dashboard: {
        async getOverviewRaw(userId, { startDate, endDate, recentLimit = 8 }) {
          const accounts = [...state.accounts.values()]
            .filter((a) => a.userId === userId)
            .sort((a, b) => Number(a.isArchived) - Number(b.isArchived));

          const activeTxs = [...state.transactions.values()].filter(
            (t) => t.userId === userId && !t.deletedAt
          );

          const primaryMap = new Map();
          const incomingMap = new Map();

          for (const tx of activeTxs) {
            const pKey = `${tx.accountId}::${tx.type}`;
            if (!primaryMap.has(pKey)) {
              primaryMap.set(pKey, {
                accountId: tx.accountId,
                type: tx.type,
                _sum: { amountPaise: 0n },
                _count: { _all: 0 }
              });
            }
            const pEntry = primaryMap.get(pKey);
            pEntry._sum.amountPaise += tx.amountPaise;
            pEntry._count._all += 1;

            if (tx.type === "TRANSFER" && tx.toAccountId) {
              if (!incomingMap.has(tx.toAccountId)) {
                incomingMap.set(tx.toAccountId, {
                  toAccountId: tx.toAccountId,
                  _sum: { amountPaise: 0n },
                  _count: { _all: 0 }
                });
              }
              const iEntry = incomingMap.get(tx.toAccountId);
              iEntry._sum.amountPaise += tx.amountPaise;
              iEntry._count._all += 1;
            }
          }

          const categories = [...state.categories.values()]
            .filter((c) => c.userId === userId)
            .map(({ id, name, type, isArchived }) => ({
              id,
              name,
              type,
              isArchived
            }));

          const periodTransactions = activeTxs
            .filter((tx) => {
              if (tx.type !== "INCOME" && tx.type !== "EXPENSE") return false;
              if (startDate && tx.date < startDate) return false;
              if (endDate && tx.date > endDate) return false;
              return true;
            })
            .sort((a, b) => a.date.localeCompare(b.date))
            .map(({ type, amountPaise, categoryId, date }) => ({
              type,
              amountPaise,
              categoryId,
              date
            }));

          const recentTransactions = [...activeTxs]
            .sort(
              (a, b) =>
                b.date.localeCompare(a.date) ||
                b.createdAt.getTime() - a.createdAt.getTime()
            )
            .slice(0, recentLimit)
            .map(hydrateTransaction);

          const activeBudgets = [...state.budgets.values()]
            .filter((b) => b.userId === userId && !b.isArchived)
            .sort((a, b) => b.startDate.localeCompare(a.startDate))
            .map(hydrateBudget);

          let budgetExpenses = [];
          if (activeBudgets.length > 0) {
            let minStart = activeBudgets[0].startDate;
            let maxEnd = activeBudgets[0].endDate;
            for (const b of activeBudgets) {
              if (b.startDate < minStart) minStart = b.startDate;
              if (b.endDate > maxEnd) maxEnd = b.endDate;
            }
            budgetExpenses = activeTxs
              .filter(
                (t) =>
                  t.type === "EXPENSE" && t.date >= minStart && t.date <= maxEnd
              )
              .map(({ id, type, amountPaise, categoryId, date }) => ({
                id,
                type,
                amountPaise,
                categoryId,
                date
              }));
          }

          return {
            accounts,
            primaryBalanceGroups: [...primaryMap.values()],
            incomingTransferGroups: [...incomingMap.values()],
            categories,
            periodTransactions,
            recentTransactions,
            totalTransactionCount: activeTxs.length,
            activeBudgets,
            budgetExpenses
          };
        }
      },

      budgets: {
        async listByUser(userId, { includeArchived = true } = {}) {
          return [...state.budgets.values()]
            .filter(
              (b) => b.userId === userId && (includeArchived || !b.isArchived)
            )
            .sort(
              (a, b) =>
                Number(a.isArchived) - Number(b.isArchived) ||
                b.startDate.localeCompare(a.startDate)
            )
            .map(hydrateBudget);
        },
        async findByIdForUser(userId, budgetId) {
          const b = state.budgets.get(budgetId);
          return b && b.userId === userId ? hydrateBudget(b) : null;
        },
        async findOverlappingActive(
          userId,
          { categoryId, startDate, endDate, excludeBudgetId = null }
        ) {
          for (const b of state.budgets.values()) {
            if (b.userId !== userId || b.isArchived) continue;
            if (excludeBudgetId && b.id === excludeBudgetId) continue;
            if ((b.categoryId ?? null) !== (categoryId ?? null)) continue;
            if (b.startDate <= endDate && startDate <= b.endDate) {
              return { ...b };
            }
          }
          return null;
        },
        async listExpensesInRange(
          userId,
          { startDate, endDate, categoryId = null, includeDetails = false }
        ) {
          const rows = [...state.transactions.values()]
            .filter(
              (t) =>
                t.userId === userId &&
                !t.deletedAt &&
                t.type === "EXPENSE" &&
                t.date >= startDate &&
                t.date <= endDate &&
                (!categoryId || t.categoryId === categoryId)
            )
            .sort((a, b) => b.date.localeCompare(a.date));

          if (includeDetails) {
            return rows.map(hydrateTransaction);
          }
          return rows.map(({ id, type, amountPaise, categoryId: cId, date }) => ({
            id,
            type,
            amountPaise,
            categoryId: cId,
            date
          }));
        },
        async create(data) {
          const now = new Date();
          const row = {
            id: `bdg_${randomUUID()}`,
            ...data,
            amountPaise: BigInt(data.amountPaise),
            description: data.description ?? null,
            categoryId: data.categoryId ?? null,
            isArchived: false,
            createdAt: now,
            updatedAt: now
          };
          state.budgets.set(row.id, row);
          return hydrateBudget(row);
        },
        async update(userId, budgetId, data) {
          const existing = state.budgets.get(budgetId);
          if (!existing || existing.userId !== userId) return null;
          const updated = {
            ...existing,
            ...data,
            amountPaise:
              data.amountPaise !== undefined
                ? BigInt(data.amountPaise)
                : existing.amountPaise,
            updatedAt: new Date()
          };
          state.budgets.set(updated.id, updated);
          return hydrateBudget(updated);
        },
        async deleteArchived(userId, budgetId) {
          const existing = state.budgets.get(budgetId);
          if (!existing || existing.userId !== userId || !existing.isArchived) {
            return null;
          }
          state.budgets.delete(budgetId);
          return existing;
        }
      },

      audit: {
        async record(entry) {
          if (failNextAudit) {
            failNextAudit = false;
            throw new Error("Simulated database failure inside transaction");
          }
          const log = {
            id: `aud_${randomUUID()}`,
            ...entry,
            createdAt: new Date()
          };
          state.auditLogs.push(log);
          return log;
        }
      }
    };
  }

  const bundle = makeBundle();

  return {
    ...bundle,
    _state: () => state,
    _failNextAuditOnce() {
      failNextAudit = true;
    },
    async runInTransaction(callback) {
      const snapshot = {
        accounts: cloneMap(state.accounts),
        categories: cloneMap(state.categories),
        transactions: cloneMap(state.transactions),
        budgets: cloneMap(state.budgets),
        auditLogs: [...state.auditLogs]
      };
      try {
        return await callback(makeBundle());
      } catch (error) {
        // Atomic rollback on error!
        state = snapshot;
        throw error;
      }
    }
  };
}
