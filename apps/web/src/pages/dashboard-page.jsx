import { useCallback, useEffect, useState } from "react";
import { APP_NAME, getTodayInIst } from "@my-finance/shared";
import { AlertCircle, RefreshCw } from "lucide-react";
import { AccountsOverviewCard } from "@/components/dashboard/accounts-overview-card.jsx";
import { BudgetOverviewCard } from "@/components/dashboard/budget-overview-card.jsx";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton.jsx";
import { DateRangeFilter } from "@/components/dashboard/date-range-filter.jsx";
import { ExpenseBreakdownChart } from "@/components/dashboard/expense-breakdown-chart.jsx";
import { IncomeExpenseChart } from "@/components/dashboard/income-expense-chart.jsx";
import { RecentTransactionsCard } from "@/components/dashboard/recent-transactions-card.jsx";
import { SummaryCards } from "@/components/dashboard/summary-cards.jsx";
import { WealthPlanningStrip } from "@/components/dashboard/wealth-planning-strip.jsx";
import { TransactionFormDialog } from "@/components/finance/transaction-form-dialog.jsx";
import { ApiStatusCard } from "@/components/system/api-status-card.jsx";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth.js";
import { getRangeSummaryText } from "@/lib/dashboard-helpers.js";
import { listCategories } from "@/services/categories-api.js";
import { fetchDashboardOverview } from "@/services/dashboard-api.js";
import { updateTransaction } from "@/services/transactions-api.js";

function getDefaultCustomRange() {
  const today = getTodayInIst();
  return {
    startDate: `${today.slice(0, 7)}-01`,
    endDate: today
  };
}

export function DashboardPage() {
  const { user, getCsrfToken } = useAuth();
  const [preset, setPreset] = useState("this_month");
  const [customRange, setCustomRange] = useState(getDefaultCustomRange);
  const [overview, setOverview] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  const [categories, setCategories] = useState([]);
  const [editingTx, setEditingTx] = useState(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);

  const isCustomRangeInvalid =
    preset === "custom" &&
    (!customRange.startDate ||
      !customRange.endDate ||
      customRange.startDate > customRange.endDate);

  const customError = isCustomRangeInvalid
    ? "Select a valid start and end date (start must be on or before end)."
    : "";

  useEffect(() => {
    if (isCustomRangeInvalid) {
      return undefined;
    }

    const controller = new AbortController();
    fetchDashboardOverview(
      {
        preset,
        ...(preset === "custom" ? customRange : {})
      },
      controller.signal
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setError("");
        setOverview(data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load dashboard overview."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [preset, customRange, isCustomRangeInvalid, refreshTick]);

  const handlePresetChange = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset !== "custom") {
      setIsLoading(true);
    }
  };

  const handleCustomChange = (nextRange) => {
    setCustomRange(nextRange);
    if (
      nextRange.startDate &&
      nextRange.endDate &&
      nextRange.startDate <= nextRange.endDate
    ) {
      setIsLoading(true);
    }
  };

  const handleRetry = () => {
    setIsLoading(true);
    setError("");
    setRefreshTick((prev) => prev + 1);
  };

  const handleSelectTransaction = useCallback(async (tx) => {
    try {
      const loadedCategories = await listCategories({ includeArchived: true });
      setCategories(loadedCategories);
    } catch {
      // Allow dialog to open even if categories fail; backend will still validate.
    }
    setEditingTx(tx);
    setEditDialogOpen(true);
  }, []);

  const handleUpdateTransaction = async (payload) => {
    if (!editingTx) return;
    const token = await getCsrfToken();
    await updateTransaction(editingTx.id, payload, token);
    setRefreshTick((prev) => prev + 1);
  };

  const rangeLabel = getRangeSummaryText(overview?.range);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Welcome{user?.name ? `, ${user.name}` : ` to ${APP_NAME}`}
          </h2>
          <p className="text-sm text-muted-foreground">
            Live overview of your accounts, cash flow, and recent transactions.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRetry}
          disabled={isLoading}
        >
          <RefreshCw
            className={isLoading ? "animate-spin" : undefined}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      <DateRangeFilter
        preset={preset}
        startDate={customRange.startDate}
        endDate={customRange.endDate}
        onPresetChange={handlePresetChange}
        onCustomChange={handleCustomChange}
        customError={customError}
      />

      {error && (
        <Card className="border-red-200 bg-red-50/70 dark:border-red-900/70 dark:bg-red-950/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="flex items-start gap-2 text-sm text-red-800 dark:text-red-200">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
                aria-hidden="true"
              />
              <div>
                <p className="font-medium">Could not load dashboard data</p>
                <p className="text-red-700 dark:text-red-300">{error}</p>
              </div>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={handleRetry}>
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {isLoading && !overview ? (
        <DashboardSkeleton />
      ) : overview ? (
        <>
          <SummaryCards summary={overview.summary} rangeLabel={rangeLabel} />

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="min-w-0 lg:col-span-2">
              <IncomeExpenseChart
                monthlySeries={overview.monthlySeries}
                rangeLabel={rangeLabel}
              />
            </div>
            <ExpenseBreakdownChart
              expenseBreakdown={overview.expenseBreakdown}
              totalExpensePaise={overview.summary.totalExpensePaise}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="min-w-0 lg:col-span-2">
              <RecentTransactionsCard
                transactions={overview.recentTransactions}
                onSelectTransaction={handleSelectTransaction}
              />
            </div>
            <AccountsOverviewCard
              accounts={overview.accounts}
              summary={overview.summary}
            />
          </div>

          <BudgetOverviewCard budgetOverview={overview.budgetOverview} />

          <WealthPlanningStrip refreshKey={refreshTick} />
        </>
      ) : null}

      <ApiStatusCard />

      <TransactionFormDialog
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        accounts={overview?.accounts ?? []}
        categories={categories}
        transaction={editingTx}
        initialType={editingTx?.type ?? "EXPENSE"}
        onSubmit={handleUpdateTransaction}
      />
    </div>
  );
}
