import { Router } from "express";
import { env } from "../config/env.js";

const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  const now = new Date().toISOString();

  res.status(200).json({
    success: true,
    data: {
      status: "ok",
      service: "my-finance-api",
      version: "0.1.0",
      environment: env.NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: now
    },
    timestamp: now
  });
});

export { healthRouter };
