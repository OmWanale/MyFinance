import { Router } from "express";
import {
  createGoalEntrySchema,
  createSavingsGoalSchema,
  updateSavingsGoalSchema
} from "@my-finance/shared";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { validateBody } from "../middleware/validate.js";
import { createSavingsService } from "../services/savings.service.js";

export function createSavingsRouter({ authRepo, financeRepos }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);
  const service = createSavingsService(financeRepos);

  router.use(requireAuth);

  router.get("/", async (req, res, next) => {
    try {
      const data = await service.listGoals(req.user.id, {
        includeArchived: req.query.includeArchived !== "false"
      });
      res.status(200).json({ success: true, data, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requireCsrfToken, validateBody(createSavingsGoalSchema), async (req, res, next) => {
    try {
      const goal = await service.createGoal(req.user.id, req.validatedBody);
      res.status(201).json({ success: true, data: { goal }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const goal = await service.getGoalById(req.user.id, req.params.id);
      res.status(200).json({ success: true, data: { goal }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", requireCsrfToken, validateBody(updateSavingsGoalSchema), async (req, res, next) => {
    try {
      const goal = await service.updateGoal(req.user.id, req.params.id, req.validatedBody);
      res.status(200).json({ success: true, data: { goal }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", requireCsrfToken, async (req, res, next) => {
    try {
      const data = await service.deleteOrArchiveGoal(req.user.id, req.params.id, {
        permanent: req.query.permanent === "true"
      });
      res.status(200).json({ success: true, data, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/entries", requireCsrfToken, validateBody(createGoalEntrySchema), async (req, res, next) => {
    try {
      const goal = await service.recordEntry(req.user.id, req.params.id, req.validatedBody);
      res.status(201).json({ success: true, data: { goal }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
