import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, lte, or, sql } from "drizzle-orm";
import {
  reconciliationCheckpoints,
  reconciliationConfigs,
  reconciliationEventRevisions,
  reconciliationEvents,
  type db,
} from "@scalyns/db";

import { conflict } from "../../shared/http/errors.js";
import { payloadHash } from "./reconciliation.model.js";

export type ReconciliationEventInput = {
  workspaceId: string;
  connectorConfigId: string;
  provider: string;
  externalEventId: string;
  eventType: string;
  entityType: string;
  externalEntityId?: string | null;
  sourceVersion?: string | null;
  occurredAt: Date;
  payload: Record<string, unknown>;
  causationId?: string | null;
  scanRunId?: string | null;
};

export type ClaimedReconciliationEvent = {
  event: typeof reconciliationEvents.$inferSelect;
  token: string;
};

const eventLeaseMs = 120_000;

export async function recordReconciliationEvent(database: typeof db, input: ReconciliationEventInput) {
  const hash = payloadHash(input.payload);
  return database.transaction(async (transaction) => {
    const tx = transaction as unknown as typeof db;
    const [inserted] = await tx
      .insert(reconciliationEvents)
      .values({
        workspaceId: input.workspaceId,
        connectorConfigId: input.connectorConfigId,
        provider: input.provider,
        externalEventId: input.externalEventId,
        eventType: input.eventType,
        entityType: input.entityType,
        externalEntityId: input.externalEntityId ?? null,
        sourceVersion: input.sourceVersion ?? null,
        occurredAt: input.occurredAt,
        payloadHash: hash,
        payload: input.payload,
        causationId: input.causationId ?? null,
        scanRunId: input.scanRunId ?? null,
      })
      .onConflictDoNothing({ target: [reconciliationEvents.connectorConfigId, reconciliationEvents.externalEventId] })
      .returning();
    if (inserted) return { event: inserted, duplicate: false, changed: false };
    const [existing] = await tx
      .select()
      .from(reconciliationEvents)
      .where(and(eq(reconciliationEvents.connectorConfigId, input.connectorConfigId), eq(reconciliationEvents.externalEventId, input.externalEventId)))
      .limit(1)
      .for("update");
    if (!existing) throw conflict("reconciliation_event_conflict");
    if (existing.payloadHash === hash) return { event: existing, duplicate: true, changed: false };
    if (existing.revision === 0) {
      await tx.insert(reconciliationEventRevisions).values({
        workspaceId: existing.workspaceId,
        eventId: existing.id,
        revision: 0,
        payloadHash: existing.payloadHash,
        payload: existing.payload,
        sourceVersion: existing.sourceVersion,
        occurredAt: existing.occurredAt,
      }).onConflictDoNothing();
    }
    const revision = existing.revision + 1;
    await tx.insert(reconciliationEventRevisions).values({
      workspaceId: existing.workspaceId,
      eventId: existing.id,
      revision,
      payloadHash: hash,
      payload: input.payload,
      sourceVersion: input.sourceVersion ?? null,
      occurredAt: input.occurredAt,
    }).onConflictDoNothing();
    const now = new Date();
    const [updated] = await tx.update(reconciliationEvents).set({
      sourceVersion: input.sourceVersion ?? null,
      occurredAt: input.occurredAt,
      payloadHash: hash,
      revision,
      payload: input.payload,
      scanRunId: input.scanRunId ?? existing.scanRunId,
      state: "pending",
      attempts: 0,
      failures: 0,
      runAfter: now,
      leaseToken: null,
      leaseUntil: null,
      processedAt: null,
      lastError: null,
      updatedAt: now,
    }).where(eq(reconciliationEvents.id, existing.id)).returning();
    return { event: updated!, duplicate: false, changed: true };
  });
}

export async function heartbeatReconciliationEvent(database: typeof db, claimed: ClaimedReconciliationEvent) {
  const [updated] = await database.update(reconciliationEvents).set({
    leaseUntil: sql`now() + interval '2 minutes'`,
    updatedAt: sql`now()`,
  }).where(and(eq(reconciliationEvents.id, claimed.event.id), eq(reconciliationEvents.leaseToken, claimed.token))).returning();
  if (!updated) throw conflict("reconciliation_event_lease_lost");
  return updated;
}

