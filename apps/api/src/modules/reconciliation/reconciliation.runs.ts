import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { reconciliationScanRuns, type db } from "@scalyns/db";

import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { ensureReconciliationConfig } from "./reconciliation.service.js";

export type ReconciliationScanMode = "incremental" | "full" | "reprocess";
export type ReconciliationScanTrigger = "requested" | "scheduled" | "direct" | "reprocess";
export type ClaimedScanRun = { run: typeof reconciliationScanRuns.$inferSelect; token: string };
export const scanLeaseMs = 10 * 60_000;
export const scanPendingTimeoutMs = 10 * 60_000;

async function enqueueScanRun(
  database: typeof db,
  workspaceId: string,
  input: {
    mode: ReconciliationScanMode;
    trigger: ReconciliationScanTrigger;
    requestKey: string;
    requestedByMembershipId?: string | null;
    scope?: Record<string, unknown>;
  },
) {
  const [existing] = await database
    .select()
    .from(reconciliationScanRuns)
    .where(and(eq(reconciliationScanRuns.workspaceId, workspaceId), eq(reconciliationScanRuns.requestKey, input.requestKey)))
    .limit(1);
  if (existing) return { run: existing, coalesced: true };
  const [active] = await database
    .select()
    .from(reconciliationScanRuns)
    .where(and(
      eq(reconciliationScanRuns.workspaceId, workspaceId),
      eq(reconciliationScanRuns.mode, input.mode),
      inArray(reconciliationScanRuns.state, ["pending", "running"]),
    ))
    .orderBy(asc(reconciliationScanRuns.requestedAt))
    .limit(1);
  if (active) return { run: active, coalesced: true };
  const [run] = await database
    .insert(reconciliationScanRuns)
    .values({
      workspaceId,
      mode: input.mode,
      trigger: input.trigger,
      requestKey: input.requestKey,
      requestedByMembershipId: input.requestedByMembershipId ?? null,
      scope: input.scope ?? {},
      updatedAt: new Date(),
    })
    .returning();
  return { run: run!, coalesced: false };
}

export async function requestReconciliationScan(
  database: typeof db,
  workspaceId: string,
  actor: { membershipId: string; userId: string },
  input: { mode: ReconciliationScanMode; requestId?: string; trigger?: ReconciliationScanTrigger; scope?: Record<string, unknown> },
) {
  const config = await ensureReconciliationConfig(database, workspaceId);
  if (!config.enabled) throw badRequest("reconciliation_disabled");
  await recoverStaleScanRequests(database, workspaceId);
  return enqueueScanRun(database, workspaceId, {
    mode: input.mode,
    trigger: input.trigger ?? (input.mode === "reprocess" ? "reprocess" : "requested"),
    requestKey: input.requestId ?? randomUUID(),
    requestedByMembershipId: actor.membershipId,
    scope: input.scope,
  });
}

export async function requestScheduledReconciliationScan(database: typeof db, workspaceId: string) {
  const now = new Date();
  const bucket = now.toISOString().slice(0, 16);
  const config = await ensureReconciliationConfig(database, workspaceId);
  if (!config.enabled) return { run: null, coalesced: false };
  await recoverStaleScanRequests(database, workspaceId);
  return enqueueScanRun(database, workspaceId, {
    mode: "incremental",
    trigger: "scheduled",
    requestKey: `scheduled:${workspaceId}:${bucket}`,
  });
}

/** Recover abandoned runs before coalescing a new request. An expired running run is
 * returned to pending so the next worker claim can execute it. A pending run that was
 * never consumed within the timeout stops blocking new requests. */
export async function recoverStaleScanRequests(database: typeof db, workspaceId?: string) {
  const now = new Date();
  const expiredRunning = await database
    .update(reconciliationScanRuns)
    .set({
      state: "pending",
      leaseToken: null,
      leaseUntil: null,
      heartbeatAt: null,
      requestedAt: now,
      error: "reconciliation_scan_lease_expired_recovered",
      updatedAt: now,
    })
    .where(and(
      workspaceId ? eq(reconciliationScanRuns.workspaceId, workspaceId) : undefined,
      eq(reconciliationScanRuns.state, "running"),
      sql`${reconciliationScanRuns.attempts} < ${reconciliationScanRuns.maxAttempts}`,
      or(isNull(reconciliationScanRuns.leaseUntil), lte(reconciliationScanRuns.leaseUntil, now)),
    ))
    .returning({ id: reconciliationScanRuns.id });
  const exhausted = await database
    .update(reconciliationScanRuns)
    .set({
      state: "failed",
      leaseToken: null,
      leaseUntil: null,
      error: "reconciliation_scan_retry_exhausted",
      completedAt: now,
      updatedAt: now,
    })
    .where(and(
      workspaceId ? eq(reconciliationScanRuns.workspaceId, workspaceId) : undefined,
      eq(reconciliationScanRuns.state, "running"),
      sql`${reconciliationScanRuns.attempts} >= ${reconciliationScanRuns.maxAttempts}`,
      or(isNull(reconciliationScanRuns.leaseUntil), lte(reconciliationScanRuns.leaseUntil, now)),
    ))
    .returning({ id: reconciliationScanRuns.id });
  const stalePending = await database
    .update(reconciliationScanRuns)
    .set({
      state: "failed",
      leaseToken: null,
      leaseUntil: null,
      error: "reconciliation_scan_pending_timeout",
      completedAt: now,
      updatedAt: now,
    })
    .where(and(
      workspaceId ? eq(reconciliationScanRuns.workspaceId, workspaceId) : undefined,
      eq(reconciliationScanRuns.state, "pending"),
      lte(reconciliationScanRuns.requestedAt, new Date(now.getTime() - scanPendingTimeoutMs)),
      or(isNull(reconciliationScanRuns.leaseUntil), lte(reconciliationScanRuns.leaseUntil, now)),
    ))
    .returning({ id: reconciliationScanRuns.id });
  return { recovered: expiredRunning.length, exhausted: exhausted.length, timedOut: stalePending.length };
}

