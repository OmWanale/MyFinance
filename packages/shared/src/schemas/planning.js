import { z } from "zod";
import {
  GOAL_ENTRY_TYPES,
  GOAL_STATUSES,
  PAYMENT_METHODS,
  RECURRING_FREQUENCIES
} from "../constants/index.js";
import { positivePaiseStringSchema } from "./money.js";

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

// ---- Savings Goals ----

export const createSavingsGoalSchema = z.object({
  name: z
    .string({ message: "Goal name is required." })
    .trim()
    .min(1, "Goal name is required.")
    .max(100, "Goal name must be 100 characters or fewer."),
  description: z
    .string()
    .trim()
    .max(500, "Description must be 500 characters or fewer.")
    .nullable()
    .optional(),
  category: z
    .string()
    .trim()
    .max(60, "Category must be 60 characters or fewer.")
    .nullable()
    .optional(),
  targetAmountPaise: positivePaiseStringSchema,
  targetDate: isoDateSchema.nullable().optional(),
  linkedAccountId: z.string().trim().min(1).nullable().optional()
});

export const updateSavingsGoalSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    category: z.string().trim().max(60).nullable().optional(),
    targetAmountPaise: positivePaiseStringSchema.optional(),
    targetDate: isoDateSchema.nullable().optional(),
    linkedAccountId: z.string().trim().min(1).nullable().optional(),
    status: z.enum(GOAL_STATUSES).optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update."
  });

export const createGoalEntrySchema = z
  .object({
    type: z.enum(GOAL_ENTRY_TYPES),
    amountPaise: positivePaiseStringSchema,
    date: isoDateSchema,
    notes: z.string().trim().max(500).nullable().optional(),
    fromAccountId: z.string().trim().min(1).nullable().optional()
  });

// ---- Recurring Transactions ----

export const createRecurringSchema = z
  .object({
    name: z
      .string({ message: "Schedule name is required." })
      .trim()
      .min(1, "Schedule name is required.")
      .max(100, "Schedule name must be 100 characters or fewer."),
    type: z.enum(["INCOME", "EXPENSE"]),
    amountPaise: positivePaiseStringSchema,
    accountId: z.string().trim().min(1, "Account is required."),
    categoryId: z.string().trim().min(1, "Category is required."),
    description: z
      .string({ message: "Description is required." })
      .trim()
      .min(1, "Description is required.")
      .max(200),
    notes: z.string().trim().max(1000).nullable().optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).default("OTHER"),
    frequency: z.enum(RECURRING_FREQUENCIES),
    startDate: isoDateSchema,
    endDate: isoDateSchema.nullable().optional()
  })
  .superRefine((data, ctx) => {
    if (data.endDate && data.endDate < data.startDate) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "End date cannot be earlier than start date."
      });
    }
  });

export const updateRecurringSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    amountPaise: positivePaiseStringSchema.optional(),
    accountId: z.string().trim().min(1).optional(),
    categoryId: z.string().trim().min(1).optional(),
    description: z.string().trim().min(1).max(200).optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).optional(),
    frequency: z.enum(RECURRING_FREQUENCIES).optional(),
    endDate: isoDateSchema.nullable().optional(),
    status: z.enum(["ACTIVE", "PAUSED", "CANCELLED"]).optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update."
  });

function formatUtc(dt) {
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function addMonthsClamped(y, m, d, delta) {
  const zero = y * 12 + (m - 1) + delta;
  const targetY = Math.floor(zero / 12);
  const targetM = (zero % 12) + 1;
  const maxDay = new Date(Date.UTC(targetY, targetM, 0)).getUTCDate();
  return formatUtc(new Date(Date.UTC(targetY, targetM - 1, Math.min(d, maxDay))));
}

/**
 * Advances an ISO YYYY-MM-DD occurrence date by one interval of `frequency`.
 */
export function advanceOccurrenceDate(dateStr, frequency) {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (frequency === "DAILY") return formatUtc(new Date(Date.UTC(y, m - 1, d + 1)));
  if (frequency === "WEEKLY") return formatUtc(new Date(Date.UTC(y, m - 1, d + 7)));
  if (frequency === "MONTHLY") return addMonthsClamped(y, m, d, 1);
  if (frequency === "QUARTERLY") return addMonthsClamped(y, m, d, 3);
  return addMonthsClamped(y, m, d, 12);
}

/**
 * Returns all due YYYY-MM-DD occurrences in [nextDate, min(asOfDate, endDate)].
 * Safety cap prevents runaway catch-up loops after very long downtime.
 */
export function computeDueOccurrences(nextDate, endDate, frequency, asOfDate, maxBatch = 60) {
  const limit = endDate && endDate < asOfDate ? endDate : asOfDate;
  const due = [];
  let cursor = nextDate;
  let guard = 0;

  while (cursor <= limit && guard < maxBatch) {
    due.push(cursor);
    cursor = advanceOccurrenceDate(cursor, frequency);
    guard += 1;
  }

  return { due, nextAfterBatch: cursor, reachedEnd: Boolean(endDate && cursor > endDate) };
}
