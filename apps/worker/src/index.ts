import { loadWorkerEnv } from "./shared/env.js";
import { createLogger } from "./shared/logger.js";
import { setTimeout as delay } from "node:timers/promises";
import { writeFile } from "node:fs/promises";

const env = loadWorkerEnv();
const logger = createLogger(env.workerName);
const heartbeatPath = process.env.WORKER_HEARTBEAT_PATH ?? "/tmp/scalyns-worker-heartbeat";
let stopping = false;
const shutdown = new AbortController();

async function heartbeat() {
  const now = new Date();
  await writeFile(heartbeatPath, now.toISOString()).catch(() => undefined);
  if (!env.internalJobToken) return;
  await fetch(`${env.internalApiUrl.replace(/\/$/, "")}/internal/jobs/worker-heartbeat`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.internalJobToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      workerName: env.workerName,
      version: process.env.APP_VERSION?.trim() || "1.17.0-rc.3",
      build: process.env.GIT_SHA?.trim() || "unknown",
      status: "ok",
      metadata: { nodeEnv: env.nodeEnv, pollIntervalMs: env.pollIntervalMs },
    }),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => undefined);
}
void heartbeat();
setInterval(() => void heartbeat(), Math.min(env.integrationPollIntervalMs, 30_000)).unref();

if (!env.internalJobToken) throw new Error("INTERNAL_JOB_TOKEN is required");

logger.info(env.demoMode ? "Demo worker started with sandbox cleanup only" : "Worker started with Jobber, Calendar, Email, SMS, integration runtime, social media, reconciliation and workflows");

void Promise.all([run(), env.demoMode ? Promise.resolve() : runIntegrations(), env.demoMode ? Promise.resolve() : runSocialPublishing(), env.demoMode ? Promise.resolve() : runSocialSync(), env.demoMode ? Promise.resolve() : runAutomations(), env.demoMode ? Promise.resolve() : runMarketingSequences(), env.demoMode ? Promise.resolve() : runReconciliation(), env.demoMode ? Promise.resolve() : runReconciliationScans(), env.demoMode ? Promise.resolve() : runScheduledReconciliationScans()]).catch((error) => logger.error("Worker stopped", error));

async function run() {
  while (!stopping) {
    if (!env.demoMode) {
      await callJob("/internal/jobs/jobber-sync", "Jobber");
      await callJob("/internal/jobs/calendar-sync", "Calendar");
      await callJob("/internal/jobs/email-queue", "Email queue");
      await callJob("/internal/jobs/sms-queue", "SMS queue");
      await callJob("/internal/jobs/lifecycle-reconcile", "Lifecycle reconcile");
    }
    await callJob("/internal/jobs/demo-cleanup", "Demo cleanup");
    await sleep(env.pollIntervalMs);
  }
}

// An independent lane prevents a long integration import from blocking Calendar or campaign schedulers.
async function runIntegrations() {
  while (!stopping) {
    const processed = await callJob("/internal/jobs/integration-queue", "Integration queue", true);
    await sleep(processed ? 250 : env.integrationPollIntervalMs);
  }
}

async function runSocialPublishing() {
  while (!stopping) {
    const processed = await callJob("/internal/jobs/social-publish-queue", "Social publish queue", true);
    await sleep(processed ? 250 : env.integrationPollIntervalMs);
  }
}

async function runSocialSync() {
  while (!stopping) {
    await callJob("/internal/jobs/social-sync-queue", "Social engagement sync", true);
    await sleep(env.integrationPollIntervalMs);
  }
}

async function runAutomations() {
  while (!stopping) {
    await callJob("/internal/jobs/automation-queue", "Automation queue", true);
    await sleep(env.integrationPollIntervalMs);
  }
}

async function runMarketingSequences() {
  while (!stopping) {
    await callJob("/internal/jobs/marketing-sequence-queue", "Marketing sequence queue", true);
    await sleep(env.integrationPollIntervalMs);
  }
}

async function runReconciliation() {
  while (!stopping) {
    await callJob("/internal/jobs/reconciliation-queue", "Reconciliation queue", true);
    await sleep(env.integrationPollIntervalMs);
  }
}

async function runReconciliationScans() {
  while (!stopping) {
    await callJob("/internal/jobs/reconciliation-scan-queue", "Reconciliation scan queue", true);
    await sleep(env.integrationPollIntervalMs);
  }
}

async function runScheduledReconciliationScans() {
  while (!stopping) {
    await callJob("/internal/jobs/reconciliation-scan", "Scheduled reconciliation scan", true);
    await sleep(env.pollIntervalMs);
  }
}

async function callJob(path: string, label: string, quietWhenEmpty = false) {
  try {
    const response = await fetch(`${env.internalApiUrl.replace(/\/$/, "")}${path}`, {
      headers: { authorization: `Bearer ${env.internalJobToken}` },
      method: "POST",
      signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(env.requestTimeoutMs)]),
    });
    if (!response.ok) throw new Error(`${path}_http_${response.status}`);
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    const counts = Object.fromEntries(Object.entries(payload).filter(([, value]) => typeof value === "number"));
    if (!quietWhenEmpty || Number(payload.processed ?? 0) > 0) logger.info(`${label} scheduler completed: ${JSON.stringify(counts)}`);
    return Number(payload.processed ?? 0);
  } catch (error) {
    if (!stopping) logger.error(`${label} scheduler failed`, error);
    return 0;
  }
}

async function sleep(ms: number) {
  await delay(ms, undefined, { signal: shutdown.signal }).catch(() => undefined);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopping = true;
    shutdown.abort();
    logger.info("Worker scheduler shutting down");
  });
}
