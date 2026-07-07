import { createApiServer } from "./server.js";
import { loadApiEnv } from "./shared/env.js";
import { createLogger } from "./shared/logger.js";

const env = loadApiEnv();
const logger = createLogger("api");
const server = createApiServer({ env, logger });

server.listen(env.port, () => {
  logger.info(`API bootstrap listening on http://localhost:${env.port}`);
});

process.on("SIGINT", () => {
  logger.info("API bootstrap shutting down");
  server.close(() => process.exit(0));
});
