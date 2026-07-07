import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { activities, activityTagLinks, activityTags, activityTypes, contacts, leads, organizations, users, workspaceMemberships, type db } from "@scalyns/db";

export interface ActivityFilters {
  contactId?: string;
  dueFrom?: string;
  dueTo?: string;
  leadId?: string;
  limit: number;
  offset: number;
  organizationId?: string;
  overdue?: "true" | "false";
  ownerMembershipId?: string;
  priority?: string;
  search?: string;
  status?: string;
  type?: string;
}

export async function findActivities(database: typeof db, input: { filters: ActivityFilters; membershipIds: string[] | null; workspaceId: string }) {
  const rows = await activityBaseQuery(database)
    .where(and(...activityConditions(input.workspaceId, input.membershipIds, input.filters)))
    .orderBy(asc(sql`case when ${activities.dueAt} is null then 1 else 0 end`), asc(activities.dueAt), desc(activities.updatedAt))
    .limit(input.filters.limit)
    .offset(input.filters.offset);
  return enrichActivityRows(database, rows);
}

export async function findCalendarActivities(database: typeof db, input: { filters: ActivityFilters & { end: string; start: string }; membershipIds: string[] | null; workspaceId: string }) {
  const conditions = activityConditions(input.workspaceId, input.membershipIds, input.filters);
  conditions.push(gte(activities.dueAt, new Date(input.filters.start)), lte(activities.dueAt, new Date(input.filters.end)));
  const rows = await activityBaseQuery(database).where(and(...conditions)).orderBy(asc(activities.dueAt)).limit(1000);
  return enrichActivityRows(database, rows);
}

export async function findActivityById(database: typeof db, input: { activityId: string; membershipIds: string[] | null; workspaceId: string }) {
  const rows = await activityBaseQuery(database).where(and(eq(activities.id, input.activityId), ...activityConditions(input.workspaceId, input.membershipIds, { limit: 1, offset: 0 }))).limit(1);
  const enriched = await enrichActivityRows(database, rows);
  return enriched[0] ?? null;
}

export async function insertActivity(database: typeof db, values: typeof activities.$inferInsert) {
  const [activity] = await database.insert(activities).values(values).returning();
  if (!activity) throw new Error("activity_create_failed");
  return activity;
}

export async function updateActivityRecord(database: typeof db, workspaceId: string, activityId: string, values: Partial<typeof activities.$inferInsert>) {
  const [activity] = await database.update(activities).set({ ...values, updatedAt: new Date() }).where(and(eq(activities.id, activityId), eq(activities.workspaceId, workspaceId), isNull(activities.archivedAt))).returning();
  return activity ?? null;
}

export async function listActivityTypes(database: typeof db, includeArchived = false) {
  return database.select().from(activityTypes).where(includeArchived ? undefined : isNull(activityTypes.archivedAt)).orderBy(activityTypes.label);
}

export async function insertActivityType(database: typeof db, values: typeof activityTypes.$inferInsert) {
  const [type] = await database.insert(activityTypes).values(values).returning();
  if (!type) throw new Error("activity_type_create_failed");
  return type;
}

export async function updateActivityTypeRecord(database: typeof db, id: string, values: Partial<typeof activityTypes.$inferInsert>) {
  const [type] = await database.update(activityTypes).set({ ...values, updatedAt: new Date() }).where(eq(activityTypes.id, id)).returning();
  return type ?? null;
}

export async function archiveActivityTypeRecord(database: typeof db, id: string) {
  const [type] = await database.update(activityTypes).set({ archivedAt: new Date(), updatedAt: new Date() }).where(eq(activityTypes.id, id)).returning();
  return type ?? null;
}

export async function findActivityTags(database: typeof db, input: { search?: string; workspaceId: string }) {
  const conditions: SQL[] = [eq(activityTags.workspaceId, input.workspaceId), isNull(activityTags.archivedAt)];
  if (input.search) conditions.push(ilike(activityTags.name, `%${input.search}%`));
  return database.select().from(activityTags).where(and(...conditions)).orderBy(activityTags.name).limit(50);
}

export async function createActivityTag(database: typeof db, input: { color: string; name: string; workspaceId: string }) {
  const [existing] = await database.select().from(activityTags).where(and(eq(activityTags.workspaceId, input.workspaceId), eq(activityTags.name, input.name))).limit(1);
  if (existing) return existing;
  const [tag] = await database.insert(activityTags).values({ color: input.color, name: input.name, workspaceId: input.workspaceId }).returning();
  if (!tag) throw new Error("activity_tag_create_failed");
  return tag;
}

