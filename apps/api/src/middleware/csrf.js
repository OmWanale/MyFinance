import { CSRF_HEADER_NAME } from "@my-finance/shared";
import { hashToken, timingSafeEqualHex } from "../lib/crypto.js";
import { AppError } from "./error-handler.js";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function createOriginCheckMiddleware(allowedOrigins) {
  const allowedSet = new Set(allowedOrigins);

  return (req, _res, next) => {
    if (!STATE_CHANGING_METHODS.has(req.method)) {
      return next();
    }

    const origin = req.get("origin");
    if (origin && !allowedSet.has(origin)) {
      return next(
        new AppError(
          403,
          "CSRF_ORIGIN_MISMATCH",
          "Request origin is not permitted."
        )
      );
    }

    return next();
  };
}

export function requireCsrfToken(req, _res, next) {
  const headerValue = req.get(CSRF_HEADER_NAME);
  if (
    !req.authSession ||
    typeof headerValue !== "string" ||
    headerValue.trim().length === 0
  ) {
    return next(
      new AppError(
        403,
        "INVALID_CSRF_TOKEN",
        "Missing or invalid CSRF token."
      )
    );
  }

  const providedHash = hashToken(headerValue.trim());
  const isValid = timingSafeEqualHex(
    providedHash,
    req.authSession.csrfTokenHash
  );

  if (!isValid) {
    return next(
      new AppError(
        403,
        "INVALID_CSRF_TOKEN",
        "Missing or invalid CSRF token."
      )
    );
  }

  return next();
}
