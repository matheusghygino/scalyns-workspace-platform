import { and, asc, count, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import {
  marketingEnrollments,
  marketingSendBudgets,
  marketingSequenceDeliveries,
  marketingSequenceEvents,
  marketingSequences,
  marketingSequenceSteps,
  marketingSuppressions,
  type db,
} from "@scalyns/db";

export type SequenceRow = typeof marketingSequences.$inferSelect;
export type SequenceStepRow = typeof marketingSequenceSteps.$inferSelect;
export type EnrollmentRow = typeof marketingEnrollments.$inferSelect;
export type DeliveryRow = typeof marketingSequenceDeliveries.$inferSelect;

export async function listSequences(database: typeof db, workspaceId: string, input: { limit: number; status?: string }) {
  return database.select().from(marketingSequences).where(and(
    eq(marketingSequences.workspaceId, workspaceId),
    isNull(marketingSequences.archivedAt),
    input.status ? eq(marketingSequences.status, input.status) : undefined,
  )).orderBy(desc(marketingSequences.updatedAt)).limit(input.limit);
}

export async function getSequence(database: typeof db, workspaceId: string, sequenceId: string) {
  const [sequence] = await database.select().from(marketingSequences).where(and(
    eq(marketingSequences.id, sequenceId),
    eq(marketingSequences.workspaceId, workspaceId),
    isNull(marketingSequences.archivedAt),
  )).limit(1);
  return sequence;
}

export async function getSequenceSteps(database: typeof db, workspaceId: string, sequenceId: string) {
  return database.select().from(marketingSequenceSteps).where(and(
    eq(marketingSequenceSteps.workspaceId, workspaceId),
    eq(marketingSequenceSteps.sequenceId, sequenceId),
  )).orderBy(asc(marketingSequenceSteps.stepNo));
}

export async function insertSequence(database: typeof db, input: typeof marketingSequences.$inferInsert) {
  const [sequence] = await database.insert(marketingSequences).values(input).returning();
  return sequence!;
}

export async function insertSequenceSteps(database: typeof db, values: Array<typeof marketingSequenceSteps.$inferInsert>) {
  if (!values.length) return [];
  return database.insert(marketingSequenceSteps).values(values).returning();
}

export async function updateSequenceRow(database: typeof db, workspaceId: string, sequenceId: string, expectedVersion: number, values: Partial<typeof marketingSequences.$inferInsert>) {
  const [sequence] = await database.update(marketingSequences).set({ ...values, version: expectedVersion + 1, updatedAt: new Date() }).where(and(
    eq(marketingSequences.id, sequenceId),
    eq(marketingSequences.workspaceId, workspaceId),
    eq(marketingSequences.version, expectedVersion),
    isNull(marketingSequences.archivedAt),
  )).returning();
  return sequence;
}

export async function replaceSequenceSteps(database: typeof db, workspaceId: string, sequenceId: string, values: Array<typeof marketingSequenceSteps.$inferInsert>) {
  await database.delete(marketingSequenceSteps).where(and(eq(marketingSequenceSteps.workspaceId, workspaceId), eq(marketingSequenceSteps.sequenceId, sequenceId)));
  return insertSequenceSteps(database, values);
}

export async function getActiveEnrollment(database: typeof db, workspaceId: string, sequenceId: string, contactId: string, cycleKey: string) {
  const [enrollment] = await database.select().from(marketingEnrollments).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.sequenceId, sequenceId),
    eq(marketingEnrollments.contactId, contactId),
    eq(marketingEnrollments.cycleKey, cycleKey),
    eq(marketingEnrollments.state, "active"),
  )).limit(1);
  return enrollment;
}

export async function getEnrollment(database: typeof db, workspaceId: string, enrollmentId: string) {
  const [enrollment] = await database.select().from(marketingEnrollments).where(and(
    eq(marketingEnrollments.id, enrollmentId),
    eq(marketingEnrollments.workspaceId, workspaceId),
  )).limit(1);
  return enrollment;
}

