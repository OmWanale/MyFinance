import { app } from "./app.js";
import { env } from "./config/env.js";
import { disconnectDatabase } from "./lib/prisma.js";

const server = app.listen(env.PORT, () => {
  console.info(
    `My Finance API running in ${env.NODE_ENV} mode at http://localhost:${env.PORT}`
  );
  if (!env.DATABASE_URL) {
    console.warn(
      "DATABASE_URL is not set. Database features are inactive until apps/api/.env is configured."
    );
  }
});

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.info(`Received ${signal}. Shutting down gracefully...`);
  server.close(async (closeError) => {
    try {
      await disconnectDatabase();
    } catch (dbError) {
      console.error("Error disconnecting Prisma client:", dbError);
    }

    if (closeError) {
      console.error("Error closing HTTP server:", closeError);
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
