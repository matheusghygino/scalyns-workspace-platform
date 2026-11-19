import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { activities, calendarConflicts, calendarConnections, calendarEventLinks } from "@scalyns/db";

import { assertActivityAction, activityVisibilityWhere, resolveActivityAccess } from "../../shared/rbac/activity-scope.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { CalendarProviderError, type CalendarProvider } from "./calendar.provider.js";
import { deterministicEventId, equalValue, eventFromSnapshot, matchesManagedEvent, shouldPublish, snapshotFromActivity, snapshotFromGoogle, threeWayMerge, type GoogleEvent, type SyncSnapshot } from "./calendar.mapping.js";
import { enqueueActivitySync, enqueueCalendarJob, withCalendarLease, type CalendarConnection, type CalendarDatabase, type CalendarLink } from "./calendar.repository.js";

export interface SyncContext {
  database: CalendarDatabase; connection: CalendarConnection; token: string; provider: CalendarProvider;
  beforeNetwork: () => Promise<void>;
}
const record = (snapshot: SyncSnapshot) => snapshot as unknown as Record<string, unknown>;
const asSnapshot = (value: Record<string, unknown>) => value as unknown as SyncSnapshot;

export async function insertIdempotently(provider: Pick<CalendarProvider, "insert" | "get">, calendarId: string, eventId: string, event: GoogleEvent, link: Pick<CalendarLink, "id" | "workspaceId" | "activityId" | "generation">): Promise<GoogleEvent> {
  try { return await provider.insert(calendarId, eventId, event); }
  catch (error) {
    if (!(error instanceof CalendarProviderError && error.status === 409)) throw error;
    const existing = await provider.get(calendarId, eventId);
    if (!existing || !matchesManagedEvent(existing, link)) throw new CalendarProviderError("google_event_id_collision", 409);
    return existing;
  }
}

async function authorizedActivity(database: CalendarDatabase, connection: CalendarConnection, activityId: string, action: "update" | "complete") {
  const access = await resolveActivityAccess(database, connection.workspaceId, connection.membershipId);
  const [activity] = await database.select().from(activities).where(and(eq(activities.id, activityId), activityVisibilityWhere(access))).limit(1);
  if (!activity || activity.ownerMembershipId !== connection.membershipId) return null;
  assertActivityAction(access, activity, action);
  return activity;
}

async function maySync(context: SyncContext, activityId: string) {
  try { return await authorizedActivity(context.database, context.connection, activityId, "update"); }
  catch (error) {
    // Permission errors are expected after membership/team removal. Never import using cached rights.
    if (error && typeof error === "object" && "status" in error && (error as { status: number }).status === 403) return null;
    throw error;
  }
}

export async function removeLinkedEvent(context: SyncContext, link: CalendarLink, state = "retired"): Promise<void> {
  await context.beforeNetwork();
  const remote = await context.provider.get(link.calendarId, link.eventId);
  if (remote && remote.status !== "cancelled") {
    if (!matchesManagedEvent(remote, link) && link.lastSyncedVersion === null) throw new CalendarProviderError("google_event_id_collision", 409);
    await context.beforeNetwork(); await context.provider.remove(link.calendarId, link.eventId, remote.etag);
  }
  await withCalendarLease(context.database, context.connection.id, context.token, async (database) => {
    await database.update(calendarEventLinks).set({ state, etag: remote?.etag ?? link.etag, lastErrorCode: null, updatedAt: new Date() }).where(eq(calendarEventLinks.id, link.id));
    await database.update(calendarConflicts).set({ state: "superseded", resolvedAt: new Date() }).where(and(eq(calendarConflicts.linkId, link.id), sql`${calendarConflicts.state} in ('open','resolving')`));
  });
}

