import { formatPaiseToInr } from "@my-finance/shared";
import { ArrowUpRight, Target } from "lucide-react";
import { Link } from "react-router-dom";
import { BudgetProgressBar } from "@/components/budgets/budget-progress-bar.jsx";
import { BudgetStatusBadge } from "@/components/budgets/budget-status-badge.jsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";

export function BudgetOverviewCard({ budgetOverview }) {
  if (!budgetOverview) return null;

  const { summary, items } = budgetOverview;
  const visibleItems = items.slice(0, 4);

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
        <div>
          <CardTitle>Budget Overview</CardTitle>
          <CardDescription>
            {summary.activeCount === 0
              ? "Active spending limits and alerts"
              : `${formatPaiseToInr(summary.totalSpentPaise)} spent of ${formatPaiseToInr(summary.totalBudgetedPaise)} budgeted`}
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {summary.exceededCount > 0 && (
            <Badge variant="destructive">
              {summary.exceededCount} Exceeded
            </Badge>
          )}
          {summary.nearLimitCount > 0 && (
            <Badge
              variant="outline"
              className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200"
            >
              {summary.nearLimitCount} Near Limit
            </Badge>
          )}
          <Button asChild variant="outline" size="sm">
            <Link to="/budgets">
              Manage budgets
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {visibleItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Target className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                No active budgets
              </p>
              <p className="max-w-sm text-xs text-muted-foreground">
                Set an overall or category-specific budget to track spending
                progress and receive near-limit alerts.
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to="/budgets">Create Budget</Link>
            </Button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visibleItems.map((budget) => (
              <div
                key={budget.id}
                className="space-y-2 rounded-lg border border-border bg-muted/20 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {budget.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {budget.category ? budget.category.name : "All expenses"}
                      {" · "}
                      {budget.startDate} to {budget.endDate}
                    </p>
                  </div>
                  <BudgetStatusBadge status={budget.status} />
                </div>
                <BudgetProgressBar
                  percent={budget.progressBarPercent}
                  status={budget.status}
                  label={`${budget.name} spending progress`}
                />
                <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                  <span className="text-foreground">
                    {formatPaiseToInr(budget.spentPaise)}{" "}
                    <span className="text-muted-foreground">
                      / {formatPaiseToInr(budget.amountPaise)}
                    </span>
                  </span>
                  <span className="text-muted-foreground">
                    {budget.percentageSpentDisplay}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
