import { useCallback, useEffect, useState } from "react";
import { ACCOUNT_TYPE_LABELS, formatPaiseToInr } from "@my-finance/shared";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Wallet
} from "lucide-react";
import { AccountFormDialog } from "@/components/finance/account-form-dialog.jsx";
import { ConfirmDialog } from "@/components/finance/confirm-dialog.jsx";
import { TransactionTable } from "@/components/finance/transaction-table.jsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth.js";
import {
  archiveAccount,
  createAccount,
  getAccountDetails,
  listAccounts,
  updateAccount
} from "@/services/accounts-api.js";

export function AccountsPage() {
  const { getCsrfToken } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [summary, setSummary] = useState({
    activeCount: 0,
    archivedCount: 0,
    totalBalancePaise: "0"
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [showArchived, setShowArchived] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState(null);
  const [archivingAccount, setArchivingAccount] = useState(null);
  const [isArchiving, setIsArchiving] = useState(false);

  const [selectedAccountId, setSelectedAccountId] = useState(null);
  const [accountDetail, setAccountDetail] = useState(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  const refreshAccounts = useCallback(
    async (signal) => {
      try {
        setError("");
        const data = await listAccounts({
          includeArchived: showArchived,
          signal
        });
        if (signal?.aborted) return;
        setAccounts(data.items);
        setSummary(data.summary);
      } catch (err) {
        if (signal?.aborted) return;
        setError(
          err instanceof Error ? err.message : "Failed to load accounts."
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [showArchived]
  );

  useEffect(() => {
    const controller = new AbortController();
    listAccounts({ includeArchived: showArchived, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setError("");
        setAccounts(data.items);
        setSummary(data.summary);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error ? err.message : "Failed to load accounts."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });
    return () => controller.abort();
  }, [showArchived]);

  useEffect(() => {
    if (!selectedAccountId) {
      return undefined;
    }
    const controller = new AbortController();
    getAccountDetails(selectedAccountId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setAccountDetail(data);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load account details."
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsDetailLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedAccountId]);

  const handleSelectAccount = (accountId) => {
    setIsDetailLoading(true);
    setAccountDetail(null);
    setSelectedAccountId(accountId);
  };

  const handleSaveAccount = async (payload) => {
    const token = await getCsrfToken();
    if (editingAccount) {
      await updateAccount(editingAccount.id, payload, token);
    } else {
      await createAccount(payload, token);
    }
    await refreshAccounts();
    if (selectedAccountId && editingAccount?.id === selectedAccountId) {
      const updated = await getAccountDetails(selectedAccountId);
      setAccountDetail(updated);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archivingAccount) return;
    setIsArchiving(true);
    try {
      const token = await getCsrfToken();
      await archiveAccount(archivingAccount.id, token);
      setArchivingAccount(null);
      await refreshAccounts();
      if (selectedAccountId === archivingAccount.id) {
        const updated = await getAccountDetails(selectedAccountId);
        setAccountDetail(updated);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to archive account."
      );
    } finally {
      setIsArchiving(false);
    }
  };

  const handleRestore = async (account) => {
    try {
      const token = await getCsrfToken();
      await updateAccount(account.id, { isArchived: false }, token);
      await refreshAccounts();
      if (selectedAccountId === account.id) {
        const updated = await getAccountDetails(selectedAccountId);
        setAccountDetail(updated);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to restore account."
      );
    }
  };

  if (selectedAccountId) {
    const detailAccount = accountDetail?.account;
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSelectedAccountId(null);
              setAccountDetail(null);
            }}
          >
            <ArrowLeft aria-hidden="true" />
            Back to Accounts
          </Button>
          {detailAccount && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingAccount(detailAccount);
                  setFormOpen(true);
                }}
              >
                <Pencil aria-hidden="true" />
                Edit Account
              </Button>
            </div>
          )}
        </div>

        {isDetailLoading || !detailAccount ? (
          <Card>
            <CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading account details...
            </CardContent>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-xl">
                      {detailAccount.name}
                    </CardTitle>
                    <Badge variant="outline">
                      {ACCOUNT_TYPE_LABELS[detailAccount.type]}
                    </Badge>
                    {detailAccount.isArchived && (
                      <Badge variant="secondary">Archived</Badge>
                    )}
                  </div>
                  <CardDescription className="mt-1">
                    Created {detailAccount.createdAt.slice(0, 10)}
                  </CardDescription>
                </div>
                <div className="text-right">
                  <p className="text-xs font-medium text-muted-foreground">
                    Current Balance
                  </p>
                  <p className="mt-0.5 text-2xl font-semibold tabular-nums text-foreground">
                    {formatPaiseToInr(detailAccount.currentBalancePaise)}
                  </p>
                </div>
              </CardHeader>
              <CardContent>
                <dl className="grid gap-4 rounded-lg border border-border bg-muted/30 p-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
                  <div>
                    <dt className="text-xs text-muted-foreground">Opening</dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {formatPaiseToInr(detailAccount.openingBalancePaise)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Income</dt>
                    <dd className="mt-1 font-medium tabular-nums text-emerald-700">
                      +{formatPaiseToInr(detailAccount.incomePaise ?? "0")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Expenses</dt>
                    <dd className="mt-1 font-medium tabular-nums text-red-700">
                      -{formatPaiseToInr(detailAccount.expensePaise ?? "0")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Transfers In
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {formatPaiseToInr(detailAccount.transferInPaise ?? "0")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Transfers Out
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {formatPaiseToInr(detailAccount.transferOutPaise ?? "0")}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>

            <div className="space-y-3">
              <h3 className="text-base font-semibold text-foreground">
                Account Transaction History
              </h3>
              {accountDetail.transactions.length === 0 ? (
                <Card className="border-dashed">
                  <CardContent className="py-10 text-center text-sm text-muted-foreground">
                    No transactions recorded for this account yet.
                  </CardContent>
                </Card>
              ) : (
                <TransactionTable
                  transactions={accountDetail.transactions}
                  showActions={false}
                />
              )}
            </div>
          </>
        )}

        <AccountFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          account={editingAccount}
          onSubmit={handleSaveAccount}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Accounts
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage cash, bank, savings, and other accounts. Balances are derived
            from integer-paise transactions.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowArchived((prev) => !prev)}
          >
            {showArchived ? "Hide Archived" : "Show Archived"}
          </Button>
          <Button
            type="button"
            onClick={() => {
              setEditingAccount(null);
              setFormOpen(true);
            }}
          >
            <Plus aria-hidden="true" />
            New Account
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Active Balance</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatPaiseToInr(summary.totalBalancePaise)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Accounts</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {summary.activeCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Archived Accounts</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {summary.archivedCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading accounts...
          </CardContent>
        </Card>
      ) : accounts.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="items-center text-center">
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </div>
            <CardTitle>No accounts yet</CardTitle>
            <CardDescription className="max-w-md">
              Create your first cash, bank, or savings account to start tracking
              income, expenses, and transfers.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center pb-6">
            <Button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setFormOpen(true);
              }}
            >
              <Plus aria-hidden="true" />
              Create your first account
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {accounts.map((account) => (
            <Card
              key={account.id}
              className={account.isArchived ? "opacity-75" : undefined}
            >
              <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-3">
                <div className="min-w-0">
                  <CardTitle className="truncate">{account.name}</CardTitle>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <Badge variant="outline">
                      {ACCOUNT_TYPE_LABELS[account.type]}
                    </Badge>
                    {account.isArchived && (
                      <Badge variant="secondary">Archived</Badge>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-xs text-muted-foreground">
                    Current balance
                  </p>
                  <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">
                    {formatPaiseToInr(account.currentBalancePaise)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Opening: {formatPaiseToInr(account.openingBalancePaise)}
                    {" · "}
                    {account.transactionCount ?? 0} tx
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleSelectAccount(account.id)}
                  >
                    Details
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditingAccount(account);
                      setFormOpen(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </Button>
                  {account.isArchived ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRestore(account)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Restore
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setArchivingAccount(account)}
                    >
                      <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                      Archive
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <AccountFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        account={editingAccount}
        onSubmit={handleSaveAccount}
      />

      <ConfirmDialog
        open={Boolean(archivingAccount)}
        onOpenChange={(open) => {
          if (!open) setArchivingAccount(null);
        }}
        title="Archive account?"
        description={
          archivingAccount
            ? `Archiving "${archivingAccount.name}" prevents new transactions while preserving all historical records and balances.`
            : ""
        }
        confirmLabel="Archive account"
        confirmVariant="default"
        isLoading={isArchiving}
        onConfirm={handleConfirmArchive}
      />
    </div>
  );
}
