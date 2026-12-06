import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import {
  aiAnalyses,
  aiReconciliationRuns,
  aiReports,
  connectorConfigs,
  integrationEvents,
  integrationJobAttempts,
  integrationJobs,
  jobberSyncRuns,
  type db,
} from "@scalyns/db";
import { badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { assertIntegrationUse, hasIntegrationGrant } from "./integration.policy.js";
import type { IntegrationActor } from "./integration.lifecycle.js";
import { persistentJobberSupport } from "./integration.catalog.js";
import { safeQuoDiagnostics, safeQuoWarnings } from "../communications/quo-client.js";
import { safeQuoFreshness } from "../communications/quo-sync-state.js";

export type IntegrationJob = typeof integrationJobs.$inferSelect;
export type ClaimedIntegrationJob = {
  job: IntegrationJob;
  token: string;
  connectionVersion: number;
};
export const integrationLeaseMs = 120_000;
const entities = ["clients", "requests", "quotes", "jobs", "visits", "invoices"];

async function databaseTime(database: typeof db): Promise<Date> {
  const result = (await database.execute(
    sql`select extract(epoch from clock_timestamp()) * 1000 as epoch_ms`,
  )) as unknown as { rows: Array<{ epoch_ms: string | number }> };
  const timestamp = Number(result.rows[0]?.epoch_ms);
  if (!Number.isFinite(timestamp)) throw new Error("integration_clock_unavailable");
  return new Date(timestamp);
}

async function event(
  database: typeof db,
  job: IntegrationJob,
  type: string,
  dedupeKey: string,
  payload: Record<string, unknown> = {},
  causationId?: string,
) {
  const analysis = [
    "openai.analyze",
    "deepseek.analyze",
    "groq.analyze",
    "openrouter.analyze",
    "ai.reconciliation",
    "ai.report",
  ].includes(job.kind);
  const commandType = analysis ? "integration.analysis.requested" : "integration.sync.requested";
  const [command] =
    type === commandType
      ? []
      : await database
          .select({ id: integrationEvents.id })
          .from(integrationEvents)
          .where(and(eq(integrationEvents.jobId, job.id), eq(integrationEvents.type, commandType)))
          .orderBy(asc(integrationEvents.receivedAt))
          .limit(1);
  const provider = job.kind.split(".")[0]!;
  await database
    .insert(integrationEvents)
    .values({
      workspaceId: job.workspaceId,
      connectorConfigId: job.connectorConfigId,
      jobId: job.id,
      provider,
      type: analysis ? type.replace("integration.sync.", "integration.analysis.") : type,
      source:
        type === commandType
          ? payload.trigger === "manual"
            ? "workspace"
            : "scheduler"
          : "native-integration-worker",
      resourceId: job.id,
      correlationId: job.correlationId,
      causationId: causationId ?? command?.id,
      dedupeKey,
      payload,
    })
    .onConflictDoNothing();
}

/** The acknowledgement is returned only after the command, job and audit commit together. */
export async function enqueueIntegrationSync(
  database: typeof db,
  connectionId: string,
  actor: IntegrationActor,
  input: { requestId?: string; trigger: "manual" | "scheduled" },
) {
  const requestKey = input.requestId ?? randomUUID();
  return database.transaction(async (tx) => {
    const database = tx as unknown as typeof db;
    const [connection] = await tx
      .select()
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, connectionId),
          eq(connectorConfigs.workspaceId, actor.workspaceId),
        ),
      )
      .for("update");
    if (!connection) throw notFound("connector_config_not_found");
    if (!["jobber", "quo"].includes(connection.connectorKey)) throw badRequest("integration_executor_unavailable");
    await assertIntegrationUse(database, actor.workspaceId, connectionId, connection.connectorKey === "quo" ? "communications.sync" : "jobber.sync");
    if (connection.connectorKey === "jobber" && !persistentJobberSupport(connection.config).available)
      throw badRequest("integration_legacy_effects_required");
    if (!connection.enabled || connection.status !== "connected")
      throw badRequest("integration_reconnect_required");
    const [receipt] = await tx
      .select({ jobId: integrationEvents.jobId })
      .from(integrationEvents)
      .where(
        and(
          eq(integrationEvents.connectorConfigId, connectionId),
          eq(integrationEvents.workspaceId, actor.workspaceId),
          eq(integrationEvents.dedupeKey, `request:${requestKey}`),
        ),
      )
      .limit(1);
    if (receipt) {
      const [previous] = await tx
        .select()
        .from(integrationJobs)
        .where(eq(integrationJobs.id, receipt.jobId));
      return { job: previous!, coalesced: true };
    }
    const [active] = await tx
      .select()
      .from(integrationJobs)
      .where(
        and(
          eq(integrationJobs.connectorConfigId, connectionId),
          inArray(integrationJobs.state, ["pending", "retry", "running"]),
        ),
      )
      .limit(1);
    if (!active) {
      const [dead] = await tx
        .select({ id: integrationJobs.id })
        .from(integrationJobs)
        .where(
          and(
            eq(integrationJobs.connectorConfigId, connectionId),
            eq(integrationJobs.connectionVersion, connection.version),
            eq(integrationJobs.state, "dead"),
          ),
        )
        .limit(1);
      if (dead) throw conflict("integration_retry_required");
    }
    const job =
      active ??
      (
        await tx
          .insert(integrationJobs)
          .values({
            workspaceId: actor.workspaceId,
            connectorConfigId: connectionId,
            kind: `${connection.connectorKey}.sync`,
            requestKey,
            trigger: input.trigger,
            requestedByMembershipId: actor.membershipId,
            connectionVersion: connection.version,
          })
          .returning()
      )[0]!;
    await event(database, job, "integration.sync.requested", `request:${requestKey}`, {
      trigger: input.trigger,
      coalesced: Boolean(active),
    });
    await createAuditLog(database, {
      action: "integration.sync.queued",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      workspaceId: actor.workspaceId,
      resourceType: "integration",
      resourceId: connectionId,
      metadata: { jobId: job.id, coalesced: Boolean(active), trigger: input.trigger },
    });
    return { job, coalesced: Boolean(active) };
  });
}

