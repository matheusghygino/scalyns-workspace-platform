import type { db } from "@scalyns/db";

import { badRequest, forbidden, notFound } from "../../shared/http/errors.js";
import { assertResourceAssignee, canReadResource, legacyVisibleOwnerIds, resolveResourceAccess, type ResourceAccess, type ResourceVisibility } from "../../shared/rbac/resource-access.js";
import { canActOnResource, canManageContainer, hasResourceCapability, workRequestPatchActions } from "../../shared/rbac/resource-policy.js";
import { prepareContainerAudience, resourceAuditMetadata, type AudienceInput } from "../../shared/rbac/container-access.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { createChecklistItemSchema, type CreateWorkRequestInput, type ListWorkRequestsQuery, type UpdateWorkRequestInput } from "./work-request.validators.js";
import { archiveCategoryRecord, archiveWorkRequestBoardRecord, clearDefaultWorkRequestBoard, countActiveWorkRequestsInBoard, countVisibleWorkRequests, createWorkRequestBoardRecord, deleteChecklistItemRecord, deleteWorkRequestRecord, existsInWorkspace, findChecklistItemById, findWorkRequestBoardById, findWorkRequestBoards, findWorkRequestById, findWorkRequests, insertCategory, insertChecklistItem, insertComment, insertHistory, insertWorkRequest, listCategories, summarizeVisibleWorkRequests, updateCategoryRecord, updateChecklistItemRecord, updateWorkRequestBoardRecord, updateWorkRequestRecord, type WorkRequestVisibility } from "./work-request.repository.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };
type ScopedActor = Actor & { access: ResourceAccess };

const fsDefaultCategories = ["Client Request", "Material", "Purchase", "Estimate", "Scheduling", "Inspection", "Subcontractor", "Repair", "Change Order", "Payment", "Documentation", "Internal", "Other"];

export async function listWorkRequests(database: typeof db, input: { filters: ListWorkRequestsQuery; access: ResourceAccess }) {
  const visibility = await workRequestVisibility(database, input.access);
  const [workRequests, total, summary] = await Promise.all([
    findWorkRequests(database, visibility, input.filters),
    countVisibleWorkRequests(database, visibility, input.filters),
    summarizeVisibleWorkRequests(database, visibility, input.filters),
  ]);
  return { workRequests, total, summary };
}

export async function getWorkRequest(database: typeof db, input: { access: ResourceAccess; workRequestId: string }) {
  const visibility = await workRequestVisibility(database, input.access);
  const request = await findWorkRequestById(database, visibility, input.workRequestId);
  if (!request) throw notFound("work_request_not_found");
  return request;
}

export async function listWorkRequestBoards(database: typeof db, input: { access: ResourceAccess; filters?: { visibility?: ResourceVisibility; teamId?: string } }) {
  const boards = await findWorkRequestBoards(database, input.access, input.filters ?? {});
  return boards.map((board) => ({ ...board, canManage: canManageContainer(input.access, "work_request_boards", "update", board) }));
}

export async function createWorkRequestBoard(database: typeof db, input: AudienceInput & { color?: string; description?: string; isDefault?: boolean; name: string }, actor: Actor) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const audience = await prepareContainerAudience(database, access, "work_request_boards", "create", input);
  if (input.isDefault) await clearDefaultWorkRequestBoard(database, actor.workspaceId, audience);
  const board = await createWorkRequestBoardRecord(database, {
    color: input.color, createdByMembershipId: actor.membershipId, description: input.description ?? null, isDefault: input.isDefault ?? false,
    legacyAccess: false, name: input.name.trim(), ownerMembershipId: audience.ownerMembershipId, teamId: audience.teamId, visibility: audience.visibility as ResourceVisibility, workspaceId: actor.workspaceId,
  });
  await audit(database, "work_request_board.created", board.id, actor, { ...resourceAuditMetadata(access, board), name: board.name });
  return { ...board, canManage: true };
}

export async function updateWorkRequestBoard(database: typeof db, id: string, input: AudienceInput & { color?: string; description?: string; isDefault?: boolean; name?: string }, actor: Actor) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const existing = await findWorkRequestBoardById(database, actor.workspaceId, id);
  if (!existing) throw notFound("work_request_board_not_found");
  const audience = await prepareContainerAudience(database, access, "work_request_boards", "update", input, existing);
  if (input.isDefault === true) await clearDefaultWorkRequestBoard(database, actor.workspaceId, audience);
  const board = await updateWorkRequestBoardRecord(database, actor.workspaceId, id, {
    color: input.color, description: input.description, isDefault: input.isDefault, legacyAccess: audience.legacyAccess, name: input.name?.trim(),
    ownerMembershipId: audience.ownerMembershipId, teamId: audience.teamId, visibility: audience.visibility as ResourceVisibility,
  });
  if (!board) throw notFound("work_request_board_not_found");
  await audit(database, "work_request_board.updated", board.id, actor, resourceAuditMetadata(access, board));
  return { ...board, canManage: canManageContainer(access, "work_request_boards", "update", board) };
}

