import { Router } from "express";
import { loginSchema, registerSchema } from "@my-finance/shared";
import { env } from "../config/env.js";
import { toPublicUser } from "../lib/auth-repository.js";
import { clearSessionCookie, setSessionCookie } from "../lib/cookies.js";
import { generateOpaqueToken, hashToken } from "../lib/crypto.js";
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword
} from "../lib/password.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { AppError } from "../middleware/error-handler.js";
import { createAuthRateLimiters } from "../middleware/rate-limit.js";
import { validateBody } from "../middleware/validate.js";

function extractClientMetadata(req) {
  const rawUserAgent = req.get("user-agent");
  const userAgent =
    typeof rawUserAgent === "string" ? rawUserAgent.slice(0, 512) : null;
  const ipAddress = typeof req.ip === "string" ? req.ip.slice(0, 45) : null;
  return { userAgent, ipAddress };
}

export function createAuthRouter({ authRepo, rateLimitConfig }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);
  const { registerLimiter, loginLimiter, generalAuthLimiter } =
    createAuthRateLimiters(rateLimitConfig);

  router.post(
    "/register",
    registerLimiter,
    validateBody(registerSchema),
    async (req, res, next) => {
      try {
        const { name, email, password } = req.validatedBody;
        const existingUser = await authRepo.findUserByEmailForAuth(email);

        if (existingUser) {
          return next(
            new AppError(
              409,
              "EMAIL_ALREADY_EXISTS",
              "An account with this email address already exists."
            )
          );
        }

        const passwordHash = await hashPassword(password);
        const rawSessionToken = generateOpaqueToken();
        const rawCsrfToken = generateOpaqueToken();
        const expiresAt = new Date(Date.now() + env.sessionTtlMs);
        const { userAgent, ipAddress } = extractClientMetadata(req);

        let user;
        try {
          const created = await authRepo.createUserWithSession({
            name,
            email,
            passwordHash,
            tokenHash: hashToken(rawSessionToken),
            csrfTokenHash: hashToken(rawCsrfToken),
            expiresAt,
            userAgent,
            ipAddress
          });
          user = created.user;
        } catch (err) {
          if (err && typeof err === "object" && err.code === "P2002") {
            return next(
              new AppError(
                409,
                "EMAIL_ALREADY_EXISTS",
                "An account with this email address already exists."
              )
            );
          }
          throw err;
        }

        setSessionCookie(res, rawSessionToken, env.sessionTtlMs);

        return res.status(201).json({
          success: true,
          data: {
            user: toPublicUser(user),
            csrfToken: rawCsrfToken
          },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    }
  );

  router.post(
    "/login",
    loginLimiter,
    validateBody(loginSchema),
    async (req, res, next) => {
      try {
        const { email, password } = req.validatedBody;
        const userRecord = await authRepo.findUserByEmailForAuth(email);

        const isValid = userRecord
          ? await verifyPassword(userRecord.passwordHash, password)
          : await verifyDummyPassword(password);

        if (!userRecord || !isValid) {
          return next(
            new AppError(
              401,
              "INVALID_CREDENTIALS",
              "Invalid email or password."
            )
          );
        }

        // Always create a new session on login to prevent session fixation.
        const rawSessionToken = generateOpaqueToken();
        const rawCsrfToken = generateOpaqueToken();
        const expiresAt = new Date(Date.now() + env.sessionTtlMs);
        const { userAgent, ipAddress } = extractClientMetadata(req);

        await authRepo.createSession({
          userId: userRecord.id,
          tokenHash: hashToken(rawSessionToken),
          csrfTokenHash: hashToken(rawCsrfToken),
          expiresAt,
          userAgent,
          ipAddress
        });

        setSessionCookie(res, rawSessionToken, env.sessionTtlMs);

        return res.status(200).json({
          success: true,
          data: {
            user: toPublicUser(userRecord),
            csrfToken: rawCsrfToken
          },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    }
  );

  router.post(
    "/logout",
    generalAuthLimiter,
    requireAuth,
    requireCsrfToken,
    async (req, res, next) => {
      try {
        await authRepo.deleteSessionById(req.authSession.id);
        clearSessionCookie(res);

        return res.status(200).json({
          success: true,
          data: {
            loggedOut: true
          },
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        return next(error);
      }
    }
  );

  router.get("/me", generalAuthLimiter, requireAuth, (req, res) => {
    return res.status(200).json({
      success: true,
      data: {
        user: req.user
      },
      timestamp: new Date().toISOString()
    });
  });

  router.get("/csrf", generalAuthLimiter, requireAuth, async (req, res, next) => {
    try {
      const rawCsrfToken = generateOpaqueToken();
      await authRepo.updateSessionCsrfToken(
        req.authSession.id,
        hashToken(rawCsrfToken)
      );

      return res.status(200).json({
        success: true,
        data: {
          csrfToken: rawCsrfToken
        },
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
