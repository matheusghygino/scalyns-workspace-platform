import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { requireActivityPermission } from "../../shared/rbac/activity-scope.js";
import { activityOptions, archiveActivity, archiveActivityType, assignActivity, cancelActivity, completeActivity, createActivity, createActivityTagRecord, createActivityType, getActivity, getActivityTypes, listActivities, listActivityTags, listCalendarActivities, reopenActivity, updateActivity, updateActivityType } from "./activity.service.js";
import { assignActivitySchema, calendarActivitiesQuerySchema, createActivitySchema, createActivityTagSchema, createActivityTypeSchema, listActivitiesQuerySchema, updateActivitySchema, updateActivityTypeSchema } from "./activity.validators.js";

export function registerActivityRoutes(router: Router): void {
  router.add("GET", "/activities", async (context) => {
    await requireWorkspace(context);
    const scope = await requireActivityPermission(context, "read");
    const filters = listActivitiesQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listActivities(context.db, { filters, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/activities/calendar", async (context) => {
    await requireWorkspace(context);
    const scope = await requireActivityPermission(context, "read");
    const filters = calendarActivitiesQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listCalendarActivities(context.db, { filters, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/activities/options", async (context) => {
    await requireWorkspace(context); await requireActivityPermission(context, "read");
    return activityOptions(context.db, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });
  router.add("GET", "/activities/reminders", async (context) => {
    await requireWorkspace(context); const scope = await requireActivityPermission(context, "read");
    const filters = listActivitiesQuerySchema.parse({ limit: context.url.searchParams.get("limit") ?? 200, offset: context.url.searchParams.get("offset") ?? 0 });
    return listActivities(context.db, { filters, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id, remindersOnly: true });
  });

  router.add("POST", "/activities", async (context) => {
    await requirePermission(context, "activities.create.workspace");
    const input = createActivitySchema.parse(await readJson(context.request));
    return { activity: await createActivity(context.db, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/activities/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireActivityPermission(context, "read");
    return { activity: await getActivity(context.db, { activityId: context.params.id!, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/activities/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireActivityPermission(context, "update");
    const input = updateActivitySchema.parse(await readJson(context.request));
    return { activity: await updateActivity(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/activities/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireActivityPermission(context, "delete");
    await archiveActivity(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/activities/:id/complete", async (context) => {
    await requireWorkspace(context);
    const scope = await requireActivityPermission(context, "complete");
    return { activity: await completeActivity(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/activities/:id/reopen", async (context) => {
    await requireWorkspace(context);
    const scope = await requireActivityPermission(context, "complete");
    return { activity: await reopenActivity(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/activities/:id/cancel", async (context) => {
    await requireWorkspace(context); const scope = await requireActivityPermission(context, "complete");
    return { activity: await cancelActivity(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });
  router.add("POST", "/activities/:id/assign", async (context) => {
    await requireWorkspace(context); const scope = await requireActivityPermission(context, "assign");
    return { activity: await assignActivity(context.db, context.params.id!, assignActivitySchema.parse(await readJson(context.request)), { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/activity-types", async (context) => {
    await requireWorkspace(context);
    return { activityTypes: await getActivityTypes(context.db) };
  });

  router.add("POST", "/activity-types", async (context) => {
    await requirePermission(context, "activities.update.workspace");
    const input = createActivityTypeSchema.parse(await readJson(context.request));
    return { activityType: await createActivityType(context.db, input) };
  });

  router.add("PATCH", "/activity-types/:id", async (context) => {
    await requirePermission(context, "activities.update.workspace");
    const input = updateActivityTypeSchema.parse(await readJson(context.request));
    return { activityType: await updateActivityType(context.db, context.params.id!, input) };
  });

  router.add("DELETE", "/activity-types/:id", async (context) => {
    await requirePermission(context, "activities.update.workspace");
    await archiveActivityType(context.db, context.params.id!);
    return { ok: true };
  });

  router.add("GET", "/activity-tags", async (context) => {
    await requireWorkspace(context);
    await requireActivityPermission(context, "read");
    return { tags: await listActivityTags(context.db, context.workspace!.id, context.url.searchParams.get("search") ?? undefined) };
  });

  router.add("POST", "/activity-tags", async (context) => {
    await requirePermission(context, "activities.update.workspace");
    const input = createActivityTagSchema.parse(await readJson(context.request));
    return { tag: await createActivityTagRecord(context.db, context.workspace!.id, input) };
  });

  router.add("GET", "/contacts/:id/activities", async (context) => relatedActivities(context, { contactId: context.params.id! }));
  router.add("GET", "/organizations/:id/activities", async (context) => relatedActivities(context, { organizationId: context.params.id! }));
  router.add("GET", "/leads/:id/activities", async (context) => relatedActivities(context, { leadId: context.params.id! }));
}

async function relatedActivities(context: Parameters<Parameters<Router["add"]>[2]>[0], relation: { contactId?: string; leadId?: string; organizationId?: string }) {
  await requireWorkspace(context);
  const scope = await requireActivityPermission(context, "read");
  const filters = listActivitiesQuerySchema.parse({ ...Object.fromEntries(context.url.searchParams), ...relation });
  return listActivities(context.db, { filters, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id });
}