export async function claimReconciliationScanRun(database: typeof db): Promise<ClaimedScanRun | null> {
  await recoverStaleScanRequests(database);
  return database.transaction(async (tx) => {
    const now = await databaseTime(tx as unknown as typeof db);
    const token = randomUUID();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const due = or(
        and(eq(reconciliationScanRuns.state, "pending"), or(isNull(reconciliationScanRuns.leaseUntil), lte(reconciliationScanRuns.leaseUntil, now))),
        and(eq(reconciliationScanRuns.state, "running"), or(isNull(reconciliationScanRuns.leaseUntil), lte(reconciliationScanRuns.leaseUntil, now))),
      );
      const [candidate] = await tx
        .select()
        .from(reconciliationScanRuns)
        .where(due)
        .orderBy(asc(reconciliationScanRuns.requestedAt), asc(reconciliationScanRuns.createdAt))
        .limit(1)
        .for("update", { skipLocked: true });
      if (!candidate) return null;
      if (candidate.attempts >= candidate.maxAttempts) {
        await tx
          .update(reconciliationScanRuns)
          .set({ state: "failed", leaseToken: null, leaseUntil: null, error: "reconciliation_scan_retry_exhausted", completedAt: now, updatedAt: now })
          .where(eq(reconciliationScanRuns.id, candidate.id));
        continue;
      }
      const [run] = await tx
        .update(reconciliationScanRuns)
        .set({
          state: "running",
          leaseToken: token,
          leaseUntil: new Date(now.getTime() + scanLeaseMs),
          heartbeatAt: now,
          attempts: candidate.attempts + 1,
          startedAt: candidate.startedAt ?? now,
          error: null,
          updatedAt: now,
        })
        .where(eq(reconciliationScanRuns.id, candidate.id))
        .returning();
      return { run: run!, token };
    }
    return null;
  });
}

export async function heartbeatReconciliationScanRun(database: typeof db, claimed: ClaimedScanRun, progress?: Record<string, unknown>) {
  const [updated] = await database
    .update(reconciliationScanRuns)
    .set({
      leaseUntil: sql`now() + interval '10 minutes'`,
      heartbeatAt: sql`now()`,
      result: progress ? sql`${reconciliationScanRuns.result} || ${JSON.stringify(progress)}::jsonb` : reconciliationScanRuns.result,
      updatedAt: sql`now()`,
    })
    .where(and(
      eq(reconciliationScanRuns.id, claimed.run.id),
      eq(reconciliationScanRuns.state, "running"),
      eq(reconciliationScanRuns.leaseToken, claimed.token),
    ))
    .returning();
  if (!updated) throw conflict("reconciliation_scan_lease_lost");
  return updated;
}

export async function deferReconciliationScanRun(database: typeof db, claimed: ClaimedScanRun, reason: string) {
  await database
    .update(reconciliationScanRuns)
    .set({ state: "pending", leaseToken: null, leaseUntil: new Date(Date.now() + 60_000), heartbeatAt: null, error: reason.slice(0, 1000), updatedAt: new Date() })
    .where(and(eq(reconciliationScanRuns.id, claimed.run.id), eq(reconciliationScanRuns.leaseToken, claimed.token)));
}

export async function finishReconciliationScanRun(
  database: typeof db,
  claimed: ClaimedScanRun,
  input: { state: "succeeded" | "failed"; result?: Record<string, unknown>; error?: string },
) {
  const now = new Date();
  const [updated] = await database
    .update(reconciliationScanRuns)
    .set({
      state: input.state,
      result: input.result ?? {},
      error: input.error?.slice(0, 1000) ?? null,
      leaseToken: null,
      leaseUntil: null,
      heartbeatAt: now,
      completedAt: now,
      updatedAt: now,
    })
    .where(and(eq(reconciliationScanRuns.id, claimed.run.id), eq(reconciliationScanRuns.leaseToken, claimed.token)))
    .returning();
  if (!updated) throw conflict("reconciliation_scan_lease_lost");
  return updated;
}

export async function getReconciliationScanRun(database: typeof db, workspaceId: string, runId: string) {
  const [run] = await database
    .select()
    .from(reconciliationScanRuns)
    .where(and(eq(reconciliationScanRuns.workspaceId, workspaceId), eq(reconciliationScanRuns.id, runId)))
    .limit(1);
  if (!run) throw notFound("reconciliation_scan_not_found");
  return run;
}

export async function listReconciliationScanRuns(database: typeof db, workspaceId: string, input: { limit?: number; offset?: number } = {}) {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const offset = Math.max(input.offset ?? 0, 0);
  return database
    .select()
    .from(reconciliationScanRuns)
    .where(eq(reconciliationScanRuns.workspaceId, workspaceId))
    .orderBy(desc(reconciliationScanRuns.requestedAt))
    .limit(limit)
    .offset(offset);
}

async function databaseTime(database: typeof db): Promise<Date> {
  const result = (await database.execute(sql`select extract(epoch from clock_timestamp()) * 1000 as epoch_ms`)) as unknown as { rows: Array<{ epoch_ms: string | number }> };
  const timestamp = Number(result.rows[0]?.epoch_ms);
  if (!Number.isFinite(timestamp)) throw new Error("reconciliation_clock_unavailable");
  return new Date(timestamp);
}