export async function getEnrollmentByLead(database: typeof db, workspaceId: string, sequenceId: string, leadId: string) {
  const [enrollment] = await database.select().from(marketingEnrollments).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.sequenceId, sequenceId),
    eq(marketingEnrollments.leadId, leadId),
    eq(marketingEnrollments.state, "active"),
  )).limit(1);
  return enrollment;
}

export async function insertEnrollment(database: typeof db, input: typeof marketingEnrollments.$inferInsert) {
  const [enrollment] = await database.insert(marketingEnrollments).values(input).returning();
  return enrollment!;
}

export async function updateEnrollment(database: typeof db, workspaceId: string, enrollmentId: string, values: Partial<typeof marketingEnrollments.$inferInsert>) {
  const [enrollment] = await database.update(marketingEnrollments).set({ ...values, updatedAt: new Date() }).where(and(
    eq(marketingEnrollments.id, enrollmentId),
    eq(marketingEnrollments.workspaceId, workspaceId),
  )).returning();
  return enrollment;
}

export async function insertDeliveries(database: typeof db, values: Array<typeof marketingSequenceDeliveries.$inferInsert>) {
  if (!values.length) return [];
  return database.insert(marketingSequenceDeliveries).values(values).returning();
}

export async function getDelivery(database: typeof db, workspaceId: string, deliveryId: string) {
  const [delivery] = await database.select().from(marketingSequenceDeliveries).where(and(
    eq(marketingSequenceDeliveries.id, deliveryId),
    eq(marketingSequenceDeliveries.workspaceId, workspaceId),
  )).limit(1);
  return delivery;
}

export async function getDeliveryByToken(database: typeof db, token: string) {
  const [delivery] = await database.select().from(marketingSequenceDeliveries).where(eq(marketingSequenceDeliveries.unsubscribeToken, token)).limit(1);
  return delivery;
}

export async function getDeliveryByProviderMessageId(database: typeof db, workspaceId: string, providerMessageId: string) {
  const [delivery] = await database.select().from(marketingSequenceDeliveries).where(and(
    eq(marketingSequenceDeliveries.workspaceId, workspaceId),
    eq(marketingSequenceDeliveries.providerMessageId, providerMessageId),
  )).limit(1);
  return delivery;
}

export async function updateDelivery(database: typeof db, workspaceId: string, deliveryId: string, values: Partial<typeof marketingSequenceDeliveries.$inferInsert>) {
  const [delivery] = await database.update(marketingSequenceDeliveries).set({ ...values, updatedAt: new Date() }).where(and(
    eq(marketingSequenceDeliveries.id, deliveryId),
    eq(marketingSequenceDeliveries.workspaceId, workspaceId),
  )).returning();
  return delivery;
}

export async function listEnrollmentDeliveries(database: typeof db, workspaceId: string, enrollmentId: string) {
  return database.select().from(marketingSequenceDeliveries).where(and(
    eq(marketingSequenceDeliveries.workspaceId, workspaceId),
    eq(marketingSequenceDeliveries.enrollmentId, enrollmentId),
  )).orderBy(asc(marketingSequenceDeliveries.stepNo));
}

export async function findEnrollmentByIdempotencyKey(database: typeof db, workspaceId: string, idempotencyKey: string) {
  const [enrollment] = await database.select().from(marketingEnrollments).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.idempotencyKey, idempotencyKey),
  )).limit(1);
  return enrollment;
}

export async function cancelSequenceDeliveries(database: typeof db, workspaceId: string, sequenceId: string) {
  return database.update(marketingSequenceDeliveries).set({ status: "cancelled", updatedAt: new Date() }).where(and(
    eq(marketingSequenceDeliveries.workspaceId, workspaceId),
    inArray(marketingSequenceDeliveries.status, ["scheduled", "reserved"]),
    sql`${marketingSequenceDeliveries.enrollmentId} in (select id from marketing_enrollments where workspace_id = ${workspaceId}::uuid and sequence_id = ${sequenceId}::uuid)`,
  )).returning({ id: marketingSequenceDeliveries.id });
}