/** Webhooks are only a wake-up signal. The worker always fetches the provider's full
 * state through the normal sync path, preserving the same cursor and retry semantics. */
export async function enqueueIntegrationWebhookSync(
  database: typeof db,
  input: { connectionId: string; deliveryId: string; provider: "quo" | "jobber" },
) {
  return database.transaction(async (tx) => {
    const runtime = tx as unknown as typeof db;
    const [connection] = await tx.select().from(connectorConfigs).where(and(
      eq(connectorConfigs.id, input.connectionId),
      eq(connectorConfigs.connectorKey, input.provider),
      eq(connectorConfigs.enabled, true),
      eq(connectorConfigs.status, "connected"),
      isNull(connectorConfigs.pausedAt),
      isNull(connectorConfigs.disconnectedAt),
    )).limit(1).for("update");
    if (!connection) throw notFound("connector_config_not_found");
    const dedupeKey = `webhook:${input.deliveryId}`;
    const [receipt] = await tx.select({ jobId: integrationEvents.jobId }).from(integrationEvents).where(and(
      eq(integrationEvents.connectorConfigId, connection.id),
      eq(integrationEvents.workspaceId, connection.workspaceId),
      eq(integrationEvents.dedupeKey, dedupeKey),
    )).limit(1);
    if (receipt) {
      const [job] = await tx.select().from(integrationJobs).where(eq(integrationJobs.id, receipt.jobId)).limit(1);
      return { job: job!, duplicate: true, coalesced: true };
    }
    const [active] = await tx.select().from(integrationJobs).where(and(
      eq(integrationJobs.connectorConfigId, connection.id),
      eq(integrationJobs.kind, `${input.provider}.sync`),
      inArray(integrationJobs.state, ["pending", "retry", "running"]),
    )).limit(1);
    const job = active ?? (await tx.insert(integrationJobs).values({
      workspaceId: connection.workspaceId,
      connectorConfigId: connection.id,
      kind: `${input.provider}.sync`,
      requestKey: dedupeKey,
      trigger: "webhook",
      connectionVersion: connection.version,
    }).returning())[0]!;
    await tx.insert(integrationEvents).values({
      workspaceId: connection.workspaceId,
      connectorConfigId: connection.id,
      jobId: job.id,
      provider: input.provider,
      type: "integration.sync.requested",
      source: "webhook",
      resourceId: job.id,
      correlationId: job.correlationId,
      dedupeKey,
      payload: { trigger: "webhook", deliveryId: input.deliveryId, coalesced: Boolean(active) },
    }).onConflictDoNothing();
    await createAuditLog(runtime, {
      action: active ? "integration.webhook_coalesced" : "integration.webhook_queued",
      workspaceId: connection.workspaceId,
      resourceType: "integration",
      resourceId: connection.id,
      metadata: { deliveryId: input.deliveryId, jobId: job.id, provider: input.provider },
    });
    return { job, duplicate: false, coalesced: Boolean(active) };
  });
}

