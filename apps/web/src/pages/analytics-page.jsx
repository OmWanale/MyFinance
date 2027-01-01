import { useEffect, useState } from "react";
import { API_ROUTES, formatPaiseToInr, getTodayInIst } from "@my-finance/shared";
import { AlertCircle, Download, Loader2, Printer } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { DateRangeFilter } from "@/components/dashboard/date-range-filter.jsx";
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
import { formatCompactInrTick, paiseToChartNumber } from "@/lib/dashboard-helpers.js";
import { webEnv } from "@/lib/env.js";
import { getAnalyticsReport } from "@/services/analytics-api.js";

function defaultRange() {
  const today = getTodayInIst();
  return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
}

function ExactPaiseTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const fieldMap = {
    incomeValue: "incomePaise",
    expenseValue: "expensePaise",
    netValue: "netPaise"
  };
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium text-foreground">{label}</p>
      {payload.map((entry) => {
        const paiseKey = fieldMap[entry.dataKey];
        const rawPaise = paiseKey ? entry.payload?.[paiseKey] : undefined;
        return (
          <div key={entry.dataKey} className="flex items-center justify-between gap-4 tabular-nums">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color }}
                aria-hidden="true"
              />
              {entry.name}
            </span>
            <span className="font-medium text-foreground">
              {rawPaise !== undefined ? formatPaiseToInr(rawPaise) : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function AnalyticsPage() {
  const [preset, setPreset] = useState("this_year");
  const [customRange, setCustomRange] = useState(defaultRange);
  const [report, setReport] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const isInvalid =
    preset === "custom" &&
    (!customRange.startDate ||
      !customRange.endDate ||
      customRange.startDate > customRange.endDate);

  useEffect(() => {
    if (isInvalid) return undefined;
    const controller = new AbortController();
    getAnalyticsReport(
      {
        preset,
        startDate: preset === "custom" ? customRange.startDate : undefined,
        endDate: preset === "custom" ? customRange.endDate : undefined
      },
      controller.signal
    )
      .then((data) => {
        if (!controller.signal.aborted) {
          setError("");
          setReport(data);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Failed to load analytics.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [preset, customRange, isInvalid]);

  const isOfflineSource = report?.source === "local-indexeddb";

  const exportCsvUrl = (() => {
    const params = new URLSearchParams({ preset });
    if (preset === "custom") {
      params.set("startDate", customRange.startDate);
      params.set("endDate", customRange.endDate);
    }
    return `${webEnv.apiUrl}${API_ROUTES.ANALYTICS_EXPORT}?${params.toString()}`;
  })();

  const monthlyData = (report?.monthlyTrends ?? []).map((m) => ({
    ...m,
    incomeValue: paiseToChartNumber(m.incomePaise),
    expenseValue: paiseToChartNumber(m.expensePaise),
    netValue: paiseToChartNumber(m.netPaise)
  }));

  const yearlyData = (report?.yearlyTrends ?? []).map((y) => ({
    ...y,
    incomeValue: paiseToChartNumber(y.incomePaise),
    expenseValue: paiseToChartNumber(y.expensePaise)
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Analytics &amp; Reports
            </h2>
            {isOfflineSource && <Badge variant="outline">Offline local calculation</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Cash-flow trends, category breakdowns, month-over-month comparisons, and CSV/print exports.
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          <Button asChild={!isOfflineSource} disabled={isOfflineSource} variant="outline" size="sm">
            {isOfflineSource ? (
              <span><Download aria-hidden="true" className="mr-1.5 inline h-4 w-4" /> Export CSV</span>
            ) : (
              <a href={exportCsvUrl} target="_blank" rel="noreferrer">
                <Download aria-hidden="true" /> Export CSV
              </a>
            )}
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer aria-hidden="true" /> Print Report
          </Button>
        </div>
      </div>

      <div className="no-print">
        <DateRangeFilter
          preset={preset}
          startDate={customRange.startDate}
          endDate={customRange.endDate}
          onPresetChange={(p) => { setPreset(p); if (p !== "custom") setIsLoading(true); }}
          onCustomChange={(r) => { setCustomRange(r); if (r.startDate <= r.endDate) setIsLoading(true); }}
          customError={isInvalid ? "Select a valid custom range." : ""}
        />
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{error}</span>
        </div>
      )}

      {isLoading && !report ? (
        <Card><CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Generating analytics...</CardContent></Card>
      ) : report ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card><CardHeader className="pb-2"><CardDescription>Cash-Flow Income</CardDescription><CardTitle className="text-xl tabular-nums text-emerald-700 dark:text-emerald-400">{formatPaiseToInr(report.cashFlowSummary.totalIncomePaise)}</CardTitle></CardHeader></Card>
            <Card><CardHeader className="pb-2"><CardDescription>Cash-Flow Expenses</CardDescription><CardTitle className="text-xl tabular-nums text-red-700 dark:text-red-400">{formatPaiseToInr(report.cashFlowSummary.totalExpensePaise)}</CardTitle></CardHeader></Card>
            <Card><CardHeader className="pb-2"><CardDescription>Net Savings</CardDescription><CardTitle className="text-xl tabular-nums">{formatPaiseToInr(report.cashFlowSummary.netSavingsPaise)}</CardTitle></CardHeader></Card>
            <Card><CardHeader className="pb-2"><CardDescription>Savings Rate</CardDescription><CardTitle className="text-xl tabular-nums">{report.cashFlowSummary.savingsRateDisplay}</CardTitle></CardHeader></Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle>Month-over-Month ({report.monthOverMonth.currentMonth} vs {report.monthOverMonth.previousMonth})</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-4 text-sm tabular-nums">
                <div>
                  <p className="text-xs text-muted-foreground">Income Delta</p>
                  <p className="text-lg font-semibold text-emerald-700 dark:text-emerald-400">{formatPaiseToInr(report.monthOverMonth.incomeDeltaPaise)}</p>
                  <p className="text-xs text-muted-foreground">Prev: {formatPaiseToInr(report.monthOverMonth.previousIncomePaise)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Expense Delta</p>
                  <p className="text-lg font-semibold text-red-700 dark:text-red-400">{formatPaiseToInr(report.monthOverMonth.expenseDeltaPaise)}</p>
                  <p className="text-xs text-muted-foreground">Prev: {formatPaiseToInr(report.monthOverMonth.previousExpensePaise)}</p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle>Yearly Comparison</CardTitle></CardHeader>
              <CardContent>
                {yearlyData.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No yearly data in range.</p>
                ) : (
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={yearlyData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                        <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                        <YAxis
                          tickFormatter={formatCompactInrTick}
                          tick={{ fontSize: 11 }}
                          width={56}
                          domain={[0, (dataMax) => (dataMax > 0 ? Math.ceil(dataMax * 1.15) : 100)]}
                        />
                        <Tooltip content={<ExactPaiseTooltip />} />
                        <Bar dataKey="incomeValue" name="Income" fill="#059669" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="expenseValue" name="Expenses" fill="#dc2626" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2"><CardTitle>Monthly Cash-Flow &amp; Savings Trend</CardTitle></CardHeader>
            <CardContent>
              {monthlyData.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">No monthly trend data in range.</p>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={monthlyData}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={formatCompactInrTick} tick={{ fontSize: 11 }} width={60} />
                      <Tooltip content={<ExactPaiseTooltip />} />
                      <Legend />
                      <Line type="monotone" dataKey="incomeValue" name="Income" stroke="#059669" strokeWidth={2} />
                      <Line type="monotone" dataKey="expenseValue" name="Expenses" stroke="#dc2626" strokeWidth={2} />
                      <Line type="monotone" dataKey="netValue" name="Net Savings" stroke="#0284c7" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle>Expense Breakdown by Category</CardTitle></CardHeader>
              <CardContent>
                {report.expenseByCategory.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No expenses in range.</p>
                ) : (
                  <ul className="divide-y divide-border text-sm">
                    {report.expenseByCategory.map((c) => (
                      <li key={c.name} className="flex items-center justify-between py-2.5 tabular-nums">
                        <span>{c.name} <span className="text-xs text-muted-foreground">({c.count})</span></span>
                        <span className="font-medium">{formatPaiseToInr(c.amountPaise)} <span className="ml-1 text-xs text-muted-foreground">{c.percentageDisplay}</span></span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle>Income Breakdown by Category</CardTitle></CardHeader>
              <CardContent>
                {report.incomeByCategory.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No income in range.</p>
                ) : (
                  <ul className="divide-y divide-border text-sm">
                    {report.incomeByCategory.map((c) => (
                      <li key={c.name} className="flex items-center justify-between py-2.5 tabular-nums">
                        <span>{c.name} <span className="text-xs text-muted-foreground">({c.count})</span></span>
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">{formatPaiseToInr(c.amountPaise)} <span className="ml-1 text-xs text-muted-foreground">{c.percentageDisplay}</span></span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle>Largest Expenses</CardTitle></CardHeader>
              <CardContent>
                {report.largestExpenses.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No expenses recorded in range.</p>
                ) : (
                  <ul className="divide-y divide-border text-sm">
                    {report.largestExpenses.map((e) => (
                      <li key={e.id} className="flex items-center justify-between py-2">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{e.description}</p>
                          <p className="text-xs text-muted-foreground">{e.date} · {e.categoryName} · {e.accountName}</p>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums text-red-700 dark:text-red-400">{formatPaiseToInr(e.amountPaise)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2"><CardTitle>Budget Performance</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {report.budgetPerformance.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No active budgets.</p>
                ) : (
                  report.budgetPerformance.map((b) => (
                    <div key={b.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate font-medium">{b.name}</span>
                        <BudgetStatusBadge status={b.status} />
                      </div>
                      <BudgetProgressBar percent={b.progressBarPercent} status={b.status} />
                      <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                        <span>{formatPaiseToInr(b.spentPaise)} / {formatPaiseToInr(b.amountPaise)}</span>
                        <span>{b.percentageSpentDisplay}</span>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
