import { and, eq, isNull } from "drizzle-orm";
import { activities, leads, pipelines, teamMembers, teams, workspaceMemberships, type db } from "@scalyns/db";
import type { z } from "zod";

import { badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { assertActivityAction, resolveActivityAccess, visibleActivityLeadWhere, type ActivityAccess, type ActivityScope } from "../../shared/rbac/activity-scope.js";
import { canManageResource } from "../../shared/rbac/resource-access.js";
import { hasPermission } from "../../shared/rbac/permission-checks.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { emitAutomationEvent } from "../automations/automation.events.js";
import { enqueueActivitySync, transactionDatabase } from "../calendar/calendar.repository.js";
import { archiveActivityTypeRecord, createActivityTag, existsInWorkspace, findActivities, findActivityById, findActivityTags, findCalendarActivities, insertActivity, insertActivityType, listActivityTypes, replaceActivityTags, updateActivityRecord, updateActivityTypeRecord } from "./activity.repository.js";
import { persistedActivityScheduleSchema, type createActivitySchema, type updateActivitySchema } from "./activity.validators.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };
type ScopedActor = Actor & { scope: ActivityScope };
type CreateInput = z.infer<typeof createActivitySchema>;
type UpdateInput = z.infer<typeof updateActivitySchema>;

export async function listActivities(database: typeof db, input: { filters: Parameters<typeof findActivities>[1]["filters"]; membershipId: string; scope: ActivityScope; workspaceId: string; remindersOnly?: boolean }) {
  const access = await resolveActivityAccess(database, input.workspaceId, input.membershipId);
  return findActivities(database, { ...input, access });
}
export async function listCalendarActivities(database: typeof db, input: { filters: Parameters<typeof findCalendarActivities>[1]["filters"]; membershipId: string; scope: ActivityScope; workspaceId: string }) {
  return findCalendarActivities(database, { ...input, access: await resolveActivityAccess(database, input.workspaceId, input.membershipId) });
}
export async function getActivity(database: typeof db, input: { activityId: string; membershipId: string; scope: ActivityScope; workspaceId: string }) {
  const activity = await findActivityById(database, { ...input, access: await resolveActivityAccess(database, input.workspaceId, input.membershipId) });
  if (!activity) throw notFound("activity_not_found");
  return activity;
}

export async function createActivity(database: typeof db, input: CreateInput, actor: Actor) {
  return database.transaction(async (tx) => {
    const database = transactionDatabase(tx); const access = await resolveActivityAccess(database, actor.workspaceId, actor.membershipId);
    const ownerMembershipId = input.ownerMembershipId ?? actor.membershipId;
    if (ownerMembershipId !== actor.membershipId) assertActivityAction(access, { ownerMembershipId: actor.membershipId }, "assign");
    await validateReferences(database, input, actor, access, ownerMembershipId);
    const { tags, dueAt, startAt, endAt, ...fields } = input;
    const activity = await insertActivity(database, { ...fields, dueAt: toDateField(dueAt), startAt: toDateField(startAt), endAt: toDateField(endAt), ownerMembershipId, createdByMembershipId: actor.membershipId, status: "pending", workspaceId: actor.workspaceId });
    await replaceActivityTags(database, activity.id, actor.workspaceId, tags);
    await enqueueActivitySync(database, activity);
    await audit(database, "activity.created", activity.id, actor, { title: activity.title, type: activity.type });
    return getActivity(database, { activityId: activity.id, ...actor, scope: "workspace" });
  });
}

export async function updateActivity(database: typeof db, activityId: string, input: UpdateInput, actor: ScopedActor) {
  return mutate(database, activityId, actor, "update", async (database, current, access) => {
    if (input.expectedVersion && input.expectedVersion !== current.version) throw conflict("activity_version_changed");
    const merged = { ...current, ...input };
    persistedActivityScheduleSchema.parse({ ...merged, startAt: dateString(merged.startAt), endAt: dateString(merged.endAt) });
    if (input.visibility !== undefined || input.teamId !== undefined || input.leadId !== undefined) {
      if (!current.leadId && !canManageResource(access, current)) throw forbidden("activity_scope_manage_denied");
    }
    await validateReferences(database, input, actor, access, current.ownerMembershipId);
    const { tags, expectedVersion, dueAt, startAt, endAt, ...fields } = input;
    void expectedVersion;
    const activity = await updateActivityRecord(database, actor.workspaceId, activityId, { ...fields, dueAt: toDateField(dueAt), startAt: toDateField(startAt), endAt: toDateField(endAt), updatedByMembershipId: actor.membershipId });
    if (!activity) throw notFound("activity_not_found");
    await replaceActivityTags(database, activityId, actor.workspaceId, tags);
    return activity;
  });
}

export async function assignActivity(database: typeof db, activityId: string, input: { ownerMembershipId: string; expectedVersion?: number }, actor: ScopedActor) {
  return mutate(database, activityId, actor, "assign", async (database, current, access) => {
    if (input.expectedVersion && input.expectedVersion !== current.version) throw conflict("activity_version_changed");
    await validateReferences(database, current, actor, access, input.ownerMembershipId);
    const updated = await updateActivityRecord(database, actor.workspaceId, activityId, { ownerMembershipId: input.ownerMembershipId, updatedByMembershipId: actor.membershipId });
    if (!updated) throw notFound("activity_not_found");
    return updated;
  });
}

export async function completeActivity(database: typeof db, activityId: string, actor: ScopedActor, options: { expectedVersion?: number } = {}) { return transition(database, activityId, actor, "completed", options); }
export async function cancelActivity(database: typeof db, activityId: string, actor: ScopedActor, options: { expectedVersion?: number } = {}) { return transition(database, activityId, actor, "canceled", options); }
export async function reopenActivity(database: typeof db, activityId: string, actor: ScopedActor, options: { expectedVersion?: number } = {}) { return transition(database, activityId, actor, "pending", options); }
export async function archiveActivity(database: typeof db, activityId: string, actor: ScopedActor, options: { expectedVersion?: number } = {}) { await transition(database, activityId, actor, "archived", options); }

async function transition(database: typeof db, activityId: string, actor: ScopedActor, status: string, options: { expectedVersion?: number } = {}) {
  return mutate(database, activityId, actor, status === "archived" ? "delete" : "complete", async (database, current) => {
    if (options.expectedVersion && current.version !== options.expectedVersion) throw conflict("activity_version_changed");
    if (current.status === status) return current;
    const updated = await updateActivityRecord(database, actor.workspaceId, activityId, { status, archivedAt: status === "archived" ? new Date() : null, completedAt: status === "completed" ? new Date() : null, completedByMembershipId: status === "completed" ? actor.membershipId : null, updatedByMembershipId: actor.membershipId });
    if (!updated) throw notFound("activity_not_found"); return updated;
  });
}

async function mutate(database: typeof db, activityId: string, actor: ScopedActor, action: "update" | "complete" | "delete" | "assign", fn: (database: typeof db, current: typeof activities.$inferSelect, access: ActivityAccess) => Promise<typeof activities.$inferSelect>) {
  return database.transaction(async (tx) => {
    const database = transactionDatabase(tx);
    // Lock before checking version or permissions. The worker uses the same activity row lock.
    const [current] = await tx.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.workspaceId, actor.workspaceId))).for("update");
    if (!current || current.archivedAt) throw notFound("activity_not_found");
    const access = await resolveActivityAccess(database, actor.workspaceId, actor.membershipId);
    if (!await findActivityById(database, { activityId, access, workspaceId: actor.workspaceId })) throw notFound("activity_not_found");
    assertActivityAction(access, current, action);
    const activity = await fn(database, current, access);
    await enqueueActivitySync(database, activity);
    await audit(database, `activity.${action}`, activityId, actor, { status: activity.status, version: activity.version });
    if (activity.status === "completed" && current.status !== "completed" && activity.leadId) {
      await emitAutomationEvent(database, {
        workspaceId: actor.workspaceId, type: "activity.completed", resourceType: "lead", resourceId: activity.leadId,
        dedupeKey: `activity:${activity.id}:${activity.version}`,
        payload: { leadId: activity.leadId, activityId: activity.id, activityType: activity.type, title: activity.title, status: activity.status, pipelineId: null },
      });
    }
    return getActivity(database, { activityId, ...actor });
  });
}

