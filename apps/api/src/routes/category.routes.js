import { Router } from "express";
import { createCategorySchema, updateCategorySchema } from "@my-finance/shared";
import { createCategoryController } from "../controllers/category.controller.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { validateBody } from "../middleware/validate.js";
import { createCategoryService } from "../services/category.service.js";

export function createCategoryRouter({ authRepo, financeRepos }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);
  const controller = createCategoryController(
    createCategoryService(financeRepos)
  );

  router.use(requireAuth);

  router.get("/", controller.list);
  router.post(
    "/",
    requireCsrfToken,
    validateBody(createCategorySchema),
    controller.create
  );
  router.patch(
    "/:id",
    requireCsrfToken,
    validateBody(updateCategorySchema),
    controller.update
  );
  router.delete("/:id", requireCsrfToken, controller.archive);

  return router;
}
