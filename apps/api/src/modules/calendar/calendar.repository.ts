import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { calendarConnections, calendarEventLinks, calendarJobs, type db } from "@scalyns/db";

export type CalendarConnection = typeof calendarConnections.$inferSelect;
export type CalendarLink = typeof calendarEventLinks.$inferSelect;
export type CalendarJob = typeof calendarJobs.$inferSelect;
export type CalendarDatabase = typeof db;
export const transactionDatabase = (tx: unknown) => tx as CalendarDatabase;
export const leaseMs = 120_000;

export async function enqueueCalendarJob(database: CalendarDatabase, input: { connectionId: string; workspaceId: string; kind: string; dedupeKey?: string; activityId?: string; activityVersion?: number; payload?: Record<string, unknown>; runAt?: Date }) {
  await database.insert(calendarJobs).values({ ...input, dedupeKey: input.dedupeKey ?? `${input.kind}:${input.connectionId}:${randomUUID()}` }).onConflictDoNothing({ target: calendarJobs.dedupeKey });
}

// MUST be called inside the same transaction as the activity mutation. Include old links,
// so completion, archive, reassignment and clearing the schedule also remove old reminders.
export async function enqueueActivitySync(database: CalendarDatabase, activity: { id: string; workspaceId: string; ownerMembershipId: string; version: number }) {
  const connections = await database.select({ id: calendarConnections.id }).from(calendarConnections).where(and(eq(calendarConnections.workspaceId, activity.workspaceId), or(
    eq(calendarConnections.membershipId, activity.ownerMembershipId),
    sql`exists (select 1 from ${calendarEventLinks} where ${calendarEventLinks.connectionId} = ${calendarConnections.id} and ${calendarEventLinks.activityId} = ${activity.id})`,
  )));
  for (const connection of connections) await enqueueCalendarJob(database, { connectionId: connection.id, workspaceId: activity.workspaceId, activityId: activity.id, activityVersion: activity.version, kind: "activity", dedupeKey: `activity:${connection.id}:${activity.id}:${activity.version}` });
}

export async function getOwnConnection(database: CalendarDatabase, workspaceId: string, membershipId: string, id?: string) {
  const [connection] = await database.select().from(calendarConnections).where(and(eq(calendarConnections.workspaceId, workspaceId), eq(calendarConnections.membershipId, membershipId), id ? eq(calendarConnections.id, id) : undefined)).limit(1);
  return connection ?? null;
}

export async function claimCalendarJob(database: CalendarDatabase): Promise<{ job: CalendarJob; connection: CalendarConnection; token: string } | null> {
  return database.transaction(async (tx) => {
    const now = new Date(); const until = new Date(now.getTime() + leaseMs); const token = randomUUID();
    // Lock the CONNECTION, not just the job. Two distinct jobs for one account must never race.
    const due = sql`(${calendarJobs.state} in ('pending','retry') and ${calendarJobs.runAt} <= ${now}) or (${calendarJobs.state} = 'running' and ${calendarJobs.leaseUntil} <= ${now})`;
    const [connection] = await tx.select().from(calendarConnections).where(and(or(isNull(calendarConnections.leaseUntil), lte(calendarConnections.leaseUntil, now)), sql`exists (select 1 from ${calendarJobs} where ${calendarJobs.connectionId} = ${calendarConnections.id} and (${due}))`)).orderBy(asc(calendarConnections.nextPollAt), asc(calendarConnections.id)).limit(1).for("update", { skipLocked: true });
    if (!connection) return null;
    const [job] = await tx.select().from(calendarJobs).where(and(eq(calendarJobs.connectionId, connection.id), due)).orderBy(asc(calendarJobs.runAt), asc(calendarJobs.createdAt), asc(calendarJobs.id)).limit(1).for("update", { skipLocked: true });
    if (!job) return null;
    await tx.update(calendarConnections).set({ leaseToken: token, leaseUntil: until }).where(eq(calendarConnections.id, connection.id));
    await tx.update(calendarJobs).set({ state: "running", leaseToken: token, leaseUntil: until, attempts: sql`${calendarJobs.attempts} + 1`, updatedAt: now }).where(eq(calendarJobs.id, job.id));
    return { job: { ...job, attempts: job.attempts + 1 }, connection, token };
  });
}

export async function renewCalendarLease(database: CalendarDatabase, connectionId: string, jobId: string, token: string): Promise<void> {
  await database.transaction(async (tx) => {
    const now = new Date(); const until = new Date(now.getTime() + leaseMs);
    const rows = await tx.update(calendarConnections).set({ leaseUntil: until }).where(and(eq(calendarConnections.id, connectionId), eq(calendarConnections.leaseToken, token), gt(calendarConnections.leaseUntil, now))).returning({ id: calendarConnections.id });
    if (!rows.length) throw new Error("calendar_lease_lost");
    await tx.update(calendarJobs).set({ leaseUntil: until }).where(and(eq(calendarJobs.id, jobId), eq(calendarJobs.leaseToken, token)));
  });
}

export async function withCalendarLease<T>(database: CalendarDatabase, connectionId: string, token: string, fn: (database: CalendarDatabase) => Promise<T>): Promise<T> {
  return database.transaction(async (tx) => {
    const [connection] = await tx.select({ id: calendarConnections.id }).from(calendarConnections).where(and(eq(calendarConnections.id, connectionId), eq(calendarConnections.leaseToken, token), gt(calendarConnections.leaseUntil, new Date()))).for("update");
    if (!connection) throw new Error("calendar_lease_lost");
    return fn(transactionDatabase(tx));
  });
}

export async function finishCalendarJob(database: CalendarDatabase, job: CalendarJob, token: string, failure?: { code: string; runAt: Date; permanent: boolean; preserveAttempts?: boolean }): Promise<void> {
  await database.transaction(async (tx) => {
    await tx.update(calendarJobs).set({ state: failure ? failure.permanent ? "dead" : "retry" : "done", runAt: failure?.runAt, lastErrorCode: failure?.code ?? null, attempts: failure?.preserveAttempts ? Math.max(0, job.attempts - 1) : job.attempts, leaseUntil: null, leaseToken: null, updatedAt: new Date() }).where(and(eq(calendarJobs.id, job.id), eq(calendarJobs.leaseToken, token)));
    await tx.update(calendarConnections).set({ leaseUntil: null, leaseToken: null }).where(and(eq(calendarConnections.id, job.connectionId), eq(calendarConnections.leaseToken, token)));
  });
}

export async function replayConnectionActivities(database: CalendarDatabase, connection: CalendarConnection): Promise<void> {
  await database.execute(sql`insert into calendar_jobs (workspace_id, connection_id, activity_id, activity_version, kind, dedupe_key)
    select a.workspace_id, ${connection.id}::uuid, a.id, a.version, 'activity', 'reconcile:' || ${connection.id} || ':' || a.id || ':' || ${randomUUID()}
    from activities a where a.workspace_id = ${connection.workspaceId}::uuid and
      (a.owner_membership_id = ${connection.membershipId}::uuid and a.calendar_sync_enabled = true or exists
        (select 1 from calendar_event_links l where l.connection_id = ${connection.id}::uuid and l.activity_id = a.id and l.state not in ('deleted','retired')))
    on conflict (dedupe_key) do nothing`);
}