async function validateReferences(database: typeof db, input: { contactId?: string | null; organizationId?: string | null; leadId?: string | null; visibility?: string; teamId?: string | null }, actor: Actor, access: ActivityAccess, ownerMembershipId: string) {
  if (!await existsInWorkspace(database, "membership", actor.workspaceId, ownerMembershipId)) throw badRequest("invalid_owner_membership");
  if (input.contactId && !await existsInWorkspace(database, "contact", actor.workspaceId, input.contactId)) throw badRequest("invalid_contact");
  if (input.organizationId && !await existsInWorkspace(database, "organization", actor.workspaceId, input.organizationId)) throw badRequest("invalid_organization");
  if (input.leadId) {
    const [lead] = await database.select({ id: leads.id }).from(leads).innerJoin(pipelines, and(eq(pipelines.id, leads.pipelineId), eq(pipelines.workspaceId, leads.workspaceId))).where(and(eq(leads.id, input.leadId), visibleActivityLeadWhere(access))).limit(1);
    if (!lead) throw badRequest("invalid_or_inaccessible_lead");
  }
  if (input.teamId) {
    const [team] = await database.select({ id: teams.id }).from(teams).where(and(eq(teams.id, input.teamId), eq(teams.workspaceId, actor.workspaceId), isNull(teams.archivedAt))).limit(1);
    if (!team || (!access.isAdmin && !access.teamIds.includes(input.teamId))) throw forbidden("invalid_or_inaccessible_team");
    const [member] = await database.select({ id: teamMembers.id }).from(teamMembers).where(and(eq(teamMembers.workspaceId, actor.workspaceId), eq(teamMembers.teamId, input.teamId), eq(teamMembers.membershipId, ownerMembershipId), isNull(teamMembers.archivedAt))).limit(1);
    if (!member) throw badRequest("activity_owner_must_belong_to_team");
  }
}

