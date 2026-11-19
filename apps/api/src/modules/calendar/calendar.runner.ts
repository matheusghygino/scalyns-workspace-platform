import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNotNull, lte, sql } from "drizzle-orm";
import { calendarConnections, calendarEventLinks, calendarOauthStates, calendarWatches } from "@scalyns/db";

import type { Logger } from "../../shared/logger.js";
import { decryptSecret } from "../../shared/crypto/secrets.js";
import { isCalendarConfigured, resolveCalendarEnv, type CalendarRunnerEnv } from "./calendar.config.js";
import { CalendarProviderError, createGoogleCalendarProvider, retryDelay, type CalendarProvider } from "./calendar.provider.js";
import { claimCalendarJob, enqueueCalendarJob, finishCalendarJob, renewCalendarLease, transactionDatabase, type CalendarConnection, type CalendarDatabase, type CalendarJob } from "./calendar.repository.js";
import { pullGoogleChanges, syncActivity, type SyncContext } from "./calendar.sync.js";

export type { CalendarRunnerEnv };

const maxAttempts = 8;
const watchRenewalWindowMs = 24 * 60 * 60 * 1000;

export function hashWatchToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function runCalendarJobs(database: CalendarDatabase, env: CalendarRunnerEnv, logger: Logger, limit = 20): Promise<number> {
  const resolved = new Map<string, Promise<CalendarRunnerEnv>>();
  const configFor = (workspaceId: string) => {
    let pending = resolved.get(workspaceId);
    if (!pending) { pending = resolveCalendarEnv(database, workspaceId, env); resolved.set(workspaceId, pending); }
    return pending;
  };
  await scheduleDuePolls(database, env, configFor);
  await cleanOauthStates(database);
  let processed = 0;
  for (let index = 0; index < limit; index += 1) {
    const claimed = await claimCalendarJob(database);
    if (!claimed) break;
    processed += 1;
    await runClaimedJob(database, await configFor(claimed.connection.workspaceId), logger, claimed.job, claimed.connection, claimed.token);
  }
  return processed;
}

async function scheduleDuePolls(database: CalendarDatabase, env: CalendarRunnerEnv, configFor: (workspaceId: string) => Promise<CalendarRunnerEnv>): Promise<void> {
  const now = new Date();
  const intervalMs = Math.max(1, env.googleCalendarPollMinutes ?? 5) * 60_000;
  const due = await database.select().from(calendarConnections)
    .where(and(eq(calendarConnections.enabled, true), lte(calendarConnections.nextPollAt, now), isNotNull(calendarConnections.calendarId)))
    .limit(50);
  for (const connection of due) {
    const workspaceEnv = await configFor(connection.workspaceId).catch(() => null);
    if (!workspaceEnv || !isCalendarConfigured(workspaceEnv)) continue;
    const bucket = Math.floor(now.getTime() / intervalMs);
    await database.transaction(async (tx) => {
      const database = transactionDatabase(tx);
      const [updated] = await tx.update(calendarConnections).set({ nextPollAt: new Date(now.getTime() + intervalMs) }).where(and(eq(calendarConnections.id, connection.id), lte(calendarConnections.nextPollAt, now))).returning({ id: calendarConnections.id });
      if (!updated) return;
      await enqueueCalendarJob(database, { connectionId: connection.id, workspaceId: connection.workspaceId, kind: "pull", dedupeKey: `pull:${connection.id}:${bucket}` });
    });
  }
  const expiring = await database.select().from(calendarWatches)
    .where(and(lte(calendarWatches.expiresAt, new Date(now.getTime() + watchRenewalWindowMs)), sql`${calendarWatches.state} in ('active','pending')`))
    .limit(20);
  for (const watch of expiring) {
    const [connection] = await database.select().from(calendarConnections).where(and(eq(calendarConnections.id, watch.connectionId), eq(calendarConnections.enabled, true))).limit(1);
    if (!connection) continue;
    const workspaceEnv = await configFor(connection.workspaceId).catch(() => null);
    if (!workspaceEnv || !workspaceEnv.googleCalendarWebhookUrl) continue;
    await database.transaction(async (tx) => {
      await enqueueCalendarJob(transactionDatabase(tx), { connectionId: connection.id, workspaceId: connection.workspaceId, kind: "watch", dedupeKey: `watch:${connection.id}:${Math.floor(now.getTime() / watchRenewalWindowMs)}` });
    });
  }
}

async function cleanOauthStates(database: CalendarDatabase): Promise<void> {
  await database.delete(calendarOauthStates).where(lte(calendarOauthStates.expiresAt, new Date(Date.now() - 60 * 60_000)));
}

