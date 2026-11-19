import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { contacts, organizations, users, workRequestAttachments, workRequestBoards, workRequestCategories, workRequestChecklistItems, workRequestComments, workRequestHistory, workRequests, workspaceMemberships, type db } from "@scalyns/db";

import { resourceVisibilityWhere, type ResourceAccess, type ResourceVisibility } from "../../shared/rbac/resource-access.js";
import type { ListWorkRequestsQuery } from "./work-request.validators.js";

export type WorkRequestVisibility = { legacyOwnerIds: string[] | null; workspaceId: string; access: ResourceAccess };

export async function findWorkRequestBoards(database: typeof db, access: ResourceAccess, filters: { visibility?: ResourceVisibility; teamId?: string } = {}) {
  const rows = await database.select().from(workRequestBoards)
    .where(and(resourceVisibilityWhere(workRequestBoards, access), isNull(workRequestBoards.archivedAt), filters.visibility ? eq(workRequestBoards.visibility, filters.visibility) : undefined, filters.teamId ? eq(workRequestBoards.teamId, filters.teamId) : undefined))
    .orderBy(asc(workRequestBoards.createdAt));
  return rows;
}

export async function findWorkRequestBoardById(database: typeof db, workspaceId: string, boardId: string) {
  const [board] = await database.select().from(workRequestBoards).where(and(eq(workRequestBoards.id, boardId), eq(workRequestBoards.workspaceId, workspaceId), isNull(workRequestBoards.archivedAt))).limit(1);
  return board ?? null;
}

export async function createWorkRequestBoardRecord(database: typeof db, input: typeof workRequestBoards.$inferInsert) {
  const [board] = await database.insert(workRequestBoards).values(input).returning();
  if (!board) throw new Error("work_request_board_create_failed");
  return board;
}

export async function updateWorkRequestBoardRecord(database: typeof db, workspaceId: string, boardId: string, input: Partial<typeof workRequestBoards.$inferInsert>) {
  const [board] = await database.update(workRequestBoards).set({ ...input, updatedAt: new Date() }).where(and(eq(workRequestBoards.id, boardId), eq(workRequestBoards.workspaceId, workspaceId), isNull(workRequestBoards.archivedAt))).returning();
  return board ?? null;
}

export async function archiveWorkRequestBoardRecord(database: typeof db, workspaceId: string, boardId: string) {
  const [board] = await database.update(workRequestBoards).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(workRequestBoards.id, boardId), eq(workRequestBoards.workspaceId, workspaceId), isNull(workRequestBoards.archivedAt))).returning();
  return board ?? null;
}

export async function clearDefaultWorkRequestBoard(database: typeof db, workspaceId: string, audience: { visibility: ResourceVisibility; teamId: string | null; ownerMembershipId: string | null }) {
  await database.update(workRequestBoards).set({ isDefault: false, updatedAt: new Date() }).where(and(eq(workRequestBoards.workspaceId, workspaceId), eq(workRequestBoards.visibility, audience.visibility), audience.visibility === "team" ? eq(workRequestBoards.teamId, audience.teamId!) : audience.visibility === "personal" ? eq(workRequestBoards.ownerMembershipId, audience.ownerMembershipId!) : undefined, isNull(workRequestBoards.archivedAt)));
}

export async function countActiveWorkRequestsInBoard(database: typeof db, workspaceId: string, boardId: string) {
  const [row] = await database.select({ count: count() }).from(workRequests).where(and(eq(workRequests.workspaceId, workspaceId), eq(workRequests.boardId, boardId), isNull(workRequests.archivedAt), sql`${workRequests.status} not in ('archived', 'canceled', 'done')`));
  return row?.count ?? 0;
}

export async function findWorkRequests(database: typeof db, visibility: WorkRequestVisibility, filters: ListWorkRequestsQuery) {
  const rows = await workRequestBaseQuery(database)
    .where(and(...workRequestConditions(visibility, filters)))
    .orderBy(asc(sql`case when ${workRequests.dueDate} is null then 1 else 0 end`), asc(workRequests.dueDate), desc(workRequests.updatedAt))
    .limit(filters.limit)
    .offset(filters.offset);
  return rows.map(enrichWorkRequestRow);
}

export async function countVisibleWorkRequests(database: typeof db, visibility: WorkRequestVisibility, filters: ListWorkRequestsQuery) {
  const [row] = await database.select({ count: count() }).from(workRequests).where(and(...workRequestConditions(visibility, filters)));
  return row?.count ?? 0;
}

