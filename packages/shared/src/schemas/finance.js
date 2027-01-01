import { z } from "zod";
import {
  ACCOUNT_TYPES,
  CATEGORY_TYPES,
  PAYMENT_METHODS,
  TRANSACTION_TYPES
} from "../constants/index.js";
import {
  nonNegativePaiseStringSchema,
  paiseStringSchema,
  positivePaiseStringSchema
} from "./money.js";

const isoDateStringSchema = z
  .string({ message: "Date is required." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format.")
  .refine((value) => {
    const [y, m, d] = value.split("-").map(Number);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    return (
      parsed.getUTCFullYear() === y &&
      parsed.getUTCMonth() === m - 1 &&
      parsed.getUTCDate() === d
    );
  }, "Please provide a valid calendar date.");

// ---- Accounts ----

export const accountTypeSchema = z.enum(ACCOUNT_TYPES);

export const createAccountSchema = z.object({
  name: z
    .string({ message: "Account name is required." })
    .trim()
    .min(1, "Account name is required.")
    .max(80, "Account name must be 80 characters or fewer."),
  type: accountTypeSchema,
  openingBalancePaise: nonNegativePaiseStringSchema.default("0")
});

export const updateAccountSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Account name cannot be empty.")
      .max(80, "Account name must be 80 characters or fewer.")
      .optional(),
    type: accountTypeSchema.optional(),
    openingBalancePaise: nonNegativePaiseStringSchema.optional(),
    isArchived: z.boolean().optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update."
  });

export const accountDtoSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: accountTypeSchema,
  openingBalancePaise: paiseStringSchema,
  currentBalancePaise: paiseStringSchema,
  incomePaise: paiseStringSchema.optional(),
  expensePaise: paiseStringSchema.optional(),
  transferInPaise: paiseStringSchema.optional(),
  transferOutPaise: paiseStringSchema.optional(),
  transactionCount: z.number().int().nonnegative().optional(),
  isArchived: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});

// ---- Categories ----

export const categoryTypeSchema = z.enum(CATEGORY_TYPES);

export const createCategorySchema = z.object({
  name: z
    .string({ message: "Category name is required." })
    .trim()
    .min(1, "Category name is required.")
    .max(60, "Category name must be 60 characters or fewer."),
  type: categoryTypeSchema
});

export const updateCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Category name cannot be empty.")
      .max(60, "Category name must be 60 characters or fewer.")
      .optional(),
    isArchived: z.boolean().optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update."
  });

export const categoryDtoSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: categoryTypeSchema,
  isDefault: z.boolean(),
  isArchived: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});

// ---- Transactions ----

export const transactionTypeSchema = z.enum(TRANSACTION_TYPES);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export const createTransactionSchema = z
  .object({
    type: transactionTypeSchema,
    amountPaise: positivePaiseStringSchema,
    accountId: z.string().trim().min(1, "Account is required."),
    toAccountId: z.string().trim().min(1).nullable().optional(),
    categoryId: z.string().trim().min(1).nullable().optional(),
    date: isoDateStringSchema,
    description: z
      .string({ message: "Description is required." })
      .trim()
      .min(1, "Description is required.")
      .max(200, "Description must be 200 characters or fewer."),
    notes: z
      .string()
      .trim()
      .max(1000, "Notes must be 1000 characters or fewer.")
      .nullable()
      .optional(),
    paymentMethod: paymentMethodSchema.default("OTHER")
  })
  .superRefine((data, ctx) => {
    if (data.type === "TRANSFER") {
      if (!data.toAccountId) {
        ctx.addIssue({
          code: "custom",
          path: ["toAccountId"],
          message: "Destination account is required for transfers."
        });
      } else if (data.toAccountId === data.accountId) {
        ctx.addIssue({
          code: "custom",
          path: ["toAccountId"],
          message: "Source and destination accounts must be different."
        });
      }
      if (data.categoryId) {
        ctx.addIssue({
          code: "custom",
          path: ["categoryId"],
          message: "Transfers cannot be assigned a category."
        });
      }
    } else {
      if (!data.categoryId) {
        ctx.addIssue({
          code: "custom",
          path: ["categoryId"],
          message: "Category is required for income and expense transactions."
        });
      }
      if (data.toAccountId) {
        ctx.addIssue({
          code: "custom",
          path: ["toAccountId"],
          message: "Destination account is only allowed for transfers."
        });
      }
    }
  });

export const updateTransactionSchema = z
  .object({
    type: transactionTypeSchema.optional(),
    amountPaise: positivePaiseStringSchema.optional(),
    accountId: z.string().trim().min(1).optional(),
    toAccountId: z.string().trim().min(1).nullable().optional(),
    categoryId: z.string().trim().min(1).nullable().optional(),
    date: isoDateStringSchema.optional(),
    description: z
      .string()
      .trim()
      .min(1, "Description cannot be empty.")
      .max(200, "Description must be 200 characters or fewer.")
      .optional(),
    notes: z
      .string()
      .trim()
      .max(1000, "Notes must be 1000 characters or fewer.")
      .nullable()
      .optional(),
    paymentMethod: paymentMethodSchema.optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update."
  });

export const listTransactionsQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  type: transactionTypeSchema.optional(),
  accountId: z.string().trim().min(1).optional(),
  categoryId: z.string().trim().min(1).optional(),
  startDate: isoDateStringSchema.optional(),
  endDate: isoDateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(["date", "amountPaise", "createdAt"]).default("date"),
  sortOrder: z.enum(["asc", "desc"]).default("desc")
});

export const transactionDtoSchema = z.object({
  id: z.string().min(1),
  type: transactionTypeSchema,
  amountPaise: positivePaiseStringSchema,
  accountId: z.string().min(1),
  account: z
    .object({
      id: z.string().min(1),
      name: z.string().min(1),
      type: accountTypeSchema
    })
    .optional(),
  toAccountId: z.string().min(1).nullable(),
  toAccount: z
    .object({
      id: z.string().min(1),
      name: z.string().min(1),
      type: accountTypeSchema
    })
    .nullable()
    .optional(),
  categoryId: z.string().min(1).nullable(),
  category: z
    .object({
      id: z.string().min(1),
      name: z.string().min(1),
      type: categoryTypeSchema
    })
    .nullable()
    .optional(),
  date: isoDateStringSchema,
  description: z.string().min(1),
  notes: z.string().nullable(),
  paymentMethod: paymentMethodSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
