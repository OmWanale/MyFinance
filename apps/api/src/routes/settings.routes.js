import { Router } from "express";
import { z } from "zod";
import { nameSchema, newPasswordSchema } from "@my-finance/shared";
import { clearSessionCookie } from "../lib/cookies.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { AppError } from "../middleware/error-handler.js";
import { validateBody } from "../middleware/validate.js";
import { formatDateOnly, parseDateOnly } from "../repositories/finance-serializers.js";

const updateProfileSchema = z.object({
  name: nameSchema
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required."),
  newPassword: newPasswordSchema
});

const updatePreferencesSchema = z.object({
  currency: z.enum(["INR"]).optional(),
  dateFormat: z.enum(["YYYY-MM-DD", "DD/MM/YYYY", "DD MMM YYYY"]).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  dashboardPrefs: z.record(z.string(), z.unknown()).nullable().optional(),
  notificationPrefs: z.record(z.string(), z.unknown()).nullable().optional(),
  defaultAccountId: z.string().trim().min(1).nullable().optional(),
  defaultIncomeCategoryId: z.string().trim().min(1).nullable().optional(),
  defaultExpenseCategoryId: z.string().trim().min(1).nullable().optional(),
  trackingStartDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
});

function serializePrefs(prefs) {
  return {
    currency: prefs?.currency ?? "INR",
    dateFormat: prefs?.dateFormat ?? "YYYY-MM-DD",
    timezone: prefs?.timezone ?? "Asia/Kolkata",
    theme: prefs?.theme ?? "light",
    dashboardPrefs: prefs?.dashboardPrefs ?? {},
    notificationPrefs: prefs?.notificationPrefs ?? {
      budgetWarnings: true,
      recurringReminders: true
    },
    defaultAccountId: prefs?.defaultAccountId ?? null,
    defaultIncomeCategoryId: prefs?.defaultIncomeCategoryId ?? null,
    defaultExpenseCategoryId: prefs?.defaultExpenseCategoryId ?? null,
    trackingStartDate: prefs?.trackingStartDate
      ? formatDateOnly(prefs.trackingStartDate)
      : null
  };
}

export function createSettingsRouter({ authRepo, prismaClient = prisma }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);

  router.use(requireAuth);

  router.get("/", async (req, res, next) => {
    try {
      const [prefs, sessions] = await Promise.all([
        prismaClient.userPreferences.findUnique({ where: { userId: req.user.id } }),
        prismaClient.session.findMany({
          where: { userId: req.user.id, expiresAt: { gt: new Date() } },
          select: {
            id: true,
            userAgent: true,
            ipAddress: true,
            lastActiveAt: true,
            expiresAt: true,
            createdAt: true
          },
          orderBy: [{ lastActiveAt: "desc" }]
        })
      ]);

      res.status(200).json({
        success: true,
        data: {
          profile: req.user,
          preferences: serializePrefs(prefs),
          sessions: sessions.map((s) => ({
            ...s,
            isCurrent: s.id === req.authSession.id
          }))
        },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/profile", requireCsrfToken, validateBody(updateProfileSchema), async (req, res, next) => {
    try {
      const updated = await prismaClient.user.update({
        where: { id: req.user.id },
        data: { name: req.validatedBody.name },
        select: { id: true, name: true, email: true, createdAt: true, updatedAt: true }
      });
      res.status(200).json({
        success: true,
        data: { user: updated },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/password", requireCsrfToken, validateBody(changePasswordSchema), async (req, res, next) => {
    try {
      const user = await prismaClient.user.findUnique({
        where: { id: req.user.id },
        select: { id: true, passwordHash: true }
      });
      const valid = user
        ? await verifyPassword(user.passwordHash, req.validatedBody.currentPassword)
        : false;
      if (!valid) {
        return next(new AppError(401, "INVALID_CREDENTIALS", "Current password is incorrect."));
      }

      const newHash = await hashPassword(req.validatedBody.newPassword);
      await prismaClient.$transaction(async (tx) => {
        await tx.user.update({ where: { id: req.user.id }, data: { passwordHash: newHash } });
        // Revoke all OTHER active sessions after password change.
        await tx.session.deleteMany({
          where: { userId: req.user.id, id: { not: req.authSession.id } }
        });
      });

      res.status(200).json({
        success: true,
        data: { passwordChanged: true },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/preferences", requireCsrfToken, validateBody(updatePreferencesSchema), async (req, res, next) => {
    try {
      const data = { ...req.validatedBody };
      if (data.defaultAccountId) {
        const acc = await prismaClient.account.findFirst({
          where: { id: data.defaultAccountId, userId: req.user.id }
        });
        if (!acc) return next(new AppError(404, "ACCOUNT_NOT_FOUND", "Default account not found."));
      }
      if (data.defaultIncomeCategoryId) {
        const cat = await prismaClient.category.findFirst({
          where: { id: data.defaultIncomeCategoryId, userId: req.user.id, type: "INCOME" }
        });
        if (!cat) return next(new AppError(404, "CATEGORY_NOT_FOUND", "Default income category not found."));
      }
      if (data.defaultExpenseCategoryId) {
        const cat = await prismaClient.category.findFirst({
          where: { id: data.defaultExpenseCategoryId, userId: req.user.id, type: "EXPENSE" }
        });
        if (!cat) return next(new AppError(404, "CATEGORY_NOT_FOUND", "Default expense category not found."));
      }

      const dbData = {
        ...data,
        ...(data.trackingStartDate !== undefined
          ? {
              trackingStartDate: data.trackingStartDate
                ? parseDateOnly(data.trackingStartDate)
                : null
            }
          : {})
      };

      const saved = await prismaClient.userPreferences.upsert({
        where: { userId: req.user.id },
        create: { userId: req.user.id, ...dbData },
        update: dbData
      });

      res.status(200).json({
        success: true,
        data: { preferences: serializePrefs(saved) },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/logout-all", requireCsrfToken, async (req, res, next) => {
    try {
      const result = await prismaClient.session.deleteMany({
        where: { userId: req.user.id }
      });
      clearSessionCookie(res);
      res.status(200).json({
        success: true,
        data: { revokedCount: result.count },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
