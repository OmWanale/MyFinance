import { Router } from "express";
import { createAccountRouter } from "./account.routes.js";
import { createAnalyticsRouter } from "./analytics.routes.js";
import { createAssistantRouter } from "./assistant.routes.js";
import { createAuthRouter } from "./auth.routes.js";
import { createBudgetRouter } from "./budget.routes.js";
import { createCategoryRouter } from "./category.routes.js";
import { createDashboardRouter } from "./dashboard.routes.js";
import { healthRouter } from "./health.routes.js";
import { createRecurringRouter } from "./recurring.routes.js";
import { createSavingsRouter } from "./savings.routes.js";
import { createSettingsRouter } from "./settings.routes.js";
import { createSyncRouter } from "./sync.routes.js";
import { createTransactionRouter } from "./transaction.routes.js";
import {
  createInvestmentRouter,
  createLiabilityRouter,
  createWealthRouter
} from "./wealth.routes.js";

export function createApiRouter({ authRepo, financeRepos, rateLimitConfig }) {
  const apiRouter = Router();

  apiRouter.use(healthRouter);
  apiRouter.use("/auth", createAuthRouter({ authRepo, rateLimitConfig }));
  apiRouter.use("/accounts", createAccountRouter({ authRepo, financeRepos }));
  apiRouter.use("/categories", createCategoryRouter({ authRepo, financeRepos }));
  apiRouter.use(
    "/transactions",
    createTransactionRouter({ authRepo, financeRepos })
  );
  apiRouter.use("/budgets", createBudgetRouter({ authRepo, financeRepos }));
  apiRouter.use("/savings-goals", createSavingsRouter({ authRepo, financeRepos }));
  apiRouter.use("/recurring", createRecurringRouter({ authRepo, financeRepos }));
  apiRouter.use("/analytics", createAnalyticsRouter({ authRepo }));
  apiRouter.use("/settings", createSettingsRouter({ authRepo }));
  apiRouter.use("/investments", createInvestmentRouter({ authRepo }));
  apiRouter.use("/liabilities", createLiabilityRouter({ authRepo }));
  apiRouter.use("/wealth", createWealthRouter({ authRepo }));
  apiRouter.use("/assistant", createAssistantRouter({ authRepo, financeRepos, rateLimitConfig }));
  apiRouter.use("/sync", createSyncRouter({ authRepo }));
  apiRouter.use("/dashboard", createDashboardRouter({ authRepo, financeRepos }));

  return apiRouter;
}
