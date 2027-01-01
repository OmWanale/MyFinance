import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  BUDGET_PERIODS,
  BUDGET_PERIOD_LABELS,
  BUDGET_STATUS_LABELS,
  computeBudgetEndDate,
  createBudgetSchema
} from "@my-finance/shared";
import {
  buildBudgetTimelineChartData,
  getBudgetStatusMeta,
  percentInputToThresholdBps,
  thresholdBpsToPercentInput
} from "../src/lib/budget-helpers.js";

describe("Frontend budget helpers & validation contracts", () => {
  test("supports all 5 budget periods and statuses", () => {
    assert.deepEqual(BUDGET_PERIODS, [
      "WEEKLY",
      "MONTHLY",
      "QUARTERLY",
      "YEARLY",
      "CUSTOM"
    ]);
    for (const period of BUDGET_PERIODS) {
      assert.ok(BUDGET_PERIOD_LABELS[period]);
    }
    assert.equal(BUDGET_STATUS_LABELS.ON_TRACK, "On Track");
    assert.equal(BUDGET_STATUS_LABELS.NEAR_LIMIT, "Near Limit");
    assert.equal(BUDGET_STATUS_LABELS.EXCEEDED, "Exceeded");
  });

  test("maps status styles and threshold percentage conversions cleanly", () => {
    assert.equal(getBudgetStatusMeta("ON_TRACK").variant, "success");
    assert.equal(getBudgetStatusMeta("EXCEEDED").variant, "destructive");
    assert.ok(getBudgetStatusMeta("NEAR_LIMIT").badgeClass);

    assert.equal(thresholdBpsToPercentInput(8000), "80");
    assert.equal(percentInputToThresholdBps("75"), 7500);
    assert.throws(() => percentInputToThresholdBps("0"));
    assert.throws(() => percentInputToThresholdBps("101"));
  });

  test("prepares budget spending timeline chart data accurately", () => {
    const data = buildBudgetTimelineChartData([
      { date: "2027-01-02", spentPaise: "150050", cumulativePaise: "150050" },
      { date: "2027-01-05", spentPaise: "250000", cumulativePaise: "400050" }
    ]);
    assert.equal(data[0].dailyValue, 1500.5);
    assert.equal(data[1].cumulativeValue, 4000.5);
  });

  test("validates custom budget date range and zero-value budget schema", () => {
    assert.equal(
      computeBudgetEndDate("CUSTOM", "2027-01-10", "2027-01-20"),
      "2027-01-20"
    );
    const validZero = createBudgetSchema.safeParse({
      name: "No Spend",
      amountPaise: "0",
      period: "WEEKLY",
      startDate: "2027-01-01"
    });
    assert.equal(validZero.success, true);

    const invalidCustom = createBudgetSchema.safeParse({
      name: "Broken Range",
      amountPaise: "10000",
      period: "CUSTOM",
      startDate: "2027-02-10",
      endDate: "2027-02-01"
    });
    assert.equal(invalidCustom.success, false);
  });
});
