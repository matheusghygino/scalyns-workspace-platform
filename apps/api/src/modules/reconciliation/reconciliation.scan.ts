import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import {
  communicationConversations,
  communicationIdentities,
  communicationMessages,
  contacts,
  connectorConfigs,
  crmServices,
  jobberClients,
  jobberInvoices,
  jobberJobs,
  jobberQuotes,
  leads,
  pipelineStages,
  pipelines,
  reconciliationConfigs,
  reconciliationEvents,
  workRequests,
  activities,
  type db,
} from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { phoneMatchKey } from "../../shared/phone.js";
import { acquireWorkspaceScanLease, getCheckpoint, heartbeatWorkspaceScanLease, recordReconciliationEvent, releaseWorkspaceScanLease, saveCheckpoint } from "./reconciliation.events.js";
import { claimReconciliationScanRun, deferReconciliationScanRun, finishReconciliationScanRun, heartbeatReconciliationScanRun, requestScheduledReconciliationScan } from "./reconciliation.runs.js";
import { caseFingerprint, isLikelySpamOrTest, type ReconciliationFinding } from "./reconciliation.model.js";
import { applyReconciliationCase, ensureReconciliationConfig, getReconciliationConfig, processReconciliationEvent, resolveReconciliationActor, upsertFinding } from "./reconciliation.service.js";
import { notifyReconciliationCase } from "./reconciliation.notifications.js";
import { findExactContactDuplicateGroups, findExactOpportunityDuplicateGroups, normalizeContactName } from "../lifecycle/reconciliation.service.js";

type ScanOptions = { batchSize?: number; workspaceId?: string; full?: boolean; logger?: ScanLogger };
type ScanLogger = { info: (message: string, fields?: Record<string, unknown>) => void; error: (message: string, fields?: Record<string, unknown>) => void };
const defaultWindowMs = 24 * 60 * 60_000;

/** Dedicated consumer for scan requests. Kept independent from the scheduled-scan lane
 * so a long lifecycle/integration cycle cannot leave an MCP scan pending forever. */
