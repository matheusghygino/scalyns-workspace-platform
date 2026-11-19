import { db, pool } from "@scalyns/db";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { resolve } from "node:path";

import { createApiServer } from "./server.js";
import { loadApiEnv } from "./shared/env.js";
import { createLogger } from "./shared/logger.js";

async function main(): Promise<void> {
  const env = loadApiEnv();
  const logger = createLogger("api");

  logger.info("Running pending migrations...");
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../packages/db/migrations") });
  logger.info("Migrations complete.");

  const server = createApiServer({ env, logger });

  server.listen(env.port, () => {
    logger.info(`API bootstrap listening on http://localhost:${env.port}`);
  });

  process.on("SIGINT", () => {
    logger.info("API bootstrap shutting down");
    void pool.end();
    server.close(() => process.exit(0));
  });

  process.on("SIGTERM", () => {
    logger.info("API bootstrap shutting down");
    void pool.end();
    server.close(() => process.exit(0));
  });
}

main().catch((error) => {
  console.error("API startup failed", error);
  process.exitCode = 1;
});
