import {
  BUDGET_PERIOD_LABELS,
  formatBasisPointsAsPercent,
  formatPaiseToInr
} from "@my-finance/shared";
import { ArrowLeft, ArrowUpRight, Pencil } from "lucide-react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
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
import {
  buildBudgetTimelineChartData,
  getBudgetStatusMeta
} from "@/lib/budget-helpers.js";
import { formatCompactInrTick } from "@/lib/dashboard-helpers.js";
import { BudgetProgressBar } from "./budget-progress-bar.jsx";
import { BudgetStatusBadge } from "./budget-status-badge.jsx";

function TimelineTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div className="rounded-lg border border-border bg-card p-3 text-xs shadow-lg">
      <p className="font-semibold text-foreground">{label}</p>
      <p className="mt-1 tabular-nums text-red-700">
        Spent: {formatPaiseToInr(row.spentPaise)}
      </p>
      <p className="mt-0.5 tabular-nums text-muted-foreground">
        Cumulative: {formatPaiseToInr(row.cumulativePaise)}
      </p>
    </div>
  );
}

export function BudgetDetailView({ detail, onBack, onEdit }) {
  const { budget, transactions, categoryBreakdown, spendingTimeline } = detail;
  const meta = getBudgetStatusMeta(budget.status);
  const timelineData = buildBudgetTimelineChartData(spendingTimeline);
  const isExceeded = budget.status === "EXCEEDED";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          Back to Budgets
        </Button>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link
              to={`/expenses`}
            >
              View Expenses
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
          <Button type="button" size="sm" onClick={() => onEdit(budget)}>
            <Pencil aria-hidden="true" />
            Edit Budget
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-xl">{budget.name}</CardTitle>
                <BudgetStatusBadge status={budget.status} />
                {budget.isArchived && (
                  <Badge variant="secondary">Archived</Badge>
                )}
              </div>
              <CardDescription>
                {BUDGET_PERIOD_LABELS[budget.period]} &middot;{" "}
                {budget.startDate} to {budget.endDate} &middot;{" "}
                {budget.category ? budget.category.name : "All expenses"}
              </CardDescription>
              {budget.description && (
                <p className="pt-1 text-sm text-muted-foreground">
                  {budget.description}
                </p>
              )}
            </div>
            <div className="text-right tabular-nums">
              <p className="text-xs text-muted-foreground">Budget limit</p>
              <p className="text-2xl font-semibold text-foreground">
                {formatPaiseToInr(budget.amountPaise)}
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm tabular-nums">
              <span>
                Spent:{" "}
                <strong className="text-foreground">
                  {formatPaiseToInr(budget.spentPaise)}
                </strong>{" "}
                <span className="text-muted-foreground">
                  ({budget.percentageSpentDisplay})
                </span>
              </span>
              <span className={meta.textClass}>
                {isExceeded
                  ? `Exceeded by ${formatPaiseToInr(budget.overspentPaise)}`
                  : `${formatPaiseToInr(budget.remainingPaise)} remaining (${budget.percentageRemainingDisplay})`}
              </span>
            </div>
            <BudgetProgressBar
              percent={budget.progressBarPercent}
              status={budget.status}
              label={`${budget.name} spending progress`}
              className="h-3"
            />
            <p className="text-[11px] text-muted-foreground">
              Near-limit alert threshold:{" "}
              {formatBasisPointsAsPercent(budget.warningThresholdBps)} &middot;{" "}
              {budget.transactionCount} expense transaction
              {budget.transactionCount === 1 ? "" : "s"} counted
            </p>
          </div>
        </CardHeader>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle>Spending Over Time</CardTitle>
            <CardDescription>
              Daily expenses counted within this budget window
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            {timelineData.length === 0 ? (
              <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 text-sm text-muted-foreground">
                No expenses recorded in this budget period yet.
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={timelineData}
                    margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#e4e4e7"
                    />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: "#71717a" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={formatCompactInrTick}
                      tick={{ fontSize: 11, fill: "#71717a" }}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                    />
                    <Tooltip
                      content={<TimelineTooltip />}
                      cursor={{ fill: "rgba(15, 118, 110, 0.06)" }}
                    />
                    <Bar
                      dataKey="dailyValue"
                      name="Daily Spent"
                      fill="#dc2626"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="pb-2">
            <CardTitle>Category Breakdown</CardTitle>
            <CardDescription>Expenses counted toward this budget</CardDescription>
          </CardHeader>
          <CardContent>
            {categoryBreakdown.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No categorized spending yet.
              </p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {categoryBreakdown.map((entry) => (
                  <li
                    key={entry.categoryId ?? entry.name}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {entry.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {entry.transactionCount} transaction
                        {entry.transactionCount === 1 ? "" : "s"}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-medium text-foreground">
                        {formatPaiseToInr(entry.amountPaise)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {entry.percentageDisplay}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-3">
        <h3 className="text-base font-semibold text-foreground">
          Counted Expense Transactions
        </h3>
        {transactions.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No expense transactions fall within this budget&apos;s scope and
              date range. Income and transfers are always excluded.
            </CardContent>
          </Card>
        ) : (
          <TransactionTable transactions={transactions} showActions={false} />
        )}
      </div>
    </div>
  );
}
