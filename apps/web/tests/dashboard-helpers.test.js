import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  DASHBOARD_PRESETS,
  DASHBOARD_PRESET_LABELS,
  formatBasisPointsAsPercent,
  formatPaiseToInr
} from "@my-finance/shared";
import {
  buildExpenseBreakdownChartData,
  buildMonthlyChartData,
  formatCompactInrTick,
  getRangeSummaryText,
  paiseToChartNumber
} from "../src/lib/dashboard-helpers.js";

describe("Frontend dashboard helpers & chart data preparation", () => {
  test("defines all required dashboard date filter presets", () => {
    assert.deepEqual(DASHBOARD_PRESETS, [
      "this_month",
      "last_month",
      "last_3_months",
      "last_6_months",
      "this_year",
      "all_time",
      "custom"
    ]);
    for (const preset of DASHBOARD_PRESETS) {
      assert.ok(DASHBOARD_PRESET_LABELS[preset]);
    }
  });

  test("formats range captions cleanly", () => {
    assert.equal(getRangeSummaryText({ preset: "all_time" }), "All time");
    assert.equal(
      getRangeSummaryText({
        preset: "this_month",
        startDate: "2027-01-01",
        endDate: "2027-01-31"
      }),
      "2027-01-01 to 2027-01-31"
    );
  });

  test("converts paise strings accurately for Recharts rendering and compact axis ticks", () => {
    assert.equal(paiseToChartNumber("125050"), 1250.5);
    assert.equal(formatCompactInrTick(500), "₹500");
    assert.equal(formatCompactInrTick(15000), "₹15k");
    assert.equal(formatCompactInrTick(250000), "₹2.5L");
    assert.equal(formatCompactInrTick(10000000), "₹1Cr");
  });

  test("builds monthly bar chart and expense breakdown chart series preserving exact paise strings", () => {
    const monthly = buildMonthlyChartData([
      {
        monthKey: "2026-12",
        label: "Dec 2026",
        incomePaise: "0",
        expensePaise: "0",
        netPaise: "0"
      },
      {
        monthKey: "2027-01",
        label: "Jan 2027",
        incomePaise: "5000010",
        expensePaise: "125025",
        netPaise: "4874985"
      }
    ]);
    assert.equal(monthly.length, 2);
    assert.equal(monthly[0].incomeValue, 0);
    assert.equal(monthly[1].incomeValue, 50000.1);
    assert.equal(monthly[1].expenseValue, 1250.25);
    assert.equal(formatPaiseToInr(monthly[1].netPaise), "₹48,749.85");

    const breakdown = buildExpenseBreakdownChartData([
      {
        categoryId: "cat_1",
        name: "Rent",
        amountPaise: "1500000",
        percentageBps: 7500,
        percentageDisplay: formatBasisPointsAsPercent(7500),
        transactionCount: 1
      },
      {
        categoryId: "cat_2",
        name: "Food",
        amountPaise: "500000",
        percentageBps: 2500,
        percentageDisplay: formatBasisPointsAsPercent(2500),
        transactionCount: 2
      }
    ]);
    assert.equal(breakdown.length, 2);
    assert.equal(breakdown[0].chartValue, 15000);
    assert.equal(breakdown[0].percentageDisplay, "75.0%");
    assert.ok(breakdown[0].color.startsWith("#"));
    assert.notEqual(breakdown[0].color, breakdown[1].color);
  });

  test("handles empty arrays and zero-income states gracefully", () => {
    assert.deepEqual(buildMonthlyChartData([]), []);
    assert.deepEqual(buildExpenseBreakdownChartData([]), []);
    assert.equal(formatBasisPointsAsPercent(null), "—");
  });
});
