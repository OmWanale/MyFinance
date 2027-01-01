import { z } from "zod";
import { APP_TIMEZONE, DASHBOARD_PRESETS } from "../constants/index.js";

const isoDateSchema = z
  .string()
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

export const dashboardQuerySchema = z
  .object({
    preset: z.enum(DASHBOARD_PRESETS).default("this_month"),
    startDate: isoDateSchema.optional(),
    endDate: isoDateSchema.optional()
  })
  .superRefine((data, ctx) => {
    if (data.preset === "custom") {
      if (!data.startDate) {
        ctx.addIssue({
          code: "custom",
          path: ["startDate"],
          message: "Start date is required for a custom range."
        });
      }
      if (!data.endDate) {
        ctx.addIssue({
          code: "custom",
          path: ["endDate"],
          message: "End date is required for a custom range."
        });
      }
    }
    if (data.startDate && data.endDate && data.startDate > data.endDate) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "End date cannot be earlier than start date."
      });
    }
  });

/**
 * Returns today's calendar date (YYYY-MM-DD) in Asia/Kolkata (IST),
 * independent of the host machine's local timezone.
 *
 * @param {Date} [referenceDate]
 * @returns {string}
 */
export function getTodayInIst(referenceDate = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const parts = formatter.formatToParts(referenceDate);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

function pad2(num) {
  return String(num).padStart(2, "0");
}

function daysInMonth(year, month1Based) {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function shiftMonth(year, month1Based, deltaMonths) {
  const zeroBased = year * 12 + (month1Based - 1) + deltaMonths;
  return {
    year: Math.floor(zeroBased / 12),
    month: (zeroBased % 12) + 1
  };
}

/**
 * Resolves a dashboard preset into exact YYYY-MM-DD calendar bounds in Asia/Kolkata.
 * Returns null bounds for `all_time`.
 *
 * @param {{ preset?: string, startDate?: string, endDate?: string }} query
 * @param {Date} [referenceDate]
 * @returns {{ preset: string, startDate: string | null, endDate: string | null, timezone: string }}
 */
export function resolveDashboardDateRange(query = {}, referenceDate = new Date()) {
  const preset = query.preset ?? "this_month";
  const todayIst = getTodayInIst(referenceDate);
  const [curYear, curMonth] = todayIst.split("-").map(Number);

  if (preset === "all_time") {
    return {
      preset,
      startDate: null,
      endDate: null,
      timezone: APP_TIMEZONE
    };
  }

  if (preset === "custom") {
    return {
      preset,
      startDate: query.startDate ?? null,
      endDate: query.endDate ?? null,
      timezone: APP_TIMEZONE
    };
  }

  if (preset === "this_month") {
    return {
      preset,
      startDate: `${curYear}-${pad2(curMonth)}-01`,
      endDate: `${curYear}-${pad2(curMonth)}-${pad2(daysInMonth(curYear, curMonth))}`,
      timezone: APP_TIMEZONE
    };
  }

  if (preset === "last_month") {
    const prev = shiftMonth(curYear, curMonth, -1);
    return {
      preset,
      startDate: `${prev.year}-${pad2(prev.month)}-01`,
      endDate: `${prev.year}-${pad2(prev.month)}-${pad2(daysInMonth(prev.year, prev.month))}`,
      timezone: APP_TIMEZONE
    };
  }

  if (preset === "last_3_months") {
    const start = shiftMonth(curYear, curMonth, -2);
    return {
      preset,
      startDate: `${start.year}-${pad2(start.month)}-01`,
      endDate: todayIst,
      timezone: APP_TIMEZONE
    };
  }

  if (preset === "last_6_months") {
    const start = shiftMonth(curYear, curMonth, -5);
    return {
      preset,
      startDate: `${start.year}-${pad2(start.month)}-01`,
      endDate: todayIst,
      timezone: APP_TIMEZONE
    };
  }

  // this_year
  return {
    preset: "this_year",
    startDate: `${curYear}-01-01`,
    endDate: `${curYear}-12-31`,
    timezone: APP_TIMEZONE
  };
}

/**
 * Generates inclusive YYYY-MM month keys between two YYYY-MM-DD dates.
 *
 * @param {string} startDate
 * @param {string} endDate
 * @returns {string[]}
 */
export function generateMonthKeys(startDate, endDate) {
  const [startY, startM] = startDate.slice(0, 7).split("-").map(Number);
  const [endY, endM] = endDate.slice(0, 7).split("-").map(Number);

  const keys = [];
  let cursor = { year: startY, month: startM };
  let guard = 0;

  while (
    (cursor.year < endY || (cursor.year === endY && cursor.month <= endM)) &&
    guard < 240
  ) {
    keys.push(`${cursor.year}-${pad2(cursor.month)}`);
    cursor = shiftMonth(cursor.year, cursor.month, 1);
    guard += 1;
  }

  return keys;
}

const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
];

export function formatMonthKeyLabel(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  const short = MONTH_SHORT_NAMES[month - 1] ?? monthKey;
  return `${short} ${year}`;
}

/**
 * Computes ratio in integer basis points (100 bps = 1.00%, 10000 bps = 100.00%)
 * using pure BigInt arithmetic with half-away-from-zero rounding.
 * Returns null when denominator is zero.
 *
 * @param {bigint | string} numerator
 * @param {bigint | string} denominator
 * @returns {number | null}
 */
export function computeBasisPoints(numerator, denominator) {
  const num = typeof numerator === "bigint" ? numerator : BigInt(numerator);
  const den = typeof denominator === "bigint" ? denominator : BigInt(denominator);

  if (den === 0n) {
    return null;
  }

  const isNegative = (num < 0n) !== (den < 0n);
  const absNum = num < 0n ? -num : num;
  const absDen = den < 0n ? -den : den;

  const scaled = absNum * 10000n;
  const quotient = scaled / absDen;
  const remainder = scaled % absDen;
  const rounded = remainder * 2n >= absDen ? quotient + 1n : quotient;

  return Number(isNegative ? -rounded : rounded);
}

/**
 * Formats integer basis points as a percentage string with 1 decimal place.
 * Example: 2540 -> "25.4%", -1255 -> "-12.6%", null -> "—"
 *
 * @param {number | null | undefined} bps
 * @returns {string}
 */
export function formatBasisPointsAsPercent(bps) {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) {
    return "—";
  }

  const isNegative = bps < 0;
  const absBps = Math.abs(Math.round(bps));
  // Round basis points (hundredths of a percent) to tenths of a percent using integers.
  const roundedTenths = Math.floor((absBps + 5) / 10);
  const whole = Math.floor(roundedTenths / 10);
  const frac = roundedTenths % 10;

  return `${isNegative && roundedTenths > 0 ? "-" : ""}${whole}.${frac}%`;
}