export async function syncActivity(context: SyncContext, activityId: string): Promise<void> {
  // Job payloads contain identity/version only; NEVER replay a historic activity body.
  const [latest] = await context.database.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.workspaceId, context.connection.workspaceId))).limit(1);
  if (!latest) return;
  let activity = await maySync(context, activityId);
  const publish = Boolean(activity && shouldPublish(activity, context.connection));
  const links = await context.database.select().from(calendarEventLinks).where(and(eq(calendarEventLinks.connectionId, context.connection.id), eq(calendarEventLinks.activityId, activityId)));
  for (const link of links) {
    if ((!publish || link.calendarId !== context.connection.calendarId) && !["retired", "deleted"].includes(link.state)) await removeLinkedEvent(context, link, latest.status === "pending" ? "retired" : "deleted");
  }
  if (!publish || !activity || !context.connection.calendarId) return;
  let link = links.find((item) => item.calendarId === context.connection.calendarId);
  if (!link || ["deleted", "retired"].includes(link.state)) {
    link = await withCalendarLease(context.database, context.connection.id, context.token, async (database) => {
      const id = link?.id ?? randomUUID(); const generation = (link?.generation ?? 0) + 1;
      const values = { id, workspaceId: context.connection.workspaceId, activityId, connectionId: context.connection.id, calendarId: context.connection.calendarId!, generation,
        eventId: deterministicEventId(context.connection.id, activityId, context.connection.calendarId!, generation), state: "pending", snapshot: record(snapshotFromActivity(activity!)), etag: null, lastSyncedVersion: null, lastErrorCode: null, updatedAt: new Date() };
      const [saved] = await database.insert(calendarEventLinks).values(values).onConflictDoUpdate({ target: [calendarEventLinks.connectionId, calendarEventLinks.activityId, calendarEventLinks.calendarId], set: values }).returning();
      return saved!;
    });
  }
  await context.beforeNetwork();
  let remote = await context.provider.get(link.calendarId, link.eventId);
  if (!remote && link.lastSyncedVersion !== null) { await importCancellation(context, link); return; }
  if (remote?.status === "cancelled") { await importCancellation(context, link); return; }
  if (!remote) {
    activity = await maySync(context, activityId);
    if (!activity || !shouldPublish(activity, context.connection)) return;
    const intended = snapshotFromActivity(activity);
    await withCalendarLease(context.database, context.connection.id, context.token, async (database) => {
      await database.update(calendarEventLinks).set({ snapshot: record(intended) }).where(eq(calendarEventLinks.id, link!.id));
    });
    link = { ...link, snapshot: record(intended) };
    await context.beforeNetwork();
    remote = await insertIdempotently(context.provider, link.calendarId, link.eventId, eventFromSnapshot(intended, { ...link, version: activity.version, linkId: link.id }), link);
  }
  await reconcileRemoteEvent(context, link, remote);
}

export async function importCancellation(context: SyncContext, link: CalendarLink): Promise<void> {
  await withCalendarLease(context.database, context.connection.id, context.token, async (database) => {
    await database.select({ id: activities.id }).from(activities).where(and(eq(activities.id, link.activityId), eq(activities.workspaceId, context.connection.workspaceId))).for("update");
    const activity = await authorizedActivity(database, context.connection, link.activityId, "complete");
    if (activity && activity.status === "pending" && !activity.archivedAt && link.calendarId === context.connection.calendarId && activity.calendarSyncEnabled) {
      const [updated] = await database.update(activities).set({ status: "canceled", completedAt: null, completedByMembershipId: null, updatedByMembershipId: context.connection.membershipId, version: sql`${activities.version} + 1`, updatedAt: new Date() }).where(eq(activities.id, activity.id)).returning();
      await enqueueActivitySync(database, updated!);
      await createAuditLog(database, { action: "activity.canceled.google_calendar", actorMembershipId: context.connection.membershipId, resourceId: activity.id, resourceType: "activity", workspaceId: activity.workspaceId, metadata: { connectionId: context.connection.id } });
    }
    await database.update(calendarEventLinks).set({ state: "deleted", lastSyncedVersion: activity?.version, lastErrorCode: null, updatedAt: new Date() }).where(eq(calendarEventLinks.id, link.id));
    await database.update(calendarConflicts).set({ state: "superseded", resolvedAt: new Date() }).where(and(eq(calendarConflicts.linkId, link.id), sql`${calendarConflicts.state} in ('open','resolving')`));
  });
}

