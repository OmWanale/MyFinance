import { SESSION_COOKIE_NAME } from "@my-finance/shared";
import { clearSessionCookie } from "../lib/cookies.js";
import { hashToken } from "../lib/crypto.js";
import { toPublicUser } from "../lib/auth-repository.js";
import { AppError } from "./error-handler.js";

export function createRequireAuth(authRepo) {
  return async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
      if (typeof rawToken !== "string" || rawToken.length < 16) {
        return next(
          new AppError(401, "UNAUTHORIZED", "Authentication required.")
        );
      }

      const tokenHash = hashToken(rawToken);
      const session = await authRepo.findSessionWithUserByTokenHash(tokenHash);

      if (!session || !session.user) {
        clearSessionCookie(res);
        return next(
          new AppError(401, "UNAUTHORIZED", "Invalid or expired session.")
        );
      }

      if (new Date(session.expiresAt).getTime() <= Date.now()) {
        await authRepo.deleteSessionById(session.id);
        clearSessionCookie(res);
        return next(
          new AppError(401, "SESSION_EXPIRED", "Your session has expired. Please sign in again.")
        );
      }

      req.user = toPublicUser(session.user);
      req.authSession = {
        id: session.id,
        userId: session.userId,
        csrfTokenHash: session.csrfTokenHash,
        expiresAt: session.expiresAt
      };

      return next();
    } catch (error) {
      return next(error);
    }
  };
}
