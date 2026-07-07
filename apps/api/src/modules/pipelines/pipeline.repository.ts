import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { contacts, leads, leadContactLinks, leadStageMovements, leadTags, organizations, pipelineStages, pipelines, pipelineTags, users, workspaceMemberships, type db } from "@scalyns/db";

export type LeadVisibility = { ownerIds: string[] | null; workspaceId: string };
export type LeadListFilters = { limit: number; page: number; pipelineId?: string; search?: string; sortBy?: "title" | "contact" | "organization" | "tags" | "stage" | "value" | "source" | "status" | "createdAt" | "updatedAt"; sortDirection?: "asc" | "desc"; stageId?: string };

export async function findPipelines(database: typeof db, workspaceId: string) {
  const rows = await database
    .select({ pipeline: pipelines, leadCount: sql<number>`count(${leads.id})::int` })
    .from(pipelines)
    .leftJoin(leads, and(eq(leads.pipelineId, pipelines.id), isNull(leads.archivedAt)))
    .where(and(eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt)))
    .groupBy(pipelines.id)
    .orderBy(pipelines.createdAt);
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

export async function clearDefaultPipeline(database: typeof db, workspaceId: string) {
  await database.update(pipelines).set({ isDefault: false, updatedAt: new Date() }).where(and(eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt)));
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
  if (visibility.ownerIds) conditions.push(inArray(leads.ownerMembershipId, visibility.ownerIds));
  if (filters.pipelineId) conditions.push(eq(leads.pipelineId, filters.pipelineId));
  if (filters.stageId) conditions.push(eq(leads.stageId, filters.stageId));
  if (filters.search) {
    conditions.push(or(ilike(leads.title, `%${filters.search}%`), ilike(leads.source, `%${filters.search}%`), sql`exists (select 1 from lead_contact_links lcl where lcl.lead_id = ${leads.id} and lcl.contact_id in (select id from contacts where full_name ilike ${`%${filters.search}%`}))`, sql`exists (select 1 from organizations o where o.id = ${leads.organizationId} and o.name ilike ${`%${filters.search}%`})`)!);
  }
  return conditions;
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
    .leftJoin(contacts, and(eq(leads.primaryContactId, contacts.id), isNull(contacts.archivedAt)))
    .leftJoin(organizations, and(eq(leads.organizationId, organizations.id), isNull(organizations.archivedAt)))
    .leftJoin(pipelineStages, and(eq(leads.stageId, pipelineStages.id), isNull(pipelineStages.archivedAt)))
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

export async function findLeadById(database: typeof db, visibility: LeadVisibility, leadId: string) {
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
    .leftJoin(contacts, and(eq(leads.primaryContactId, contacts.id), isNull(contacts.archivedAt)))
    .leftJoin(organizations, and(eq(leads.organizationId, organizations.id), isNull(organizations.archivedAt)))
    .where(and(eq(leads.id, leadId), ...leadConditions(visibility, { page: 1, limit: 1 })))
    .limit(1);
  if (!row) return null;
  const [contactLinks, tags, movements] = await Promise.all([
    database.select().from(leadContactLinks).where(eq(leadContactLinks.leadId, leadId)),
    database.select().from(leadTags).where(eq(leadTags.leadId, leadId)),
    database.select().from(leadStageMovements).where(eq(leadStageMovements.leadId, leadId)).orderBy(desc(leadStageMovements.movedAt)).limit(50),
  ]);
  return { ...row.lead, contactLinks, createdBy: row.createdBy, movements, organization: row.organization, primaryContact: row.primaryContact, tags: tags.map((t) => t.tag) };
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
    await createPipelineTagRecord(database, workspaceId, value);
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
