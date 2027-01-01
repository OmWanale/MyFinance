import "dotenv/config";
import { z } from "zod";
import { DEFAULT_API_PORT, DEFAULT_WEB_ORIGIN } from "@my-finance/shared";

const optionalBooleanString = z
  .enum(["true", "false"])
  .transform((value) => value === "true")
  .optional();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(DEFAULT_API_PORT),
  CORS_ORIGIN: z.string().min(1).default(DEFAULT_WEB_ORIGIN),
  DATABASE_URL: z
    .string()
    .min(1)
    .refine(
      (value) =>
        value.startsWith("postgresql://") || value.startsWith("postgres://"),
      { message: "DATABASE_URL must be a valid PostgreSQL connection URL" }
    )
    .optional(),
  DIRECT_URL: z
    .string()
    .min(1)
    .refine(
      (value) =>
        value.startsWith("postgresql://") || value.startsWith("postgres://"),
      { message: "DIRECT_URL must be a valid PostgreSQL connection URL" }
    )
    .optional(),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  COOKIE_SECURE: optionalBooleanString,
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .default(15 * 60 * 1000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(10)
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid backend environment configuration:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".") || "env"}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  cookieSecure: parsed.data.COOKIE_SECURE ?? parsed.data.NODE_ENV === "production",
  sessionTtlMs: parsed.data.SESSION_TTL_HOURS * 60 * 60 * 1000
};