export async function runRequestedReconciliationScans(database: typeof db, options: ScanOptions = {}) {
  const batchSize = Math.min(Math.max(options.batchSize ?? 5, 1), 25);
  let processed = 0;
  let queuedEvents = 0;
  let cases = 0;
  let applied = 0;
  for (let index = 0; index < batchSize; index += 1) {
    const claimed = await claimReconciliationScanRun(database);
    if (!claimed) break;
    const startedAt = Date.now();
    const baseFields = { runId: claimed.run.id, workspaceId: claimed.run.workspaceId, mode: claimed.run.mode, attempt: claimed.run.attempts };
    options.logger?.info("reconciliation.scan.claimed", baseFields);
    const lease = await acquireWorkspaceScanLease(database, claimed.run.workspaceId);
    if (!lease) {
      await deferReconciliationScanRun(database, claimed, "workspace_scan_busy");
      options.logger?.info("reconciliation.scan.deferred", { ...baseFields, reason: "workspace_scan_busy" });
      continue;
    }
    const heartbeat = setInterval(() => {
      void Promise.all([
        heartbeatReconciliationScanRun(database, claimed, { phase: "heartbeat" }),
        heartbeatWorkspaceScanLease(database, claimed.run.workspaceId, lease.token),
      ]).catch(() => undefined);
    }, 60_000);
    heartbeat.unref?.();
    try {
      const hooks = {
        scanRunId: claimed.run.id,
        onProgress: async (progress: Record<string, unknown>) => {
          await heartbeatReconciliationScanRun(database, claimed, progress);
        },
      };
      const result = claimed.run.mode === "reprocess"
        ? await reprocessWorkspace(database, claimed.run.workspaceId, claimed.run.scope, hooks)
        : await scanWorkspace(database, claimed.run.workspaceId, claimed.run.mode === "full", hooks);
      await finishReconciliationScanRun(database, claimed, { state: "succeeded", result: { ...result } });
      queuedEvents += result.queuedEvents;
      cases += result.cases;
      applied += result.applied;
      processed += 1;
      options.logger?.info("reconciliation.scan.completed", {
        ...baseFields,
        durationMs: Date.now() - startedAt,
        queuedEvents: result.queuedEvents,
        cases: result.cases,
        applied: result.applied,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "reconciliation_scan_failed";
      await finishReconciliationScanRun(database, claimed, { state: "failed", error: message });
      options.logger?.error("reconciliation.scan.failed", { ...baseFields, durationMs: Date.now() - startedAt, error: message });
    } finally {
      clearInterval(heartbeat);
      await releaseWorkspaceScanLease(database, claimed.run.workspaceId, lease.token);
    }
  }
  return { processed, queuedEvents, cases, applied };
}

/** Scheduled reconciliation remains periodic and does not consume user-requested runs. */
export async function scanDueReconciliationWorkspaces(database: typeof db, options: ScanOptions = {}) {
  const batchSize = Math.min(Math.max(options.batchSize ?? 3, 1), 25);
  const now = new Date();
  const uncoveredWorkspaces: string[] = [];
  if (!options.workspaceId) {
    const uncovered = await database
      .select({ workspaceId: connectorConfigs.workspaceId })
      .from(connectorConfigs)
      .where(and(
        eq(connectorConfigs.enabled, true),
        eq(connectorConfigs.status, "connected"),
        isNull(connectorConfigs.pausedAt),
        isNull(connectorConfigs.disconnectedAt),
        inArray(connectorConfigs.connectorKey, ["jobber", "quo", "slack"]),
        sql`not exists (select 1 from reconciliation_configs rc where rc.workspace_id = ${connectorConfigs.workspaceId})`,
      ))
      .groupBy(connectorConfigs.workspaceId)
      .limit(batchSize);
    for (const row of uncovered) {
      await ensureReconciliationConfig(database, row.workspaceId);
      uncoveredWorkspaces.push(row.workspaceId);
    }
  }
  const configured = options.workspaceId
    ? [{ workspaceId: options.workspaceId }]
    : await database
        .select({ workspaceId: reconciliationConfigs.workspaceId })
        .from(reconciliationConfigs)
        .where(and(
          eq(reconciliationConfigs.enabled, true),
          or(isNull(reconciliationConfigs.scanLeaseUntil), lte(reconciliationConfigs.scanLeaseUntil, now)),
          or(isNull(reconciliationConfigs.lastScanAt), lte(reconciliationConfigs.lastScanAt, new Date(now.getTime() - 60_000))),
        ))
        .orderBy(asc(reconciliationConfigs.lastScanAt), asc(reconciliationConfigs.workspaceId))
        .limit(batchSize);
  const seen = new Set(configured.map((row) => row.workspaceId));
  const configs = [...configured, ...uncoveredWorkspaces.filter((workspaceId) => !seen.has(workspaceId)).map((workspaceId) => ({ workspaceId }))].slice(0, batchSize);
  let queuedRuns = 0;
  for (const config of configs) {
    const run = await requestScheduledReconciliationScan(database, config.workspaceId);
    if (run.run && !run.coalesced) queuedRuns += 1;
  }
  options.logger?.info("reconciliation.scheduled_scan.queued", { queuedRuns });
  return { processed: queuedRuns, scanned: 0, queuedEvents: 0, cases: 0, applied: 0, queuedRuns };
}

export async function scanWorkspace(database: typeof db, workspaceId: string, full = false, hooks: { onProgress?: (progress: Record<string, unknown>) => Promise<void> | void; scanRunId?: string } = {}) {
  const config = await ensureReconciliationConfig(database, workspaceId);
  const settings = await getReconciliationConfig(database, workspaceId);
  const connections = await database
    .select()
    .from(connectorConfigs)
    .where(and(
      eq(connectorConfigs.workspaceId, workspaceId),
      eq(connectorConfigs.enabled, true),
      eq(connectorConfigs.status, "connected"),
      isNull(connectorConfigs.pausedAt),
      isNull(connectorConfigs.disconnectedAt),
      inArray(connectorConfigs.connectorKey, ["jobber", "quo", "slack"]),
    ))
    .orderBy(asc(connectorConfigs.connectorKey), asc(connectorConfigs.createdAt));
  let queuedEvents = 0;
  for (const connection of connections) {
    if (connection.connectorKey === "jobber") queuedEvents += await scanJobber(database, workspaceId, connection.id, full, hooks.onProgress, hooks.scanRunId);
    if (connection.connectorKey === "quo") queuedEvents += await scanQuo(database, workspaceId, connection.id, full, settings.rules.scanWindowMinutes, hooks.onProgress, hooks.scanRunId);
  }
  await hooks.onProgress?.({ phase: "native", queuedEvents });
  const native = await scanNative(database, workspaceId, settings.mode, settings.rules);
  await database.update(reconciliationConfigs).set({ lastScanAt: new Date(), updatedAt: new Date() }).where(eq(reconciliationConfigs.id, config.id));
  await createAuditLog(database, { action: "reconciliation.scan.completed", workspaceId, resourceType: "reconciliation_config", resourceId: config.id, metadata: { queuedEvents, cases: native.cases, applied: native.applied, full } });
  await hooks.onProgress?.({ phase: "complete", queuedEvents, cases: native.cases, applied: native.applied });
  return { queuedEvents, cases: native.cases, applied: native.applied, connections: connections.length };
}

/** Re-evaluate persisted normalized events without refetching providers. The bounded
 * snapshot makes a replay deterministic and safe to retry after a worker restart. */
async function reprocessWorkspace(
  database: typeof db,
  workspaceId: string,
  rawScope: Record<string, unknown>,
  hooks: { onProgress?: (progress: Record<string, unknown>) => Promise<void> | void },
) {
  const scope = reprocessScope(rawScope);
  const conditions = [
    eq(reconciliationEvents.workspaceId, workspaceId),
    scope.providers.length ? inArray(reconciliationEvents.provider, scope.providers) : undefined,
    scope.eventIds.length ? inArray(reconciliationEvents.id, scope.eventIds) : undefined,
    scope.after ? gte(reconciliationEvents.occurredAt, scope.after) : undefined,
    lte(reconciliationEvents.occurredAt, scope.before),
  ];
  const events = await database
    .select()
    .from(reconciliationEvents)
    .where(and(...conditions))
    .orderBy(asc(reconciliationEvents.occurredAt), asc(reconciliationEvents.id))
    .limit(scope.limit);
  let cases = 0;
  let applied = 0;
  let failures = 0;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index]!;
    try {
      const result = await processReconciliationEvent(database, workspaceId, {
        id: event.id,
        workspaceId: event.workspaceId,
        connectorConfigId: event.connectorConfigId,
        provider: event.provider,
        externalEventId: event.externalEventId,
        eventType: event.eventType,
        externalEntityId: event.externalEntityId,
        occurredAt: event.occurredAt,
        payload: event.payload,
      });
      cases += result.cases.length;
      applied += result.applied;
    } catch {
      failures += 1;
    }
    if ((index + 1) % 25 === 0 || index + 1 === events.length) {
      await hooks.onProgress?.({ phase: "reprocess", reprocessedEvents: index + 1, cases, applied, failures, snapshotBefore: scope.before.toISOString() });
    }
  }
  const truncated = events.length === scope.limit;
  await createAuditLog(database, {
    action: "reconciliation.scan.reprocessed",
    workspaceId,
    resourceType: "reconciliation_scan",
    metadata: { reprocessedEvents: events.length, cases, applied, failures, providers: scope.providers, snapshotBefore: scope.before.toISOString(), truncated },
  });
  return { queuedEvents: 0, cases, applied, connections: 0, reprocessedEvents: events.length, failures, truncated, snapshotBefore: scope.before.toISOString() };
}

