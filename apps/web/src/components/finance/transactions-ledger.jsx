import { useCallback, useEffect, useState } from "react";
import {
  TRANSACTION_TYPES,
  TRANSACTION_TYPE_LABELS,
  formatPaiseToInr
} from "@my-finance/shared";
import {
  AlertCircle,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  Search,
  Tags
} from "lucide-react";
import { CategoryManagerDialog } from "@/components/finance/category-manager-dialog.jsx";
import { ConfirmDialog } from "@/components/finance/confirm-dialog.jsx";
import { TransactionFormDialog } from "@/components/finance/transaction-form-dialog.jsx";
import { TransactionTable } from "@/components/finance/transaction-table.jsx";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth.js";
import { getActiveLocalRepos, readOfflineAccounts } from "@/lib/local-db/index.js";
import { listAccounts } from "@/services/accounts-api.js";
import { listCategories } from "@/services/categories-api.js";
import {
  createTransaction,
  deleteTransaction,
  listTransactions,
  updateTransaction
} from "@/services/transactions-api.js";

export function TransactionsLedger({
  title,
  description,
  fixedType = null,
  defaultFormType = "EXPENSE",
  defaultCategoryType = "EXPENSE"
}) {
  const { csrfToken } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [totals, setTotals] = useState({ incomePaise: "0", expensePaise: "0" });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    totalCount: 0,
    totalPages: 1
  });

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState(fixedType ?? "");
  const [accountFilter, setAccountFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortBy, setSortBy] = useState("date");
  const [sortOrder, setSortOrder] = useState("desc");
  const [page, setPage] = useState(1);

  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(true);
  const [error, setError] = useState("");

  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [txDialogType, setTxDialogType] = useState(defaultFormType);
  const [editingTx, setEditingTx] = useState(null);
  const [deletingTx, setDeletingTx] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);

  const refreshMetadata = useCallback(async (signal) => {
    const [accountsData, categoriesData] = await Promise.all([
      listAccounts({ includeArchived: true, signal }),
      listCategories({ includeArchived: true, signal })
    ]);
    if (signal?.aborted) return;
    setAccounts(accountsData.items);
    setCategories(categoriesData);
  }, []);

  const refreshTransactions = useCallback(
    async (signal) => {
      try {
        setError("");
        const data = await listTransactions(
          {
            search: search.trim() || undefined,
            type: fixedType ?? (typeFilter || undefined),
            accountId: accountFilter || undefined,
            categoryId: categoryFilter || undefined,
            startDate: startDate || undefined,
            endDate: endDate || undefined,
            sortBy,
            sortOrder,
            page,
            limit: 20
          },
          signal
        );
        if (signal?.aborted) return;
        setTransactions(data.items);
        setPagination(data.pagination);
        setTotals(data.totals);
      } catch (err) {
        if (signal?.aborted) return;
        setError(
          err instanceof Error ? err.message : "Failed to load transactions."
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [
      search,
      fixedType,
      typeFilter,
      accountFilter,
      categoryFilter,
      startDate,
      endDate,
      sortBy,
      sortOrder,
      page
    ]
  );

  useEffect(() => {
    const controller = new AbortController();

    // Hydrate accounts from local Dexie immediately so Add Expense/Income/Transfer
    // buttons unlock in milliseconds instead of waiting for a slow server round trip.
    const repos = getActiveLocalRepos();
    if (repos) {
      readOfflineAccounts(repos)
        .then((localAcc) => {
          if (!controller.signal.aborted && Array.isArray(localAcc?.items) && localAcc.items.length > 0) {
            setAccounts((prev) => (prev.length > 0 ? prev : localAcc.items));
            setIsLoadingAccounts(false);
          }
        })
        .catch(() => {});
    }

    Promise.all([
      listAccounts({ includeArchived: true, signal: controller.signal }),
      listCategories({ includeArchived: true, signal: controller.signal })
    ])
      .then(([accountsData, categoriesData]) => {
        if (controller.signal.aborted) return;
        setAccounts(accountsData.items);
        setCategories(categoriesData);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load accounts or categories."
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingAccounts(false);
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    listTransactions(
      {
        search: search.trim() || undefined,
        type: fixedType ?? (typeFilter || undefined),
        accountId: accountFilter || undefined,
        categoryId: categoryFilter || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        sortBy,
        sortOrder,
        page,
        limit: 20
      },
      controller.signal
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setError("");
        setTransactions(data.items);
        setPagination(data.pagination);
        setTotals(data.totals);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error ? err.message : "Failed to load transactions."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });
    return () => controller.abort();
  }, [
    search,
    fixedType,
    typeFilter,
    accountFilter,
    categoryFilter,
    startDate,
    endDate,
    sortBy,
    sortOrder,
    page
  ]);

  const handleSaveTransaction = async (payload) => {
    if (editingTx) {
      await updateTransaction(editingTx.id, payload, csrfToken);
    } else {
      await createTransaction(payload, csrfToken);
    }
    // Refresh asynchronously from local-first layer without locking the form dialog.
    void Promise.all([refreshTransactions(), refreshMetadata()]);
  };

  const handleConfirmDelete = async () => {
    if (!deletingTx) return;
    setIsDeleting(true);
    try {
      await deleteTransaction(deletingTx.id, csrfToken);
      setDeletingTx(null);
      await Promise.all([refreshTransactions(), refreshMetadata()]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete transaction."
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const openCreateDialog = (nextType) => {
    setEditingTx(null);
    setTxDialogType(nextType);
    setTxDialogOpen(true);
  };

  const availableCategoryFilters = fixedType
    ? categories.filter((c) => c.type === fixedType)
    : categories;

  const activeAccountCount = accounts.filter((a) => !a.isArchived).length;
  const hasActiveAccounts = activeAccountCount > 0;
  // Never keep action buttons stuck disabled while initial metadata is still loading.
  const disableSingleAccountAction = !isLoadingAccounts && !hasActiveAccounts;
  const disableTransferAction = !isLoadingAccounts && activeAccountCount < 2;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCategoryDialogOpen(true)}
          >
            <Tags aria-hidden="true" />
            Categories
          </Button>
          {fixedType ? (
            <Button
              type="button"
              onClick={() => openCreateDialog(fixedType)}
              disabled={disableSingleAccountAction}
            >
              <Plus aria-hidden="true" />
              Add {TRANSACTION_TYPE_LABELS[fixedType]}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => openCreateDialog("TRANSFER")}
                disabled={disableTransferAction}
              >
                <ArrowLeftRight aria-hidden="true" />
                Transfer
              </Button>
              <Button
                type="button"
                onClick={() => openCreateDialog("EXPENSE")}
                disabled={disableSingleAccountAction}
              >
                <Plus aria-hidden="true" />
                Add Transaction
              </Button>
            </>
          )}
        </div>
      </div>

      {!isLoading && !isLoadingAccounts && !hasActiveAccounts && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          Create an active account on the <strong>Accounts</strong> page before
          recording transactions.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {fixedType !== "EXPENSE" && (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total Income (Filtered)</CardDescription>
              <CardTitle className="text-2xl tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatPaiseToInr(totals.incomePaise)}
              </CardTitle>
            </CardHeader>
          </Card>
        )}
        {fixedType !== "INCOME" && (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total Expenses (Filtered)</CardDescription>
              <CardTitle className="text-2xl tabular-nums text-red-700 dark:text-red-400">
                {formatPaiseToInr(totals.expensePaise)}
              </CardTitle>
            </CardHeader>
          </Card>
        )}
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Matching Records</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {pagination.totalCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-3 xl:grid-cols-6">
          <div className="relative min-w-0 sm:col-span-2 lg:col-span-3 xl:col-span-2">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              placeholder="Search description or notes..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className="pl-8"
              aria-label="Search transactions"
            />
          </div>

          {!fixedType && (
            <Select
              aria-label="Filter by type"
              value={typeFilter}
              onChange={(event) => {
                setTypeFilter(event.target.value);
                setCategoryFilter("");
                setPage(1);
              }}
            >
              <option value="">All types</option>
              {TRANSACTION_TYPES.map((option) => (
                <option key={option} value={option}>
                  {TRANSACTION_TYPE_LABELS[option]}
                </option>
              ))}
            </Select>
          )}

          <Select
            aria-label="Filter by account"
            value={accountFilter}
            onChange={(event) => {
              setAccountFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All accounts</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(event) => {
              setCategoryFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All categories</option>
            {availableCategoryFilters.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Sort transactions"
            value={`${sortBy}:${sortOrder}`}
            onChange={(event) => {
              const [nextSortBy, nextSortOrder] = event.target.value.split(":");
              setSortBy(nextSortBy);
              setSortOrder(nextSortOrder);
              setPage(1);
            }}
          >
            <option value="date:desc">Newest first</option>
            <option value="date:asc">Oldest first</option>
            <option value="amountPaise:desc">Highest amount</option>
            <option value="amountPaise:asc">Lowest amount</option>
          </Select>

          <div className="flex min-w-0 flex-col gap-2 sm:col-span-2 sm:flex-row sm:items-center lg:col-span-2">
            <Input
              type="date"
              aria-label="Start date"
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                setPage(1);
              }}
              className="min-w-0"
            />
            <span className="hidden text-xs text-muted-foreground sm:inline">
              to
            </span>
            <Input
              type="date"
              aria-label="End date"
              value={endDate}
              onChange={(event) => {
                setEndDate(event.target.value);
                setPage(1);
              }}
              className="min-w-0"
            />
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading transactions...
          </CardContent>
        </Card>
      ) : transactions.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="items-center text-center">
            <CardTitle>No transactions found</CardTitle>
            <CardDescription className="max-w-md">
              {pagination.totalCount === 0 && !search && !startDate && !endDate
                ? "Record your first entry to see live balances and transaction history."
                : "Try adjusting your search or filter criteria."}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="space-y-4">
          <TransactionTable
            transactions={transactions}
            onEdit={(tx) => {
              setEditingTx(tx);
              setTxDialogType(tx.type);
              setTxDialogOpen(true);
            }}
            onDelete={(tx) => setDeletingTx(tx)}
          />

          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              Page {pagination.page} of {pagination.totalPages} (
              {pagination.totalCount} total)
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pagination.page <= 1}
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              >
                <ChevronLeft aria-hidden="true" />
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((prev) => prev + 1)}
              >
                Next
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      )}

      <TransactionFormDialog
        open={txDialogOpen}
        onOpenChange={setTxDialogOpen}
        accounts={accounts}
        categories={categories}
        transaction={editingTx}
        initialType={txDialogType}
        lockType={Boolean(fixedType)}
        onSubmit={handleSaveTransaction}
      />

      <CategoryManagerDialog
        open={categoryDialogOpen}
        onOpenChange={setCategoryDialogOpen}
        categories={categories}
        defaultType={defaultCategoryType}
        onCategoriesChanged={refreshMetadata}
      />

      <ConfirmDialog
        open={Boolean(deletingTx)}
        onOpenChange={(open) => {
          if (!open) setDeletingTx(null);
        }}
        title="Delete transaction?"
        description={
          deletingTx
            ? `This will safely reverse "${deletingTx.description}" (${formatPaiseToInr(deletingTx.amountPaise)}) from affected account balances and preserve an audit record.`
            : ""
        }
        confirmLabel="Delete & reverse"
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
