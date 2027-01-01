import { formatPaiseToInr } from "@my-finance/shared";
import { BarChart3 } from "lucide-react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import {
  buildMonthlyChartData,
  formatCompactInrTick
} from "@/lib/dashboard-helpers.js";

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="rounded-lg border border-border bg-card p-3 text-xs shadow-lg">
      <p className="mb-2 font-semibold text-foreground">{label}</p>
      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-emerald-600" />
            Income
          </span>
          <span className="font-medium text-emerald-700 dark:text-emerald-400">
            {formatPaiseToInr(row.incomePaise)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-red-600" />
            Expenses
          </span>
          <span className="font-medium text-red-700 dark:text-red-400">
            {formatPaiseToInr(row.expensePaise)}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-border pt-1.5">
          <span className="text-muted-foreground">Net</span>
          <span className="font-semibold text-foreground">
            {formatPaiseToInr(row.netPaise)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function IncomeExpenseChart({ monthlySeries, rangeLabel }) {
  const chartData = buildMonthlyChartData(monthlySeries);
  const hasAnyActivity = monthlySeries.some(
    (row) => BigInt(row.incomePaise) > 0n || BigInt(row.expensePaise) > 0n
  );

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <CardTitle>Income vs Expenses</CardTitle>
        <CardDescription>
          Monthly totals for {rangeLabel} &middot; Transfers excluded
        </CardDescription>
      </CardHeader>
      <CardContent className="flex-1 pt-2">
        {chartData.length === 0 || !hasAnyActivity ? (
          <div className="flex h-72 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-muted/20 px-4 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <BarChart3 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                No income or expense activity
              </p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Record income or expenses in this date range to compare monthly
                cash flow.
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to="/transactions">Go to Transactions</Link>
            </Button>
          </div>
        ) : (
          <div className="h-72 w-full" aria-label="Monthly income vs expense chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="var(--chart-grid)"
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: "var(--chart-axis)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatCompactInrTick}
                  tick={{ fontSize: 12, fill: "var(--chart-axis)" }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  content={<CustomTooltip />}
                  cursor={{ fill: "rgba(15, 118, 110, 0.06)" }}
                />
                <Legend
                  iconType="circle"
                  wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }}
                />
                <Bar
                  dataKey="incomeValue"
                  name="Income"
                  fill="#059669"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={42}
                />
                <Bar
                  dataKey="expenseValue"
                  name="Expenses"
                  fill="#dc2626"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={42}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
