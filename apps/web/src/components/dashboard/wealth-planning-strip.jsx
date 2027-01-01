import { useEffect, useState } from "react";
import { API_ROUTES, formatPaiseToInr } from "@my-finance/shared";
import { ArrowRight, PiggyBank, Repeat, Scale } from "lucide-react";
import { Link } from "react-router-dom";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { requestJson } from "@/lib/api-client.js";
import {
  listRecurringSchedules,
  listSavingsGoals
} from "@/services/planning-api.js";

export function WealthPlanningStrip({ refreshKey = 0 }) {
  const [netWorth, setNetWorth] = useState(null);
  const [goalsSummary, setGoalsSummary] = useState(null);
  const [recurringData, setRecurringData] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.allSettled([
      requestJson(API_ROUTES.NET_WORTH, {
        method: "GET",
        signal: controller.signal
      }),
      listSavingsGoals({ includeArchived: false, signal: controller.signal }),
      listRecurringSchedules(controller.signal)
    ]).then(([nwRes, goalsRes, recRes]) => {
      if (controller.signal.aborted) return;
      if (nwRes.status === "fulfilled") setNetWorth(nwRes.value);
      if (goalsRes.status === "fulfilled") setGoalsSummary(goalsRes.value.summary);
      if (recRes.status === "fulfilled") setRecurringData(recRes.value);
    });
    return () => controller.abort();
  }, [refreshKey]);

  const upcomingCount = recurringData?.summary?.dueCount ?? 0;
  const activeRecurring = recurringData?.summary?.activeCount ?? 0;
  const nextSchedule = recurringData?.items?.find((s) => s.status === "ACTIVE");

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div>
            <CardDescription className="flex items-center gap-1.5">
              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              Net Worth
            </CardDescription>
            <CardTitle className="mt-1 text-xl tabular-nums">
              {netWorth ? formatPaiseToInr(netWorth.netWorthPaise) : "—"}
            </CardTitle>
          </div>
          <Link
            to="/investments"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            Portfolio <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent className="space-y-1 text-xs text-muted-foreground tabular-nums">
          <div className="flex justify-between">
            <span>Investments</span>
            <span className="font-medium text-foreground">
              {netWorth ? formatPaiseToInr(netWorth.investmentValuePaise) : "—"}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Liabilities</span>
            <span className="font-medium text-red-700 dark:text-red-400">
              {netWorth ? formatPaiseToInr(netWorth.totalLiabilitiesPaise) : "—"}
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div>
            <CardDescription className="flex items-center gap-1.5">
              <PiggyBank className="h-3.5 w-3.5" aria-hidden="true" />
              Savings Goals
            </CardDescription>
            <CardTitle className="mt-1 text-xl tabular-nums text-emerald-700 dark:text-emerald-400">
              {goalsSummary
                ? formatPaiseToInr(goalsSummary.totalSavedPaise)
                : "—"}
            </CardTitle>
          </div>
          <Link
            to="/savings"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            Goals <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent className="space-y-1 text-xs text-muted-foreground tabular-nums">
          <div className="flex justify-between">
            <span>Active goals</span>
            <span className="font-medium text-foreground">
              {goalsSummary ? goalsSummary.activeCount : "—"}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Target total</span>
            <span className="font-medium text-foreground">
              {goalsSummary
                ? formatPaiseToInr(goalsSummary.totalTargetPaise)
                : "—"}
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div>
            <CardDescription className="flex items-center gap-1.5">
              <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
              Recurring Schedules
            </CardDescription>
            <CardTitle className="mt-1 text-xl tabular-nums">
              {recurringData ? `${activeRecurring} active` : "—"}
            </CardTitle>
          </div>
          <Link
            to="/recurring"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            Manage <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent className="space-y-1 text-xs text-muted-foreground">
          <div className="flex justify-between tabular-nums">
            <span>Due now</span>
            <span
              className={
                upcomingCount > 0
                  ? "font-medium text-amber-700 dark:text-amber-400"
                  : "font-medium text-foreground"
              }
            >
              {recurringData ? upcomingCount : "—"}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Next scheduled</span>
            <span className="truncate font-medium text-foreground">
              {nextSchedule
                ? `${nextSchedule.name} (${nextSchedule.nextOccurrenceDate})`
                : "None"}
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