export async function summarizeVisibleWorkRequests(database: typeof db, visibility: WorkRequestVisibility, filters: ListWorkRequestsQuery) {
  const rows = await database.select({ count: count(), status: workRequests.status }).from(workRequests).where(and(...workRequestConditions(visibility, { ...filters, status: undefined }))).groupBy(workRequests.status);
  const byStatus: Record<string, number> = {};
  let total = 0;
  for (const row of rows) { byStatus[row.status] = row.count; total += row.count; }
  const now = new Date();
  const { start, end } = dayRange(now);
  const [overdueRow] = await database.select({ count: count() }).from(workRequests).where(and(...workRequestConditions(visibility, { ...filters, status: undefined, quickView: undefined, overdue: "true" })));
  const [dueTodayRow] = await database.select({ count: count() }).from(workRequests).where(and(...workRequestConditions(visibility, { ...filters, status: undefined, quickView: undefined }), gte(workRequests.dueDate, start), lte(workRequests.dueDate, end)));
  return { byStatus, dueToday: dueTodayRow?.count ?? 0, overdue: overdueRow?.count ?? 0, total };
}

export async function findWorkRequestById(database: typeof db, visibility: WorkRequestVisibility, workRequestId: string, extra?: { status?: ListWorkRequestsQuery["status"] }) {
  const rows = await workRequestBaseQuery(database).where(and(eq(workRequests.id, workRequestId), ...workRequestConditions(visibility, { limit: 1, offset: 0, ...extra }))).limit(1);
  const request = rows.map(enrichWorkRequestRow)[0];
  if (!request) return null;
  const [checklist, comments, attachments, history] = await Promise.all([
    listChecklistItems(database, visibility.workspaceId, request.id),
    listComments(database, visibility.workspaceId, request.id),
    listAttachments(database, visibility.workspaceId, request.id),
    listHistory(database, visibility.workspaceId, request.id),
  ]);
  return { ...request, attachments, checklist, comments, history };
}

export async function insertWorkRequest(database: typeof db, values: typeof workRequests.$inferInsert) {
  const [request] = await database.insert(workRequests).values(values).returning();
  if (!request) throw new Error("work_request_create_failed");
  return request;
}

export async function updateWorkRequestRecord(database: typeof db, workspaceId: string, id: string, values: Partial<typeof workRequests.$inferInsert>) {
  const [request] = await database.update(workRequests).set({ ...values, updatedAt: new Date() }).where(and(eq(workRequests.id, id), eq(workRequests.workspaceId, workspaceId), isNull(workRequests.archivedAt))).returning();
  return request ?? null;
}

export async function deleteWorkRequestRecord(database: typeof db, workspaceId: string, id: string) {
  await database.delete(workRequests).where(and(eq(workRequests.id, id), eq(workRequests.workspaceId, workspaceId)));
}

export async function listCategories(database: typeof db, workspaceId: string) {
  return database.select().from(workRequestCategories).where(and(eq(workRequestCategories.workspaceId, workspaceId), isNull(workRequestCategories.archivedAt))).orderBy(asc(workRequestCategories.order), asc(workRequestCategories.name));
}

export async function insertCategory(database: typeof db, values: typeof workRequestCategories.$inferInsert) {
  const [category] = await database.insert(workRequestCategories).values(values).onConflictDoNothing().returning();
  if (category) return category;
  const [existing] = await database.select().from(workRequestCategories).where(and(eq(workRequestCategories.workspaceId, values.workspaceId!), eq(workRequestCategories.name, values.name!))).limit(1);
  if (!existing) throw new Error("work_request_category_create_failed");
  return existing;
}

export async function updateCategoryRecord(database: typeof db, workspaceId: string, id: string, values: Partial<typeof workRequestCategories.$inferInsert>) {
  const [category] = await database.update(workRequestCategories).set({ ...values, updatedAt: new Date() }).where(and(eq(workRequestCategories.id, id), eq(workRequestCategories.workspaceId, workspaceId), isNull(workRequestCategories.archivedAt))).returning();
  return category ?? null;
}

export async function archiveCategoryRecord(database: typeof db, workspaceId: string, id: string) {
  const [category] = await database.update(workRequestCategories).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(workRequestCategories.id, id), eq(workRequestCategories.workspaceId, workspaceId), isNull(workRequestCategories.archivedAt))).returning();
  return category ?? null;
}

export async function insertChecklistItem(database: typeof db, values: typeof workRequestChecklistItems.$inferInsert) {
  const [item] = await database.insert(workRequestChecklistItems).values(values).returning();
  if (!item) throw new Error("work_request_checklist_create_failed");
  return item;
}

export async function findChecklistItemById(database: typeof db, workspaceId: string, id: string) {
  const [item] = await database.select().from(workRequestChecklistItems).where(and(eq(workRequestChecklistItems.id, id), eq(workRequestChecklistItems.workspaceId, workspaceId))).limit(1);
  return item ?? null;
}

