import { and, eq, isNull, or, sql } from "drizzle-orm";
import { activities, aiActionApplications, workRequests, type db } from "@scalyns/db";
import type { AiOutput, AiProposedChange, AiRuleConfig, AiSource } from "@scalyns/api-contracts";
import { badRequest, forbidden } from "../../shared/http/errors.js";
import { hasPermission, resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { canActOnResource } from "../../shared/rbac/resource-policy.js";
import { completeActivity, createActivity, updateActivity } from "../activities/activity.service.js";
import { createActivitySchema } from "../activities/activity.validators.js";
import { createWorkRequest, listWorkRequestBoards, updateWorkRequest } from "../work-requests/work-request.service.js";
import { createWorkRequestSchema, updateWorkRequestSchema } from "../work-requests/work-request.validators.js";
import { aiHash } from "./ai.context.js";
import type { AiActor } from "./ai.policy.js";
import { aiActivityDraftSchema, aiActivityUpdateDraftSchema, aiWorkRequestDraftSchema, aiWorkRequestUpdateDraftSchema } from "./ai.validators.js";

export async function aiPlannerBoards(database: typeof db, actor: AiActor) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const boards = await listWorkRequestBoards(database, { access });
  return boards.filter((board) => canActOnResource(access, "work_requests", "create", board, null));
}

export async function assertAiPlannerBoard(database: typeof db, actor: AiActor, boardId?: string | null) {
  if (!boardId || !(await aiPlannerBoards(database, actor)).some((board) => board.id === boardId))
    throw badRequest("ai_work_request_board_required");
}

/** Selection happens again inside the locked review transaction; the worker is not the authority. */
export function automaticAiIndexes(output: AiOutput, config: AiRuleConfig, sources: AiSource[], warnings: string[]) {
  if (config.mode !== "automatic" || output.requiresReview || output.ambiguities.length || warnings.length || output.confidence < (config.planner?.autoApplyConfidence ?? 0.9)) return [];
  return output.proposedChanges.flatMap((change, index) => {
    const evidence = change.evidenceIds.map((id) => output.evidenceReferences.find((item) => item.id === id));
    if (evidence.some((item) => !item || !sources.some((source) => source.id === item.sourceId && source.kind !== "summary" && source.speaker !== "unknown"))) return [];
    if (change.kind === "work_request" || change.kind === "activity_update" || change.kind === "work_request_update") return [];
    if (change.kind === "stage") {
      const transition = config.transitions.some((item) => item.toStageId === change.value);
      const mapped = config.reconciliation.enabled && output.outcomeEvidenceIds.length > 0 && output.confidence >= config.reconciliation.autoApplyConfidence && config.reconciliation.stageMappings.some((mapping) => mapping.outcome === output.outcome && mapping.stageId === change.value);
      if (!transition && !mapped) return [];
    }
    if (change.kind === "activity") {
      if (!config.planner?.activities || !config.planner.autoCreateActivities || change.value.dueAt !== null || change.value.confidence < config.planner.autoApplyConfidence) return [];
      const allowed = change.value.intent === "call_customer" && change.value.type === "call" || change.value.intent === "send_quote" && ["task", "email_followup"].includes(change.value.type);
      if (!allowed) return [];
    }
    return [index];
  });
}

