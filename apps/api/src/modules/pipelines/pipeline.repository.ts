import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { contacts, leads, leadContactLinks, leadNotes, leadSources, leadStageMovements, leadTags, organizations, pipelineStages, pipelines, pipelineTags, users, workspaceMemberships, type db } from "@scalyns/db";
import { resourceVisibilityWhere, legacyVisibleOwnerIds, resolveResourceAccess, type ResourceAccess, type ResourceVisibility } from "../../shared/rbac/resource-access.js";
import { hasResourceCapability } from "../../shared/rbac/resource-policy.js";

export type LeadVisibility = { legacyOwnerIds: string[] | null; workspaceId: string; access: ResourceAccess };
export type LeadListFilters = { limit: number; page: number; pipelineId?: string; ownerMembershipId?: string; visibility?: ResourceVisibility; teamId?: string; search?: string; searchRelations?: boolean; sortBy?: "title" | "contact" | "organization" | "tags" | "stage" | "value" | "source" | "status" | "createdAt" | "updatedAt"; sortDirection?: "asc" | "desc"; stageId?: string };

export async function findPipelines(database: typeof db, access: ResourceAccess, legacyOwnerIds: string[] | null, filters: { visibility?: ResourceVisibility; teamId?: string; limit?: number; offset?: number } = {}) {
  const countConditions = hasResourceCapability(access, "leads", "read") ? and(...leadConditions({ workspaceId: access.workspaceId, access, legacyOwnerIds }, { limit: 1, page: 1 })) : sql`false`;
  const rows = await database
    .select({ pipeline: pipelines, leadCount: sql<number>`count(${leads.id})::int` })
    .from(pipelines)
    .leftJoin(leads, and(eq(leads.pipelineId, pipelines.id), countConditions))
    .where(and(resourceVisibilityWhere(pipelines, access), isNull(pipelines.archivedAt), filters.visibility ? eq(pipelines.visibility, filters.visibility) : undefined, filters.teamId ? eq(pipelines.teamId, filters.teamId) : undefined))
    .groupBy(pipelines.id)
    .orderBy(pipelines.createdAt, pipelines.id).limit(filters.limit ?? 100_000).offset(filters.offset ?? 0);
  return rows.map((row) => ({ ...row.pipeline, leadCount: row.leadCount }));
}

export async function findPipelineById(database: typeof db, workspaceId: string, pipelineId: string) {
  const [row] = await database.select().from(pipelines).where(and(eq(pipelines.id, pipelineId), eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt))).limit(1);
  return row ?? null;
}

export async function createPipelineRecord(database: typeof db, input: typeof pipelines.$inferInsert) {
  const [row] = await database.insert(pipelines).values(input).returning();
  if (!row) throw new Error("pipeline_create_failed");
  return row;
}

export async function updatePipelineRecord(database: typeof db, workspaceId: string, pipelineId: string, input: Partial<typeof pipelines.$inferInsert>) {
  const [row] = await database.update(pipelines).set({ ...input, updatedAt: new Date() }).where(and(eq(pipelines.id, pipelineId), eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt))).returning();
  return row ?? null;
}

export async function clearDefaultPipeline(database: typeof db, workspaceId: string, audience: { visibility: ResourceVisibility; teamId: string | null; ownerMembershipId: string | null }) {
  await database.update(pipelines).set({ isDefault: false, updatedAt: new Date() }).where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.visibility, audience.visibility), audience.visibility === "team" ? eq(pipelines.teamId, audience.teamId!) : audience.visibility === "personal" ? eq(pipelines.ownerMembershipId, audience.ownerMembershipId!) : undefined, isNull(pipelines.archivedAt)));
}

export async function archivePipelineRecord(database: typeof db, workspaceId: string, pipelineId: string) {
  const [row] = await database.update(pipelines).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(pipelines.id, pipelineId), eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt))).returning();
  return row ?? null;
}

export async function findStages(database: typeof db, workspaceId: string, pipelineId: string) {
  return database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipelineId), isNull(pipelineStages.archivedAt))).orderBy(pipelineStages.order);
}

export async function findStageById(database: typeof db, workspaceId: string, stageId: string) {
  const [row] = await database.select().from(pipelineStages).where(and(eq(pipelineStages.id, stageId), eq(pipelineStages.workspaceId, workspaceId), isNull(pipelineStages.archivedAt))).limit(1);
  return row ?? null;
}

