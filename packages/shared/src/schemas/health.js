import { z } from "zod";

export const healthStatusSchema = z.enum(["ok", "degraded"]);

export const healthCheckDataSchema = z.object({
  status: healthStatusSchema,
  service: z.string().min(1),
  version: z.string().min(1),
  environment: z.string().min(1),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: z.iso.datetime()
});

export const healthCheckResponseSchema = z.object({
  success: z.literal(true),
  data: healthCheckDataSchema,
  timestamp: z.iso.datetime()
});