export async function replaceActivityTags(database: typeof db, activityId: string, workspaceId: string, tags?: Array<{ color: string; name: string }>) {
  if (!tags) return;
  await database.delete(activityTagLinks).where(eq(activityTagLinks.activityId, activityId));
  if (tags.length === 0) return;
  const saved = [];
  for (const tag of tags) saved.push(await createActivityTag(database, { color: tag.color, name: tag.name.trim(), workspaceId }));
  await database.insert(activityTagLinks).values(saved.map((tag) => ({ activityId, tagId: tag.id, workspaceId }))).onConflictDoNothing();
}

export async function existsInWorkspace(database: typeof db, table: "contact" | "organization" | "lead" | "membership", workspaceId: string, id?: string) {
  if (!id) return true;
  if (table === "contact") return Boolean((await database.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.id, id), eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))).limit(1))[0]);
  if (table === "organization") return Boolean((await database.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.id, id), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt))).limit(1))[0]);
  if (table === "lead") return Boolean((await database.select({ id: leads.id }).from(leads).where(and(eq(leads.id, id), eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt))).limit(1))[0]);
  return Boolean((await database.select({ id: workspaceMemberships.id }).from(workspaceMemberships).where(and(eq(workspaceMemberships.id, id), eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"))).limit(1))[0]);
}

function activityBaseQuery(database: typeof db) {
  return database
    .select({
      activity: activities,
      contact: { email: contacts.primaryEmail, firstName: contacts.firstName, fullName: contacts.fullName, id: contacts.id, lastName: contacts.lastName, phone: contacts.primaryPhone },
      lead: { id: leads.id, title: leads.title },
      organization: { domain: organizations.domain, id: organizations.id, name: organizations.name },
      owner: { email: users.email, id: users.id, name: users.name },
    })
    .from(activities)
    .leftJoin(contacts, eq(activities.contactId, contacts.id))
    .leftJoin(organizations, eq(activities.organizationId, organizations.id))
    .leftJoin(leads, eq(activities.leadId, leads.id))
    .leftJoin(workspaceMemberships, eq(activities.ownerMembershipId, workspaceMemberships.id))
    .leftJoin(users, eq(workspaceMemberships.userId, users.id));
}

function activityConditions(workspaceId: string, membershipIds: string[] | null, filters: ActivityFilters) {
  const conditions: SQL[] = [eq(activities.workspaceId, workspaceId)];
  if (filters.status === "archived") conditions.push(eq(activities.status, "archived"));
  else conditions.push(isNull(activities.archivedAt));
  if (membershipIds) conditions.push(or(inArray(activities.ownerMembershipId, membershipIds), inArray(activities.createdByMembershipId, membershipIds))!);
  if (filters.search) conditions.push(or(ilike(activities.title, `%${filters.search}%`), ilike(activities.description, `%${filters.search}%`))!);
  if (filters.type) conditions.push(eq(activities.type, filters.type));
  if (filters.status) conditions.push(eq(activities.status, filters.status));
  if (filters.priority) conditions.push(eq(activities.priority, filters.priority));
  if (filters.ownerMembershipId) conditions.push(eq(activities.ownerMembershipId, filters.ownerMembershipId));
  if (filters.contactId) conditions.push(eq(activities.contactId, filters.contactId));
  if (filters.organizationId) conditions.push(eq(activities.organizationId, filters.organizationId));
  if (filters.leadId) conditions.push(eq(activities.leadId, filters.leadId));
  if (filters.dueFrom) conditions.push(gte(activities.dueAt, new Date(filters.dueFrom)));
  if (filters.dueTo) conditions.push(lte(activities.dueAt, new Date(filters.dueTo)));
  if (filters.overdue === "true") conditions.push(and(lt(activities.dueAt, new Date()), sql`${activities.status} <> 'completed'`, sql`${activities.status} <> 'archived'`)!);
  if (filters.overdue === "false") conditions.push(or(sql`${activities.dueAt} is null`, gte(activities.dueAt, new Date()), eq(activities.status, "completed"))!);
  return conditions;
}

async function enrichActivityRows(database: typeof db, rows: Awaited<ReturnType<ReturnType<typeof activityBaseQuery>["limit"]>>) {
  const ids = rows.map((row) => row.activity.id);
  if (ids.length === 0) return [];
  const tagRows = await database.select({ activityId: activityTagLinks.activityId, tag: activityTags }).from(activityTagLinks).innerJoin(activityTags, eq(activityTagLinks.tagId, activityTags.id)).where(inArray(activityTagLinks.activityId, ids));
  const now = Date.now();
  return rows.map((row) => ({
    ...row.activity,
    contact: row.contact?.id ? row.contact : null,
    isOverdue: row.activity.status !== "completed" && row.activity.status !== "archived" && row.activity.dueAt ? row.activity.dueAt.getTime() < now : false,
    lead: row.lead?.id ? row.lead : null,
    organization: row.organization?.id ? row.organization : null,
    owner: row.owner?.id ? row.owner : null,
    tags: tagRows.filter((tag) => tag.activityId === row.activity.id).map((tag) => tag.tag),
  }));
}