export async function archiveWorkRequestBoard(database: typeof db, id: string, actor: Actor) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const existing = await findWorkRequestBoardById(database, actor.workspaceId, id);
  if (!existing) throw notFound("work_request_board_not_found");
  await prepareContainerAudience(database, access, "work_request_boards", "archive", {}, existing);
  if (await countActiveWorkRequestsInBoard(database, actor.workspaceId, id) > 0) throw badRequest("work_request_board_not_empty");
  const board = await archiveWorkRequestBoardRecord(database, actor.workspaceId, id);
  if (!board) throw notFound("work_request_board_not_found");
  await audit(database, "work_request_board.archived", board.id, actor, resourceAuditMetadata(access, board));
}

export async function createWorkRequest(database: typeof db, input: CreateWorkRequestInput, actor: Actor) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const board = await resolveCreateBoard(database, access, input.boardId);
  await validateReferences(database, input, actor.workspaceId);
  if (input.ownerMembershipId) await assertResourceAssignee(database, access, board, input.ownerMembershipId);
  const request = await insertWorkRequest(database, {
    boardId: board.id,
    categoryId: input.categoryId,
    contactId: input.contactId,
    createdByMembershipId: actor.membershipId,
    customFields: input.customFields ?? {},
    description: input.description ?? null,
    dueDate: input.dueDate ? new Date(input.dueDate) : null,
    organizationId: input.organizationId,
    ownerMembershipId: input.ownerMembershipId ?? actor.membershipId,
    priority: input.priority ?? "normal",
    relatedProjectRef: input.relatedProjectRef ?? null,
    startDate: input.startDate ? new Date(input.startDate) : null,
    status: input.status ?? "new",
    title: input.title,
    waitingReason: input.waitingReason ?? null,
    completedAt: input.status === "done" ? new Date() : null,
    archivedAt: input.status === "archived" ? new Date() : null,
    workspaceId: actor.workspaceId,
  });
  await recordHistory(database, request.id, actor, "work_request.created", undefined, undefined, request.title);
  await audit(database, "work_request.created", request.id, actor, { boardId: board.id, title: request.title });
  return getWorkRequest(database, { access, workRequestId: request.id });
}

export async function updateWorkRequest(database: typeof db, id: string, input: UpdateWorkRequestInput, actor: ScopedActor) {
  const visibility = await workRequestVisibility(database, actor.access);
  const existing = await findWorkRequestById(database, visibility, id);
  if (!existing) throw notFound("work_request_not_found");
  await validateReferences(database, input, actor.workspaceId);

  const actions = workRequestPatchActions(input, { boardId: existing.boardId, ownerMembershipId: existing.ownerMembershipId, status: existing.status });
  for (const action of actions) {
    if (!canActOnResource(actor.access, "work_requests", action, existing.board, existing.ownerMembershipId)) throw forbidden(`work_requests.${action}_denied`);
  }

  let destinationBoard = existing.board;
  if (input.boardId !== undefined && input.boardId !== existing.boardId) {
    destinationBoard = await readableBoard(database, actor.access, input.boardId);
    if (!canActOnResource(actor.access, "work_requests", "update", destinationBoard, existing.ownerMembershipId)) throw forbidden("work_requests.update_denied");
  }
  if (input.ownerMembershipId && input.ownerMembershipId !== existing.ownerMembershipId) {
    await assertResourceAssignee(database, actor.access, destinationBoard, input.ownerMembershipId);
  }

  const nextStatus = input.status ?? existing.status;
  const request = await updateWorkRequestRecord(database, actor.workspaceId, id, {
    boardId: input.boardId,
    categoryId: input.categoryId,
    contactId: input.contactId,
    customFields: input.customFields,
    description: input.description,
    dueDate: input.dueDate ? new Date(input.dueDate) : input.dueDate === null ? null : undefined,
    organizationId: input.organizationId,
    ownerMembershipId: input.ownerMembershipId,
    priority: input.priority,
    relatedProjectRef: input.relatedProjectRef,
    startDate: input.startDate ? new Date(input.startDate) : input.startDate === null ? null : undefined,
    status: input.status,
    title: input.title,
    updatedByMembershipId: actor.membershipId,
    waitingReason: input.waitingReason,
    completedAt: nextStatus === "done" && existing.status !== "done" ? new Date() : nextStatus !== "done" && existing.status === "done" ? null : undefined,
    archivedAt: nextStatus === "archived" && existing.status !== "archived" ? new Date() : undefined,
  });
  if (!request) throw notFound("work_request_not_found");
  await recordChanges(database, existing, input, actor);
  await audit(database, input.status && input.status !== existing.status ? "work_request.status_changed" : "work_request.updated", request.id, actor, { status: request.status });
  return findWorkRequestById(database, visibility, id, { status: request.status as ListWorkRequestsQuery["status"] });
}

