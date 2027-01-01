import { z } from "zod";
import {
  BUDGET_PERIODS,
  DEFAULT_BUDGET_WARNING_THRESHOLD_BPS
} from "../constants/index.js";
import { nonNegativePaiseStringSchema } from "./money.js";

const isoDateSchema = z
  .string({ message: "Date is required." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format.")
  .refine((value) => {
    const [y, m, d] = value.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, "Please provide a valid calendar date.");

function formatUtcDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addMonthsClampedMinusOneDay(year, month1Based, day, monthsToAdd) {
  const targetZeroBased = year * 12 + (month1Based - 1) + monthsToAdd;
  const targetYear = Math.floor(targetZeroBased / 12);
  const targetMonth = (targetZeroBased % 12) + 1;
  const maxDayInTarget = new Date(
    Date.UTC(targetYear, targetMonth, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, maxDayInTarget);
  const exclusiveEnd = new Date(
    Date.UTC(targetYear, targetMonth - 1, clampedDay)
  );
  exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() - 1);
  return formatUtcDate(exclusiveEnd);
}

/**
 * Computes the inclusive YYYY-MM-DD end date for a budget period.
 *
 * @param {"WEEKLY" | "MONTHLY" | "QUARTERLY" | "YEARLY" | "CUSTOM"} period
 * @param {string} startDate
 * @param {string | null | undefined} customEndDate
 * @returns {string}
 */
export function computeBudgetEndDate(period, startDate, customEndDate = null) {
  if (period === "CUSTOM") {
    return customEndDate;
  }

  const [y, m, d] = startDate.split("-").map(Number);

  if (period === "WEEKLY") {
    const dt = new Date(Date.UTC(y, m - 1, d + 6));
    return formatUtcDate(dt);
  }

  if (period === "MONTHLY") {
    return addMonthsClampedMinusOneDay(y, m, d, 1);
  }

  if (period === "QUARTERLY") {
    return addMonthsClampedMinusOneDay(y, m, d, 3);
  }

  // YEARLY
  return addMonthsClampedMinusOneDay(y, m, d, 12);
}

export const budgetPeriodSchema = z.enum(BUDGET_PERIODS);

export const warningThresholdBpsSchema = z.coerce
  .number()
  .int("Warning threshold must be an integer basis-point value.")
  .min(100, "Warning threshold must be at least 1%.")
  .max(10000, "Warning threshold cannot exceed 100%.");

export const createBudgetSchema = z
  .object({
    name: z
      .string({ message: "Budget name is required." })
      .trim()
      .min(1, "Budget name is required.")
      .max(100, "Budget name must be 100 characters or fewer."),
    description: z
      .string()
      .trim()
      .max(500, "Description must be 500 characters or fewer.")
      .nullable()
      .optional(),
    amountPaise: nonNegativePaiseStringSchema,
    period: budgetPeriodSchema,
    startDate: isoDateSchema,
    endDate: isoDateSchema.nullable().optional(),
    categoryId: z.string().trim().min(1).nullable().optional(),
    warningThresholdBps: warningThresholdBpsSchema.default(
      DEFAULT_BUDGET_WARNING_THRESHOLD_BPS
    )
  })
  .superRefine((data, ctx) => {
    if (data.period === "CUSTOM") {
      if (!data.endDate) {
        ctx.addIssue({
          code: "custom",
          path: ["endDate"],
          message: "End date is required for custom date-range budgets."
        });
      } else if (data.endDate < data.startDate) {
        ctx.addIssue({
          code: "custom",
          path: ["endDate"],
          message: "End date cannot be earlier than start date."
        });
      }
    }
  });

export const updateBudgetSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Budget name cannot be empty.")
      .max(100, "Budget name must be 100 characters or fewer.")
      .optional(),
    description: z
      .string()
      .trim()
      .max(500, "Description must be 500 characters or fewer.")
      .nullable()
      .optional(),
    amountPaise: nonNegativePaiseStringSchema.optional(),
    period: budgetPeriodSchema.optional(),
    startDate: isoDateSchema.optional(),
    endDate: isoDateSchema.nullable().optional(),
    categoryId: z.string().trim().min(1).nullable().optional(),
    warningThresholdBps: warningThresholdBpsSchema.optional(),
    isArchived: z.boolean().optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update."
  });
