import type { db } from "@scalyns/db";

import { badRequest, forbidden, notFound } from "../../shared/http/errors.js";
import { getVisibleActivityOwnerIds, type ActivityScope } from "../../shared/rbac/activity-scope.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { archiveActivityTypeRecord, createActivityTag, existsInWorkspace, findActivities, findActivityById, findActivityTags, findCalendarActivities, insertActivity, insertActivityType, listActivityTypes, replaceActivityTags, updateActivityRecord, updateActivityTypeRecord } from "./activity.repository.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };
type ScopedActor = Actor & { scope: ActivityScope };
type ActivityInput = { contactId?: string; description?: string | null; dueAt?: string; leadId?: string; organizationId?: string; ownerMembershipId?: string; priority?: string; status?: string; tags?: Array<{ color: string; name: string }>; title?: string; type?: string };

export async function listActivities(database: typeof db, input: { filters: Parameters<typeof findActivities>[1]["filters"]; membershipId: string; scope: ActivityScope; workspaceId: string }) {
  const membershipIds = await getVisibleActivityOwnerIds(database, input.workspaceId, input.membershipId, input.scope);
  return findActivities(database, { filters: input.filters, membershipIds, workspaceId: input.workspaceId });
}

export async function listCalendarActivities(database: typeof db, input: { filters: Parameters<typeof findCalendarActivities>[1]["filters"]; membershipId: string; scope: ActivityScope; workspaceId: string }) {
  const membershipIds = await getVisibleActivityOwnerIds(database, input.workspaceId, input.membershipId, input.scope);
  return findCalendarActivities(database, { filters: input.filters, membershipIds, workspaceId: input.workspaceId });
}

export async function getActivity(database: typeof db, input: { activityId: string; membershipId: string; scope: ActivityScope; workspaceId: string }) {
  const membershipIds = await getVisibleActivityOwnerIds(database, input.workspaceId, input.membershipId, input.scope);
  const activity = await findActivityById(database, { activityId: input.activityId, membershipIds, workspaceId: input.workspaceId });
  if (!activity) throw notFound("activity_not_found");
  return activity;
}