export async function completeWorkRequest(database: typeof db, id: string, actor: ScopedActor) {
  return updateWorkRequest(database, id, { status: "done" }, actor);
}

export async function reopenWorkRequest(database: typeof db, id: string, actor: ScopedActor) {
  return updateWorkRequest(database, id, { status: "todo" }, actor);
}

export async function archiveWorkRequest(database: typeof db, id: string, actor: ScopedActor) {
  await updateWorkRequest(database, id, { status: "archived" }, actor);
}

export async function deleteWorkRequest(database: typeof db, id: string, actor: Actor) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const visibility = await workRequestVisibility(database, access);
  const existing = await findWorkRequestById(database, visibility, id);
  if (!existing) throw notFound("work_request_not_found");
  await deleteWorkRequestRecord(database, actor.workspaceId, id);
  await audit(database, "work_request.deleted", id, actor);
}

export async function listWorkRequestCategories(database: typeof db, actor: Pick<Actor, "workspaceId">) {
  const existing = await listCategories(database, actor.workspaceId);
  if (existing.length) return existing;
  for (const [index, name] of fsDefaultCategories.entries()) {
    await insertCategory(database, { color: defaultCategoryColor(index), isDefault: true, name, order: (index + 1) * 10, workspaceId: actor.workspaceId });
  }
  return listCategories(database, actor.workspaceId);
}

export async function createWorkRequestCategory(database: typeof db, input: { color?: string; name: string; order?: number }, actor: Actor) {
  return insertCategory(database, { color: input.color, createdByMembershipId: actor.membershipId, name: input.name.trim(), order: input.order ?? 0, workspaceId: actor.workspaceId });
}

export async function updateWorkRequestCategory(database: typeof db, id: string, input: { color?: string; name?: string; order?: number }, actor: Actor) {
  const category = await updateCategoryRecord(database, actor.workspaceId, id, { ...input, name: input.name?.trim() });
  if (!category) throw notFound("work_request_category_not_found");
  return category;
}

export async function archiveWorkRequestCategory(database: typeof db, id: string, actor: Actor) {
  const category = await archiveCategoryRecord(database, actor.workspaceId, id);
  if (!category) throw notFound("work_request_category_not_found");
}

export async function addChecklistItem(database: typeof db, workRequestId: string, input: { order?: number; title: string }, actor: ScopedActor) {
  await getWorkRequest(database, { access: actor.access, workRequestId });
  const item = await insertChecklistItem(database, { order: input.order ?? 0, title: input.title, workRequestId, workspaceId: actor.workspaceId });
  await recordHistory(database, workRequestId, actor, "work_request.checklist_added", "checklist", undefined, item.title);
  return item;
}

export async function updateChecklistItem(database: typeof db, id: string, input: { isCompleted?: boolean; order?: number; title?: string }, actor: ScopedActor) {
  const existing = await findChecklistItemById(database, actor.workspaceId, id);
  if (!existing) throw notFound("work_request_checklist_item_not_found");
  await getWorkRequest(database, { access: actor.access, workRequestId: existing.workRequestId });
  const values = { ...input, completedAt: input.isCompleted === true ? new Date() : input.isCompleted === false ? null : undefined, completedByMembershipId: input.isCompleted === true ? actor.membershipId : input.isCompleted === false ? null : undefined };
  const item = await updateChecklistItemRecord(database, actor.workspaceId, id, values);
  if (!item) throw notFound("work_request_checklist_item_not_found");
  await recordHistory(database, item.workRequestId, actor, "work_request.checklist_updated", "checklist", undefined, item.title);
  return item;
}

export async function deleteChecklistItem(database: typeof db, id: string, actor: ScopedActor) {
  const item = await findChecklistItemById(database, actor.workspaceId, id);
  if (!item) throw notFound("work_request_checklist_item_not_found");
  await getWorkRequest(database, { access: actor.access, workRequestId: item.workRequestId });
  await deleteChecklistItemRecord(database, actor.workspaceId, id);
  await recordHistory(database, item.workRequestId, actor, "work_request.checklist_removed", "checklist", item.title, undefined);
}

export async function addWorkRequestComment(database: typeof db, workRequestId: string, input: { body: string }, actor: ScopedActor) {
  await getWorkRequest(database, { access: actor.access, workRequestId });
  const comment = await insertComment(database, { body: input.body, createdByMembershipId: actor.membershipId, workRequestId, workspaceId: actor.workspaceId });
  await recordHistory(database, workRequestId, actor, "work_request.comment_added", "comment", undefined, comment.body.slice(0, 120));
  return comment;
}

