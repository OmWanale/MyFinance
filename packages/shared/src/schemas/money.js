import { z } from "zod";
import { CURRENCY_SYMBOL, PAISE_PER_RUPEE } from "../constants/index.js";

/**
 * Validates integer paise passed over JSON as a canonical integer string
 * (e.g. "0", "150050", "-2500") or directly as a BigInt.
 * Rejects decimals and scientific notation to avoid floating-point drift.
 */
export const paiseStringSchema = z
  .string({ message: "Amount is required." })
  .regex(/^-?\d+$/, "Amount must be an integer value in paise.");

export const positivePaiseStringSchema = z
  .string({ message: "Amount is required." })
  .regex(/^[1-9]\d*$/, "Amount must be a positive integer value in paise.");

export const nonNegativePaiseStringSchema = z
  .string({ message: "Amount is required." })
  .regex(/^(0|[1-9]\d*)$/, "Amount must be a non-negative integer value in paise.");

export const paiseBigIntSchema = z.union([
  z.bigint(),
  paiseStringSchema.transform((value) => BigInt(value))
]);

export const positivePaiseBigIntSchema = z
  .union([
    z.bigint(),
    positivePaiseStringSchema.transform((value) => BigInt(value))
  ])
  .refine((value) => value > 0n, "Amount must be greater than zero.");

export const nonNegativePaiseBigIntSchema = z
  .union([
    z.bigint(),
    nonNegativePaiseStringSchema.transform((value) => BigInt(value))
  ])
  .refine((value) => value >= 0n, "Amount cannot be negative.");

/**
 * Converts a decimal rupees string (e.g. "1250.5", "1250.50", "100") to a
 * canonical integer paise string using PURE string/BigInt manipulation.
 * Never uses floating-point arithmetic.
 *
 * @param {string} rawInput
 * @param {{ allowZero?: boolean }} options
 * @returns {string}
 */
export function rupeesToPaiseString(rawInput, { allowZero = false } = {}) {
  if (typeof rawInput !== "string") {
    throw new Error("Please enter a valid amount.");
  }

  const normalized = rawInput.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new Error("Enter a valid non-negative amount with up to 2 decimal places.");
  }

  const [wholePart, fracPart = ""] = normalized.split(".");
  const paddedFrac = fracPart.padEnd(2, "0");
  const totalPaise = BigInt(wholePart) * PAISE_PER_RUPEE + BigInt(paddedFrac);

  if (!allowZero && totalPaise <= 0n) {
    throw new Error("Amount must be greater than zero.");
  }

  return totalPaise.toString();
}

/**
 * Converts an integer paise string or BigInt into a plain decimal rupees string
 * suitable for HTML numeric/text inputs (e.g. "125050" -> "1250.50").
 *
 * @param {bigint | string} paise
 * @returns {string}
 */
export function paiseToRupeesInput(paise) {
  const value = typeof paise === "bigint" ? paise : paiseBigIntSchema.parse(paise);
  const isNegative = value < 0n;
  const absolute = isNegative ? -value : value;
  const rupees = absolute / PAISE_PER_RUPEE;
  const remainingPaise = absolute % PAISE_PER_RUPEE;
  return `${isNegative ? "-" : ""}${rupees.toString()}.${remainingPaise.toString().padStart(2, "0")}`;
}

/**
 * Formats an integer paise BigInt or string as INR using pure integer arithmetic.
 * Example: 125050n -> "₹1,250.50"
 *
 * @param {bigint | string} paise
 * @returns {string}
 */
export function formatPaiseToInr(paise) {
  const value = typeof paise === "bigint" ? paise : paiseBigIntSchema.parse(paise);
  const isNegative = value < 0n;
  const absolute = isNegative ? -value : value;

  const rupees = absolute / PAISE_PER_RUPEE;
  const remainingPaise = absolute % PAISE_PER_RUPEE;

  const formattedRupees = new Intl.NumberFormat("en-IN").format(rupees);
  const formattedPaise = remainingPaise.toString().padStart(2, "0");

  return `${isNegative ? "-" : ""}${CURRENCY_SYMBOL}${formattedRupees}.${formattedPaise}`;
}