function reprocessScope(raw: Record<string, unknown>) {
  const providers = Array.isArray(raw.providers) ? raw.providers.filter((value): value is string => typeof value === "string" && value.length > 0).slice(0, 10) : [];
  const eventIds = Array.isArray(raw.eventIds) ? raw.eventIds.filter((value): value is string => typeof value === "string" && value.length > 0).slice(0, 500) : [];
  const parsedAfter = typeof raw.after === "string" ? new Date(raw.after) : null;
  const parsedBefore = typeof raw.before === "string" ? new Date(raw.before) : null;
  return {
    providers,
    eventIds,
    after: parsedAfter && Number.isFinite(parsedAfter.getTime()) ? parsedAfter : null,
    before: parsedBefore && Number.isFinite(parsedBefore.getTime()) ? parsedBefore : new Date(),
    limit: typeof raw.limit === "number" && Number.isInteger(raw.limit) ? Math.min(Math.max(raw.limit, 1), 10_000) : 10_000,
  };
}

async function scanJobber(database: typeof db, workspaceId: string, connectionId: string, full: boolean, onProgress?: (progress: Record<string, unknown>) => Promise<void> | void, scanRunId?: string) {
  const cutoff = new Date(Date.now() - defaultWindowMs);
  const pageSize = 1000;
  const maxPages = 200;
  let queued = 0;

  const scanStream = async <T extends { updatedAt: Date; id: string }>(
    stream: string,
    load: (cursor: { updatedAt: Date; id: string } | null) => Promise<T[]>,
    persist: (row: T) => Promise<void>,
  ) => {
    const checkpoint = await getCheckpoint(database, workspaceId, connectionId, stream);
    let cursor = full ? null : parseCheckpointCursor(checkpoint?.cursor);
    let watermark = full ? null : checkpoint?.watermark ?? null;
    let complete = false;
    let scanned = 0;
    let streamQueued = 0;
    for (let page = 0; page < maxPages; page += 1) {
      const rows = await load(cursor);
      if (!rows.length) {
        complete = true;
        break;
      }
      scanned += rows.length;
      for (const row of rows) {
        const before = queued;
        await persist(row);
        if (queued > before) streamQueued += 1;
      }
      const last = rows[rows.length - 1]!;
      cursor = { updatedAt: last.updatedAt, id: last.id };
      watermark = latestDate(watermark, last.updatedAt);
      complete = rows.length < pageSize;
      await saveCheckpoint(database, {
        workspaceId, connectorConfigId: connectionId, provider: "jobber", stream,
        watermark, cursor: JSON.stringify(cursor), state: complete ? "complete" : "running",
        success: complete,
        coverage: { scanned, queuedEvents: streamQueued, page: page + 1, complete },
      });
      await onProgress?.({ phase: stream, queuedEvents: queued, offset: scanned, page: page + 1, complete });
      if (complete) break;
    }
    if (complete) {
      await saveCheckpoint(database, {
        workspaceId, connectorConfigId: connectionId, provider: "jobber", stream,
        watermark, cursor: cursor ? JSON.stringify(cursor) : null, state: "complete", success: true,
        coverage: { scanned, queuedEvents: streamQueued, complete: true, watermark: watermark?.toISOString() ?? null },
      });
    }
    return streamQueued;
  };

  await scanStream("jobber.clients", async (cursor) => {
    return database
      .select()
      .from(jobberClients)
      .where(and(
        eq(jobberClients.workspaceId, workspaceId),
        eq(jobberClients.connectorConfigId, connectionId),
        full ? undefined : cursor
          ? or(gt(jobberClients.updatedAt, cursor.updatedAt), and(eq(jobberClients.updatedAt, cursor.updatedAt), gt(jobberClients.id, cursor.id)))
          : gte(jobberClients.updatedAt, (await getCheckpoint(database, workspaceId, connectionId, "jobber.clients"))?.watermark ?? cutoff),
      ))
      .orderBy(asc(jobberClients.updatedAt), asc(jobberClients.id))
      .limit(pageSize);
  }, async (client) => {
    const clientIds = [client.jobberId];
    const counts = await database
      .select({ clientJobberId: jobberJobs.clientJobberId, total: count(), completed: sql<number>`count(*) filter (where ${jobberJobs.completedAt} is not null or lower(coalesce(${jobberJobs.jobStatus}, '')) in ('complete','completed','done','closed'))::int` })
      .from(jobberJobs)
      .where(and(eq(jobberJobs.workspaceId, workspaceId), eq(jobberJobs.connectorConfigId, connectionId), inArray(jobberJobs.clientJobberId, clientIds)))
      .groupBy(jobberJobs.clientJobberId);
    const countsByClient = new Map(counts.map((row) => [row.clientJobberId, { total: Number(row.total), completed: Number(row.completed) }]));
    const occurredAt = client.jobberUpdatedAt ?? client.updatedAt;
    const facts = countsByClient.get(client.jobberId) ?? { total: 0, completed: 0 };
    const result = await recordReconciliationEvent(database, {
      workspaceId, connectorConfigId: connectionId, provider: "jobber", scanRunId,
      externalEventId: `jobber:client:${client.jobberId}:${occurredAt.toISOString()}`,
      eventType: "jobber.client_observed", entityType: "jobber_client", externalEntityId: client.jobberId,
      sourceVersion: occurredAt.toISOString(), occurredAt,
      payload: { clientId: client.jobberId, name: client.name, phone: client.primaryPhone, email: client.primaryEmail, jobs: facts.total, completedJobs: facts.completed },
    });
    if (!result.duplicate) queued += 1;
  });

  await scanStream("jobber.jobs", async (cursor) => database
    .select()
    .from(jobberJobs)
    .where(and(
      eq(jobberJobs.workspaceId, workspaceId),
      eq(jobberJobs.connectorConfigId, connectionId),
      full ? undefined : cursor
        ? or(gt(jobberJobs.updatedAt, cursor.updatedAt), and(eq(jobberJobs.updatedAt, cursor.updatedAt), gt(jobberJobs.id, cursor.id)))
        : gte(jobberJobs.updatedAt, (await getCheckpoint(database, workspaceId, connectionId, "jobber.jobs"))?.watermark ?? cutoff),
    ))
    .orderBy(asc(jobberJobs.updatedAt), asc(jobberJobs.id))
    .limit(pageSize), async (job) => {
    const clientsById = await clientMap(database, workspaceId, connectionId, [job.clientJobberId]);
    const client = job.clientJobberId ? clientsById.get(job.clientJobberId) : undefined;
    const occurredAt = job.jobberUpdatedAt ?? job.updatedAt;
    const result = await recordReconciliationEvent(database, {
      workspaceId, connectorConfigId: connectionId, provider: "jobber", scanRunId,
      externalEventId: `jobber:job:${job.jobberId}:${occurredAt.toISOString()}`,
      eventType: "jobber.job_observed", entityType: "jobber_job", externalEntityId: job.jobberId,
      sourceVersion: occurredAt.toISOString(), occurredAt,
      payload: { jobId: job.jobberId, clientId: job.clientJobberId, status: job.jobStatus, completed: isCompleted(job.jobStatus, job.completedAt), completedAt: job.completedAt?.toISOString() ?? null, clientName: client?.name ?? job.clientName, phone: client?.primaryPhone, email: client?.primaryEmail, valueAmount: job.totalAmount ?? job.total, currency: job.currency },
    });
    if (!result.duplicate) queued += 1;
  });

  await scanStream("jobber.quotes", async (cursor) => database
    .select()
    .from(jobberQuotes)
    .where(and(
      eq(jobberQuotes.workspaceId, workspaceId),
      eq(jobberQuotes.connectorConfigId, connectionId),
      full ? undefined : cursor
        ? or(gt(jobberQuotes.updatedAt, cursor.updatedAt), and(eq(jobberQuotes.updatedAt, cursor.updatedAt), gt(jobberQuotes.id, cursor.id)))
        : gte(jobberQuotes.updatedAt, (await getCheckpoint(database, workspaceId, connectionId, "jobber.quotes"))?.watermark ?? cutoff),
    ))
    .orderBy(asc(jobberQuotes.updatedAt), asc(jobberQuotes.id))
    .limit(pageSize), async (quote) => {
    const clientsById = await clientMap(database, workspaceId, connectionId, [quote.clientJobberId]);
    const client = quote.clientJobberId ? clientsById.get(quote.clientJobberId) : undefined;
    const occurredAt = quote.jobberUpdatedAt ?? quote.updatedAt;
    const result = await recordReconciliationEvent(database, {
      workspaceId, connectorConfigId: connectionId, provider: "jobber", scanRunId,
      externalEventId: `jobber:quote:${quote.jobberId}:${occurredAt.toISOString()}`,
      eventType: "jobber.quote_observed", entityType: "jobber_quote", externalEntityId: quote.jobberId,
      sourceVersion: occurredAt.toISOString(), occurredAt,
      payload: { quoteId: quote.jobberId, quoteNumber: quote.quoteNumber, title: quote.title, status: quote.quoteStatus, sentAt: quote.sentAt?.toISOString() ?? null, acceptedAt: quote.acceptedAt?.toISOString() ?? null, clientId: quote.clientJobberId, clientName: client?.name ?? quote.clientName, phone: client?.primaryPhone, email: client?.primaryEmail },
    });
    if (!result.duplicate) queued += 1;
  });

  await scanStream("jobber.invoices", async (cursor) => database
    .select()
    .from(jobberInvoices)
    .where(and(
      eq(jobberInvoices.workspaceId, workspaceId),
      eq(jobberInvoices.connectorConfigId, connectionId),
      full ? undefined : cursor
        ? or(gt(jobberInvoices.updatedAt, cursor.updatedAt), and(eq(jobberInvoices.updatedAt, cursor.updatedAt), gt(jobberInvoices.id, cursor.id)))
        : gte(jobberInvoices.updatedAt, (await getCheckpoint(database, workspaceId, connectionId, "jobber.invoices"))?.watermark ?? cutoff),
    ))
    .orderBy(asc(jobberInvoices.updatedAt), asc(jobberInvoices.id))
    .limit(pageSize), async (invoice) => {
    const clientsById = await clientMap(database, workspaceId, connectionId, [invoice.clientJobberId]);
    const client = invoice.clientJobberId ? clientsById.get(invoice.clientJobberId) : undefined;
    const occurredAt = invoice.jobberUpdatedAt ?? invoice.updatedAt;
    const result = await recordReconciliationEvent(database, {
      workspaceId, connectorConfigId: connectionId, provider: "jobber", scanRunId,
      externalEventId: `jobber:invoice:${invoice.jobberId}:${occurredAt.toISOString()}`,
      eventType: "jobber.invoice_observed", entityType: "jobber_invoice", externalEntityId: invoice.jobberId,
      sourceVersion: occurredAt.toISOString(), occurredAt,
      payload: { invoiceId: invoice.jobberId, clientId: invoice.clientJobberId, status: invoice.invoiceStatus, issuedDate: invoice.issuedDate?.toISOString() ?? null, receivedDate: invoice.receivedDate?.toISOString() ?? null, clientName: client?.name ?? invoice.clientName, phone: client?.primaryPhone, email: client?.primaryEmail },
    });
    if (!result.duplicate) queued += 1;
  });
  return queued;
}