async function workRequestVisibility(database: typeof db, access: ResourceAccess): Promise<WorkRequestVisibility> {
  return { access, legacyOwnerIds: await legacyVisibleOwnerIds(database, access, "work_requests"), workspaceId: access.workspaceId };
}

async function readableBoard(database: typeof db, access: ResourceAccess, boardId: string) {
  const board = await findWorkRequestBoardById(database, access.workspaceId, boardId);
  if (!board || !canReadResource(access, board)) throw badRequest("invalid_work_request_board");
  return board;
}

async function resolveCreateBoard(database: typeof db, access: ResourceAccess, boardId?: string) {
  if (boardId) {
    const board = await readableBoard(database, access, boardId);
    if (!canActOnResource(access, "work_requests", "create", board, null)) throw forbidden("work_requests.create_denied");
    return board;
  }
  const boards = await findWorkRequestBoards(database, access);
  const defaults = boards.filter((board) => board.isDefault);
  const personal = defaults.find((board) => board.visibility === "personal" && board.ownerMembershipId === access.membershipId);
  if (personal) return personal;
  const workspaceBoard = defaults.find((board) => board.visibility === "workspace") ?? boards.find((board) => board.visibility === "workspace");
  if (workspaceBoard && canActOnResource(access, "work_requests", "create", workspaceBoard, null)) return workspaceBoard;
  const teamBoard = defaults.find((board) => board.visibility === "team" && board.teamId !== null && access.teamIds.includes(board.teamId));
  if (teamBoard && canActOnResource(access, "work_requests", "create", teamBoard, null)) return teamBoard;
  if (hasResourceCapability(access, "work_request_boards", "create")) {
    const created = await createWorkRequestBoardRecord(database, {
      createdByMembershipId: access.membershipId, isDefault: true, legacyAccess: false, name: "My board",
      ownerMembershipId: access.membershipId, teamId: null, visibility: "personal", workspaceId: access.workspaceId,
    });
    return created;
  }
  throw badRequest("work_request_board_required");
}

async function validateReferences(database: typeof db, input: Partial<CreateWorkRequestInput>, workspaceId: string) {
  if (input.ownerMembershipId && !await existsInWorkspace(database, "membership", workspaceId, input.ownerMembershipId)) throw badRequest("invalid_owner_membership");
  if (input.categoryId && !await existsInWorkspace(database, "category", workspaceId, input.categoryId)) throw badRequest("invalid_work_request_category");
  if (input.contactId && !await existsInWorkspace(database, "contact", workspaceId, input.contactId)) throw badRequest("invalid_contact");
  if (input.organizationId && !await existsInWorkspace(database, "organization", workspaceId, input.organizationId)) throw badRequest("invalid_organization");
  if (input.status === "waiting" && input.waitingReason === "") throw badRequest("waiting_reason_required");
}

async function recordChanges(database: typeof db, existing: Awaited<ReturnType<typeof getWorkRequest>>, input: UpdateWorkRequestInput, actor: Actor) {
  for (const field of ["title", "description", "status", "priority", "categoryId", "ownerMembershipId", "contactId", "organizationId", "boardId", "dueDate", "startDate", "waitingReason"] as const) {
    if (!(field in input)) continue;
    const fromValue = valueForHistory(existing[field]);
    const toValue = valueForHistory(input[field]);
    if (fromValue === toValue) continue;
    const action = field === "status" ? statusAction(String(input[field] ?? "")) : field === "ownerMembershipId" ? "work_request.assigned" : field === "boardId" ? "work_request.board_changed" : "work_request.updated";
    await recordHistory(database, existing.id, actor, action, field, fromValue, toValue);
  }
}

async function recordHistory(database: typeof db, workRequestId: string, actor: Pick<Actor, "membershipId" | "workspaceId">, action: string, field?: string, fromValue?: string, toValue?: string) {
  await insertHistory(database, { action, actorMembershipId: actor.membershipId, field, fromValue, toValue, workRequestId, workspaceId: actor.workspaceId });
}

async function audit(database: typeof db, action: string, resourceId: string, actor: Actor, metadata?: Record<string, unknown>) {
  await createAuditLog(database, { action, actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata, resourceId, resourceType: "work_request", workspaceId: actor.workspaceId });
}

function valueForHistory(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  if (value == null) return undefined;
  return String(value);
}

function statusAction(status: string) {
  if (status === "done") return "work_request.completed";
  if (status === "archived") return "work_request.archived";
  if (status === "canceled") return "work_request.canceled";
  return "work_request.status_changed";
}

function defaultCategoryColor(index: number) {
  return ["#2563eb", "#64748b", "#16a34a", "#ca8a04", "#0891b2", "#7c3aed"][index % 6] ?? "#64748b";
}

export { createChecklistItemSchema };