export async function reconcileRemoteEvent(context: SyncContext, link: CalendarLink, remote: GoogleEvent): Promise<void> {
  if (remote.status === "cancelled") { await importCancellation(context, link); return; }
  if (!matchesManagedEvent(remote, link) && link.lastSyncedVersion === null) throw new CalendarProviderError("google_event_id_collision", 409);
  if (!remote.etag) throw new CalendarProviderError("google_etag_missing", 502);
  let activity = await maySync(context, link.activityId);
  if (!activity || link.calendarId !== context.connection.calendarId || !shouldPublish(activity, context.connection)) { await removeLinkedEvent(context, link); return; }
  const crm = snapshotFromActivity(activity); const base = link.snapshot ? asSnapshot(link.snapshot) : crm;
  let google: SyncSnapshot; let unsupported: string | undefined;
  try { google = snapshotFromGoogle(remote, activity.timezone); }
  catch (error) { google = crm; unsupported = error instanceof Error && error.message.startsWith("calendar_") ? error.message : "calendar_invalid_schedule"; }
  const comparison = threeWayMerge(base, crm, google);
  const [existingConflict] = await context.database.select().from(calendarConflicts).where(and(eq(calendarConflicts.linkId, link.id), sql`${calendarConflicts.state} in ('open','resolving')`)).limit(1);
  let merged = comparison.merged;
  const resolved = existingConflict?.state === "resolving" && existingConflict.activityVersion === activity.version && existingConflict.remoteEtag === remote.etag;
  if (resolved) {
    for (const field of existingConflict.fields) {
      if (field === "unsupported") {
        if (existingConflict.resolution?.[field] !== "crm") throw new CalendarProviderError("calendar_unsupported_resolution", 400);
      } else if (["title", "description", "schedule", "reminderMinutes"].includes(field)) {
        Object.assign(merged, { [field]: existingConflict.resolution?.[field] === "google" ? google[field as keyof SyncSnapshot] : crm[field as keyof SyncSnapshot] });
      }
    }
  } else if (unsupported || comparison.conflicts.length || existingConflict) {
    const fields = unsupported ? ["unsupported"] : comparison.conflicts.length ? comparison.conflicts : existingConflict!.fields;
    await withCalendarLease(context.database, context.connection.id, context.token, async (database) => {
      await database.update(calendarConflicts).set({ state: "superseded", resolvedAt: new Date() }).where(and(eq(calendarConflicts.linkId, link.id), sql`${calendarConflicts.state} in ('open','resolving')`));
      await database.insert(calendarConflicts).values({ workspaceId: link.workspaceId, connectionId: link.connectionId, activityId: link.activityId, linkId: link.id, fields, base: record(base), crm: record(crm), google: unsupported ? { unsupportedReason: unsupported } : record(google), activityVersion: activity!.version, remoteEtag: remote.etag! });
      await database.update(calendarEventLinks).set({ state: "conflict", lastErrorCode: unsupported ?? "calendar_field_conflict", updatedAt: new Date() }).where(eq(calendarEventLinks.id, link.id));
    });
    return;
  }
  // Import first, with a version CAS under row lock. A simultaneous CRM edit retries the merge.
  const expectedVersion = activity.version;
  activity = await withCalendarLease(context.database, context.connection.id, context.token, async (database) => {
    await database.select({ id: activities.id }).from(activities).where(eq(activities.id, link.activityId)).for("update");
    const current = await authorizedActivity(database, context.connection, link.activityId, "update");
    if (!current || !shouldPublish(current, context.connection)) return null;
    if (current.version !== expectedVersion) throw new CalendarProviderError("calendar_activity_changed", 412);
    if (equalValue(snapshotFromActivity(current), merged)) return current;
    const [updated] = await database.update(activities).set({ title: merged.title, description: merged.description, startAt: new Date(merged.schedule.startAt), endAt: new Date(merged.schedule.endAt), timezone: merged.schedule.timezone, allDay: merged.schedule.allDay,
      // Preserve local-only rules if Google did not change them. Never enable two channels.
      ...(!equalValue(crm.reminderMinutes, merged.reminderMinutes) ? { reminderMinutes: merged.reminderMinutes, reminderChannel: merged.reminderMinutes.length ? "google" as const : "none" as const } : {}),
      version: sql`${activities.version} + 1`, updatedByMembershipId: context.connection.membershipId, updatedAt: new Date() }).where(eq(activities.id, current.id)).returning();
    await enqueueActivitySync(database, updated!);
    await createAuditLog(database, { action: "activity.updated.google_calendar", actorMembershipId: context.connection.membershipId, resourceId: current.id, resourceType: "activity", workspaceId: current.workspaceId, metadata: { connectionId: context.connection.id } });
    return updated!;
  });
  if (!activity) { await removeLinkedEvent(context, link); return; }
  merged = snapshotFromActivity(activity);
  const body = eventFromSnapshot(merged, { ...link, version: activity.version, linkId: link.id });
  body.extendedProperties = { private: { ...remote.extendedProperties?.private, ...body.extendedProperties?.private } };
  if (!equalValue(merged, google) || !matchesManagedEvent(remote, link) || unsupported) {
    if (unsupported && resolved) body.recurrence = [];
    await context.beforeNetwork();
    // Verify current authorization immediately before exporting content as well as on import.
    const current = await maySync(context, link.activityId);
    if (!current || !shouldPublish(current, context.connection)) { await removeLinkedEvent(context, link); return; }
    if (current.version !== activity.version) throw new CalendarProviderError("calendar_activity_changed", 412);
    remote = await context.provider.patch(link.calendarId, link.eventId, body, remote.etag!);
  }
  await withCalendarLease(context.database, context.connection.id, context.token, async (database) => {
    await database.update(calendarEventLinks).set({ state: "active", snapshot: record(merged), etag: remote.etag, lastSyncedVersion: activity!.version, lastSyncAt: new Date(), lastErrorCode: null, updatedAt: new Date() }).where(eq(calendarEventLinks.id, link.id));
    if (resolved) await database.update(calendarConflicts).set({ state: "resolved", resolvedAt: new Date() }).where(eq(calendarConflicts.id, existingConflict.id));
  });
}

