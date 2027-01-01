import { Router } from "express";
import {
  createTransactionSchema,
  listTransactionsQuerySchema,
  updateTransactionSchema
} from "@my-finance/shared";
import { createTransactionController } from "../controllers/transaction.controller.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { validateBody, validateQuery } from "../middleware/validate.js";
import { createTransactionService } from "../services/transaction.service.js";

export function createTransactionRouter({ authRepo, financeRepos }) {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);
  const controller = createTransactionController(
    createTransactionService(financeRepos)
  );

  router.use(requireAuth);

  router.get("/", validateQuery(listTransactionsQuerySchema), controller.list);
  router.post(
    "/",
    requireCsrfToken,
    validateBody(createTransactionSchema),
    controller.create
  );
  router.get("/:id", controller.getById);
  router.patch(
    "/:id",
    requireCsrfToken,
    validateBody(updateTransactionSchema),
    controller.update
  );
  router.delete("/:id", requireCsrfToken, controller.remove);

  return router;
}
