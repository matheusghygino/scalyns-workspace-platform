import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { calendarConflicts, calendarConnections, calendarEventLinks, calendarOauthStates, calendarWatches } from "@scalyns/db";
import { z } from "zod";

import { badRequest, notFound, ApiError } from "../../shared/http/errors.js";
import { requireAuth, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { requireCalendarConfig, CalendarProviderError, createGoogleCalendarProvider } from "./calendar.provider.js";
import { isCalendarConfigured, resolveCalendarEnv, type CalendarRunnerEnv } from "./calendar.config.js";
import { enqueueCalendarJob, getOwnConnection, replayConnectionActivities } from "./calendar.repository.js";
import { hashWatchToken, retireConnectionEvents } from "./calendar.runner.js";

const selectConnectionSchema = z.object({ calendarId: z.string().trim().min(1).max(255), calendarName: z.string().trim().max(255).optional(), enabled: z.boolean().optional() }).strict();
const resolveConflictSchema = z.object({ resolution: z.record(z.enum(["crm", "google"])) }).strict();

export function registerCalendarRoutes(router: Router): void {
  router.add("GET", "/calendar/connections", async (context) => {
    await requireWorkspace(context);
    const env = await resolveCalendarEnv(context.db, context.workspace!.id, context.env);
    const rows = await context.db.select().from(calendarConnections).where(and(eq(calendarConnections.workspaceId, context.workspace!.id), eq(calendarConnections.membershipId, context.workspace!.membership.id)));
    const conflicts = rows.length ? await context.db.select({ connectionId: calendarConflicts.connectionId }).from(calendarConflicts).where(and(inArray(calendarConflicts.connectionId, rows.map((row) => row.id)), eq(calendarConflicts.state, "open"))) : [];
    return {
      connections: rows.map((connection) => ({
        accountLabel: connection.accountLabel, calendarId: connection.calendarId, calendarName: connection.calendarName,
        conflictCount: conflicts.filter((conflict) => conflict.connectionId === connection.id).length,
        enabled: connection.enabled, id: connection.id, lastErrorCode: connection.lastErrorCode, lastSyncAt: connection.lastSyncAt, status: connection.status,
      })),
      configured: isCalendarConfigured(env),
    };
  });

  router.add("POST", "/calendar/oauth/start", async (context) => {
    await requireWorkspace(context);
    const env = await resolveCalendarEnv(context.db, context.workspace!.id, context.env);
    try { requireCalendarConfig(env); } catch (error) { throw toApiError(error); }
    const workspaceId = context.workspace!.id; const membershipId = context.workspace!.membership.id;
    let connection = await getOwnConnection(context.db, workspaceId, membershipId);
    if (!connection) {
      const [created] = await context.db.insert(calendarConnections).values({ membershipId, provider: "google", workspaceId }).returning();
      connection = created ?? null;
    }
    if (!connection) throw badRequest("calendar_connection_failed");
    const state = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
    await context.db.insert(calendarOauthStates).values({ connectionId: connection.id, expiresAt: new Date(Date.now() + 10 * 60_000), membershipId, sessionId: context.auth!.sessionId, stateHash: hashState(state), workspaceId });
    const provider = createGoogleCalendarProvider(env);
    return { url: provider.authorizationUrl(state) };
  });

  router.add("GET", "/calendar/oauth/callback", async (context) => {
    await requireAuth(context);
    const baseEnv = context.env as CalendarRunnerEnv;
    const state = context.url.searchParams.get("state");
    let env: CalendarRunnerEnv = { ...baseEnv, crmPublicUrl: baseEnv.crmPublicUrl ?? baseEnv.publicAppUrl };
    let stateRow: typeof calendarOauthStates.$inferSelect | undefined;
    if (state) {
      const [row] = await context.db.select().from(calendarOauthStates).where(eq(calendarOauthStates.stateHash, hashState(state))).limit(1);
      stateRow = row;
      if (row) {
        const resolved = await resolveCalendarEnv(context.db, row.workspaceId, context.env).catch(() => null);
        if (resolved) env = resolved;
      }
    }
    const redirectBase = env.crmPublicUrl ?? env.publicAppUrl ?? "";
    const denied = context.url.searchParams.get("error");
    if (denied) return redirect(context, `${redirectBase}?page=preferences&calendar=denied`);
    const code = context.url.searchParams.get("code");
    if (!code || !state) return redirect(context, `${redirectBase}?page=preferences&calendar=error&reason=missing_code`);
    const row = stateRow;
    if (!row || row.consumedAt || row.expiresAt.getTime() < Date.now() || row.sessionId !== context.auth!.sessionId) return redirect(context, `${redirectBase}?page=preferences&calendar=error&reason=invalid_state`);
    const [consumed] = await context.db.update(calendarOauthStates).set({ consumedAt: new Date() }).where(and(eq(calendarOauthStates.stateHash, row.stateHash), sql`${calendarOauthStates.consumedAt} is null`)).returning({ stateHash: calendarOauthStates.stateHash });
    if (!consumed) return redirect(context, `${redirectBase}?page=preferences&calendar=error&reason=invalid_state`);
    try {
      requireCalendarConfig(env);
      const resolved = await resolveMembershipPermissions(context.db, row.membershipId);
      if (!resolved || resolved.membership.workspaceId !== row.workspaceId) return redirect(context, `${redirectBase}?page=preferences&calendar=error&reason=membership_inactive`);
      const provider = createGoogleCalendarProvider(env);
      const { refreshToken } = await provider.exchange(code);
      await context.db.update(calendarConnections).set({ enabled: true, lastErrorCode: null, refreshTokenEncrypted: encryptSecret(refreshToken, env.secretsEncryptionKey), status: "select_calendar", syncToken: null, pullPageToken: null, pullSyncToken: null, updatedAt: new Date() }).where(eq(calendarConnections.id, row.connectionId));
      return redirect(context, `${redirectBase}?page=preferences&calendar=connected`);
    } catch (error) {
      const code2 = error instanceof CalendarProviderError ? error.code : "calendar_oauth_failed";
      return redirect(context, `${redirectBase}?page=preferences&calendar=error&reason=${encodeURIComponent(code2)}`);
    }
  });

  router.add("GET", "/calendar/connections/:id/calendars", async (context) => {
    await requireWorkspace(context);
    const connection = await ownedConnection(context, context.params.id!);
    if (!connection.refreshTokenEncrypted) throw badRequest("calendar_not_connected");
    const env = await resolveCalendarEnv(context.db, context.workspace!.id, context.env);
    try {
      requireCalendarConfig(env);
      const provider = createGoogleCalendarProvider(env, decryptSecret(connection.refreshTokenEncrypted, env.secretsEncryptionKey));
      const calendars = await provider.calendars();
      return { calendars: calendars.map((calendar) => ({ id: calendar.id, name: calendar.summary ?? calendar.id, primary: calendar.primary === true, timeZone: calendar.timeZone })) };
    } catch (error) { throw toApiError(error); }
  });

  router.add("PATCH", "/calendar/connections/:id", async (context) => {
    await requireWorkspace(context);
    const connection = await ownedConnection(context, context.params.id!);
    const input = selectConnectionSchema.parse(await readJson(context.request));
    const changedCalendar = input.calendarId !== connection.calendarId;
    const enabled = input.enabled ?? connection.enabled;
    const status = !enabled ? "paused" : changedCalendar || connection.status === "select_calendar" ? "connected" : connection.status;
    const [updated] = await context.db.update(calendarConnections).set({
      calendarId: input.calendarId, calendarName: input.calendarName ?? connection.calendarName, enabled,
      lastErrorCode: null, nextPollAt: new Date(), status, updatedAt: new Date(),
      ...(changedCalendar ? { syncToken: null, pullPageToken: null, pullSyncToken: null } : {}),
    }).where(eq(calendarConnections.id, connection.id)).returning();
    if (!updated) throw notFound("calendar_connection_not_found");
    if (enabled) {
      await replayConnectionActivities(context.db, updated);
      const env = await resolveCalendarEnv(context.db, context.workspace!.id, context.env);
      if (env.googleCalendarWebhookUrl) await enqueueCalendarJob(context.db, { connectionId: updated.id, kind: "watch", workspaceId: context.workspace!.id });
    }
    return { connection: { calendarId: updated.calendarId, calendarName: updated.calendarName, enabled: updated.enabled, id: updated.id, status: updated.status } };
  });

  router.add("DELETE", "/calendar/connections/:id", async (context) => {
    await requireWorkspace(context);
    const connection = await ownedConnection(context, context.params.id!);
    const env = await resolveCalendarEnv(context.db, context.workspace!.id, context.env).catch(() => context.env as CalendarRunnerEnv);
    let provider = null;
    try { provider = createGoogleCalendarProvider(env, decryptSecret(connection.refreshTokenEncrypted, env.secretsEncryptionKey)); } catch { provider = null; }
    if (provider && connection.calendarId) {
      const links = await context.db.select().from(calendarEventLinks).where(and(eq(calendarEventLinks.connectionId, connection.id), sql`${calendarEventLinks.state} not in ('deleted','retired')`)).limit(500);
      for (const link of links) await provider.remove(link.calendarId, link.eventId).catch(() => undefined);
    }
    await retireConnectionEvents(context.db, connection.id);
    if (provider) await provider.revoke().catch(() => undefined);
    await context.db.delete(calendarWatches).where(eq(calendarWatches.connectionId, connection.id));
    await context.db.update(calendarConnections).set({ enabled: false, refreshTokenEncrypted: null, status: "disconnected", syncToken: null, pullPageToken: null, pullSyncToken: null, updatedAt: new Date() }).where(eq(calendarConnections.id, connection.id));
    return { ok: true };
  });

  router.add("GET", "/calendar/conflicts", async (context) => {
    await requireWorkspace(context);
    const rows = await context.db.select({ conflict: calendarConflicts, connection: calendarConnections }).from(calendarConflicts)
      .innerJoin(calendarConnections, eq(calendarConnections.id, calendarConflicts.connectionId))
      .where(and(eq(calendarConnections.workspaceId, context.workspace!.id), eq(calendarConnections.membershipId, context.workspace!.membership.id), eq(calendarConflicts.state, "open")));
    return { conflicts: rows.map((row) => ({ activityId: row.conflict.activityId, base: row.conflict.base, createdAt: row.conflict.createdAt, crm: row.conflict.crm, fields: row.conflict.fields, google: row.conflict.google, id: row.conflict.id })) };
  });

  router.add("POST", "/calendar/conflicts/:id/resolve", async (context) => {
    await requireWorkspace(context);
    const input = resolveConflictSchema.parse(await readJson(context.request));
    const [row] = await context.db.select({ conflict: calendarConflicts, connection: calendarConnections }).from(calendarConflicts)
      .innerJoin(calendarConnections, eq(calendarConnections.id, calendarConflicts.connectionId))
      .where(and(eq(calendarConflicts.id, context.params.id!), eq(calendarConnections.workspaceId, context.workspace!.id), eq(calendarConnections.membershipId, context.workspace!.membership.id), eq(calendarConflicts.state, "open"))).limit(1);
    if (!row) throw notFound("calendar_conflict_not_found");
    for (const field of row.conflict.fields) if (input.resolution[field] !== "crm" && input.resolution[field] !== "google") throw badRequest("calendar_conflict_resolution_required");
    await context.db.update(calendarConflicts).set({ resolution: input.resolution, state: "resolving" }).where(and(eq(calendarConflicts.id, row.conflict.id), eq(calendarConflicts.state, "open")));
    await enqueueCalendarJob(context.db, { activityId: row.conflict.activityId, connectionId: row.connection.id, dedupeKey: `resolve:${row.conflict.id}:${randomUUID()}`, kind: "activity", workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/calendar/sync", async (context) => {
    await requireWorkspace(context);
    const connections = await context.db.select().from(calendarConnections).where(and(eq(calendarConnections.workspaceId, context.workspace!.id), eq(calendarConnections.membershipId, context.workspace!.membership.id), eq(calendarConnections.enabled, true)));
    let queued = 0;
    for (const connection of connections) {
      if (!connection.calendarId) continue;
      await enqueueCalendarJob(context.db, { connectionId: connection.id, dedupeKey: `manual:${connection.id}:${randomUUID()}`, kind: "pull", workspaceId: context.workspace!.id });
      queued += 1;
    }
    return { queued, ok: true };
  });

  // Google push notifications: no session. The channel token hash stored at watch time authenticates the call.
  router.add("POST", "/calendar/google/webhook", async (context) => {
    const channelId = header(context, "x-goog-channel-id"); const token = header(context, "x-goog-channel-token");
    const resourceId = header(context, "x-goog-resource-id"); const state = header(context, "x-goog-resource-state");
    if (!channelId || !token) return { ok: true };
    const [watch] = await context.db.select().from(calendarWatches).where(eq(calendarWatches.id, channelId)).limit(1);
    if (!watch || watch.tokenHash !== hashWatchToken(token) || watch.expiresAt.getTime() < Date.now()) return { ok: true };
    if (resourceId && watch.resourceId && resourceId !== watch.resourceId) return { ok: true };
    if (state === "sync") return { ok: true };
    const [connection] = await context.db.select().from(calendarConnections).where(and(eq(calendarConnections.id, watch.connectionId), eq(calendarConnections.enabled, true))).limit(1);
    if (!connection) return { ok: true };
    const bucket = Math.floor(Date.now() / 30_000);
    await enqueueCalendarJob(context.db, { connectionId: connection.id, dedupeKey: `webhook:${connection.id}:${bucket}`, kind: "pull", workspaceId: connection.workspaceId });
    return { ok: true };
  });
}

async function ownedConnection(context: Parameters<Parameters<Router["add"]>[2]>[0], id: string) {
  const connection = await getOwnConnection(context.db, context.workspace!.id, context.workspace!.membership.id, id);
  if (!connection) throw notFound("calendar_connection_not_found");
  return connection;
}

function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

function header(context: Parameters<Parameters<Router["add"]>[2]>[0], name: string): string | undefined {
  const value = context.request.headers[name];
  return Array.isArray(value) ? value[0] : value?.toString();
}

function redirect(context: Parameters<Parameters<Router["add"]>[2]>[0], location: string) {
  context.response.writeHead(302, { location });
  context.response.end();
  return null;
}

function toApiError(error: unknown): never {
  if (error instanceof CalendarProviderError) throw new ApiError(error.status, error.code, error.code);
  throw error;
}