export async function applyAiPlannerAction(database: typeof db, input: {
  analysisId: string; conversationId: string; leadId: string; contactId: string | null;
  proposal: Extract<AiProposedChange, { kind: "activity" | "activity_update" | "work_request" | "work_request_update" }>;
  value: unknown; config: AiRuleConfig; output: AiOutput; sources: AiSource[];
}, actor: AiActor) {
  const { proposal, config } = input;
  const principal = await resolveMembershipPermissions(database, actor.membershipId);
  if (!principal) throw forbidden("permission_denied");
  if (["activity", "activity_update"].includes(proposal.kind) && !config.planner?.activities) throw badRequest("ai_planner_not_authorized");
  if (["work_request", "work_request_update"].includes(proposal.kind) && !config.planner?.workRequests) throw badRequest("ai_planner_not_authorized");
  if (proposal.kind === "activity" && !hasPermission(principal.permissions, "activities.create.workspace")) throw forbidden("ai_activity_create_denied");
  if (proposal.kind === "work_request") await assertAiPlannerBoard(database, actor, config.planner?.workRequestBoardId);
  const eventIds = proposal.evidenceIds.map((id) => {
    const reference = input.output.evidenceReferences.find((item) => item.id === id)!;
    return input.sources.find((source) => source.id === reference.sourceId)!.resourceId;
  });
  const provenance = `\n\nCommunication AI · analysis ${input.analysisId} · conversation ${input.conversationId} · lead ${input.leadId}`;
  let resourceId: string;
  let dedupeKey: string;
  if (proposal.kind === "activity_update") {
    const draft = aiActivityUpdateDraftSchema.parse(input.value);
    dedupeKey = aiHash({ conversationId: input.conversationId, kind: proposal.kind, target: draft.activityId, action: proposal.value.action, dueAt: proposal.value.dueAt, events: [...new Set(eventIds)].sort() });
    const [existing] = await database.select().from(aiActionApplications).where(and(eq(aiActionApplications.workspaceId, actor.workspaceId), eq(aiActionApplications.leadId, input.leadId), eq(aiActionApplications.dedupeKey, dedupeKey)));
    if (existing) return { resourceId: existing.resourceId, reused: true, dedupeKey };
    const [activity] = await database.select().from(activities).where(and(eq(activities.workspaceId, actor.workspaceId), eq(activities.id, draft.activityId), eq(activities.leadId, input.leadId), isNull(activities.archivedAt)));
    if (!activity) throw badRequest("ai_activity_target_invalid");
    if (draft.action === "complete" && activity.status !== "completed") await completeActivity(database, activity.id, { ...actor, scope: "workspace" });
    if (draft.action === "reschedule" && draft.dueAt) await updateActivity(database, activity.id, { dueAt: draft.dueAt, expectedVersion: activity.version }, { ...actor, scope: "workspace" });
    resourceId = activity.id;
  } else if (proposal.kind === "work_request_update") {
    const draft = aiWorkRequestUpdateDraftSchema.parse(input.value);
    dedupeKey = aiHash({ conversationId: input.conversationId, kind: proposal.kind, target: draft.workRequestId, status: proposal.value.status, priority: proposal.value.priority, dueAt: proposal.value.dueAt, waitingReason: proposal.value.waitingReason, events: [...new Set(eventIds)].sort() });
    const [existing] = await database.select().from(aiActionApplications).where(and(eq(aiActionApplications.workspaceId, actor.workspaceId), eq(aiActionApplications.leadId, input.leadId), eq(aiActionApplications.dedupeKey, dedupeKey)));
    if (existing) return { resourceId: existing.resourceId, reused: true, dedupeKey };
    const [request] = await database.select().from(workRequests).where(and(eq(workRequests.workspaceId, actor.workspaceId), eq(workRequests.id, draft.workRequestId), isNull(workRequests.archivedAt), or(eq(workRequests.relatedProjectRef, `lead:${input.leadId}`), sql`${workRequests.customFields}->>'leadId' = ${input.leadId}`, input.contactId ? eq(workRequests.contactId, input.contactId) : undefined)));
    if (!request) throw badRequest("ai_work_request_target_invalid");
    if (draft.status === "waiting" && !draft.waitingReason && !request.waitingReason) throw badRequest("ai_work_request_waiting_reason_required");
    const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
    await updateWorkRequest(database, request.id, updateWorkRequestSchema.parse({
      ...(draft.status ? { status: draft.status } : {}),
      ...(draft.priority ? { priority: draft.priority } : {}),
      ...(draft.dueAt ? { dueDate: new Date(draft.dueAt).toISOString() } : {}),
      ...(draft.waitingReason ? { waitingReason: draft.waitingReason } : {}),
    }), { ...actor, access });
    resourceId = request.id;
  } else if (proposal.kind === "activity") {
    const draft = aiActivityDraftSchema.parse(input.value);
    dedupeKey = aiHash({ conversationId: input.conversationId, kind: proposal.kind, intent: proposal.value.intent, events: [...new Set(eventIds)].sort() });
    const [existing] = await database.select().from(aiActionApplications).where(and(eq(aiActionApplications.workspaceId, actor.workspaceId), eq(aiActionApplications.leadId, input.leadId), eq(aiActionApplications.dedupeKey, dedupeKey)));
    if (existing) return { resourceId: existing.resourceId, reused: true, dedupeKey };
    const activity = await createActivity(database, createActivitySchema.parse({
      type: draft.type, title: draft.title, description: draft.description + provenance, dueAt: draft.dueAt,
      leadId: input.leadId, contactId: input.contactId, ownerMembershipId: actor.membershipId,
      visibility: "personal", calendarSyncEnabled: false, reminderChannel: "none",
    }), actor);
    resourceId = activity.id;
  } else {
    const draft = aiWorkRequestDraftSchema.parse(input.value);
    dedupeKey = aiHash({ conversationId: input.conversationId, kind: proposal.kind, intent: proposal.value.title.toLowerCase().replace(/\s+/g, " ").trim(), events: [...new Set(eventIds)].sort() });
    const [existing] = await database.select().from(aiActionApplications).where(and(eq(aiActionApplications.workspaceId, actor.workspaceId), eq(aiActionApplications.leadId, input.leadId), eq(aiActionApplications.dedupeKey, dedupeKey)));
    if (existing) return { resourceId: existing.resourceId, reused: true, dedupeKey };
    const request = await createWorkRequest(database, createWorkRequestSchema.parse({
      title: draft.title, description: draft.description + provenance, priority: draft.priority,
      dueDate: draft.dueAt ? new Date(draft.dueAt).toISOString() : null, status: "new",
      boardId: config.planner?.workRequestBoardId ?? null, contactId: input.contactId, ownerMembershipId: actor.membershipId,
      relatedProjectRef: `lead:${input.leadId}`, customFields: { aiAnalysisId: input.analysisId, aiConversationId: input.conversationId, leadId: input.leadId, evidenceIds: proposal.evidenceIds },
    }), actor);
    resourceId = request.id;
  }
  await database.insert(aiActionApplications).values({ workspaceId: actor.workspaceId, leadId: input.leadId, analysisId: input.analysisId, kind: proposal.kind, resourceId, dedupeKey });
  return { resourceId, reused: false, dedupeKey };
}