async function clientMap(database: typeof db, workspaceId: string, connectionId: string, clientIds: Array<string | null>) {
  const unique = [...new Set(clientIds.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return new Map<string, typeof jobberClients.$inferSelect>();
  const rows = await database.select().from(jobberClients).where(and(eq(jobberClients.workspaceId, workspaceId), eq(jobberClients.connectorConfigId, connectionId), inArray(jobberClients.jobberId, unique)));
  return new Map(rows.map((client) => [client.jobberId, client]));
}

async function scanQuo(database: typeof db, workspaceId: string, connectionId: string, full: boolean, scanWindowMinutes: number, onProgress?: (progress: Record<string, unknown>) => Promise<void> | void, scanRunId?: string) {
  const checkpoint = await getCheckpoint(database, workspaceId, connectionId, "quo.conversations");
  const cutoff = new Date(Date.now() - Math.max(scanWindowMinutes, 15) * 60_000);
  const pageSize = 1000;
  const maxPages = 200;
  let queued = 0;
  let watermark = full ? null : checkpoint?.watermark ?? null;
  let cursor = full ? null : parseCheckpointCursor(checkpoint?.cursor);
  let complete = false;
  let scanned = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const rows = await database
      .select()
      .from(communicationConversations)
      .where(and(
        eq(communicationConversations.workspaceId, workspaceId),
        eq(communicationConversations.connectorConfigId, connectionId),
        isNull(communicationConversations.archivedAt),
        full ? undefined : cursor
          ? or(gt(communicationConversations.updatedAt, cursor.updatedAt), and(eq(communicationConversations.updatedAt, cursor.updatedAt), gt(communicationConversations.id, cursor.id)))
          : gte(communicationConversations.updatedAt, checkpoint?.watermark ?? cutoff),
      ))
      .orderBy(asc(communicationConversations.updatedAt), asc(communicationConversations.id))
      .limit(pageSize);
    if (!rows.length) {
      complete = true;
      break;
    }
    scanned += rows.length;
    const ids = rows.map((row) => row.id);
    const [messages, identities] = await Promise.all([
      database.select().from(communicationMessages).where(and(eq(communicationMessages.workspaceId, workspaceId), inArray(communicationMessages.conversationId, ids))).orderBy(desc(communicationMessages.receivedAt)).limit(5000),
      database.select().from(communicationIdentities).where(and(eq(communicationIdentities.workspaceId, workspaceId), eq(communicationIdentities.provider, "quo"), isNull(communicationIdentities.archivedAt))).limit(5000),
    ]);
    const messagesByConversation = new Map<string, typeof messages>();
    for (const message of messages) {
      if (!message.conversationId) continue;
      const list = messagesByConversation.get(message.conversationId) ?? [];
      list.push(message);
      messagesByConversation.set(message.conversationId, list);
    }
    for (const conversation of rows) {
      const conversationMessages = messagesByConversation.get(conversation.id) ?? [];
      const inbound = conversationMessages.find((message) => message.direction === "inbound") ?? conversationMessages[0];
      const participant = conversation.participants?.[0];
      const phone = phoneMatchKey(participant?.phone) ? participant?.phone : undefined;
      const identity = phone ? identities.find((item) => phoneMatchKey(item.phone) === phoneMatchKey(phone)) : undefined;
      const occurredAt = conversation.lastActivityAt ?? inbound?.receivedAt ?? conversation.updatedAt;
      const result = await recordReconciliationEvent(database, {
        workspaceId, connectorConfigId: connectionId, provider: "quo", scanRunId,
        externalEventId: `quo:conversation:${conversation.externalId}:${occurredAt.toISOString()}`,
        eventType: "quo.conversation_observed", entityType: "communication_conversation", externalEntityId: conversation.externalId,
        sourceVersion: occurredAt.toISOString(), occurredAt,
        payload: { conversationId: conversation.externalId, conversationRowId: conversation.id, contactId: conversation.contactId, leadId: conversation.leadId, identityId: identity?.id, contactName: participant?.name ?? identity?.displayName, phone, email: identity?.email, body: inbound?.body?.slice(0, 4000) ?? null, direction: inbound?.direction ?? null, hasInbound: conversationMessages.some((message) => message.direction === "inbound") },
      });
      if (!result.duplicate) queued += 1;
    }
    const last = rows[rows.length - 1]!;
    cursor = { updatedAt: last.updatedAt, id: last.id };
    watermark = latestDate(watermark, last.updatedAt);
    complete = rows.length < pageSize;
    await saveCheckpoint(database, {
      workspaceId, connectorConfigId: connectionId, provider: "quo", stream: "quo.conversations",
      watermark, cursor: JSON.stringify(cursor), state: complete ? "complete" : "running", success: complete,
      coverage: { scanned, queuedEvents: queued, page: page + 1, complete },
    });
    await onProgress?.({ phase: "quo.conversations", queuedEvents: queued, offset: scanned, page: page + 1, complete });
    if (complete) break;
  }
  if (complete) await saveCheckpoint(database, {
    workspaceId, connectorConfigId: connectionId, provider: "quo", stream: "quo.conversations",
    watermark, cursor: cursor ? JSON.stringify(cursor) : null, state: "complete", success: true,
    coverage: { scanned, queuedEvents: queued, complete: true, watermark: watermark?.toISOString() ?? null },
  });
  return queued;
}
async function scanNative(database: typeof db, workspaceId: string, mode: "observe" | "assisted" | "controlled_automatic", rules: Awaited<ReturnType<typeof getReconciliationConfig>>["rules"]) {
  let cases = 0;
  let applied = 0;
  const actorCache = new Map<string, { membershipId: string; userId: string; workspaceId: string } | undefined>();
  type CaseRow = Awaited<ReturnType<typeof upsertFinding>>["case"];
  const upsert = async (finding: ReconciliationFinding) => {
    const result = await upsertFinding(database, workspaceId, null, mode, finding);
    if (result.created || result.changed) {
      cases += 1;
      await notifyReconciliationCase(database, result.case, rules);
    }
    return result.case;
  };
  const tryAutoApply = async (caseRow: CaseRow, permissions: string[], enabled: boolean) => {
    if (!enabled || mode !== "controlled_automatic" || caseRow.status !== "open") return;
    const cacheKey = permissions.join("|");
    if (!actorCache.has(cacheKey)) actorCache.set(cacheKey, await resolveReconciliationActor(database, workspaceId, ["reconciliation.apply.workspace", ...permissions]));
    const actor = actorCache.get(cacheKey);
    if (!actor) return;
    try {
      await applyReconciliationCase(database, workspaceId, caseRow.id, actor, { expectedVersion: caseRow.version, idempotencyKey: `auto-native:${caseRow.id}:${caseRow.version}` });
      applied += 1;
    } catch {
      /* The case remains open with the failed effect/history recorded by the service. */
    }
  };

  for (const group of await findExactContactDuplicateGroups(database, workspaceId)) {
    if (group.duplicateIds.length) {
      const row = await upsert({
        provider: "native",
        caseType: "exact_duplicate_contacts",
        entityType: "contact",
        entityId: group.survivorId,
        externalEntityId: null,
        contactId: group.survivorId,
        classification: "exact_identity",
        confidence: 100,
        severity: "critical",
        title: `Duplicidade exata de contato: ${group.name}`,
        summary: "Nome completo normalizado e e-mail principal normalizado são idênticos, sem conflito de organização ou vínculo externo. A mesclagem preserva todos os registros e vínculos válidos.",
        evidence: group.evidence,
        conflicts: group.conflicts,
        proposal: { action: "merge_contacts", contactIds: [group.survivorId, ...group.duplicateIds] },
        fingerprint: caseFingerprint(["native", "exact_duplicate_contacts", group.name, group.email]),
      });
      await tryAutoApply(row, ["contacts.update.workspace", "leads.update.workspace"], rules.autoMergeExactIdentity);
    }
    if (group.conflicts.length) {
      await upsert({
        provider: "native", caseType: "contact_identity_conflict", entityType: "contact", entityId: group.survivorId, externalEntityId: null,
        contactId: group.survivorId, classification: "identity_conflict", confidence: 100, severity: "critical",
        title: `Identidade exata com conflito externo: ${group.name}`,
        summary: "Nome e e-mail principal coincidem, mas organização ou vínculos externos divergem. Nenhum merge é permitido.",
        evidence: group.evidence, conflicts: group.conflicts,
        proposal: { action: "manual_review", reason: "Revisar organização e vínculos Jobber/Quo antes de qualquer mesclagem." },
        fingerprint: caseFingerprint(["native", "contact_identity_conflict", group.name, group.email]),
      });
    }
  }

  const allActivities: Array<typeof activities.$inferSelect> = [];
  for (let offset = 0, page = 0; page < rules.scanMaxPages; page += 1) {
    const rows = await database.select().from(activities).where(and(eq(activities.workspaceId, workspaceId), eq(activities.status, "pending"), isNull(activities.archivedAt))).orderBy(asc(activities.createdAt), asc(activities.id)).limit(rules.scanPageSize).offset(offset);
    allActivities.push(...rows);
    offset += rows.length;
    if (rows.length < rules.scanPageSize) break;
  }
  const allRequests: Array<typeof workRequests.$inferSelect> = [];
  for (let offset = 0, page = 0; page < rules.scanMaxPages; page += 1) {
    const rows = await database.select().from(workRequests).where(and(eq(workRequests.workspaceId, workspaceId), isNull(workRequests.archivedAt), inArray(workRequests.status, ["new", "todo", "in_progress", "waiting", "blocked"]))).orderBy(asc(workRequests.createdAt), asc(workRequests.id)).limit(rules.scanPageSize).offset(offset);
    allRequests.push(...rows);
    offset += rows.length;
    if (rows.length < rules.scanPageSize) break;
  }
  const serviceLeadIds = new Set<string>();
  for (const activity of allActivities) if (activity.leadId) serviceLeadIds.add(activity.leadId);
  for (const request of allRequests) {
    const leadId = relatedLeadId(request.relatedProjectRef);
    if (leadId) serviceLeadIds.add(leadId);
  }
  const completedServices = await loadCompletedServices(database, workspaceId, [...serviceLeadIds], rules.scanPageSize);

  for (const activity of allActivities) {
    if (!activity.dueAt) {
      await upsert({
        provider: "native", caseType: "activity_missing_due_date", entityType: "activity", entityId: activity.id, externalEntityId: null,
        contactId: activity.contactId, leadId: activity.leadId, activityId: activity.id, classification: "missing_due_date", confidence: 100, severity: "warning",
        title: `Atividade sem prazo: ${activity.title}`,
        summary: "A atividade está pendente sem prazo. Nenhum prazo é inventado; ela permanece sem vencimento até existir uma regra operacional ou data confirmada.",
        evidence: [{ type: "activity", activityId: activity.id, status: activity.status, priority: activity.priority, createdAt: activity.createdAt.toISOString(), dueAt: null }],
        proposal: { action: "manual_review", reason: "Definir um prazo somente se existir uma regra operacional válida ou uma data confirmada." },
        fingerprint: caseFingerprint(["native", "activity_missing_due_date", activity.id]),
      });
    }
    const service = completionEvidenceForActivity(activity, completedServices);
    if (service) {
      const row = await upsert({
        provider: "native", caseType: "activity_completed_evidence", entityType: "activity", entityId: activity.id, externalEntityId: service.externalId,
        contactId: activity.contactId, leadId: activity.leadId, activityId: activity.id, classification: "external_completion_evidence", confidence: 95, severity: "info",
        title: `Atividade com evidência externa de conclusão: ${activity.title}`,
        summary: "Um serviço Jobber concluído corresponde a esta atividade. A conclusão só é aplicada com a evidência registrada.",
        evidence: [{ type: "activity", activityId: activity.id, status: activity.status, dueAt: activity.dueAt?.toISOString() ?? null, startAt: activity.startAt?.toISOString() ?? null }, { type: "crm_service", serviceId: service.id, provider: service.provider, externalId: service.externalId, jobExternalId: service.jobExternalId, status: service.status, scheduledAt: service.scheduledAt?.toISOString() ?? null, completedAt: service.completedAt?.toISOString() ?? null }],
        proposal: { action: "complete_activity", activityId: activity.id, evidence: [{ serviceId: service.id, externalId: service.externalId }] },
        fingerprint: caseFingerprint(["native", "activity_completed_evidence", activity.id, service.id]),
      });
      await tryAutoApply(row, ["activities.complete.workspace"], rules.autoCompleteActivityFromExternalEvidence);
    }
    if (isLikelySpamOrTest({ text: `${activity.title} ${activity.description ?? ""}` })) {
      await upsert({
        provider: "native", caseType: "historical_activity_review", entityType: "activity", entityId: activity.id, externalEntityId: null,
        contactId: activity.contactId, leadId: activity.leadId, activityId: activity.id, classification: "test_or_spam_record", confidence: 80, severity: "warning",
        title: `Atividade possivelmente histórica ou de teste: ${activity.title}`,
        summary: "O título ou a descrição contém sinais de teste/spam. A revisão deve decidir se o registro deve ser cancelado, sem exclusão automática.",
        evidence: [{ type: "activity", activityId: activity.id, status: activity.status, createdAt: activity.createdAt.toISOString() }],
        proposal: { action: "manual_review", reason: "Confirmar se o registro é histórico/teste antes de cancelar ou manter." },
        fingerprint: caseFingerprint(["native", "historical_activity_review", activity.id]),
      });
    }
  }

  const duplicateActivities = new Map<string, Array<typeof activities.$inferSelect>>();
  for (const activity of allActivities) {
    if (!activity.leadId && !activity.contactId) continue;
    const key = `${activity.leadId ?? ""}|${activity.contactId ?? ""}|${normalizeContactName(activity.title) ?? ""}|${activity.dueAt?.toISOString() ?? ""}`;
    duplicateActivities.set(key, [...(duplicateActivities.get(key) ?? []), activity]);
  }
  for (const rows of duplicateActivities.values()) {
    if (rows.length < 2) continue;
    const ids = rows.map((row) => row.id).sort();
    await upsert({
      provider: "native", caseType: "duplicate_activity", entityType: "activity", entityId: ids[0]!, externalEntityId: null,
      contactId: rows[0]!.contactId, leadId: rows[0]!.leadId, activityId: ids[0]!, classification: "duplicate_task", confidence: 95, severity: "warning",
      title: `Atividades duplicadas: ${rows[0]!.title}`,
      summary: "Mais de uma atividade pendente tem o mesmo contato/card, título normalizado e prazo. A revisão deve manter apenas uma.",
      evidence: rows.map((row) => ({ type: "activity", activityId: row.id, status: row.status, dueAt: row.dueAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() })),
      proposal: { action: "manual_review", reason: "Escolher a atividade que deve permanecer e cancelar as duplicadas." },
      fingerprint: caseFingerprint(["native", "duplicate_activity", ...ids]),
    });
  }

  for (const request of allRequests) {
    if (!request.dueDate) {
      await upsert({
        provider: "native", caseType: "work_request_missing_due", entityType: "work_request", entityId: request.id, externalEntityId: null,
        contactId: request.contactId, workRequestId: request.id, classification: "missing_due_date", confidence: 100, severity: "warning",
        title: `Demanda sem prazo: ${request.title}`,
        summary: "A demanda está aberta sem prazo. Nenhum prazo é inventado; a data permanece ausente até confirmação operacional.",
        evidence: [{ type: "work_request", workRequestId: request.id, status: request.status, priority: request.priority, dueDate: null, ownerMembershipId: request.ownerMembershipId }],
        proposal: { action: "manual_review", reason: "Definir um prazo somente quando houver regra ou data confirmada." },
        fingerprint: caseFingerprint(["native", "work_request_missing_due", request.id]),
      });
    }
    if (!request.ownerMembershipId) {
      await upsert({
        provider: "native", caseType: "work_request_missing_owner", entityType: "work_request", entityId: request.id, externalEntityId: null,
        contactId: request.contactId, workRequestId: request.id, classification: "missing_owner", confidence: 100, severity: "warning",
        title: `Demanda sem responsável: ${request.title}`,
        summary: "A demanda está aberta sem responsável. É necessária revisão humana para atribuição.",
        evidence: [{ type: "work_request", workRequestId: request.id, status: request.status, dueDate: request.dueDate?.toISOString() ?? null, ownerMembershipId: null }],
        proposal: { action: "manual_review", reason: "Definir o responsável pela demanda." },
        fingerprint: caseFingerprint(["native", "work_request_missing_owner", request.id]),
      });
    }
    const leadId = relatedLeadId(request.relatedProjectRef);
    if (!leadId) continue;
    const service = completedServices.find((row) => row.leadId === leadId && completionDate(row) && completionDate(row)! >= request.createdAt);
    if (!service) continue;
    const text = `${request.title} ${request.description ?? ""}`.toLowerCase();
    const directEvidence = [service.externalId, service.jobExternalId].some((value) => value && text.includes(value.toLowerCase()));
    const row = await upsert({
      provider: "native", caseType: "work_request_completion_evidence", entityType: "work_request", entityId: request.id, externalEntityId: service.externalId,
      contactId: request.contactId, leadId, workRequestId: request.id, classification: "external_completion_evidence", confidence: directEvidence ? 95 : 75, severity: "info",
      title: `Demanda com possível conclusão externa: ${request.title}`,
      summary: directEvidence ? "Um serviço Jobber concluído referencia diretamente esta demanda." : "Há serviço concluído no mesmo card após a abertura da demanda; a revisão deve confirmar se ela foi resolvida.",
      evidence: [{ type: "work_request", workRequestId: request.id, status: request.status, createdAt: request.createdAt.toISOString() }, { type: "crm_service", serviceId: service.id, externalId: service.externalId, jobExternalId: service.jobExternalId, completedAt: service.completedAt?.toISOString() ?? null, scheduledAt: service.scheduledAt?.toISOString() ?? null }],
      proposal: directEvidence ? { action: "complete_work_request", workRequestId: request.id, evidence: [{ serviceId: service.id, externalId: service.externalId }] } : { action: "manual_review", reason: "Confirmar se o serviço concluído resolveu a demanda." },
      fingerprint: caseFingerprint(["native", "work_request_completion_evidence", request.id, service.id]),
    });
    if (directEvidence) await tryAutoApply(row, ["work_requests.complete.workspace"], rules.autoCompleteWorkRequestFromServiceEvidence);
  }

  for (const group of await findExactOpportunityDuplicateGroups(database, workspaceId)) {
    const row = await upsert({
      provider: "native", caseType: "exact_duplicate_opportunities", entityType: "lead", entityId: group.survivorLeadId, externalEntityId: group.jobExternalIds[0] ?? group.conversationExternalIds[0] ?? null,
      contactId: group.primaryContactId, leadId: group.survivorLeadId, classification: "exact_external_event", confidence: 100, severity: "warning",
      title: "Oportunidades comprovadamente duplicadas pelo mesmo evento externo",
      summary: "Os cards pertencem ao mesmo contato e têm exatamente os mesmos jobs Jobber e conversas Quo. Serviços distintos não são mesclados.",
      evidence: group.evidence,
      proposal: { action: "merge_leads", leadIds: group.leadIds },
      fingerprint: caseFingerprint(["native", "exact_duplicate_opportunities", group.primaryContactId, ...group.jobExternalIds, ...group.conversationExternalIds]),
    });
    await tryAutoApply(row, ["leads.update.workspace", "leads.move.workspace"], rules.autoMergeExactOpportunities);
  }

  const salesPipelines = await database.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.purpose, "sales"), isNull(pipelines.archivedAt)));
  for (const pipeline of salesPipelines) {
    const [firstStage] = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipeline.id), eq(pipelineStages.type, "open"), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order)).limit(1);
    if (!firstStage) continue;
    const rows = await database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), eq(leads.pipelineId, pipeline.id), eq(leads.stageId, firstStage.id), eq(leads.status, "open"), eq(leads.recordKind, "opportunity"), isNull(leads.archivedAt))).orderBy(desc(leads.stageEnteredAt)).limit(5000);
    if (rows.length <= rules.maxFirstStageCards) continue;
    await upsert({
      provider: "native", caseType: "pipeline_stage_overload", entityType: "pipeline_stage", entityId: firstStage.id, externalEntityId: null,
      classification: "stage_overload", confidence: 100, severity: "warning",
      title: `Primeiro estágio com ${rows.length} cards em ${pipeline.name}`,
      summary: `O primeiro estágio excede o limite configurado de ${rules.maxFirstStageCards}. Isso não prova a existência de leads ativos; a revisão deve verificar duplicidades, cards históricos e solicitações sem oportunidade.`,
      evidence: [{ type: "pipeline_stage", pipelineId: pipeline.id, stageId: firstStage.id, count: rows.length, threshold: rules.maxFirstStageCards, sampleLeadIds: rows.slice(0, 25).map((row) => row.id) }],
      proposal: { action: "manual_review", reason: "Auditar o estoque do primeiro estágio e remover duplicidades ou registros sem evidência comercial." },
      fingerprint: caseFingerprint(["native", "pipeline_stage_overload", pipeline.id, firstStage.id]),
    });
  }
  return { cases, applied };
}

