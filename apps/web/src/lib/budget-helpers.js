import { paiseToChartNumber } from "./dashboard-helpers.js";

export function getBudgetStatusMeta(status) {
  if (status === "EXCEEDED") {
    return {
      variant: "destructive",
      barColorClass: "bg-red-600",
      textClass: "text-red-700"
    };
  }
  if (status === "NEAR_LIMIT") {
    return {
      variant: "outline",
      badgeClass: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200",
      barColorClass: "bg-amber-500",
      textClass: "text-amber-700"
    };
  }
  return {
    variant: "success",
    barColorClass: "bg-emerald-600",
    textClass: "text-emerald-700"
  };
}

export function buildBudgetTimelineChartData(spendingTimeline = []) {
  return spendingTimeline.map((point) => ({
    ...point,
    dailyValue: paiseToChartNumber(point.spentPaise),
    cumulativeValue: paiseToChartNumber(point.cumulativePaise)
  }));
}

export function thresholdBpsToPercentInput(bps) {
  const num = Number(bps ?? 8000);
  return String(Math.round(num / 100));
}

export function percentInputToThresholdBps(rawPercent) {
  const parsed = Number.parseInt(String(rawPercent).trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 100) {
    throw new Error("Warning threshold must be a whole number between 1 and 100.");
  }
  return parsed * 100;
}