export async function createActivity(database: typeof db, input: ActivityInput, actor: Actor) {
  await validateReferences(database, input, actor.workspaceId, input.ownerMembershipId ?? actor.membershipId);
  const activity = await insertActivity(database, {
    contactId: input.contactId,
    createdByMembershipId: actor.membershipId,
    description: input.description ?? null,
    dueAt: input.dueAt ? new Date(input.dueAt) : null,
    leadId: input.leadId,
    organizationId: input.organizationId,
    ownerMembershipId: input.ownerMembershipId ?? actor.membershipId,
    priority: input.priority ?? "medium",
    status: "pending",
    title: input.title!,
    type: input.type ?? "task",
    workspaceId: actor.workspaceId,
  });
  await replaceActivityTags(database, activity.id, actor.workspaceId, input.tags);
  await audit(database, "activity.created", activity.id, actor, { title: activity.title, type: activity.type });
  return getActivity(database, { activityId: activity.id, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
}

export async function updateActivity(database: typeof db, activityId: string, input: ActivityInput, actor: ScopedActor) {
  await getActivity(database, { activityId, membershipId: actor.membershipId, scope: actor.scope, workspaceId: actor.workspaceId });
  const ownerId = input.ownerMembershipId;
  await validateReferences(database, input, actor.workspaceId, ownerId);
  const activity = await updateActivityRecord(database, actor.workspaceId, activityId, {
    contactId: input.contactId,
    description: input.description,
    dueAt: input.dueAt ? new Date(input.dueAt) : input.dueAt === null ? null : undefined,
    leadId: input.leadId,
    organizationId: input.organizationId,
    ownerMembershipId: input.ownerMembershipId,
    priority: input.priority,
    status: input.status,
    title: input.title,
    type: input.type,
    updatedByMembershipId: actor.membershipId,
  });
  if (!activity) throw notFound("activity_not_found");
  await replaceActivityTags(database, activity.id, actor.workspaceId, input.tags);
  await audit(database, "activity.updated", activity.id, actor, { status: input.status });
  return getActivity(database, { activityId, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
}

export async function completeActivity(database: typeof db, activityId: string, actor: ScopedActor) {
  await getActivity(database, { activityId, membershipId: actor.membershipId, scope: actor.scope, workspaceId: actor.workspaceId });
  const activity = await updateActivityRecord(database, actor.workspaceId, activityId, { completedAt: new Date(), completedByMembershipId: actor.membershipId, status: "completed", updatedByMembershipId: actor.membershipId });
  if (!activity) throw notFound("activity_not_found");
  await audit(database, "activity.completed", activity.id, actor);
  return getActivity(database, { activityId, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
}

export async function reopenActivity(database: typeof db, activityId: string, actor: ScopedActor) {
  await getActivity(database, { activityId, membershipId: actor.membershipId, scope: actor.scope, workspaceId: actor.workspaceId });
  const activity = await updateActivityRecord(database, actor.workspaceId, activityId, { completedAt: null, completedByMembershipId: null, status: "pending", updatedByMembershipId: actor.membershipId });
  if (!activity) throw notFound("activity_not_found");
  await audit(database, "activity.reopened", activity.id, actor);
  return getActivity(database, { activityId, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
}

export async function archiveActivity(database: typeof db, activityId: string, actor: ScopedActor) {
  await getActivity(database, { activityId, membershipId: actor.membershipId, scope: actor.scope, workspaceId: actor.workspaceId });
  const activity = await updateActivityRecord(database, actor.workspaceId, activityId, { archivedAt: new Date(), status: "archived", updatedByMembershipId: actor.membershipId });
  if (!activity) throw notFound("activity_not_found");
  await audit(database, "activity.archived", activity.id, actor);
}

export async function getActivityTypes(database: typeof db) { return listActivityTypes(database); }
export async function createActivityType(database: typeof db, input: { color?: string; icon?: string; key: string; label: string }) { return insertActivityType(database, { ...input, isSystem: false }); }
export async function updateActivityType(database: typeof db, id: string, input: { color?: string; icon?: string; key?: string; label?: string }) { const type = await updateActivityTypeRecord(database, id, input); if (!type) throw notFound("activity_type_not_found"); return type; }
export async function archiveActivityType(database: typeof db, id: string) { const type = await archiveActivityTypeRecord(database, id); if (!type) throw notFound("activity_type_not_found"); }
export async function listActivityTags(database: typeof db, workspaceId: string, search?: string) { return findActivityTags(database, { search, workspaceId }); }
export async function createActivityTagRecord(database: typeof db, workspaceId: string, input: { color: string; name: string }) { return createActivityTag(database, { ...input, workspaceId }); }

async function validateReferences(database: typeof db, input: ActivityInput, workspaceId: string, ownerMembershipId?: string) {
  if (ownerMembershipId && !await existsInWorkspace(database, "membership", workspaceId, ownerMembershipId)) throw badRequest("invalid_owner_membership");
  if (input.contactId && !await existsInWorkspace(database, "contact", workspaceId, input.contactId)) throw badRequest("invalid_contact");
  if (input.organizationId && !await existsInWorkspace(database, "organization", workspaceId, input.organizationId)) throw badRequest("invalid_organization");
  if (input.leadId && !await existsInWorkspace(database, "lead", workspaceId, input.leadId)) throw badRequest("invalid_lead");
  if (input.status === "archived") throw forbidden("use_delete_to_archive_activity");
}

async function audit(database: typeof db, action: string, resourceId: string, actor: Actor, metadata?: Record<string, unknown>) {
  await createAuditLog(database, { action, actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata, resourceId, resourceType: "activity", workspaceId: actor.workspaceId });
}
