import { Router } from "express";
import {
  createRecurringSchema,
  updateRecurringSchema
} from "@my-finance/shared";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { validateBody } from "../middleware/validate.js";
import { createRecurringService } from "../services/recurring.service.js";

export function createRecurringRouter({ authRepo, financeRepos }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);
  const service = createRecurringService(financeRepos);

  router.use(requireAuth);

  router.get("/", async (req, res, next) => {
    try {
      const data = await service.listSchedules(req.user.id);
      res.status(200).json({ success: true, data, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/process-due", requireCsrfToken, async (req, res, next) => {
    try {
      const asOfDate =
        typeof req.body?.asOfDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.body.asOfDate)
          ? req.body.asOfDate
          : undefined;
      const data = await service.processDueSchedules(req.user.id, asOfDate);
      res.status(200).json({ success: true, data, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requireCsrfToken, validateBody(createRecurringSchema), async (req, res, next) => {
    try {
      const schedule = await service.createSchedule(req.user.id, req.validatedBody);
      res.status(201).json({ success: true, data: { schedule }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const schedule = await service.getScheduleById(req.user.id, req.params.id);
      res.status(200).json({ success: true, data: { schedule }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", requireCsrfToken, validateBody(updateRecurringSchema), async (req, res, next) => {
    try {
      const schedule = await service.updateSchedule(req.user.id, req.params.id, req.validatedBody);
      res.status(200).json({ success: true, data: { schedule }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", requireCsrfToken, async (req, res, next) => {
    try {
      const schedule = await service.cancelSchedule(req.user.id, req.params.id);
      res.status(200).json({ success: true, data: { schedule }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/skip", requireCsrfToken, async (req, res, next) => {
    try {
      const schedule = await service.skipNextOccurrence(req.user.id, req.params.id);
      res.status(200).json({ success: true, data: { schedule }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