export async function pullGoogleChanges(context: SyncContext): Promise<void> {
  if (!context.connection.enabled || !context.connection.calendarId) return;
  let connection = context.connection;
  for (let page = 0; page < 4; page += 1) {
    await context.beforeNetwork();
    let result: Awaited<ReturnType<CalendarProvider["list"]>>;
    try { result = await context.provider.list(connection.calendarId!, { syncToken: connection.pullPageToken ? connection.pullSyncToken : connection.syncToken, pageToken: connection.pullPageToken }); }
    catch (error) {
      if (!(error instanceof CalendarProviderError && error.status === 410)) throw error;
      // Google invalidated only the cursor. Never clear, delete, or cancel CRM activities here.
      await withCalendarLease(context.database, connection.id, context.token, async (database) => {
        await database.update(calendarConnections).set({ syncToken: null, pullPageToken: null, pullSyncToken: null }).where(eq(calendarConnections.id, connection.id));
        await enqueueCalendarJob(database, { workspaceId: connection.workspaceId, connectionId: connection.id, kind: "pull" });
      });
      return;
    }
    for (const event of result.items ?? []) {
      if (!event.id) continue;
      const [link] = await context.database.select().from(calendarEventLinks).where(and(eq(calendarEventLinks.connectionId, connection.id), eq(calendarEventLinks.calendarId, connection.calendarId!), eq(calendarEventLinks.eventId, event.id))).limit(1);
      // Unlinked/personal Google events and retired generations are never imported.
      if (!link || ["retired", "deleted"].includes(link.state)) continue;
      if (event.status === "cancelled") {
        const activity = await maySync(context, link.activityId);
        if (activity && shouldPublish(activity, connection)) await importCancellation(context, link);
        else await removeLinkedEvent(context, link);
      } else await reconcileRemoteEvent(context, link, event);
    }
    await withCalendarLease(context.database, connection.id, context.token, async (database) => {
      await database.update(calendarConnections).set({ pullPageToken: result.nextPageToken ?? null, pullSyncToken: result.nextPageToken ? connection.pullPageToken ? connection.pullSyncToken : connection.syncToken : null,
        ...(result.nextSyncToken ? { syncToken: result.nextSyncToken } : {}), ...(result.nextPageToken ? {} : { lastSyncAt: new Date(), lastErrorCode: null, status: "connected" }) }).where(eq(calendarConnections.id, connection.id));
    });
    if (!result.nextPageToken) return;
    connection = { ...connection, pullSyncToken: connection.pullPageToken ? connection.pullSyncToken : connection.syncToken, pullPageToken: result.nextPageToken };
  }
  await withCalendarLease(context.database, connection.id, context.token, async (database) => { await enqueueCalendarJob(database, { workspaceId: connection.workspaceId, connectionId: connection.id, kind: "pull" }); });
}
