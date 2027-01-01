import { Router } from "express";
import { createBudgetSchema, updateBudgetSchema } from "@my-finance/shared";
import { createBudgetController } from "../controllers/budget.controller.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { validateBody } from "../middleware/validate.js";
import { createBudgetService } from "../services/budget.service.js";

export function createBudgetRouter({ authRepo, financeRepos }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);
  const controller = createBudgetController(createBudgetService(financeRepos));

  router.use(requireAuth);

  router.get("/", controller.list);
  router.post(
    "/",
    requireCsrfToken,
    validateBody(createBudgetSchema),
    controller.create
  );
  router.get("/:id", controller.getById);
  router.patch(
    "/:id",
    requireCsrfToken,
    validateBody(updateBudgetSchema),
    controller.update
  );
  router.delete("/:id", requireCsrfToken, controller.remove);

  return router;
}