export async function requeueReconciliationEvents(
  database: typeof db,
  workspaceId: string,
  input: { states?: Array<"failed" | "dead" | "ignored" | "processed">; limit?: number; reason?: string } = {},
) {
  const limit = Math.min(Math.max(input.limit ?? 200, 1), 1000);
  const rows = await database
    .select({ id: reconciliationEvents.id })
    .from(reconciliationEvents)
    .where(and(
      eq(reconciliationEvents.workspaceId, workspaceId),
      inArray(reconciliationEvents.state, input.states ?? ["failed", "dead", "ignored"]),
    ))
    .orderBy(asc(reconciliationEvents.runAfter))
    .limit(limit);
  if (!rows.length) return { requeued: 0, ids: [] as string[] };
  await database.update(reconciliationEvents).set({
    state: "pending",
    attempts: 0,
    failures: 0,
    runAfter: new Date(),
    leaseToken: null,
    leaseUntil: null,
    processedAt: null,
    lastError: input.reason ?? null,
    updatedAt: new Date(),
  }).where(and(eq(reconciliationEvents.workspaceId, workspaceId), inArray(reconciliationEvents.id, rows.map((row) => row.id))));
  return { requeued: rows.length, ids: rows.map((row) => row.id) };
}

export async function claimReconciliationEvent(database: typeof db): Promise<ClaimedReconciliationEvent | null> {
  return database.transaction(async (tx) => {
    const now = await databaseTime(tx as unknown as typeof db);
    const token = randomUUID();
    const due = or(
      and(inArray(reconciliationEvents.state, ["pending", "failed"]), lte(reconciliationEvents.runAfter, now)),
      and(eq(reconciliationEvents.state, "processing"), lte(reconciliationEvents.leaseUntil, now)),
    );
    const [candidate] = await tx
      .select()
      .from(reconciliationEvents)
      .where(and(
        due,
        sql`not exists (select 1 from reconciliation_configs rc where rc.workspace_id = ${reconciliationEvents.workspaceId} and rc.enabled = false)`,
      ))
      .orderBy(asc(reconciliationEvents.runAfter), asc(reconciliationEvents.receivedAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!candidate) return null;
    const [event] = await tx
      .update(reconciliationEvents)
      .set({
        state: "processing",
        attempts: candidate.attempts + 1,
        leaseToken: token,
        leaseUntil: new Date(now.getTime() + eventLeaseMs),
        updatedAt: now,
      })
      .where(eq(reconciliationEvents.id, candidate.id))
      .returning();
    return { event: event!, token };
  });
}

export async function finishReconciliationEvent(
  database: typeof db,
  claimed: ClaimedReconciliationEvent,
  input: { state: "processed" | "ignored" | "failed" | "dead"; error?: string; delayMs?: number },
) {
  const now = new Date();
  const [updated] = await database
    .update(reconciliationEvents)
    .set({
      state: input.state,
      failures: input.state === "failed" ? claimed.event.failures + 1 : claimed.event.failures,
      lastError: input.error?.slice(0, 1000) ?? null,
      leaseToken: null,
      leaseUntil: null,
      runAfter: input.delayMs ? new Date(now.getTime() + input.delayMs) : now,
      processedAt: ["processed", "ignored", "dead"].includes(input.state) ? now : null,
      updatedAt: now,
    })
    .where(and(eq(reconciliationEvents.id, claimed.event.id), eq(reconciliationEvents.leaseToken, claimed.token)))
    .returning();
  if (!updated) throw conflict("reconciliation_event_lease_lost");
  return updated;
}

export function retryDelayForFailures(failures: number) {
  return Math.min(15_000 * 2 ** Math.min(failures, 8), 3_600_000);
}

export async function getCheckpoint(database: typeof db, workspaceId: string, connectorConfigId: string, stream: string) {
  const [row] = await database
    .select()
    .from(reconciliationCheckpoints)
    .where(and(
      eq(reconciliationCheckpoints.workspaceId, workspaceId),
      eq(reconciliationCheckpoints.connectorConfigId, connectorConfigId),
      eq(reconciliationCheckpoints.stream, stream),
    ))
    .limit(1);
  return row;
}

export async function saveCheckpoint(
  database: typeof db,
  input: {
    workspaceId: string;
    connectorConfigId: string;
    provider: string;
    stream: string;
    watermark?: Date | null;
    cursor?: string | null;
    state?: string;
    error?: string | null;
    success?: boolean;
    coverage?: Record<string, unknown>;
  },
) {
  const now = new Date();
  await database
    .insert(reconciliationCheckpoints)
    .values({
      workspaceId: input.workspaceId,
      connectorConfigId: input.connectorConfigId,
      provider: input.provider,
      stream: input.stream,
      watermark: input.watermark ?? null,
      cursor: input.cursor ?? null,
      state: input.state ?? "idle",
      lastError: input.error ?? null,
      lastRunAt: now,
      lastSuccessAt: input.success ? now : null,
      coverage: input.coverage ?? {},
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [reconciliationCheckpoints.connectorConfigId, reconciliationCheckpoints.stream],
      set: {
        watermark: input.watermark !== undefined ? input.watermark : sql`${reconciliationCheckpoints.watermark}`,
        cursor: input.cursor !== undefined ? input.cursor : sql`${reconciliationCheckpoints.cursor}`,
        state: input.state ?? "idle",
        lastError: input.error ?? null,
        lastRunAt: now,
        lastSuccessAt: input.success ? now : sql`${reconciliationCheckpoints.lastSuccessAt}`,
        coverage: input.coverage ? sql`${reconciliationCheckpoints.coverage} || ${JSON.stringify(input.coverage)}::jsonb` : sql`${reconciliationCheckpoints.coverage}`,
        updatedAt: now,
      },
    });
}

export async function heartbeatWorkspaceScanLease(database: typeof db, workspaceId: string, token: string) {
  const [updated] = await database
    .update(reconciliationConfigs)
    .set({ scanLeaseUntil: sql`now() + interval '10 minutes'`, updatedAt: sql`now()` })
    .where(and(eq(reconciliationConfigs.workspaceId, workspaceId), eq(reconciliationConfigs.scanLeaseToken, token)))
    .returning({ id: reconciliationConfigs.id });
  if (!updated) throw conflict("reconciliation_scan_lease_lost");
  return updated;
}

export async function acquireWorkspaceScanLease(database: typeof db, workspaceId: string) {
  return database.transaction(async (tx) => {
    const transaction = tx as unknown as typeof db;
    const now = await databaseTime(transaction);
    const token = randomUUID();
    const [config] = await tx
      .update(reconciliationConfigs)
      .set({ scanLeaseToken: token, scanLeaseUntil: new Date(now.getTime() + 10 * 60_000), updatedAt: now })
      .where(and(
        eq(reconciliationConfigs.workspaceId, workspaceId),
        eq(reconciliationConfigs.enabled, true),
        or(sql`${reconciliationConfigs.scanLeaseUntil} is null`, lte(reconciliationConfigs.scanLeaseUntil, now)),
      ))
      .returning();
    return config ? { config, token } : null;
  });
}

export async function releaseWorkspaceScanLease(database: typeof db, workspaceId: string, token: string, lastScanAt = new Date()) {
  await database
    .update(reconciliationConfigs)
    .set({ scanLeaseToken: null, scanLeaseUntil: null, lastScanAt, updatedAt: new Date() })
    .where(and(eq(reconciliationConfigs.workspaceId, workspaceId), eq(reconciliationConfigs.scanLeaseToken, token)));
}

async function databaseTime(database: typeof db): Promise<Date> {
  const result = (await database.execute(
    sql`select extract(epoch from clock_timestamp()) * 1000 as epoch_ms`,
  )) as unknown as { rows: Array<{ epoch_ms: string | number }> };
  const timestamp = Number(result.rows[0]?.epoch_ms);
  if (!Number.isFinite(timestamp)) throw new Error("reconciliation_clock_unavailable");
  return new Date(timestamp);
}
