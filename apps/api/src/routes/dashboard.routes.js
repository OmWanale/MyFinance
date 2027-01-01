import { Router } from "express";
import { dashboardQuerySchema } from "@my-finance/shared";
import { createDashboardController } from "../controllers/dashboard.controller.js";
import { createRequireAuth } from "../middleware/auth.js";
import { validateQuery } from "../middleware/validate.js";
import { createDashboardService } from "../services/dashboard.service.js";

export function createDashboardRouter({ authRepo, financeRepos }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);
  const controller = createDashboardController(
    createDashboardService(financeRepos)
  );

  router.use(requireAuth);

  router.get("/overview", validateQuery(dashboardQuerySchema), controller.overview);

  return router;
}
