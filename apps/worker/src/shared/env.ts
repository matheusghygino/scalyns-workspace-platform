export interface WorkerEnv {
  demoMode: boolean;
  internalApiUrl: string;
  internalJobToken: string;
  nodeEnv: string;
  pollIntervalMs: number;
  integrationPollIntervalMs: number;
  requestTimeoutMs: number;
  workerName: string;
}

export function loadWorkerEnv(): WorkerEnv {
  return {
    demoMode: process.env.DEMO_MODE === "true" || process.env.DEMO_MODE === "1",
    internalApiUrl: process.env.INTERNAL_API_URL ?? "http://localhost:4000",
    internalJobToken: process.env.INTERNAL_JOB_TOKEN ?? "",
    nodeEnv: process.env.NODE_ENV ?? "development",
    pollIntervalMs: positiveNumber(process.env.WORKER_POLL_INTERVAL_MS, 5 * 60_000),
    integrationPollIntervalMs: positiveNumber(process.env.INTEGRATION_POLL_INTERVAL_MS, 15_000),
    requestTimeoutMs: positiveNumber(process.env.WORKER_REQUEST_TIMEOUT_MS, 10 * 60_000),
    workerName: process.env.WORKER_NAME ?? "scalyns-worker",
  };
}

function positiveNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
