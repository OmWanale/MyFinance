import { useCallback, useEffect, useState } from "react";
import { BUDGET_PERIOD_LABELS, formatPaiseToInr } from "@my-finance/shared";
import {
  AlertCircle,
  Archive,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Target,
  Trash2
} from "lucide-react";
import { BudgetDetailView } from "@/components/budgets/budget-detail-view.jsx";
import { BudgetFormDialog } from "@/components/budgets/budget-form-dialog.jsx";
import { BudgetProgressBar } from "@/components/budgets/budget-progress-bar.jsx";
import { BudgetStatusBadge } from "@/components/budgets/budget-status-badge.jsx";
import { ConfirmDialog } from "@/components/finance/confirm-dialog.jsx";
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
import { getBudgetStatusMeta } from "@/lib/budget-helpers.js";
import {
  archiveBudget,
  createBudget,
  deleteArchivedBudget,
  getBudgetDetails,
  listBudgets,
  updateBudget
} from "@/services/budgets-api.js";
import { listCategories } from "@/services/categories-api.js";

const EMPTY_SUMMARY = {
  activeCount: 0,
  archivedCount: 0,
  onTrackCount: 0,
  nearLimitCount: 0,
  exceededCount: 0,
  hasActiveOverall: false,
  totalBudgetedPaise: "0",
  categoryAllocatedPaise: "0",
  totalSpentPaise: "0",
  totalRemainingPaise: "0"
};