function toDateField(value?: string | null): Date | null | undefined {
  if (value === undefined) return undefined;
  return value === null ? null : new Date(value);
}
function dateString(value: Date | string | null | undefined) { return value instanceof Date ? value.toISOString() : value; }
async function audit(database: typeof db, action: string, resourceId: string, actor: Actor, metadata?: Record<string, unknown>) { await createAuditLog(database, { action, actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata, resourceId, resourceType: "activity", workspaceId: actor.workspaceId }); }

export async function activityOptions(database: typeof db, actor: Actor) {
  const access = await resolveActivityAccess(database, actor.workspaceId, actor.membershipId);
  const rows = await database.select({ id: teams.id, name: teams.name }).from(teams).where(and(eq(teams.workspaceId, actor.workspaceId), isNull(teams.archivedAt)));
  const [membership] = await database.select({ id: workspaceMemberships.id }).from(workspaceMemberships).where(eq(workspaceMemberships.id, actor.membershipId));
  return { membershipId: membership!.id, teams: rows.filter((team) => access.isAdmin || access.teamIds.includes(team.id)), canCreate: access.isAdmin || hasPermission(access.permissions, "activities.create.workspace"), canAssign: access.isAdmin || ["self", "team", "workspace"].some((scope) => hasPermission(access.permissions, `activities.assign.${scope}`)) };
}
export async function getActivityTypes(database: typeof db) { return listActivityTypes(database); }
export async function createActivityType(database: typeof db, input: { color?: string; icon?: string; key: string; label: string }) { return insertActivityType(database, { ...input, isSystem: false }); }
export async function updateActivityType(database: typeof db, id: string, input: { color?: string; icon?: string; key?: string; label?: string }) { const type = await updateActivityTypeRecord(database, id, input); if (!type) throw notFound("activity_type_not_found"); return type; }
export async function archiveActivityType(database: typeof db, id: string) { const type = await archiveActivityTypeRecord(database, id); if (!type) throw notFound("activity_type_not_found"); }
export async function listActivityTags(database: typeof db, workspaceId: string, search?: string) { return findActivityTags(database, { search, workspaceId }); }
export async function createActivityTagRecord(database: typeof db, workspaceId: string, input: { color: string; name: string }) { return createActivityTag(database, { ...input, workspaceId }); }
