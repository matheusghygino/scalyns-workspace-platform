import { and, asc, eq, isNull, lte, sql } from "drizzle-orm";
import { connectorConfigs, integrationAppGrants, type db } from "@scalyns/db";
import type { ApiEnv } from "../../shared/env.js";
import type { Logger } from "../../shared/logger.js";
import { hasPermission, resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { enqueueIntegrationSync, finishIntegrationJob, withIntegrationLease, type ClaimedIntegrationJob } from "../integrations/integration.queue.js";
import { isIntegrationOperationBlocked } from "../integrations/integration.policy.js";
import { QuoSyncError, syncQuoCommunications } from "./communication.service.js";

export const quoSyncIntervalMs = 60_000;

async function syncActor(database: typeof db, connection: typeof connectorConfigs.$inferSelect, membershipId?: string | null) {
  const quo = connection.config.quo as Record<string, unknown> | undefined;
  const configuredId = typeof quo?.syncMembershipId === "string" ? quo.syncMembershipId : membershipId;
  const [grant] = !configuredId ? await database.select().from(integrationAppGrants).where(and(eq(integrationAppGrants.workspaceId, connection.workspaceId), eq(integrationAppGrants.connectorConfigId, connection.id), eq(integrationAppGrants.appKey, "crm"))).limit(1) : [];
  const id = configuredId ?? grant?.updatedByMembershipId;
  const access = id ? await resolveMembershipPermissions(database, id) : null;
  if (!access || access.membership.workspaceId !== connection.workspaceId || !hasPermission(access.permissions, "integrations.manage.workspace")) throw new Error("quo_sync_actor_required");
  return { workspaceId: connection.workspaceId, membershipId: access.membership.id, userId: access.membership.userId };
}

/** An authorized Quo connection is kept current independently of AI recipes. */
export async function scheduleQuoSyncs(database: typeof db, limit = 3) {
  const connections = await database.select().from(connectorConfigs).where(and(
    eq(connectorConfigs.connectorKey, "quo"), eq(connectorConfigs.enabled, true), eq(connectorConfigs.status, "connected"),
    eq(connectorConfigs.credentialTestRequired, false), isNull(connectorConfigs.pausedAt), isNull(connectorConfigs.disconnectedAt),
    lte(connectorConfigs.lastSyncAt, new Date(Date.now() - quoSyncIntervalMs)),
    sql`coalesce(${connectorConfigs.config}->'quo'->>'autoSync', 'true') <> 'false'`,
    sql`exists (select 1 from integration_app_grants ig join workspace_apps wa on wa.workspace_id=ig.workspace_id and wa.app_key=ig.app_key and wa.status='enabled' where ig.connector_config_id=${connectorConfigs.id} and ig.workspace_id=${connectorConfigs.workspaceId} and ig.app_key='crm' and ig.enabled and ig.capabilities @> '["communications.sync"]'::jsonb)`,
  )).orderBy(asc(connectorConfigs.lastSyncAt), asc(connectorConfigs.id)).limit(limit);
  let queued = 0;
  for (const connection of connections) {
    try {
      const actor = await syncActor(database, connection);
      const result = await enqueueIntegrationSync(database, connection.id, actor, { trigger: "scheduled", requestId: `quo:${connection.version}:${Math.floor(Date.now() / quoSyncIntervalMs)}` });
      if (!result.coalesced) queued++;
    } catch { /* Revoked actors, grants, and exhausted jobs remain visible in integration history. */ }
  }
  return { queued };
}

export async function executeQuoSyncJob(database: typeof db, env: ApiEnv, logger: Logger, claimed: ClaimedIntegrationJob) {
  try {
    if (claimed.job.failures >= claimed.job.maxFailures) {
      await finishIntegrationJob(database, claimed, { state: "dead", attemptState: "failed", code: "integration_retry_exhausted" });
      return;
    }
    const [connection] = await database.select().from(connectorConfigs).where(and(eq(connectorConfigs.id, claimed.job.connectorConfigId), eq(connectorConfigs.workspaceId, claimed.job.workspaceId))).limit(1);
    if (!connection) throw new Error("integration_disconnected");
    if (claimed.job.trigger === "scheduled" && (connection.config.quo as Record<string, unknown> | undefined)?.autoSync === false) {
      await finishIntegrationJob(database, claimed, { state: "succeeded", attemptState: "succeeded", code: "quo_auto_sync_disabled" });
      return;
    }
    const actor = await syncActor(database, connection, claimed.job.requestedByMembershipId);
    const result = await syncQuoCommunications(database, { connectorConfigId: connection.id, limit: 50, contactsPages: 2 }, { ...actor, logger, correlationId: claimed.job.correlationId, secretsEncryptionKey: env.secretsEncryptionKey }, {
      jobId: claimed.job.id, attempt: claimed.job.attempts, completedEntities: [],
      beforeNetwork: () => withIntegrationLease(database, claimed, async () => undefined),
      persist: (operation) => withIntegrationLease(database, claimed, operation),
      effect: (operation) => withIntegrationLease(database, claimed, operation),
    });
    await finishIntegrationJob(database, claimed, { state: "succeeded", attemptState: result.hasMore ? "partial" : "succeeded", result: { fetchedCounts: result, projectionCounts: { contactsCreated: result.crmContacts, leadsCreated: result.crmLeads }, diagnostics: result.diagnostics, warnings: result.warnings, freshness: result.freshness, hasMore: result.hasMore } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "integration_lease_lost") return;
    const deferred = isIntegrationOperationBlocked(error) || message === "integration_changed" || message === "quo_sync_already_running";
    const code = /^(quo_|integration_)/.test(message) ? message : "quo_sync_failed";
    const partial = error instanceof QuoSyncError ? error : undefined;
    await finishIntegrationJob(database, claimed, { state: partial && !partial.retryable ? "dead" : "retry", attemptState: deferred ? "deferred" : partial ? "partial" : "failed", code, failure: !deferred,
      delayMs: Math.max(partial?.retryAfterMs ?? 0, Math.min(3_600_000, 30_000 * 2 ** claimed.job.failures)),
      ...(partial ? { result: { fetchedCounts: partial.summary, projectionCounts: { contactsCreated: partial.summary.crmContacts, leadsCreated: partial.summary.crmLeads }, diagnostics: partial.summary.diagnostics, warnings: partial.summary.warnings, freshness: partial.summary.freshness, hasMore: partial.summary.hasMore } } : {}),
    });
    logger.error(`Quo synchronization ${claimed.job.id}: ${code}`);
  }
}