async function runClaimedJob(database: CalendarDatabase, env: CalendarRunnerEnv, logger: Logger, job: CalendarJob, connection: CalendarConnection, token: string): Promise<void> {
  if (env.integrationAllowed === false) {
    await finishCalendarJob(database, job, token, { code: "integration_access_disabled", runAt: new Date(Date.now() + 5 * 60_000), permanent: false, preserveAttempts: true });
    return;
  }
  if (!connection.enabled || connection.status === "disconnected") {
    await finishCalendarJob(database, job, token);
    return;
  }
  if (!isCalendarConfigured(env)) {
    // Credentials live in the workspace connector config; without them there is nothing to sync.
    await markConnectionFailure(database, connection, "calendar_not_configured", connection.status === "connected" ? "reconnect" : connection.status);
    await finishCalendarJob(database, job, token);
    return;
  }
  let refreshToken: string | undefined;
  try {
    refreshToken = decryptSecret(connection.refreshTokenEncrypted, env.secretsEncryptionKey);
  } catch {
    await markConnectionFailure(database, connection, "google_reconnect_required", "reconnect");
    await finishCalendarJob(database, job, token);
    return;
  }
  if (job.kind !== "watch" && (!refreshToken || !connection.calendarId)) {
    await markConnectionFailure(database, connection, refreshToken ? "calendar_destination_missing" : "google_reconnect_required", refreshToken ? connection.status : "reconnect");
    await finishCalendarJob(database, job, token);
    return;
  }
  try {
    const provider = createGoogleCalendarProvider(env, refreshToken);
    const context: SyncContext = { beforeNetwork: async () => {
      const current = await resolveCalendarEnv(database, connection.workspaceId, env);
      if (current.integrationAllowed === false) throw new CalendarProviderError("integration_access_disabled", 403);
      await renewCalendarLease(database, connection.id, job.id, token);
    }, connection, database, provider, token };
    if (job.kind === "pull") await pullGoogleChanges(context);
    else if (job.kind === "activity" && job.activityId) await syncActivity(context, job.activityId);
    else if (job.kind === "watch") { await context.beforeNetwork(); await registerCalendarWatch(database, env, connection, provider); }
    await finishCalendarJob(database, job, token);
  } catch (error) {
    const providerError = error instanceof CalendarProviderError ? error : null;
    const code = providerError?.code ?? (error instanceof Error && error.message.startsWith("calendar_") ? error.message : "calendar_job_failed");
    if (code === "calendar_lease_lost") return;
    if (code === "integration_access_disabled") {
      await finishCalendarJob(database, job, token, { code, runAt: new Date(Date.now() + 5 * 60_000), permanent: false, preserveAttempts: true });
      return;
    }
    if (code === "google_reconnect_required" || code === "calendar_not_configured" || code === "google_calendar_access_denied" || code === "google_offline_consent_required" || code === "google_calendar_scopes_required") {
      await markConnectionFailure(database, connection, code, "reconnect");
      await finishCalendarJob(database, job, token);
      return;
    }
    const permanent = job.attempts >= maxAttempts || ["google_event_id_collision", "calendar_invalid_schedule", "calendar_invalid_content", "calendar_recurring_event_unsupported"].includes(code);
    const runAt = new Date(Date.now() + retryDelay(job.attempts, providerError?.retryAfterMs ?? 0));
    await markConnectionFailure(database, connection, code, connection.status === "reconnect" ? "reconnect" : connection.status);
    await finishCalendarJob(database, job, token, { code, permanent, runAt });
    logger.error(`Calendar job ${job.id} (${job.kind}) failed with ${code}; retry=${permanent ? "never" : runAt.toISOString()}`);
  }
}

async function markConnectionFailure(database: CalendarDatabase, connection: CalendarConnection, code: string, status: string): Promise<void> {
  await database.update(calendarConnections).set({ lastErrorCode: code, status, updatedAt: new Date() }).where(eq(calendarConnections.id, connection.id));
}

export async function registerCalendarWatch(database: CalendarDatabase, env: CalendarRunnerEnv, connection: CalendarConnection, provider: CalendarProvider): Promise<void> {
  if (!env.googleCalendarWebhookUrl || !connection.calendarId) return;
  const channelId = randomUUID();
  const token = randomBytes(24).toString("base64url");
  const fallbackExpiration = Date.now() + 6 * 24 * 60 * 60 * 1000;
  const result = await provider.watch(connection.calendarId, { address: env.googleCalendarWebhookUrl, expiration: fallbackExpiration, id: channelId, token });
  const previous = await database.select().from(calendarWatches).where(eq(calendarWatches.connectionId, connection.id));
  for (const watch of previous) {
    await provider.stop(watch.id, watch.resourceId ?? "").catch(() => undefined);
  }
  await database.delete(calendarWatches).where(eq(calendarWatches.connectionId, connection.id));
  const expiration = Number(result?.expiration);
  await database.insert(calendarWatches).values({
    calendarId: connection.calendarId, connectionId: connection.id, expiresAt: new Date(Number.isFinite(expiration) && expiration > Date.now() ? expiration : fallbackExpiration),
    id: channelId, resourceId: result?.resourceId ?? null, state: "active", tokenHash: hashWatchToken(token),
  });
}

export async function retireConnectionEvents(database: CalendarDatabase, connectionId: string): Promise<void> {
  await database.update(calendarEventLinks).set({ state: "retired", updatedAt: new Date() }).where(and(eq(calendarEventLinks.connectionId, connectionId), sql`${calendarEventLinks.state} not in ('deleted','retired')`));
}
