import { loadWorkerEnv } from "./shared/env.js";
import { createLogger } from "./shared/logger.js";

const env = loadWorkerEnv();
const logger = createLogger(env.workerName);

logger.info("Worker bootstrap ready. No jobs are registered in this setup step.");

process.on("SIGINT", () => {
  logger.info("Worker bootstrap shutting down");
  process.exit(0);
});