export async function updateChecklistItemRecord(database: typeof db, workspaceId: string, id: string, values: Partial<typeof workRequestChecklistItems.$inferInsert>) {
  const [item] = await database.update(workRequestChecklistItems).set({ ...values, updatedAt: new Date() }).where(and(eq(workRequestChecklistItems.id, id), eq(workRequestChecklistItems.workspaceId, workspaceId))).returning();
  return item ?? null;
}

export async function deleteChecklistItemRecord(database: typeof db, workspaceId: string, id: string) {
  await database.delete(workRequestChecklistItems).where(and(eq(workRequestChecklistItems.id, id), eq(workRequestChecklistItems.workspaceId, workspaceId)));
}

export async function insertComment(database: typeof db, values: typeof workRequestComments.$inferInsert) {
  const [comment] = await database.insert(workRequestComments).values(values).returning();
  if (!comment) throw new Error("work_request_comment_create_failed");
  return comment;
}

export async function insertHistory(database: typeof db, values: typeof workRequestHistory.$inferInsert) {
  await database.insert(workRequestHistory).values(values);
}

export async function existsInWorkspace(database: typeof db, table: "category" | "contact" | "organization" | "membership", workspaceId: string, id?: string) {
  if (!id) return true;
  if (table === "category") return Boolean((await database.select({ id: workRequestCategories.id }).from(workRequestCategories).where(and(eq(workRequestCategories.id, id), eq(workRequestCategories.workspaceId, workspaceId), isNull(workRequestCategories.archivedAt))).limit(1))[0]);
  if (table === "contact") return Boolean((await database.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.id, id), eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))).limit(1))[0]);
  if (table === "organization") return Boolean((await database.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.id, id), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt))).limit(1))[0]);
  return Boolean((await database.select({ id: workspaceMemberships.id }).from(workspaceMemberships).where(and(eq(workspaceMemberships.id, id), eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"))).limit(1))[0]);
}

async function listChecklistItems(database: typeof db, workspaceId: string, workRequestId: string) {
  return database.select().from(workRequestChecklistItems).where(and(eq(workRequestChecklistItems.workspaceId, workspaceId), eq(workRequestChecklistItems.workRequestId, workRequestId))).orderBy(asc(workRequestChecklistItems.order), asc(workRequestChecklistItems.createdAt));
}

async function listComments(database: typeof db, workspaceId: string, workRequestId: string) {
  return database.select().from(workRequestComments).where(and(eq(workRequestComments.workspaceId, workspaceId), eq(workRequestComments.workRequestId, workRequestId), isNull(workRequestComments.archivedAt))).orderBy(desc(workRequestComments.createdAt));
}

async function listAttachments(database: typeof db, workspaceId: string, workRequestId: string) {
  return database.select().from(workRequestAttachments).where(and(eq(workRequestAttachments.workspaceId, workspaceId), eq(workRequestAttachments.workRequestId, workRequestId), isNull(workRequestAttachments.archivedAt))).orderBy(desc(workRequestAttachments.createdAt));
}

async function listHistory(database: typeof db, workspaceId: string, workRequestId: string) {
  return database.select().from(workRequestHistory).where(and(eq(workRequestHistory.workspaceId, workspaceId), eq(workRequestHistory.workRequestId, workRequestId))).orderBy(desc(workRequestHistory.createdAt)).limit(100);
}

function workRequestBaseQuery(database: typeof db) {
  return database
    .select({
      board: workRequestBoards,
      category: workRequestCategories,
      contact: { email: contacts.primaryEmail, firstName: contacts.firstName, fullName: contacts.fullName, id: contacts.id, lastName: contacts.lastName, phone: contacts.primaryPhone },
      organization: { domain: organizations.domain, id: organizations.id, name: organizations.name },
      owner: { email: users.email, id: users.id, name: users.name },
      request: workRequests,
    })
    .from(workRequests)
    .innerJoin(workRequestBoards, and(eq(workRequests.boardId, workRequestBoards.id), eq(workRequestBoards.workspaceId, workRequests.workspaceId), isNull(workRequestBoards.archivedAt)))
    .leftJoin(workRequestCategories, eq(workRequests.categoryId, workRequestCategories.id))
    .leftJoin(contacts, eq(workRequests.contactId, contacts.id))
    .leftJoin(organizations, eq(workRequests.organizationId, organizations.id))
    .leftJoin(workspaceMemberships, eq(workRequests.ownerMembershipId, workspaceMemberships.id))
    .leftJoin(users, eq(workspaceMemberships.userId, users.id));
}

function workRequestConditions(visibility: WorkRequestVisibility, filters: Pick<ListWorkRequestsQuery, keyof ListWorkRequestsQuery>) {
  const conditions: SQL[] = [eq(workRequests.workspaceId, visibility.workspaceId)];
  if (filters.status === "archived") conditions.push(eq(workRequests.status, "archived"));
  else conditions.push(isNull(workRequests.archivedAt));
  // Requests inherit the board audience. Legacy boards keep the historical owner/creator filter until classified.
  const legacy = visibility.legacyOwnerIds === null ? sql`true` : visibility.legacyOwnerIds.length ? or(inArray(workRequests.ownerMembershipId, visibility.legacyOwnerIds), inArray(workRequests.createdByMembershipId, visibility.legacyOwnerIds))! : sql`false`;
  conditions.push(sql`exists (select 1 from ${workRequestBoards} where ${workRequestBoards.id} = ${workRequests.boardId} and ${workRequestBoards.workspaceId} = ${workRequests.workspaceId} and ${isNull(workRequestBoards.archivedAt)} and ${resourceVisibilityWhere(workRequestBoards, visibility.access)} and (${workRequestBoards.legacyAccess} = false or ${legacy}) ${filters.visibility ? sql`and ${workRequestBoards.visibility} = ${filters.visibility}` : sql``} ${filters.teamId ? sql`and ${workRequestBoards.teamId} = ${filters.teamId}` : sql``})`);
  if (filters.boardId) conditions.push(eq(workRequests.boardId, filters.boardId));
  if (filters.quickView === "my_work") conditions.push(eq(workRequests.ownerMembershipId, visibility.access.membershipId));
  if (filters.quickView === "waiting") conditions.push(eq(workRequests.status, "waiting"));
  if (filters.quickView === "overdue") conditions.push(and(lt(workRequests.dueDate, new Date()), sql`${workRequests.status} not in ('done', 'archived', 'canceled')`)!);
  if (filters.quickView === "today") { const { start, end } = dayRange(new Date()); conditions.push(gte(workRequests.dueDate, start), lte(workRequests.dueDate, end)); }
  if (filters.quickView === "this_week") { const { start, end } = weekRange(new Date()); conditions.push(gte(workRequests.dueDate, start), lte(workRequests.dueDate, end)); }
  if (filters.search) conditions.push(or(ilike(workRequests.title, `%${filters.search}%`), ilike(workRequests.description, `%${filters.search}%`), ilike(workRequests.relatedProjectRef, `%${filters.search}%`))!);
  if (filters.status) conditions.push(eq(workRequests.status, filters.status));
  if (filters.priority) conditions.push(eq(workRequests.priority, filters.priority));
  if (filters.ownerMembershipId) conditions.push(eq(workRequests.ownerMembershipId, filters.ownerMembershipId));
  if (filters.creatorMembershipId) conditions.push(eq(workRequests.createdByMembershipId, filters.creatorMembershipId));
  if (filters.categoryId) conditions.push(eq(workRequests.categoryId, filters.categoryId));
  if (filters.contactId) conditions.push(eq(workRequests.contactId, filters.contactId));
  if (filters.organizationId) conditions.push(eq(workRequests.organizationId, filters.organizationId));
  if (filters.dueFrom) conditions.push(gte(workRequests.dueDate, new Date(filters.dueFrom)));
  if (filters.dueTo) conditions.push(lte(workRequests.dueDate, new Date(filters.dueTo)));
  if (filters.overdue === "true") conditions.push(and(lt(workRequests.dueDate, new Date()), sql`${workRequests.status} not in ('done', 'archived', 'canceled')`)!);
  if (filters.overdue === "false") conditions.push(or(sql`${workRequests.dueDate} is null`, gte(workRequests.dueDate, new Date()), inArray(workRequests.status, ["done", "archived", "canceled"]))!);
  return conditions;
}

function enrichWorkRequestRow(row: Awaited<ReturnType<ReturnType<typeof workRequestBaseQuery>["limit"]>>[number]) {
  const now = Date.now();
  return {
    ...row.request,
    board: { color: row.board.color, id: row.board.id, isDefault: row.board.isDefault, legacyAccess: row.board.legacyAccess, name: row.board.name, ownerMembershipId: row.board.ownerMembershipId, teamId: row.board.teamId, visibility: row.board.visibility, workspaceId: row.board.workspaceId },
    category: row.category?.id ? row.category : null,
    contact: row.contact?.id ? row.contact : null,
    isOverdue: row.request.status !== "done" && row.request.status !== "archived" && row.request.status !== "canceled" && row.request.dueDate ? row.request.dueDate.getTime() < now : false,
    organization: row.organization?.id ? row.organization : null,
    owner: row.owner?.id ? row.owner : null,
  };
}

function dayRange(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
  return { end, start };
}

function weekRange(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - start.getDay());
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return { end, start };
}
