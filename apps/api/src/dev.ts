import { db, pool } from "@scalyns/db";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { resolve } from "node:path";

import { loadApiEnv } from "./shared/env.js";
import { createLogger } from "./shared/logger.js";

async function main(): Promise<void> {
  const env = loadApiEnv();
  const logger = createLogger("dev");

  logger.info(`Starting API dev server on port ${env.port}`);
  logger.info(`OAuth env: googleClientId=${env.googleClientId ? "set" : "missing"}, googleClientSecret=${env.googleClientSecret ? "set" : "missing"}, googleRedirectUri=${env.googleRedirectUri ?? "default"}`);

  try {
    logger.info("Running pending migrations...");
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../packages/db/migrations") });
    logger.info("Migrations complete.");
  } catch (error) {
    logger.info(`Migration attempted (may already be applied): ${String(error)}`);
  }

  try {
    logger.info("Running seeds...");
    const { seedCore } = await import("@scalyns/db");
    await seedCore();
    logger.info("Seeds complete.");
  } catch (error) {
    logger.error("Seed failed", error);
  }

  const { createApiServer } = await import("./server.js");

  const server = createApiServer({ env, logger });

  server.listen(env.port, () => {
    logger.info(`API ready on http://localhost:${env.port}`);
  });

  process.on("SIGINT", () => {
    logger.info("Shutting down...");
    void pool.end();
    server.close(() => process.exit(0));
  });

  process.on("SIGTERM", () => {
    void pool.end();
    server.close(() => process.exit(0));
  });
}

main().catch((error) => {
  console.error("Dev startup failed", error);
  process.exitCode = 1;
});