export async function createStageRecord(database: typeof db, input: typeof pipelineStages.$inferInsert) {
  const [row] = await database.insert(pipelineStages).values(input).returning();
  if (!row) throw new Error("stage_create_failed");
  return row;
}

export async function updateStageRecord(database: typeof db, workspaceId: string, stageId: string, input: Partial<typeof pipelineStages.$inferInsert>) {
  const [row] = await database.update(pipelineStages).set({ ...input, updatedAt: new Date() }).where(and(eq(pipelineStages.id, stageId), eq(pipelineStages.workspaceId, workspaceId), isNull(pipelineStages.archivedAt))).returning();
  return row ?? null;
}

export async function archiveStageRecord(database: typeof db, workspaceId: string, stageId: string) {
  const [row] = await database.update(pipelineStages).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(pipelineStages.id, stageId), eq(pipelineStages.workspaceId, workspaceId), isNull(pipelineStages.archivedAt))).returning();
  return row ?? null;
}

export async function findStageLeadsCount(database: typeof db, workspaceId: string, stageId: string) {
  const [row] = await database.select({ count: sql<number>`count(*)::int` }).from(leads).where(and(eq(leads.stageId, stageId), eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt)));
  return row?.count ?? 0;
}

function leadConditions(visibility: LeadVisibility, filters: LeadListFilters) {
  const conditions: SQL[] = [eq(leads.workspaceId, visibility.workspaceId), isNull(leads.archivedAt)];
  const legacy = visibility.legacyOwnerIds === null ? sql`true` : visibility.legacyOwnerIds.length ? inArray(leads.ownerMembershipId, visibility.legacyOwnerIds) : sql`false`;
  conditions.push(sql`exists (select 1 from ${pipelines} where ${pipelines.id} = ${leads.pipelineId} and ${pipelines.workspaceId} = ${leads.workspaceId} and ${isNull(pipelines.archivedAt)} and ${resourceVisibilityWhere(pipelines, visibility.access)} and (${pipelines.legacyAccess} = false or ${legacy}) ${filters.visibility ? sql`and ${pipelines.visibility} = ${filters.visibility}` : sql``} ${filters.teamId ? sql`and ${pipelines.teamId} = ${filters.teamId}` : sql``})`);
  if (filters.ownerMembershipId) conditions.push(eq(leads.ownerMembershipId, filters.ownerMembershipId));
  if (filters.pipelineId) conditions.push(eq(leads.pipelineId, filters.pipelineId));
  if (filters.stageId) conditions.push(eq(leads.stageId, filters.stageId));
  if (filters.search) {
    conditions.push(or(ilike(leads.title, `%${filters.search}%`), ilike(leads.source, `%${filters.search}%`), filters.searchRelations === false ? undefined : sql`exists (select 1 from lead_contact_links lcl where lcl.lead_id = ${leads.id} and lcl.contact_id in (select id from contacts where workspace_id = ${visibility.workspaceId} and full_name ilike ${`%${filters.search}%`}))`, filters.searchRelations === false ? undefined : sql`exists (select 1 from organizations o where o.id = ${leads.organizationId} and o.workspace_id = ${visibility.workspaceId} and o.name ilike ${`%${filters.search}%`})`)!);
  }
  return conditions;
}

/** Resource-level lead visibility reused by analytics so dashboards match the pipeline lists. */
export async function leadAnalyticsVisibilityWhere(database: typeof db, workspaceId: string, membershipId: string): Promise<SQL> {
  const access = await resolveResourceAccess(database, workspaceId, membershipId);
  const visibility: LeadVisibility = { workspaceId, access, legacyOwnerIds: await legacyVisibleOwnerIds(database, access, "leads") };
  return and(...leadConditions(visibility, { limit: 1, page: 1 }))!;
}

