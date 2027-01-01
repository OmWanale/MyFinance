import { Router } from "express";
import { createAccountSchema, updateAccountSchema } from "@my-finance/shared";
import { createAccountController } from "../controllers/account.controller.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { validateBody } from "../middleware/validate.js";
import { createAccountService } from "../services/account.service.js";

export function createAccountRouter({ authRepo, financeRepos }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);
  const controller = createAccountController(createAccountService(financeRepos));

  router.use(requireAuth);

  router.get("/", controller.list);
  router.post(
    "/",
    requireCsrfToken,
    validateBody(createAccountSchema),
    controller.create
  );
  router.get("/:id", controller.getById);
  router.patch(
    "/:id",
    requireCsrfToken,
    validateBody(updateAccountSchema),
    controller.update
  );
  router.delete("/:id", requireCsrfToken, controller.archive);

  return router;
}
