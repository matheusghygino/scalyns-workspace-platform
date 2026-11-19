import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";
import { connectorConfigs, type db } from "@scalyns/db";
import { isIntegrationOperationBlocked } from "./integration.policy.js";
import {
  claimIntegrationJob,
  enqueueIntegrationSync,
  finishIntegrationJob,
  safeSyncResult,
  withIntegrationLease,
  type ClaimedIntegrationJob,
} from "./integration.queue.js";
import { syncConnector } from "../connectors/connector.sync.js";
import type { ApiEnv } from "../../shared/env.js";
import type { Logger } from "../../shared/logger.js";
import type { IntegrationExecution } from "./integration.execution.js";
import { persistentJobberSupport } from "./integration.catalog.js";
import { executeAiJob } from "../ai/ai.runner.js";
import { scheduleAiAnalyses } from "../ai/ai.service.js";
import { scheduleAiReconciliations } from "../ai/ai.service.js";
import { executeAiReconciliationJob } from "../ai/ai.reconciliation.runner.js";
import { executeQuoSyncJob, scheduleQuoSyncs } from "../communications/quo-sync.runner.js";
import { integrationQueueStatus } from "./integration.status.js";
import { executeAiReportJob } from "../ai/ai.report-runner.js";
import { scheduleDailyReports } from "../ai/ai.report-service.js";

export function integrationRetryDelay(failures: number, retryAfterMs = 0): number {
  return Math.max(
    15_000,
    Math.min(15_000 * 2 ** Math.min(failures, 8), 3_600_000),
    Math.min(Math.max(0, retryAfterMs), 86_400_000),
  );
}

export function integrationFailure(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const administrative =
    isIntegrationOperationBlocked(error) ||
    ["integration_changed", "jobber_sync_already_running"].includes(message);
  if (administrative)
    return { code: message, retryable: true, deferred: true, retryAfterMs: 60_000 };
  const permanent = [
    "jobber_not_connected",
    "jobber_reconnect_required",
    "jobber_access_denied",
    "jobber_account_mismatch_reconnect_required",
    "jobber_account_verification_failed",
    "jobber_response_invalid",
    "jobber_cursor_invalid",
    "jobber_automation_owner_required",
    "integration_checkpoint_stalled",
    "integration_retry_exhausted",
    "integration_legacy_effects_required",
  ];
  if (permanent.includes(message))
    return { code: message, retryable: false, deferred: false, retryAfterMs: 0 };
  const retry =
    error &&
    typeof error === "object" &&
    "retryAfterMs" in error &&
    typeof error.retryAfterMs === "number"
      ? error.retryAfterMs
      : 0;
  return {
    code: retry ? "integration_rate_limited" : "integration_sync_failed",
    retryable: true,
    deferred: false,
    retryAfterMs: retry,
  };
}

export async function scheduleIntegrationSyncs(
  database: typeof db,
  options: { batchSize: number; intervalMinutes: number },
  actor: {
    jobberClientId?: string;
    jobberClientSecret?: string;
    secretsEncryptionKey?: string;
  } = {},
) {
  const before = new Date(Date.now() - options.intervalMinutes * 60_000);
  const configurations = await database
    .select()
    .from(connectorConfigs)
    .where(
      and(
        eq(connectorConfigs.connectorKey, "jobber"),
        eq(connectorConfigs.enabled, true),
        eq(connectorConfigs.status, "connected"),
        isNull(connectorConfigs.pausedAt),
        isNull(connectorConfigs.disconnectedAt),
        or(isNull(connectorConfigs.lastSyncAt), lte(connectorConfigs.lastSyncAt, before)),
        sql`exists (select 1 from integration_app_grants ig join workspace_apps ia on ia.workspace_id=ig.workspace_id and ia.app_key=ig.app_key and ia.status='enabled'
      where ig.connector_config_id="connector_configs"."id" and ig.workspace_id="connector_configs"."workspace_id" and ig.app_key='crm' and ig.enabled and ig.capabilities @> '["jobber.sync"]'::jsonb)`,
      ),
    )
    .orderBy(asc(connectorConfigs.lastSyncAt), asc(connectorConfigs.id))
    .limit(options.batchSize);
  let queued = 0;
  let legacyProcessed = 0;
  for (const connection of configurations) {
    try {
      if (!persistentJobberSupport(connection.config).available) {
        await syncConnector(
          database,
          connection.id,
          { ...actor, workspaceId: connection.workspaceId },
          { trigger: "scheduled" },
        );
        legacyProcessed++;
        continue;
      }
      await enqueueIntegrationSync(
        database,
        connection.id,
        { workspaceId: connection.workspaceId },
        {
          trigger: "scheduled",
          requestId: `scheduled:${connection.version}:${Math.floor(Date.now() / (options.intervalMinutes * 60_000))}`,
        },
      );
      queued++;
    } catch {
      /* Permission or lifecycle can change between selection and the serialized enqueue. */
    }
  }
  return { queued, legacyProcessed };
}