export async function findLeads(database: typeof db, visibility: LeadVisibility, filters: LeadListFilters) {
  const rows = await database
    .select({
      createdBy: { email: users.email, id: users.id, name: users.name },
      lead: leads,
      primaryContact: {
        email: contacts.primaryEmail,
        fullName: contacts.fullName,
        id: contacts.id,
        phone: contacts.primaryPhone,
      },
      organization: {
        domain: organizations.domain,
        id: organizations.id,
        name: organizations.name,
        primaryEmail: organizations.primaryEmail,
        primaryPhone: organizations.primaryPhone,
      },
    })
    .from(leads)
    .leftJoin(workspaceMemberships, eq(leads.createdByMembershipId, workspaceMemberships.id))
    .leftJoin(users, eq(workspaceMemberships.userId, users.id))
    .leftJoin(contacts, and(eq(leads.primaryContactId, contacts.id), eq(contacts.workspaceId, visibility.workspaceId), isNull(contacts.archivedAt)))
    .leftJoin(organizations, and(eq(leads.organizationId, organizations.id), eq(organizations.workspaceId, visibility.workspaceId), isNull(organizations.archivedAt)))
    .leftJoin(pipelineStages, and(eq(leads.stageId, pipelineStages.id), eq(pipelineStages.workspaceId, visibility.workspaceId), isNull(pipelineStages.archivedAt)))
    .where(and(...leadConditions(visibility, filters)))
    .orderBy(leadOrderBy(filters))
    .limit(filters.limit)
    .offset((filters.page - 1) * filters.limit);

  if (rows.length === 0) return [];

  const leadIds = rows.map((row) => row.lead.id);
  const tagRows = await database.select().from(leadTags).where(inArray(leadTags.leadId, leadIds));

  return rows.map((row) => ({
    ...row.lead,
    createdBy: row.createdBy,
    organization: row.organization,
    primaryContact: row.primaryContact,
    tags: tagRows.filter((t) => t.leadId === row.lead.id).map((t) => t.tag),
  }));
}

function leadOrderBy(filters: LeadListFilters): SQL {
  const direction = filters.sortDirection === "asc" ? asc : desc;
  const sortBy = filters.sortBy ?? "updatedAt";
  if (sortBy === "title") return direction(leads.title);
  if (sortBy === "contact") return direction(sql`coalesce(${contacts.fullName}, '')`);
  if (sortBy === "organization") return direction(sql`coalesce(${organizations.name}, '')`);
  if (sortBy === "tags") return direction(sql`coalesce((select string_agg(lt.tag, ', ' order by lt.tag) from lead_tags lt where lt.lead_id = ${leads.id}), '')`);
  if (sortBy === "stage") return direction(sql`coalesce(${pipelineStages.name}, '')`);
  if (sortBy === "value") return direction(sql`coalesce(${leads.valueAmount}, 0)`);
  if (sortBy === "source") return direction(sql`coalesce(${leads.source}, '')`);
  if (sortBy === "status") return direction(leads.status);
  if (sortBy === "createdAt") return direction(leads.createdAt);
  return direction(leads.updatedAt);
}

export async function countLeads(database: typeof db, visibility: LeadVisibility, filters: Omit<LeadListFilters, "limit" | "page">) {
  const [row] = await database.select({ count: count() }).from(leads).leftJoin(contacts, and(eq(leads.primaryContactId, contacts.id), isNull(contacts.archivedAt))).leftJoin(organizations, and(eq(leads.organizationId, organizations.id), isNull(organizations.archivedAt))).where(and(...leadConditions(visibility, { ...filters, limit: 1, page: 1 })));
  return row?.count ?? 0;
}

export interface LeadSummary {
  leadsToday: number;
  negotiation: Array<{ amount: number; currency: string }>;
  total: number;
  won: number;
  lost: number;
}

/**
 * Commercial KPIs for the board header, honoring the same audience/legacy visibility as the list.
 * `leadsToday` uses the caller-provided timezone (organization/admin browser) for the day boundary.
 */
export async function summarizeLeads(database: typeof db, visibility: LeadVisibility, filters: Omit<LeadListFilters, "limit" | "page">, timezone: string): Promise<LeadSummary> {
  const conditions = leadConditions(visibility, { ...filters, limit: 1, page: 1 });
  const dayStart = sql`(date_trunc('day', now() AT TIME ZONE ${timezone}) AT TIME ZONE ${timezone})`;
  const [counts] = await database.select({
    leadsToday: sql<number>`count(*) filter (where ${leads.createdAt} >= ${dayStart})::int`,
    lost: sql<number>`count(*) filter (where ${leads.status} = 'lost')::int`,
    total: count(),
    won: sql<number>`count(*) filter (where ${leads.status} = 'won')::int`,
  }).from(leads).where(and(...conditions));
  const negotiationRows = await database.select({
    currency: leads.valueCurrency,
    total: sql<string>`coalesce(sum(${leads.valueAmount}), 0)::text`,
  }).from(leads).where(and(...conditions, eq(leads.status, "open"), sql`${leads.valueAmount} is not null`)).groupBy(leads.valueCurrency).orderBy(sql`sum(${leads.valueAmount}) desc nulls last`);
  return {
    leadsToday: counts?.leadsToday ?? 0,
    lost: counts?.lost ?? 0,
    negotiation: negotiationRows.map((row) => ({ amount: Number(row.total), currency: row.currency })),
    total: counts?.total ?? 0,
    won: counts?.won ?? 0,
  };
}