export async function cancelSequenceEnrollments(database: typeof db, workspaceId: string, sequenceId: string, reason: string) {
  return database.update(marketingEnrollments).set({ state: "cancelled", exitReason: reason, updatedAt: new Date() }).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.sequenceId, sequenceId),
    eq(marketingEnrollments.state, "active"),
  )).returning({ id: marketingEnrollments.id });
}

export async function cancelPendingDeliveries(database: typeof db, workspaceId: string, enrollmentId: string) {
  return database.update(marketingSequenceDeliveries).set({ status: "cancelled", updatedAt: new Date() }).where(and(
    eq(marketingSequenceDeliveries.workspaceId, workspaceId),
    eq(marketingSequenceDeliveries.enrollmentId, enrollmentId),
    inArray(marketingSequenceDeliveries.status, ["scheduled", "reserved"]),
  )).returning({ id: marketingSequenceDeliveries.id });
}

export async function listDueDeliveries(database: typeof db, limit: number) {
  return database.select().from(marketingSequenceDeliveries).where(and(
    inArray(marketingSequenceDeliveries.status, ["scheduled", "reserved"]),
    lte(marketingSequenceDeliveries.scheduledAt, new Date()),
    sql`(${marketingSequenceDeliveries.leaseUntil} is null or ${marketingSequenceDeliveries.leaseUntil} < now())`,
  )).orderBy(asc(marketingSequenceDeliveries.scheduledAt)).limit(limit);
}

export async function claimDelivery(database: typeof db, deliveryId: string, leaseToken: string, leaseMs: number) {
  const result = await database.execute(sql`
    update marketing_sequence_deliveries
    set status = 'sending',
        lease_token = ${leaseToken}::uuid,
        lease_until = now() + (${Math.max(1, Math.floor(leaseMs / 1000))} * interval '1 second'),
        attempt = attempt + 1,
        effect_started = false,
        updated_at = now()
    where id = ${deliveryId}::uuid
      and status in ('scheduled', 'reserved')
      and scheduled_at <= now()
      and (lease_until is null or lease_until < now())
    returning *
  `) as unknown as { rows: DeliveryRow[] };
  return result.rows[0];
}

export async function reserveBudget(database: typeof db, input: { channel: string; day: string; limit: number; timezone: string; workspaceId: string }) {
  return database.transaction(async (tx) => {
    await tx.execute(sql`
      insert into marketing_send_budgets (workspace_id, channel, day, timezone, "limit", used, reserved)
      values (${input.workspaceId}::uuid, ${input.channel}, ${input.day}, ${input.timezone}, ${input.limit}, 0, 0)
      on conflict (workspace_id, channel, day, timezone) do nothing
    `);
    const [row] = await tx.select().from(marketingSendBudgets).where(and(
      eq(marketingSendBudgets.workspaceId, input.workspaceId),
      eq(marketingSendBudgets.channel, input.channel),
      eq(marketingSendBudgets.day, input.day),
      eq(marketingSendBudgets.timezone, input.timezone),
    )).for("update").limit(1);
    if (!row) return null;
    if (row.used + row.reserved >= input.limit) return null;
    const [updated] = await tx.update(marketingSendBudgets).set({ limit: input.limit, reserved: row.reserved + 1, updatedAt: new Date() }).where(eq(marketingSendBudgets.id, row.id)).returning();
    return updated ?? null;
  });
}

export async function releaseBudget(database: typeof db, workspaceId: string, channel: string, day: string, timezone: string) {
  await database.update(marketingSendBudgets).set({ reserved: sql`greatest(${marketingSendBudgets.reserved} - 1, 0)`, updatedAt: new Date() }).where(and(
    eq(marketingSendBudgets.workspaceId, workspaceId),
    eq(marketingSendBudgets.channel, channel),
    eq(marketingSendBudgets.day, day),
    eq(marketingSendBudgets.timezone, timezone),
  ));
}

