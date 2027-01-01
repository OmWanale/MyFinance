import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";

function rateLimitHandler(_req, res) {
  res.status(429).json({
    success: false,
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many requests. Please wait a moment and try again."
    },
    timestamp: new Date().toISOString()
  });
}

export function createAuthRateLimiters(overrides = {}) {
  const windowMs = overrides.windowMs ?? env.AUTH_RATE_LIMIT_WINDOW_MS;
  const authMax = overrides.authMax ?? env.AUTH_RATE_LIMIT_MAX;
  const generalMax = overrides.generalMax ?? 60;

  const baseOptions = {
    windowMs,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: rateLimitHandler
  };

  const registerLimiter = rateLimit({
    ...baseOptions,
    limit: authMax
  });

  const loginLimiter = rateLimit({
    ...baseOptions,
    limit: authMax,
    skipSuccessfulRequests: true
  });

  const generalAuthLimiter = rateLimit({
    ...baseOptions,
    limit: generalMax
  });

  return {
    registerLimiter,
    loginLimiter,
    generalAuthLimiter
  };
}

export function createAiRateLimiter(overrides = {}) {
  return rateLimit({
    windowMs: overrides.windowMs ?? env.AUTH_RATE_LIMIT_WINDOW_MS,
    limit: overrides.aiMax ?? 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: rateLimitHandler
  });
}
