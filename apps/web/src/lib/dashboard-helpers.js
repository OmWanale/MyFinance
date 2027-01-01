import {
  DASHBOARD_PRESET_LABELS,
  paiseToRupeesInput
} from "@my-finance/shared";

export const EXPENSE_CHART_COLORS = Object.freeze([
  "#0f766e", // teal-700
  "#0284c7", // sky-600
  "#6366f1", // indigo-500
  "#d97706", // amber-600
  "#dc2626", // red-600
  "#7c3aed", // violet-600
  "#059669", // emerald-600
  "#ea580c", // orange-600
  "#64748b" // slate-500
]);

/**
 * Converts a canonical integer paise string into a numeric value strictly at the
 * Recharts SVG rendering boundary. Never use this for business calculations or
 * formatted text — always render figures via `formatPaiseToInr(rawPaiseString)`.
 *
 * @param {string | bigint} paise
 * @returns {number}
 */
export function paiseToChartNumber(paise) {
  return Number(paiseToRupeesInput(paise));
}

export function formatCompactInrTick(value) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 10_000_000) {
    return `${sign}₹${(abs / 10_000_000).toFixed(abs % 10_000_000 === 0 ? 0 : 1)}Cr`;
  }
  if (abs >= 100_000) {
    return `${sign}₹${(abs / 100_000).toFixed(abs % 100_000 === 0 ? 0 : 1)}L`;
  }
  if (abs >= 1_000) {
    return `${sign}₹${(abs / 1_000).toFixed(abs % 1_000 === 0 ? 0 : 1)}k`;
  }
  return `${sign}₹${abs}`;
}

export function getRangeSummaryText(range) {
  if (!range) return "";
  if (range.preset === "all_time") {
    return "All time";
  }
  if (range.startDate && range.endDate) {
    return `${range.startDate} to ${range.endDate}`;
  }
  return DASHBOARD_PRESET_LABELS[range.preset] ?? range.preset;
}

export function buildMonthlyChartData(monthlySeries = []) {
  return monthlySeries.map((entry) => ({
    ...entry,
    incomeValue: paiseToChartNumber(entry.incomePaise),
    expenseValue: paiseToChartNumber(entry.expensePaise)
  }));
}

export function buildExpenseBreakdownChartData(expenseBreakdown = []) {
  return expenseBreakdown.map((entry, index) => ({
    ...entry,
    color: EXPENSE_CHART_COLORS[index % EXPENSE_CHART_COLORS.length],
    chartValue: paiseToChartNumber(entry.amountPaise)
  }));
}