function relatedLeadId(value: string | null) {
  if (!value?.startsWith("lead:")) return null;
  const id = value.slice("lead:".length);
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

async function loadCompletedServices(database: typeof db, workspaceId: string, leadIds: string[], pageSize: number) {
  const rows: Array<typeof crmServices.$inferSelect> = [];
  for (let index = 0; index < leadIds.length; index += 500) {
    const chunk = leadIds.slice(index, index + 500);
    if (!chunk.length) break;
    const result = await database.select().from(crmServices).where(and(eq(crmServices.workspaceId, workspaceId), eq(crmServices.status, "completed"), inArray(crmServices.leadId, chunk))).limit(Math.max(pageSize, 5000));
    rows.push(...result);
  }
  return rows;
}

function completionDate(service: typeof crmServices.$inferSelect) {
  return service.completedAt ?? service.occurredAt ?? null;
}

function completionEvidenceForActivity(activity: typeof activities.$inferSelect, services: Array<typeof crmServices.$inferSelect>) {
  const text = `${activity.title} ${activity.description ?? ""}`.toLowerCase();
  const candidates = services.filter((service) => (activity.leadId && service.leadId === activity.leadId) || (activity.contactId && service.contactId === activity.contactId));
  for (const service of candidates) {
    if (!completionDate(service)) continue;
    if ([service.externalId, service.jobExternalId].some((value) => value && text.includes(value.toLowerCase()))) return service;
    if (activity.type !== "visit") continue;
    const activityTime = activity.startAt ?? activity.dueAt;
    const serviceTime = service.scheduledAt ?? completionDate(service);
    if (activityTime && serviceTime && Math.abs(activityTime.getTime() - serviceTime.getTime()) <= 30 * 60_000) return service;
  }
  return undefined;
}

function isCompleted(status: string | null, completedAt: Date | null) {
  return Boolean(completedAt) || ["complete", "completed", "done", "closed"].includes((status ?? "").toLowerCase());
}

function parseCheckpointCursor(value: string | null | undefined): { updatedAt: Date; id: string } | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as { updatedAt?: unknown; id?: unknown };
    if (typeof parsed.updatedAt !== "string" || typeof parsed.id !== "string") return null;
    const updatedAt = new Date(parsed.updatedAt);
    return Number.isFinite(updatedAt.getTime()) ? { updatedAt, id: parsed.id } : null;
  } catch {
    return null;
  }
}

function maxDate(values: Date[]) {
  return new Date(Math.max(...values.map((value) => value.getTime())));
}

function latestDate(left: Date | null, right: Date) {
  return left && left > right ? left : right;
}
