import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { API_PREFIX } from "@my-finance/shared";
import { env } from "./config/env.js";
import { createPrismaAuthRepository } from "./lib/auth-repository.js";
import { createOriginCheckMiddleware } from "./middleware/csrf.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { requestLogger } from "./middleware/request-logger.js";
import { createPrismaFinanceRepositories } from "./repositories/index.js";
import { createApiRouter } from "./routes/index.js";

export function createApp(options = {}) {
  const app = express();
  const authRepo = options.authRepo ?? createPrismaAuthRepository();
  const financeRepos =
    options.financeRepos ?? createPrismaFinanceRepositories();
  const corsOrigins = options.corsOrigins ?? env.corsOrigins;
  const enableRequestLogger =
    options.enableRequestLogger ?? env.NODE_ENV !== "test";

  app.disable("x-powered-by");
  if (env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "same-site" }
    })
  );
  app.use(
    cors({
      origin: corsOrigins,
      credentials: true,
      allowedHeaders: ["Content-Type", "X-CSRF-Token"]
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(createOriginCheckMiddleware(corsOrigins));

  if (enableRequestLogger) {
    app.use(requestLogger);
  }

  app.use(
    API_PREFIX,
    createApiRouter({
      authRepo,
      financeRepos,
      rateLimitConfig: options.rateLimitConfig
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