export async function consumeBudget(database: typeof db, workspaceId: string, channel: string, day: string, timezone: string) {
  await database.update(marketingSendBudgets).set({ reserved: sql`greatest(${marketingSendBudgets.reserved} - 1, 0)`, used: sql`${marketingSendBudgets.used} + 1`, updatedAt: new Date() }).where(and(
    eq(marketingSendBudgets.workspaceId, workspaceId),
    eq(marketingSendBudgets.channel, channel),
    eq(marketingSendBudgets.day, day),
    eq(marketingSendBudgets.timezone, timezone),
  ));
}

export async function listBudgets(database: typeof db, workspaceId: string, input: { channel: string; day?: string; timezone?: string }) {
  return database.select().from(marketingSendBudgets).where(and(
    eq(marketingSendBudgets.workspaceId, workspaceId),
    eq(marketingSendBudgets.channel, input.channel),
    input.day ? eq(marketingSendBudgets.day, input.day) : undefined,
    input.timezone ? eq(marketingSendBudgets.timezone, input.timezone) : undefined,
  )).orderBy(desc(marketingSendBudgets.day)).limit(60);
}

export async function findSuppression(database: typeof db, workspaceId: string, channel: string, address: string) {
  const [row] = await database.select().from(marketingSuppressions).where(and(
    eq(marketingSuppressions.workspaceId, workspaceId),
    inArray(marketingSuppressions.channel, [channel, "all"]),
    eq(marketingSuppressions.address, address.toLowerCase()),
  )).limit(1);
  return row;
}

export async function insertSuppression(database: typeof db, input: typeof marketingSuppressions.$inferInsert) {
  const [row] = await database.insert(marketingSuppressions).values(input).onConflictDoNothing().returning();
  return row;
}

export async function listSuppressions(database: typeof db, workspaceId: string, limit = 200) {
  return database.select().from(marketingSuppressions).where(eq(marketingSuppressions.workspaceId, workspaceId)).orderBy(desc(marketingSuppressions.createdAt)).limit(limit);
}

export async function deleteSuppression(database: typeof db, workspaceId: string, id: string) {
  const [row] = await database.delete(marketingSuppressions).where(and(eq(marketingSuppressions.workspaceId, workspaceId), eq(marketingSuppressions.id, id))).returning();
  return row;
}

export async function insertEvent(database: typeof db, input: typeof marketingSequenceEvents.$inferInsert) {
  await database.insert(marketingSequenceEvents).values(input);
}

export async function listSequenceEnrollments(database: typeof db, workspaceId: string, sequenceId: string, limit = 100) {
  return database.select().from(marketingEnrollments).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.sequenceId, sequenceId),
  )).orderBy(desc(marketingEnrollments.createdAt)).limit(limit);
}