export async function findLeadById(database: typeof db, visibility: LeadVisibility, leadId: string, includeHistory = true) {
  const [row] = await database
    .select({
      createdBy: { email: users.email, id: users.id, name: users.name },
      lead: leads,
      primaryContact: {
        email: contacts.primaryEmail,
        fullName: contacts.fullName,
        id: contacts.id,
        phone: contacts.primaryPhone,
      },
      organization: {
        domain: organizations.domain,
        id: organizations.id,
        name: organizations.name,
        primaryEmail: organizations.primaryEmail,
        primaryPhone: organizations.primaryPhone,
      },
    })
    .from(leads)
    .leftJoin(workspaceMemberships, eq(leads.createdByMembershipId, workspaceMemberships.id))
    .leftJoin(users, eq(workspaceMemberships.userId, users.id))
    .leftJoin(contacts, and(eq(leads.primaryContactId, contacts.id), eq(contacts.workspaceId, visibility.workspaceId), isNull(contacts.archivedAt)))
    .leftJoin(organizations, and(eq(leads.organizationId, organizations.id), eq(organizations.workspaceId, visibility.workspaceId), isNull(organizations.archivedAt)))
    .where(and(eq(leads.id, leadId), ...leadConditions(visibility, { page: 1, limit: 1 })))
    .limit(1);
  if (!row) return null;
  const [contactLinks, tags, movements, notes] = await Promise.all([
    includeHistory ? database.select().from(leadContactLinks).where(eq(leadContactLinks.leadId, leadId)) : Promise.resolve([]),
    database.select().from(leadTags).where(eq(leadTags.leadId, leadId)),
    includeHistory ? database.select().from(leadStageMovements).where(eq(leadStageMovements.leadId, leadId)).orderBy(desc(leadStageMovements.movedAt)).limit(50) : Promise.resolve([]),
    includeHistory ? listLeadNotes(database, visibility.workspaceId, leadId) : Promise.resolve([]),
  ]);
  return { ...row.lead, contactLinks, createdBy: row.createdBy, movements, notes, organization: row.organization, primaryContact: row.primaryContact, tags: tags.map((t) => t.tag) };
}

export async function listLeadNotes(database: typeof db, workspaceId: string, leadId: string) {
  return database.select().from(leadNotes).where(and(eq(leadNotes.workspaceId, workspaceId), eq(leadNotes.leadId, leadId), isNull(leadNotes.archivedAt))).orderBy(desc(leadNotes.createdAt));
}

export async function findLeadNoteById(database: typeof db, workspaceId: string, noteId: string) {
  const [note] = await database.select().from(leadNotes).where(and(eq(leadNotes.workspaceId, workspaceId), eq(leadNotes.id, noteId), isNull(leadNotes.archivedAt))).limit(1);
  return note ?? null;
}

export async function createLeadNoteRecord(database: typeof db, values: typeof leadNotes.$inferInsert) {
  const [note] = await database.insert(leadNotes).values(values).returning();
  if (!note) throw new Error("lead_note_create_failed");
  return note;
}

export async function updateLeadNoteRecord(database: typeof db, workspaceId: string, noteId: string, values: Partial<typeof leadNotes.$inferInsert>) {
  const [note] = await database.update(leadNotes).set({ ...values, updatedAt: new Date() }).where(and(eq(leadNotes.id, noteId), eq(leadNotes.workspaceId, workspaceId), isNull(leadNotes.archivedAt))).returning();
  return note ?? null;
}

export async function archiveLeadNoteRecord(database: typeof db, workspaceId: string, noteId: string) {
  const [note] = await database.update(leadNotes).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(leadNotes.id, noteId), eq(leadNotes.workspaceId, workspaceId), isNull(leadNotes.archivedAt))).returning();
  return note ?? null;
}

export async function createLeadRecord(database: typeof db, input: typeof leads.$inferInsert) {
  const [row] = await database.insert(leads).values(input).returning();
  if (!row) throw new Error("lead_create_failed");
  return row;
}

export async function updateLeadRecord(database: typeof db, workspaceId: string, leadId: string, input: Partial<typeof leads.$inferInsert>) {
  const [row] = await database.update(leads).set({ ...input, updatedAt: new Date() }).where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt))).returning();
  return row ?? null;
}