export async function claimIntegrationJob(
  database: typeof db,
): Promise<ClaimedIntegrationJob | null> {
  return database.transaction(async (tx) => {
    const now = await databaseTime(tx as unknown as typeof db);
    const token = randomUUID();
    const until = new Date(now.getTime() + integrationLeaseMs);
    const due = sql`(ij.state in ('pending','retry') and ij.run_after <= ${now}) or (ij.state = 'running' and ij.lease_until <= ${now})`;
    // Workspace is resolved from each authenticated connection, never from a worker request body.
    // The correlated query below performs the actual cross-workspace claim.
    const [candidate] = await tx
      .select()
      .from(connectorConfigs)
      .where(
        and(
           inArray(connectorConfigs.connectorKey, [
             "jobber",
             "quo",
            "openai",
            "deepseek",
            "groq",
            "openrouter",
          ]),
          eq(connectorConfigs.enabled, true),
          eq(connectorConfigs.status, "connected"),
          eq(connectorConfigs.credentialTestRequired, false),
          isNull(connectorConfigs.pausedAt),
          isNull(connectorConfigs.disconnectedAt),
          or(
            isNull(connectorConfigs.runtimeLeaseUntil),
            lte(connectorConfigs.runtimeLeaseUntil, now),
          ),
          sql`exists (select 1 from integration_app_grants ig join workspace_apps ia on ia.workspace_id=ig.workspace_id and ia.app_key=ig.app_key and ia.status='enabled'
        where ig.connector_config_id="connector_configs"."id" and ig.workspace_id="connector_configs"."workspace_id" and ig.app_key='crm' and ig.enabled
        and ig.capabilities @> jsonb_build_array(case when "connector_configs"."connector_key"='jobber' then 'jobber.sync' when "connector_configs"."connector_key"='quo' then 'communications.sync' else 'ai.analyze' end))`,
          sql`exists (select 1 from integration_jobs ij where ij.connector_config_id="connector_configs"."id" and ij.workspace_id="connector_configs"."workspace_id"
         and ((ij.kind=case when "connector_configs"."connector_key" in ('jobber','quo') then "connector_configs"."connector_key" || '.sync' else "connector_configs"."connector_key" || '.analyze' end) or (ij.kind in ('ai.reconciliation','ai.report') and "connector_configs"."connector_key" in ('openai','deepseek','groq','openrouter'))) and (${due}))`,
        ),
      )
      .orderBy(
        sql`(select min(ij.run_after) from integration_jobs ij where ij.connector_config_id="connector_configs"."id" and ij.state in ('pending','retry','running'))`,
        asc(connectorConfigs.id),
      )
      .limit(1)
      .for("update", { skipLocked: true });
    if (!candidate) return null;
    const dueJob = or(
      and(inArray(integrationJobs.state, ["pending", "retry"]), lte(integrationJobs.runAfter, now)),
      and(eq(integrationJobs.state, "running"), lte(integrationJobs.leaseUntil, now)),
    );
    const kinds =
      ["jobber", "quo"].includes(candidate.connectorKey)
        ? [`${candidate.connectorKey}.sync`]
        : [`${candidate.connectorKey}.analyze`, "ai.reconciliation", "ai.report"];
    const [job] = await tx
      .select()
      .from(integrationJobs)
      .where(
        and(
          eq(integrationJobs.connectorConfigId, candidate.id),
          eq(integrationJobs.workspaceId, candidate.workspaceId),
          inArray(integrationJobs.kind, kinds),
          dueJob,
        ),
      )
      .orderBy(asc(integrationJobs.runAfter), asc(integrationJobs.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!job) return null;
    const recovered = job.state === "running";
    if (recovered) {
      await tx
        .update(integrationJobAttempts)
        .set({ state: "abandoned", errorCode: "integration_lease_expired", completedAt: now })
        .where(
          and(
            eq(integrationJobAttempts.jobId, job.id),
            eq(integrationJobAttempts.attempt, job.attempts),
            eq(integrationJobAttempts.state, "running"),
          ),
        );
      await tx
        .update(jobberSyncRuns)
        .set({ status: "abandoned", completedAt: now })
        .where(
          and(
            eq(jobberSyncRuns.integrationJobId, job.id),
            eq(jobberSyncRuns.integrationAttempt, job.attempts),
            eq(jobberSyncRuns.status, "running"),
          ),
        );
      await event(
        tx as unknown as typeof db,
        job,
        "integration.sync.recovered",
        `recovered:${job.attempts}`,
        { previousAttempt: job.attempts },
      );
    }
    const [claimed] = await tx
      .update(integrationJobs)
      .set({
        state: "running",
        attempts: job.attempts + 1,
        failures: job.failures + (recovered ? 1 : 0),
        connectionVersion: candidate.version,
        progress: candidate.version === job.connectionVersion ? job.progress : {},
        leaseToken: token,
        leaseUntil: until,
        startedAt: job.startedAt ?? now,
        updatedAt: now,
        version: job.version + 1,
      })
      .where(eq(integrationJobs.id, job.id))
      .returning();
    await tx
      .update(connectorConfigs)
      .set({ runtimeLeaseToken: token, runtimeLeaseUntil: until })
      .where(eq(connectorConfigs.id, candidate.id));
    await tx
      .insert(integrationJobAttempts)
      .values({
        workspaceId: job.workspaceId,
        jobId: job.id,
        attempt: claimed!.attempts,
        leaseToken: token,
        connectionVersion: candidate.version,
      });
    await event(
      tx as unknown as typeof db,
      claimed!,
      "integration.sync.started",
      `started:${claimed!.attempts}`,
      { attempt: claimed!.attempts },
    );
    return { job: claimed!, token, connectionVersion: candidate.version };
  });
}

/** Connection then job is the lock order used by claim, effects, finish and manual retry. */
export async function withIntegrationLease<T>(
  database: typeof db,
  claimed: ClaimedIntegrationJob,
  operation: (database: typeof db) => Promise<T>,
  capability = [
    "openai.analyze",
    "deepseek.analyze",
    "groq.analyze",
    "openrouter.analyze",
    "ai.reconciliation",
    "ai.report",
  ].includes(claimed.job.kind)
    ? "ai.analyze"
    : claimed.job.kind === "quo.sync" ? "communications.sync" : "jobber.sync",
): Promise<T> {
  return database.transaction(async (tx) => {
    const now = await databaseTime(tx as unknown as typeof db);
    const [connection] = await tx
      .select()
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, claimed.job.connectorConfigId),
          eq(connectorConfigs.workspaceId, claimed.job.workspaceId),
          eq(connectorConfigs.runtimeLeaseToken, claimed.token),
          gt(connectorConfigs.runtimeLeaseUntil, now),
        ),
      )
      .for("update");
    const [job] = await tx
      .select()
      .from(integrationJobs)
      .where(
        and(
          eq(integrationJobs.id, claimed.job.id),
          eq(integrationJobs.leaseToken, claimed.token),
          eq(integrationJobs.state, "running"),
          gt(integrationJobs.leaseUntil, now),
        ),
      )
      .for("update");
    if (!connection || !job) throw conflict("integration_lease_lost");
    if (connection.version !== claimed.connectionVersion) throw conflict("integration_changed");
    await assertIntegrationUse(
      tx as unknown as typeof db,
      job.workspaceId,
      connection.id,
      capability,
    );
    if (!connection.enabled || connection.status !== "connected")
      throw forbidden("integration_disconnected");
    const until = new Date(now.getTime() + integrationLeaseMs);
    await tx
      .update(connectorConfigs)
      .set({ runtimeLeaseUntil: until })
      .where(eq(connectorConfigs.id, connection.id));
    await tx
      .update(integrationJobs)
      .set({ leaseUntil: until })
      .where(eq(integrationJobs.id, job.id));
    return operation(tx as unknown as typeof db);
  });
}