export async function sequenceMetrics(database: typeof db, workspaceId: string, sequenceId: string) {
  const [enrollments] = await database.select({
    active: sql<number>`count(*) filter (where ${marketingEnrollments.state} = 'active')`,
    completed: sql<number>`count(*) filter (where ${marketingEnrollments.state} = 'completed')`,
    cancelled: sql<number>`count(*) filter (where ${marketingEnrollments.state} = 'cancelled')`,
    suppressed: sql<number>`count(*) filter (where ${marketingEnrollments.state} = 'suppressed')`,
    total: count(),
  }).from(marketingEnrollments).where(and(eq(marketingEnrollments.workspaceId, workspaceId), eq(marketingEnrollments.sequenceId, sequenceId)));
  const [deliveries] = await database.select({
    scheduled: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.status} = 'scheduled')`,
    sent: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.status} in ('sent','delivered','bounced','complained'))`,
    delivered: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.deliveredAt} is not null)`,
    opened: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.openedAt} is not null)`,
    clicked: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.clickedAt} is not null)`,
    bounced: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.bouncedAt} is not null)`,
    complained: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.complainedAt} is not null)`,
    replied: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.repliedAt} is not null)`,
    failed: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.status} = 'failed')`,
    cancelled: sql<number>`count(*) filter (where ${marketingSequenceDeliveries.status} = 'cancelled')`,
  }).from(marketingSequenceDeliveries).where(and(
    eq(marketingSequenceDeliveries.workspaceId, workspaceId),
    sql`${marketingSequenceDeliveries.enrollmentId} in (select id from marketing_enrollments where workspace_id = ${workspaceId}::uuid and sequence_id = ${sequenceId}::uuid)`,
  ));
  const numbers = (row: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(row ?? {}).map(([key, value]) => [key, Number(value)]));
  return { deliveries: numbers(deliveries), enrollments: numbers(enrollments) };
}

export async function recentSequenceEvents(database: typeof db, workspaceId: string, sequenceId: string, limit = 100) {
  const enrollmentRows = await database.select({ id: marketingEnrollments.id }).from(marketingEnrollments).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.sequenceId, sequenceId),
  ));
  const ids = enrollmentRows.map((row) => row.id);
  if (!ids.length) return [];
  return database.select().from(marketingSequenceEvents).where(and(
    eq(marketingSequenceEvents.workspaceId, workspaceId),
    inArray(marketingSequenceEvents.enrollmentId, ids),
  )).orderBy(desc(marketingSequenceEvents.occurredAt)).limit(limit);
}

export async function activeEnrollmentsForSequence(database: typeof db, workspaceId: string, sequenceId: string, limit = 100) {
  return database.select().from(marketingEnrollments).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.sequenceId, sequenceId),
    eq(marketingEnrollments.state, "active"),
  )).orderBy(asc(marketingEnrollments.eligibleAt)).limit(limit);
}

export async function countActiveEnrollments(database: typeof db, workspaceId: string, sequenceId: string) {
  const [row] = await database.select({ value: count() }).from(marketingEnrollments).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.sequenceId, sequenceId),
    eq(marketingEnrollments.state, "active"),
  ));
  return Number(row?.value ?? 0);
}

export async function markEnrollmentReplied(database: typeof db, workspaceId: string, leadId: string, at: Date) {
  const rows = await database.select().from(marketingEnrollments).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.leadId, leadId),
    eq(marketingEnrollments.state, "active"),
  ));
  for (const row of rows) {
    await database.update(marketingSequenceDeliveries).set({ repliedAt: at, updatedAt: new Date() }).where(and(
      eq(marketingSequenceDeliveries.workspaceId, workspaceId),
      eq(marketingSequenceDeliveries.enrollmentId, row.id),
      isNull(marketingSequenceDeliveries.repliedAt),
    ));
  }
}
export async function listSequenceDeliveries(database: typeof db, workspaceId: string, sequenceId: string, input: { limit: number; status?: string }) {
  const enrollmentRows = await database.select({ id: marketingEnrollments.id }).from(marketingEnrollments).where(and(
    eq(marketingEnrollments.workspaceId, workspaceId),
    eq(marketingEnrollments.sequenceId, sequenceId),
  ));
  const ids = enrollmentRows.map((row) => row.id);
  if (!ids.length) return [];
  return database.select().from(marketingSequenceDeliveries).where(and(
    eq(marketingSequenceDeliveries.workspaceId, workspaceId),
    inArray(marketingSequenceDeliveries.enrollmentId, ids),
    input.status ? eq(marketingSequenceDeliveries.status, input.status) : undefined,
  )).orderBy(desc(marketingSequenceDeliveries.scheduledAt)).limit(input.limit);
}

export async function listEnrollmentDeliveriesForRetry(database: typeof db, workspaceId: string, enrollmentId: string) {
  return database.select().from(marketingSequenceDeliveries).where(and(
    eq(marketingSequenceDeliveries.workspaceId, workspaceId),
    eq(marketingSequenceDeliveries.enrollmentId, enrollmentId),
  )).orderBy(asc(marketingSequenceDeliveries.stepNo));
}
