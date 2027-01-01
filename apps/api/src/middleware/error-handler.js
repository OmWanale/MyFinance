import { ZodError } from "zod";
import { env } from "../config/env.js";

export class AppError extends Error {
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(err, _req, res, _next) {
  let statusCode = 500;
  let code = "INTERNAL_SERVER_ERROR";
  let message = "An unexpected server error occurred.";
  let details;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err instanceof ZodError) {
    statusCode = 400;
    code = "VALIDATION_ERROR";
    message = "Request validation failed.";
    details = err.issues.map((issue) => ({
      field: issue.path.join(".") || undefined,
      message: issue.message
    }));
  } else if (
    err instanceof SyntaxError &&
    err.status === 400 &&
    "body" in err
  ) {
    statusCode = 400;
    code = "INVALID_JSON";
    message = "Malformed JSON request body.";
  } else if (err && typeof err === "object" && err.code === "P2002") {
    statusCode = 409;
    code = "CONFLICT";
    message = "A record with the provided unique value already exists.";
  }

  // Log only safe diagnostic metadata — never request bodies, passwords, hashes, or cookies.
  if (env.NODE_ENV !== "test") {
    const safeDetail =
      err instanceof ZodError
        ? `${err.issues.length} validation issue(s)`
        : err instanceof Error
          ? err.message
          : "Unknown error";
    console.error(`[ERROR] ${code} (${statusCode}): ${safeDetail}`);
  }

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {})
    },
    timestamp: new Date().toISOString()
  });
}