export function BudgetsPage() {
  const { getCsrfToken } = useAuth();
  const [budgets, setBudgets] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [categories, setCategories] = useState([]);
  const [showArchived, setShowArchived] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState(null);
  const [archivingBudget, setArchivingBudget] = useState(null);
  const [deletingBudget, setDeletingBudget] = useState(null);
  const [isMutating, setIsMutating] = useState(false);

  const [selectedBudgetId, setSelectedBudgetId] = useState(null);
  const [budgetDetail, setBudgetDetail] = useState(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  const refreshBudgets = useCallback(
    async (signal) => {
      const data = await listBudgets({ includeArchived: showArchived, signal });
      if (signal?.aborted) return;
      setBudgets(data.items);
      setSummary(data.summary);
    },
    [showArchived]
  );

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      listBudgets({ includeArchived: showArchived, signal: controller.signal }),
      listCategories({ includeArchived: true, signal: controller.signal })
    ])
      .then(([budgetData, categoryItems]) => {
        if (controller.signal.aborted) return;
        setError("");
        setBudgets(budgetData.items);
        setSummary(budgetData.summary);
        setCategories(categoryItems);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load budgets.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [showArchived]);

  useEffect(() => {
    if (!selectedBudgetId) return undefined;
    const controller = new AbortController();
    getBudgetDetails(selectedBudgetId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setBudgetDetail(data);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load budget details."
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsDetailLoading(false);
        }
      });
    return () => controller.abort();
  }, [selectedBudgetId]);

  const handleSaveBudget = async (payload) => {
    const token = await getCsrfToken();
    if (editingBudget) {
      await updateBudget(editingBudget.id, payload, token);
    } else {
      await createBudget(payload, token);
    }
    await refreshBudgets();
    if (selectedBudgetId && editingBudget?.id === selectedBudgetId) {
      const updated = await getBudgetDetails(selectedBudgetId);
      setBudgetDetail(updated);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archivingBudget) return;
    setIsMutating(true);
    try {
      const token = await getCsrfToken();
      await archiveBudget(archivingBudget.id, token);
      setArchivingBudget(null);
      await refreshBudgets();
      if (selectedBudgetId === archivingBudget.id) {
        const updated = await getBudgetDetails(selectedBudgetId);
        setBudgetDetail(updated);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to archive budget."
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleRestore = async (budget) => {
    setError("");
    try {
      const token = await getCsrfToken();
      await updateBudget(budget.id, { isArchived: false }, token);
      await refreshBudgets();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to restore budget."
      );
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!deletingBudget) return;
    setIsMutating(true);
    try {
      const token = await getCsrfToken();
      await deleteArchivedBudget(deletingBudget.id, token);
      setDeletingBudget(null);
      if (selectedBudgetId === deletingBudget.id) {
        setSelectedBudgetId(null);
        setBudgetDetail(null);
      }
      await refreshBudgets();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete budget."
      );
    } finally {
      setIsMutating(false);
    }
  };

  if (selectedBudgetId) {
    return (
      <>
        {isDetailLoading || !budgetDetail ? (
          <Card>
            <CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading budget details...
            </CardContent>
          </Card>
        ) : (
          <BudgetDetailView
            detail={budgetDetail}
            onBack={() => {
              setSelectedBudgetId(null);
              setBudgetDetail(null);
            }}
            onEdit={(budget) => {
              setEditingBudget(budget);
              setFormOpen(true);
            }}
          />
        )}

        <BudgetFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          budget={editingBudget}
          categories={categories}
          onSubmit={handleSaveBudget}
        />
      </>
    );
  }

  const totalRemainingNegative = BigInt(summary.totalRemainingPaise) < 0n;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Budgets
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Plan overall or category-specific spending limits. Only expense
            transactions count toward budgets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
              setEditingBudget(null);
              setFormOpen(true);
            }}
          >
            <Plus aria-hidden="true" />
            New Budget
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Budgeted</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              {formatPaiseToInr(summary.totalBudgetedPaise)}
            </CardTitle>
            {summary.hasActiveOverall &&
              BigInt(summary.categoryAllocatedPaise) > 0n && (
                <p className="text-[11px] text-muted-foreground">
                  {formatPaiseToInr(summary.categoryAllocatedPaise)} in category
                  budgets
                </p>
              )}
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Spent</CardDescription>
            <CardTitle className="text-xl tabular-nums text-red-700">
              {formatPaiseToInr(summary.totalSpentPaise)}
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Deduplicated expenses
            </p>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Remaining</CardDescription>
            <CardTitle
              className={`text-xl tabular-nums ${totalRemainingNegative ? "text-red-700" : "text-foreground"}`}
            >
              {formatPaiseToInr(summary.totalRemainingPaise)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Budgets</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              {summary.activeCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Exceeded Budgets</CardDescription>
            <CardTitle
              className={`text-xl tabular-nums ${summary.exceededCount > 0 ? "text-red-700" : "text-foreground"}`}
            >
              {summary.exceededCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading budgets...
          </CardContent>
        </Card>
      ) : budgets.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="items-center text-center">
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Target className="h-5 w-5" aria-hidden="true" />
            </div>
            <CardTitle>No budgets yet</CardTitle>
            <CardDescription className="max-w-md">
              Create your first monthly, weekly, quarterly, yearly, or custom
              budget to track expenses and avoid overspending.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center pb-6">
            <Button
              type="button"
              onClick={() => {
                setEditingBudget(null);
                setFormOpen(true);
              }}
            >
              <Plus aria-hidden="true" />
              Create your first budget
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {budgets.map((budget) => {
            const meta = getBudgetStatusMeta(budget.status);
            const isExceeded = budget.status === "EXCEEDED";
            return (
              <Card
                key={budget.id}
                className={budget.isArchived ? "opacity-75" : undefined}
              >
                <CardHeader className="space-y-2 pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="truncate">{budget.name}</CardTitle>
                      <CardDescription className="mt-1">
                        {BUDGET_PERIOD_LABELS[budget.period]} &middot;{" "}
                        {budget.category ? budget.category.name : "All expenses"}
                      </CardDescription>
                    </div>
                    <BudgetStatusBadge status={budget.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>
                      {budget.startDate} to {budget.endDate}
                    </span>
                    {budget.isArchived && (
                      <Badge variant="secondary" className="text-[10px]">
                        Archived
                      </Badge>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                      <span className="text-lg font-semibold text-foreground">
                        {formatPaiseToInr(budget.spentPaise)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        of {formatPaiseToInr(budget.amountPaise)}
                      </span>
                    </div>
                    <BudgetProgressBar
                      percent={budget.progressBarPercent}
                      status={budget.status}
                      label={`${budget.name} spending progress`}
                    />
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <span className={meta.textClass}>
                        {isExceeded
                          ? `Over by ${formatPaiseToInr(budget.overspentPaise)}`
                          : `${formatPaiseToInr(budget.remainingPaise)} left`}
                      </span>
                      <span className="text-muted-foreground">
                        {budget.percentageSpentDisplay}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setIsDetailLoading(true);
                        setBudgetDetail(null);
                        setSelectedBudgetId(budget.id);
                      }}
                    >
                      Details
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingBudget(budget);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </Button>
                    {budget.isArchived ? (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRestore(budget)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Restore
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeletingBudget(budget)}
                        >
                          <Trash2
                            className="h-3.5 w-3.5 text-destructive"
                            aria-hidden="true"
                          />
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setArchivingBudget(budget)}
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <BudgetFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        budget={editingBudget}
        categories={categories}
        onSubmit={handleSaveBudget}
      />

      <ConfirmDialog
        open={Boolean(archivingBudget)}
        onOpenChange={(open) => {
          if (!open) setArchivingBudget(null);
        }}
        title="Archive budget?"
        description={
          archivingBudget
            ? `Archiving "${archivingBudget.name}" preserves all financial transactions and historical records.`
            : ""
        }
        confirmLabel="Archive budget"
        confirmVariant="default"
        isLoading={isMutating}
        onConfirm={handleConfirmArchive}
      />

      <ConfirmDialog
        open={Boolean(deletingBudget)}
        onOpenChange={(open) => {
          if (!open) setDeletingBudget(null);
        }}
        title="Permanently delete archived budget?"
        description={
          deletingBudget
            ? `This removes the archived budget "${deletingBudget.name}". Your underlying expense transactions will not be modified or deleted.`
            : ""
        }
        confirmLabel="Delete budget"
        isLoading={isMutating}
        onConfirm={handleConfirmPermanentDelete}
      />
    </div>
  );
}