export async function archiveLeadRecord(database: typeof db, workspaceId: string, leadId: string) {
  const [row] = await database.update(leads).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt))).returning();
  return row ?? null;
}

export async function findArchivedLeadRecord(database: typeof db, workspaceId: string, leadId: string) {
  const [row] = await database.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId))).limit(1);
  return row ?? null;
}

export async function restoreLeadRecord(database: typeof db, workspaceId: string, leadId: string) {
  const [row] = await database.update(leads).set({ archivedAt: null, updatedAt: new Date() }).where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId), sql`${leads.archivedAt} is not null`)).returning();
  return row ?? null;
}

export async function archivePipelineLeads(database: typeof db, workspaceId: string, pipelineId: string) {
  const rows = await database.update(leads).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(leads.workspaceId, workspaceId), eq(leads.pipelineId, pipelineId), isNull(leads.archivedAt))).returning({ id: leads.id });
  return rows.length;
}

export async function replaceLeadTags(database: typeof db, leadId: string, workspaceId: string, tags: string[]) {
  await ensurePipelineTags(database, workspaceId, tags);
  await database.delete(leadTags).where(eq(leadTags.leadId, leadId));
  if (tags.length > 0) {
    await database.insert(leadTags).values(tags.map((tag) => ({ leadId, workspaceId, tag })));
  }
}

export async function replaceLeadContactLinks(database: typeof db, leadId: string, links: Array<{ contactId: string; role: string }>) {
  await database.delete(leadContactLinks).where(eq(leadContactLinks.leadId, leadId));
  if (links.length > 0) {
    await database.insert(leadContactLinks).values(links.map((link) => ({ ...link, leadId })));
  }
}

export async function createLeadStageMovement(database: typeof db, input: typeof leadStageMovements.$inferInsert) {
  await database.insert(leadStageMovements).values(input);
}

export async function findLeadTags(database: typeof db, workspaceId: string, search?: string) {
  await ensureDefaultPipelineTags(database, workspaceId);
  const conditions: SQL[] = [eq(pipelineTags.workspaceId, workspaceId), isNull(pipelineTags.archivedAt)];
  if (search) conditions.push(ilike(pipelineTags.name, `%${search}%`));
  const rows = await database.select().from(pipelineTags).where(and(...conditions)).orderBy(pipelineTags.name).limit(50);
  return rows.map((row) => ({ ...row, tag: formatPipelineTag(row.name, row.color) }));
}

export async function findLeadSources(database: typeof db, workspaceId: string) {
  await ensureDefaultLeadSources(database, workspaceId);
  const rows = await database.select().from(leadSources).where(and(eq(leadSources.workspaceId, workspaceId), isNull(leadSources.archivedAt))).orderBy(leadSources.name);
  return rows;
}

export async function createLeadSourceRecord(database: typeof db, workspaceId: string, input: { name: string }) {
  await ensureDefaultLeadSources(database, workspaceId);
  const name = normalizeLeadSourceName(input.name);
  const [existing] = await database.select().from(leadSources).where(and(eq(leadSources.workspaceId, workspaceId), eq(leadSources.name, name))).limit(1);
  if (existing) {
    const [updated] = await database.update(leadSources).set({ archivedAt: null, updatedAt: new Date() }).where(eq(leadSources.id, existing.id)).returning();
    return updated!;
  }
  const [row] = await database.insert(leadSources).values({ workspaceId, name }).returning();
  return row!;
}

export async function updateLeadSourceRecord(database: typeof db, workspaceId: string, sourceId: string, input: { name?: string }) {
  const [existing] = await database.select().from(leadSources).where(and(eq(leadSources.id, sourceId), eq(leadSources.workspaceId, workspaceId), isNull(leadSources.archivedAt))).limit(1);
  if (!existing) return null;
  const nextName = input.name ? normalizeLeadSourceName(input.name) : existing.name;
  const [row] = await database.update(leadSources).set({ name: nextName, updatedAt: new Date() }).where(eq(leadSources.id, sourceId)).returning();
  if (nextName !== existing.name) {
    await database.update(leads).set({ source: nextName, updatedAt: new Date() }).where(and(eq(leads.workspaceId, workspaceId), eq(leads.source, existing.name)));
  }
  return row ?? null;
}