export async function runIntegrationJobs(
  database: typeof db,
  env: ApiEnv,
  logger: Logger,
  limit = 1,
) {
  if (!env.integrationRuntimeEnabled) return { enabled: false, processed: 0 };
  integrationQueueStatus.running = true;
  integrationQueueStatus.lastStartedAt = new Date();
  integrationQueueStatus.lastError = null;
  try {
    await scheduleQuoSyncs(database);
    await scheduleAiAnalyses(database);
    await scheduleAiReconciliations(database);
    await scheduleDailyReports(database);
    let processed = 0;
    for (let index = 0; index < limit; index++) {
      const claimed = await claimIntegrationJob(database);
      if (!claimed) break;
      processed++;
      await executeJob(database, env, logger, claimed);
    }
    integrationQueueStatus.lastProcessed = processed;
    return { enabled: true, processed };
  } catch (error) {
    integrationQueueStatus.lastError =
      error instanceof Error ? error.message : "integration_queue_failed";
    throw error;
  } finally {
    integrationQueueStatus.running = false;
    integrationQueueStatus.lastCompletedAt = new Date();
  }
}

async function executeJob(
  database: typeof db,
  env: ApiEnv,
  logger: Logger,
  claimed: ClaimedIntegrationJob,
) {
  const { job } = claimed;
  if (job.kind === "quo.sync") return executeQuoSyncJob(database, env, logger, claimed);
  if (
    ["openai.analyze", "deepseek.analyze", "groq.analyze", "openrouter.analyze"].includes(job.kind)
  )
    return executeAiJob(database, env, logger, claimed);
  if (job.kind === "ai.reconciliation")
    return executeAiReconciliationJob(database, env, logger, claimed);
  if (job.kind === "ai.report") return executeAiReportJob(database, env, logger, claimed);
  const execution: IntegrationExecution = {
    jobId: job.id,
    attempt: job.attempts,
    completedEntities: job.progress.completedEntities ?? [],
    beforeNetwork: () => withIntegrationLease(database, claimed, async () => undefined),
    persist: (operation) => withIntegrationLease(database, claimed, operation),
    effect: (operation) => withIntegrationLease(database, claimed, operation, "jobber.project"),
  };
  try {
    if (job.failures >= job.maxFailures) {
      await finishIntegrationJob(database, claimed, {
        state: "dead",
        attemptState: "failed",
        code: "integration_retry_exhausted",
      });
      return;
    }
    const result = await syncConnector(
      database,
      job.connectorConfigId,
      {
        workspaceId: job.workspaceId,
        secretsEncryptionKey: env.secretsEncryptionKey,
        jobberClientId: env.jobberClientId,
        jobberClientSecret: env.jobberClientSecret,
      },
      { trigger: job.trigger === "scheduled" ? "scheduled" : "manual", execution },
    );
    const runtime =
      result && typeof result === "object" && "runtime" in result ? result.runtime : undefined;
    if (!runtime || typeof runtime !== "object")
      throw new Error("integration_executor_result_invalid");
    const summary = safeSyncResult(runtime as unknown as Record<string, unknown>);
    const progress = {
      completedEntities: runtime.completedEntities,
      cursorHash: runtime.cursorHash,
    };
    if (runtime.hasMore && job.progress.cursorHash === runtime.cursorHash)
      throw new Error("integration_checkpoint_stalled");
    await finishIntegrationJob(database, claimed, {
      state: runtime.hasMore ? "retry" : "succeeded",
      attemptState: runtime.hasMore ? "partial" : "succeeded",
      code: runtime.hasMore ? "integration_checkpoint_pending" : undefined,
      delayMs: runtime.hasMore ? 5_000 : undefined,
      progress,
      result: summary,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "integration_lease_lost") return;
    const failure = integrationFailure(error);
    await finishIntegrationJob(database, claimed, {
      state: failure.retryable ? "retry" : "dead",
      attemptState: failure.deferred ? "deferred" : "failed",
      code: failure.code,
      failure: !failure.deferred,
      delayMs: integrationRetryDelay(job.failures, failure.retryAfterMs),
    });
    logger.error(`Integration job ${job.id} attempt ${job.attempts}: ${failure.code}`);
  }
}
