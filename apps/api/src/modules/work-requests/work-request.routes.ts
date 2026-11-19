import { type ResourceAccess } from "../../shared/rbac/resource-access.js";
import { resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { hasResourceCapability } from "../../shared/rbac/resource-policy.js";
import { forbidden } from "../../shared/http/errors.js";
import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { addChecklistItem, addWorkRequestComment, archiveWorkRequest, archiveWorkRequestBoard, archiveWorkRequestCategory, completeWorkRequest, createWorkRequest, createWorkRequestBoard, createWorkRequestCategory, deleteChecklistItem, deleteWorkRequest, getWorkRequest, listWorkRequestBoards, listWorkRequestCategories, listWorkRequests, reopenWorkRequest, updateChecklistItem, updateWorkRequest, updateWorkRequestBoard, updateWorkRequestCategory } from "./work-request.service.js";
import { createChecklistItemSchema, createWorkRequestBoardSchema, createWorkRequestCategorySchema, createWorkRequestCommentSchema, createWorkRequestSchema, listWorkRequestBoardsQuerySchema, listWorkRequestsQuerySchema, updateChecklistItemSchema, updateWorkRequestBoardSchema, updateWorkRequestCategorySchema, updateWorkRequestSchema } from "./work-request.validators.js";

type RequestAction = "read" | "create" | "update" | "assign" | "complete" | "archive";

export function registerWorkRequestRoutes(router: Router): void {
  router.add("GET", "/work-requests", async (context) => {
    const access = await requireRequestCapability(context, ["read"]);
    const filters = listWorkRequestsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    const result = await listWorkRequests(context.db, { access, filters });
    return { ...result, limit: filters.limit, offset: filters.offset };
  });

  router.add("POST", "/work-requests", async (context) => {
    const access = await requireRequestCapability(context, ["create"]);
    const input = createWorkRequestSchema.parse(await readJson(context.request));
    return { workRequest: await createWorkRequest(context.db, input, actor(context, access)) };
  });

  router.add("GET", "/work-request-boards", async (context) => {
    const access = await requireRequestCapability(context, ["read"]);
    const filters = listWorkRequestBoardsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { boards: await listWorkRequestBoards(context.db, { access, filters }) };
  });

  router.add("POST", "/work-request-boards", async (context) => {
    await requireWorkspace(context);
    const access = await resolveResourceAccess(context.db, context.workspace!.id, context.workspace!.membership.id);
    const input = createWorkRequestBoardSchema.parse(await readJson(context.request));
    return { board: await createWorkRequestBoard(context.db, input, actor(context, access)) };
  });

  router.add("PATCH", "/work-request-boards/:id", async (context) => {
    await requireWorkspace(context);
    const access = await resolveResourceAccess(context.db, context.workspace!.id, context.workspace!.membership.id);
    const input = updateWorkRequestBoardSchema.parse(await readJson(context.request));
    return { board: await updateWorkRequestBoard(context.db, context.params.id!, input, actor(context, access)) };
  });

  router.add("DELETE", "/work-request-boards/:id", async (context) => {
    await requireWorkspace(context);
    const access = await resolveResourceAccess(context.db, context.workspace!.id, context.workspace!.membership.id);
    await archiveWorkRequestBoard(context.db, context.params.id!, actor(context, access));
    return { ok: true };
  });

  router.add("GET", "/work-requests/categories", async (context) => {
    await requireRequestCapability(context, ["read"]);
    return { categories: await listWorkRequestCategories(context.db, { workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/work-requests/categories", async (context) => {
    await requirePermission(context, "work_requests.manage_categories.workspace");
    const input = createWorkRequestCategorySchema.parse(await readJson(context.request));
    return { category: await createWorkRequestCategory(context.db, input, actor(context)) };
  });

  router.add("PATCH", "/work-requests/categories/:id", async (context) => {
    await requirePermission(context, "work_requests.manage_categories.workspace");
    const input = updateWorkRequestCategorySchema.parse(await readJson(context.request));
    return { category: await updateWorkRequestCategory(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/work-requests/categories/:id", async (context) => {
    await requirePermission(context, "work_requests.manage_categories.workspace");
    await archiveWorkRequestCategory(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("GET", "/work-requests/:id", async (context) => {
    const access = await requireRequestCapability(context, ["read"]);
    return { workRequest: await getWorkRequest(context.db, { access, workRequestId: context.params.id! }) };
  });

  router.add("PATCH", "/work-requests/:id", async (context) => {
    const access = await requireRequestCapability(context, ["update", "assign", "complete", "archive"]);
    const input = updateWorkRequestSchema.parse(await readJson(context.request));
    return { workRequest: await updateWorkRequest(context.db, context.params.id!, input, { ...actor(context, access), access }) };
  });

  router.add("DELETE", "/work-requests/:id", async (context) => {
    const access = await requireRequestCapability(context, ["archive"]);
    await archiveWorkRequest(context.db, context.params.id!, { ...actor(context, access), access });
    return { ok: true };
  });

  router.add("DELETE", "/work-requests/:id/permanent", async (context) => {
    await requirePermission(context, "work_requests.delete.workspace");
    await deleteWorkRequest(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("POST", "/work-requests/:id/complete", async (context) => {
    const access = await requireRequestCapability(context, ["complete"]);
    return { workRequest: await completeWorkRequest(context.db, context.params.id!, { ...actor(context, access), access }) };
  });

  router.add("POST", "/work-requests/:id/reopen", async (context) => {
    const access = await requireRequestCapability(context, ["complete"]);
    return { workRequest: await reopenWorkRequest(context.db, context.params.id!, { ...actor(context, access), access }) };
  });

  router.add("POST", "/work-requests/:id/checklist", async (context) => {
    const access = await requireRequestCapability(context, ["update"]);
    const input = createChecklistItemSchema.parse(await readJson(context.request));
    return { item: await addChecklistItem(context.db, context.params.id!, input, { ...actor(context, access), access }) };
  });

  router.add("PATCH", "/work-request-checklist/:id", async (context) => {
    const access = await requireRequestCapability(context, ["update"]);
    const input = updateChecklistItemSchema.parse(await readJson(context.request));
    return { item: await updateChecklistItem(context.db, context.params.id!, input, { ...actor(context, access), access }) };
  });

  router.add("DELETE", "/work-request-checklist/:id", async (context) => {
    const access = await requireRequestCapability(context, ["update"]);
    await deleteChecklistItem(context.db, context.params.id!, { ...actor(context, access), access });
    return { ok: true };
  });

  router.add("POST", "/work-requests/:id/comments", async (context) => {
    const access = await requireRequestCapability(context, ["update"]);
    const input = createWorkRequestCommentSchema.parse(await readJson(context.request));
    return { comment: await addWorkRequestComment(context.db, context.params.id!, input, { ...actor(context, access), access }) };
  });
}

async function requireRequestCapability(context: Parameters<Parameters<Router["add"]>[2]>[0], actions: RequestAction[]): Promise<ResourceAccess> {
  await requireWorkspace(context);
  const access = await resolveResourceAccess(context.db, context.workspace!.id, context.workspace!.membership.id);
  if (!actions.some((action) => hasResourceCapability(access, "work_requests", action))) throw forbidden("permission_denied");
  return access;
}

function actor(context: Parameters<Parameters<Router["add"]>[2]>[0], access?: ResourceAccess) {
  const base = { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id };
  return access ? { ...base, access } : base;
}