export async function archiveLeadSourceRecord(database: typeof db, workspaceId: string, sourceId: string) {
  const [row] = await database.update(leadSources).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(leadSources.id, sourceId), eq(leadSources.workspaceId, workspaceId), isNull(leadSources.archivedAt))).returning();
  return row ?? null;
}

async function ensureDefaultLeadSources(database: typeof db, workspaceId: string) {
  await database.insert(leadSources).values(defaultLeadSources.map((name) => ({ workspaceId, name }))).onConflictDoNothing({ target: [leadSources.workspaceId, leadSources.name] });
}

export const defaultLeadSources = ["Meta Ads", "Google Ads", "Google Local Services", "Orgânico", "Website"];

function normalizeLeadSourceName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

export async function createPipelineTagRecord(database: typeof db, workspaceId: string, input: { color: string; name: string }) {
  await ensureDefaultPipelineTags(database, workspaceId);
  const name = normalizePipelineTagName(input.name);
  const [existing] = await database.select().from(pipelineTags).where(and(eq(pipelineTags.workspaceId, workspaceId), eq(pipelineTags.name, name))).limit(1);
  if (existing) {
    const [updated] = await database.update(pipelineTags).set({ archivedAt: null, color: input.color, updatedAt: new Date() }).where(eq(pipelineTags.id, existing.id)).returning();
    return { ...updated!, tag: formatPipelineTag(updated!.name, updated!.color) };
  }
  const [row] = await database.insert(pipelineTags).values({ workspaceId, name, color: input.color }).returning();
  return { ...row!, tag: formatPipelineTag(row!.name, row!.color) };
}

export async function updatePipelineTagRecord(database: typeof db, workspaceId: string, tagId: string, input: { color?: string; name?: string }) {
  const [existing] = await database.select().from(pipelineTags).where(and(eq(pipelineTags.id, tagId), eq(pipelineTags.workspaceId, workspaceId), isNull(pipelineTags.archivedAt))).limit(1);
  if (!existing) return null;
  const nextName = input.name ? normalizePipelineTagName(input.name) : existing.name;
  const nextColor = input.color ?? existing.color;
  const oldTag = formatPipelineTag(existing.name, existing.color);
  const nextTag = formatPipelineTag(nextName, nextColor);
  const [row] = await database.update(pipelineTags).set({ name: nextName, color: nextColor, updatedAt: new Date() }).where(eq(pipelineTags.id, tagId)).returning();
  await database.update(leadTags).set({ tag: nextTag }).where(and(eq(leadTags.workspaceId, workspaceId), eq(leadTags.tag, oldTag)));
  return row ? { ...row, tag: formatPipelineTag(row.name, row.color) } : null;
}

export async function archivePipelineTagRecord(database: typeof db, workspaceId: string, tagId: string) {
  const [row] = await database.update(pipelineTags).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(pipelineTags.id, tagId), eq(pipelineTags.workspaceId, workspaceId), isNull(pipelineTags.archivedAt))).returning();
  return row ?? null;
}

async function ensurePipelineTags(database: typeof db, workspaceId: string, tags: string[]) {
  await ensureDefaultPipelineTags(database, workspaceId);
  const values = tags.map(parsePipelineTag).filter((tag) => tag.name);
  for (const value of values) {
    await database.insert(pipelineTags).values({ workspaceId, ...value }).onConflictDoNothing({ target: [pipelineTags.workspaceId, pipelineTags.name] });
  }
}

async function ensureDefaultPipelineTags(database: typeof db, workspaceId: string) {
  await database.insert(pipelineTags).values([
    { workspaceId, name: "hot", color: "#ef4444" },
    { workspaceId, name: "warm", color: "#f59e0b" },
    { workspaceId, name: "cold", color: "#3b82f6" },
  ]).onConflictDoNothing({ target: [pipelineTags.workspaceId, pipelineTags.name] });
}

function normalizePipelineTagName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

function parsePipelineTag(tag: string) {
  const [name, color] = tag.split("::");
  return { name: normalizePipelineTagName(name ?? ""), color: /^#[0-9a-f]{6}$/i.test(color ?? "") ? color! : defaultTagColor(name ?? "") };
}

function formatPipelineTag(name: string, color: string) {
  return `${name}::${color}`;
}

function defaultTagColor(name: string) {
  const key = name.trim().toLowerCase();
  if (key === "hot") return "#ef4444";
  if (key === "warm") return "#f59e0b";
  if (key === "cold") return "#3b82f6";
  return "#3b82f6";
}