export async function finishIntegrationJob(
  database: typeof db,
  claimed: ClaimedIntegrationJob,
  outcome: {
    state: "succeeded" | "retry" | "dead";
    attemptState: "succeeded" | "partial" | "failed" | "deferred";
    code?: string;
    delayMs?: number;
    failure?: boolean;
    progress?: IntegrationJob["progress"];
    result?: Record<string, unknown>;
  },
) {
  return database.transaction(async (tx) => {
    const [connection] = await tx
      .select()
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, claimed.job.connectorConfigId),
          eq(connectorConfigs.runtimeLeaseToken, claimed.token),
        ),
      )
      .for("update");
    const [job] = await tx
      .select()
      .from(integrationJobs)
      .where(
        and(
          eq(integrationJobs.id, claimed.job.id),
          eq(integrationJobs.leaseToken, claimed.token),
          eq(integrationJobs.state, "running"),
        ),
      )
      .for("update");
    if (!connection || !job) return false;
    const now = await databaseTime(tx as unknown as typeof db);
    const state = outcome.failure && job.failures + 1 >= job.maxFailures ? "dead" : outcome.state;
    if (
      state === "dead" &&
      ["openai.analyze", "deepseek.analyze", "groq.analyze", "openrouter.analyze"].includes(
        job.kind,
      )
    )
      await tx
        .update(aiAnalyses)
        .set({
          state: "failed",
          errorCode: outcome.code ?? "ai_processing_failed",
          version: sql`${aiAnalyses.version}+1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(aiAnalyses.jobId, job.id),
            eq(aiAnalyses.workspaceId, job.workspaceId),
            eq(aiAnalyses.state, "pending"),
          ),
        );
    if (state === "dead" && job.kind === "ai.reconciliation")
      await tx
        .update(aiReconciliationRuns)
        .set({
          state: "failed",
          errorCode: outcome.code ?? "ai_reconciliation_failed",
          completedAt: now,
        })
        .where(
          and(
            eq(aiReconciliationRuns.jobId, job.id),
            eq(aiReconciliationRuns.workspaceId, job.workspaceId),
            inArray(aiReconciliationRuns.state, ["pending", "running"]),
          ),
        );
    if (state === "dead" && job.kind === "ai.report") {
      await tx.update(aiReports).set({ state: "failed", errorCode: outcome.code ?? "ai_report_failed", completedAt: now, updatedAt: now })
        .where(and(eq(aiReports.jobId, job.id), eq(aiReports.workspaceId, job.workspaceId), inArray(aiReports.state, ["queued", "collecting", "analyzing", "summarizing"])));
    }
    await tx
      .update(integrationJobs)
      .set({
        state,
        failures: job.failures + (outcome.failure ? 1 : 0),
        lastErrorCode: outcome.code ?? null,
        runAfter: new Date(now.getTime() + (outcome.delayMs ?? 0)),
        progress: outcome.progress ?? job.progress,
        result: outcome.result ?? job.result,
        leaseToken: null,
        leaseUntil: null,
        completedAt: state === "retry" ? null : now,
        updatedAt: now,
        version: job.version + 1,
      })
      .where(eq(integrationJobs.id, job.id));
    await tx
      .update(integrationJobAttempts)
      .set({
        state: outcome.attemptState,
        errorCode: outcome.code ?? null,
        result: outcome.result ?? {},
        completedAt: now,
      })
      .where(
        and(
          eq(integrationJobAttempts.jobId, job.id),
          eq(integrationJobAttempts.attempt, job.attempts),
          eq(integrationJobAttempts.leaseToken, claimed.token),
        ),
      );
    await tx
      .update(connectorConfigs)
      .set({ runtimeLeaseToken: null, runtimeLeaseUntil: null })
      .where(eq(connectorConfigs.id, connection.id));
    await event(
      tx as unknown as typeof db,
      job,
      `integration.sync.${state}`,
      `finished:${job.attempts}`,
      { attempt: job.attempts, code: outcome.code ?? null, outcome: outcome.attemptState },
    );
    return true;
  });
}

export async function retryIntegrationJob(
  database: typeof db,
  workspaceId: string,
  jobId: string,
  expectedVersion: number,
  actor: IntegrationActor,
) {
  return database.transaction(async (tx) => {
    const [initial] = await tx
      .select()
      .from(integrationJobs)
      .where(and(eq(integrationJobs.id, jobId), eq(integrationJobs.workspaceId, workspaceId)))
      .limit(1);
    if (!initial) throw notFound("integration_job_not_found");
    if (!["jobber.sync", "quo.sync"].includes(initial.kind)) throw badRequest("ai_retry_from_card_required");
    const [connection] = await tx
      .select()
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, initial.connectorConfigId),
          eq(connectorConfigs.workspaceId, workspaceId),
        ),
      )
      .for("update");
    if (!connection) throw notFound("connector_config_not_found");
    await assertIntegrationUse(
      tx as unknown as typeof db,
      workspaceId,
      connection.id,
      initial.kind === "quo.sync" ? "communications.sync" : "jobber.sync",
    );
    if (connection.connectorKey === "jobber" && !persistentJobberSupport(connection.config).available)
      throw badRequest("integration_legacy_effects_required");
    const [job] = await tx
      .select()
      .from(integrationJobs)
      .where(eq(integrationJobs.id, jobId))
      .for("update");
    if (job!.version !== expectedVersion || job!.state !== "dead")
      throw conflict("integration_job_changed");
    const [active] = await tx
      .select({ id: integrationJobs.id })
      .from(integrationJobs)
      .where(
        and(
          eq(integrationJobs.connectorConfigId, connection.id),
          inArray(integrationJobs.state, ["pending", "retry", "running"]),
        ),
      )
      .limit(1);
    if (active) throw conflict("integration_job_already_active");
    await tx
      .update(integrationJobs)
      .set({
        state: "pending",
        failures: 0,
        lastErrorCode: null,
        runAfter: new Date(),
        completedAt: null,
        version: job!.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(integrationJobs.id, jobId));
    await event(
      tx as unknown as typeof db,
      job!,
      "integration.sync.retry_requested",
      `manual-retry:${job!.version}`,
      { requestedByMembershipId: actor.membershipId ?? null },
    );
    await createAuditLog(tx as unknown as typeof db, {
      action: "integration.sync.retry_requested",
      workspaceId,
      resourceId: connection.id,
      resourceType: "integration",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      metadata: { jobId },
    });
  });
}

export function safeSyncResult(value: Record<string, unknown>) {
  const counters = (candidate: unknown, keys: string[]) => {
    const record =
      candidate && typeof candidate === "object" ? (candidate as Record<string, unknown>) : {};
    return Object.fromEntries(
      keys.flatMap((key) =>
        typeof record[key] === "number" && Number.isFinite(record[key]) ? [[key, record[key]]] : [],
      ),
    );
  };
  return {
    fetchedCounts: counters(value.fetchedCounts, [...entities, "channels", "identities", "conversations", "messages", "calls", "conversationPages", "messagePages", "callPages"]),
    projectionCounts: counters(value.projectionCounts, [
      "ambiguous",
      "contactsCreated",
      "failed",
      "jobsWon",
      "leadsCreated",
      "skipped",
    ]),
    hasMore: value.hasMore === true,
    ...(Array.isArray(value.diagnostics) ? { diagnostics: safeQuoDiagnostics(value.diagnostics) } : {}),
    ...(Array.isArray(value.warnings) ? { warnings: safeQuoWarnings(value.warnings) } : {}),
    ...(safeQuoFreshness(value.freshness) ? { freshness: safeQuoFreshness(value.freshness) } : {}),
  };
}

export async function integrationRuntimeHistory(
  database: typeof db,
  workspaceId: string,
  connectionId: string,
) {
  const [connection] = await database
    .select()
    .from(connectorConfigs)
    .where(
      and(eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.id, connectionId)),
    )
    .limit(1);
  if (!connection) throw notFound("connector_config_not_found");
  const granted = await hasIntegrationGrant(database, workspaceId, connectionId, connection.connectorKey === "quo" ? "communications.sync" : "jobber.sync");
  const jobs = await database
    .select()
    .from(integrationJobs)
    .where(
      and(
        eq(integrationJobs.workspaceId, workspaceId),
        eq(integrationJobs.connectorConfigId, connectionId),
      ),
    )
    .orderBy(desc(integrationJobs.createdAt))
    .limit(30);
  const ids = jobs.map((job) => job.id);
  const attempts = ids.length
    ? await database
        .select()
        .from(integrationJobAttempts)
        .where(
          and(
            eq(integrationJobAttempts.workspaceId, workspaceId),
            inArray(integrationJobAttempts.jobId, ids),
          ),
        )
        .orderBy(desc(integrationJobAttempts.startedAt))
        .limit(100)
    : [];
  const events = await database
    .select({
      id: integrationEvents.id,
      version: integrationEvents.version,
      type: integrationEvents.type,
      source: integrationEvents.source,
      jobId: integrationEvents.jobId,
      resourceType: integrationEvents.resourceType,
      resourceId: integrationEvents.resourceId,
      correlationId: integrationEvents.correlationId,
      causationId: integrationEvents.causationId,
      occurredAt: integrationEvents.occurredAt,
      receivedAt: integrationEvents.receivedAt,
    })
    .from(integrationEvents)
    .where(
      and(
        eq(integrationEvents.workspaceId, workspaceId),
        eq(integrationEvents.connectorConfigId, connectionId),
      ),
    )
    .orderBy(desc(integrationEvents.receivedAt))
    .limit(100);
  return {
    executorAvailable:
      connection.connectorKey === "quo" || (connection.connectorKey === "jobber" && persistentJobberSupport(connection.config).available),
    unavailableReason:
      connection.connectorKey === "quo" ? null : connection.connectorKey === "jobber"
        ? persistentJobberSupport(connection.config).reason
        : "integration_executor_unavailable",
    jobs: jobs.map((job) => ({
      id: job.id,
      kind: job.kind,
      state: job.state,
      version: job.version,
      trigger: job.trigger,
      attempts: job.attempts,
      failures: job.failures,
      maxFailures: job.maxFailures,
      lastErrorCode: job.lastErrorCode,
      correlationId: job.correlationId,
      runAfter: job.runAfter.toISOString(),
      startedAt: job.startedAt?.toISOString() ?? null,
      completedAt: job.completedAt?.toISOString() ?? null,
      createdAt: job.createdAt.toISOString(),
      recoverable:
        job.state === "running" && Boolean(job.leaseUntil && job.leaseUntil < new Date()),
      blockedBy: ["pending", "retry", "running"].includes(job.state)
        ? connection.disconnectedAt
          ? "integration_disconnected"
          : connection.pausedAt
            ? "integration_paused"
            : !granted
              ? "integration_capability_denied"
              : !connection.enabled || connection.status !== "connected"
                ? "integration_reconnect_required"
                : null
        : null,
      result: safeSyncResult(job.result),
    })),
    attempts: attempts.map((attempt) => ({
      id: attempt.id,
      jobId: attempt.jobId,
      attempt: attempt.attempt,
      state: attempt.state,
      executedBy: attempt.executedBy,
      errorCode: attempt.errorCode,
      startedAt: attempt.startedAt.toISOString(),
      completedAt: attempt.completedAt?.toISOString() ?? null,
      result: safeSyncResult(attempt.result),
    })),
    events: events.map((entry) => ({
      ...entry,
      occurredAt: entry.occurredAt.toISOString(),
      receivedAt: entry.receivedAt.toISOString(),
    })),
  };
}
