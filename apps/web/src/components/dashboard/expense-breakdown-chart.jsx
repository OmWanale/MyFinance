import { formatPaiseToInr } from "@my-finance/shared";
import { PieChart as PieChartIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { buildExpenseBreakdownChartData } from "@/lib/dashboard-helpers.js";

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const entry = payload[0]?.payload;
  if (!entry) return null;

  return (
    <div className="rounded-lg border border-border bg-card p-3 text-xs shadow-lg">
      <p className="font-semibold text-foreground">{entry.name}</p>
      <p className="mt-1 tabular-nums text-foreground">
        {formatPaiseToInr(entry.amountPaise)}{" "}
        <span className="text-muted-foreground">
          ({entry.percentageDisplay})
        </span>
      </p>
      <p className="mt-0.5 text-muted-foreground">
        {entry.transactionCount} transaction
        {entry.transactionCount === 1 ? "" : "s"}
      </p>
    </div>
  );
}

export function ExpenseBreakdownChart({ expenseBreakdown, totalExpensePaise }) {
  const chartData = buildExpenseBreakdownChartData(expenseBreakdown);

  return (
    <Card className="flex min-w-0 flex-col">
      <CardHeader className="pb-2">
        <CardTitle>Expense Breakdown</CardTitle>
        <CardDescription>
          Spending by category &middot; Deleted &amp; transfers excluded
        </CardDescription>
      </CardHeader>
      <CardContent className="flex-1 pt-2">
        {chartData.length === 0 ? (
          <div className="flex h-72 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-muted/20 px-4 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <PieChartIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                No expense data
              </p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Add expenses in this period to view your spending breakdown by
                category.
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to="/expenses">Add Expense</Link>
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="relative mx-auto h-48 w-full max-w-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="chartValue"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={54}
                    outerRadius={78}
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {chartData.map((entry) => (
                      <Cell
                        key={entry.categoryId ?? entry.name}
                        fill={entry.color}
                      />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomTooltip />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] text-muted-foreground">Total</span>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {formatPaiseToInr(totalExpensePaise)}
                </span>
              </div>
            </div>

            <ul className="max-h-40 space-y-2 overflow-y-auto pr-1 text-sm">
              {chartData.map((entry) => (
                <li
                  key={entry.categoryId ?? entry.name}
                  className="flex items-center justify-between gap-3"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: entry.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-foreground">{entry.name}</span>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <span className="text-xs font-medium text-foreground">
                      {formatPaiseToInr(entry.amountPaise)}
                    </span>
                    <span className="ml-2 text-[11px] text-muted-foreground">
                      {entry.percentageDisplay}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
