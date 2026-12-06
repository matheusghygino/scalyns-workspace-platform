import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  activities,
  auditLogs,
  communicationCalls,
  communicationConversations,
  communicationMessages,
  contacts,
  crmServices,
  leads,
  pipelineStages,
  pipelines,
  reconciliationCaseEvents,
  reconciliationCaseReferences,
  reconciliationCases,
  reconciliationConfigs,
  reconciliationEffects,
  reconciliationEvents,
  reconciliationEvidence,
  reconciliationIdentityLinks,
  users,
  workRequests,
  workspaceMemberships,
  type db,
} from "@scalyns/db";

import { badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { hasPermission, resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { assignActivity, completeActivity, createActivity, reopenActivity, updateActivity } from "../activities/activity.service.js";
import { createContact } from "../contacts/contacts.service.js";
import { createLead } from "../pipelines/pipeline.service.js";
import { mergeContactGroup, mergeOpportunityGroup } from "../lifecycle/reconciliation.service.js";
import { completeWorkRequest, updateWorkRequest } from "../work-requests/work-request.service.js";
import { recordReconciliationEvent, retryDelayForFailures, finishReconciliationEvent, heartbeatReconciliationEvent, type ClaimedReconciliationEvent } from "./reconciliation.events.js";
import { findingsForEvent } from "./reconciliation.rules.js";
import { notifyReconciliationCase } from "./reconciliation.notifications.js";
import { storeIdentityLink } from "./reconciliation.identity.js";
import {
  caseFingerprint,
  defaultReconciliationRules,
  normalizeConfigRules,
  reconciliationRuleVersion,
  stableJson,
  type ReconciliationConfigView,
  type ReconciliationFinding,
  type ReconciliationMode,
  type ReconciliationProposal,
  type ReconciliationRules,
} from "./reconciliation.model.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };
type CaseRow = typeof reconciliationCases.$inferSelect;

const modes: ReconciliationMode[] = ["observe", "assisted", "controlled_automatic"];

export async function getReconciliationConfig(database: typeof db, workspaceId: string): Promise<ReconciliationConfigView> {
  const [row] = await database.select().from(reconciliationConfigs).where(eq(reconciliationConfigs.workspaceId, workspaceId)).limit(1);
  if (!row) return { enabled: true, mode: "assisted", timezone: "UTC", rules: normalizeConfigRules({}), lastScanAt: null };
  return { enabled: row.enabled, mode: row.mode, timezone: row.timezone, rules: normalizeConfigRules(row.rules), lastScanAt: row.lastScanAt?.toISOString() ?? null };
}

export async function ensureReconciliationConfig(database: typeof db, workspaceId: string) {
  await database
    .insert(reconciliationConfigs)
    .values({ workspaceId, mode: "assisted", rules: {}, updatedAt: new Date() })
    .onConflictDoNothing({ target: reconciliationConfigs.workspaceId });
  const [row] = await database.select().from(reconciliationConfigs).where(eq(reconciliationConfigs.workspaceId, workspaceId)).limit(1);
  if (!row) throw badRequest("reconciliation_config_unavailable");
  return row;
}

export async function updateReconciliationConfig(
  database: typeof db,
  workspaceId: string,
  input: { enabled?: boolean; mode?: ReconciliationMode; timezone?: string; rules?: Record<string, unknown> },
) {
  if (input.mode && !modes.includes(input.mode)) throw badRequest("invalid_reconciliation_mode");
  if (input.timezone) {
    try { new Intl.DateTimeFormat("en", { timeZone: input.timezone }); } catch { throw badRequest("invalid_reconciliation_timezone"); }
  }
  const existing = await getReconciliationConfig(database, workspaceId);
  const rules = normalizeConfigRules({ ...existing.rules, ...(input.rules ?? {}) });
  const [row] = await database
    .insert(reconciliationConfigs)
    .values({ workspaceId, enabled: input.enabled ?? existing.enabled, mode: input.mode ?? existing.mode, timezone: input.timezone ?? existing.timezone, rules, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: reconciliationConfigs.workspaceId,
      set: {
        enabled: input.enabled ?? existing.enabled,
        mode: input.mode ?? existing.mode,
        timezone: input.timezone ?? existing.timezone,
        rules,
        updatedAt: new Date(),
      },
    })
    .returning();
  await createAuditLog(database, { action: "reconciliation.config.updated", actorMembershipId: undefined, workspaceId, resourceType: "reconciliation_config", resourceId: row?.id, metadata: { mode: row?.mode, enabled: row?.enabled, rules } });
  return getReconciliationConfig(database, workspaceId);
}

export async function reconciliationOverview(database: typeof db, workspaceId: string) {
  const [config, statuses, types, events, duplicates, generatedAt] = await Promise.all([
    getReconciliationConfig(database, workspaceId),
    database
      .select({ status: reconciliationCases.status, count: count() })
      .from(reconciliationCases)
      .where(eq(reconciliationCases.workspaceId, workspaceId))
      .groupBy(reconciliationCases.status),
    database
      .select({ caseType: reconciliationCases.caseType, severity: reconciliationCases.severity, count: count() })
      .from(reconciliationCases)
      .where(eq(reconciliationCases.workspaceId, workspaceId))
      .groupBy(reconciliationCases.caseType, reconciliationCases.severity)
      .orderBy(desc(count()))
      .limit(20),
    database
      .select({ state: reconciliationEvents.state, count: count() })
      .from(reconciliationEvents)
      .where(eq(reconciliationEvents.workspaceId, workspaceId))
      .groupBy(reconciliationEvents.state),
    database
      .select({ count: count() })
      .from(reconciliationCases)
      .where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.caseType, "identity_ambiguity"), inArray(reconciliationCases.status, ["open", "prepared"]))),
    Promise.resolve(new Date()),
  ]);
  return {
    generatedAt: generatedAt.toISOString(),
    config,
    cases: Object.fromEntries(statuses.map((row) => [row.status, Number(row.count)])),
    byType: types.map((row) => ({ ...row, count: Number(row.count) })),
    events: Object.fromEntries(events.map((row) => [row.state, Number(row.count)])),
    identityConflicts: Number(duplicates[0]?.count ?? 0),
  };
}

export async function listReconciliationCases(
  database: typeof db,
  workspaceId: string,
  filters: { status?: string; caseType?: string; severity?: string; provider?: string; search?: string; limit?: number; offset?: number },
) {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);
  const conditions = [
    eq(reconciliationCases.workspaceId, workspaceId),
    filters.status ? eq(reconciliationCases.status, filters.status as CaseRow["status"]) : undefined,
    filters.caseType ? eq(reconciliationCases.caseType, filters.caseType) : undefined,
    filters.severity ? eq(reconciliationCases.severity, filters.severity) : undefined,
    filters.provider ? eq(reconciliationCases.provider, filters.provider) : undefined,
    filters.search ? sql`(${reconciliationCases.title} ilike ${`%${filters.search}%`} or ${reconciliationCases.summary} ilike ${`%${filters.search}%`})` : undefined,
  ];
  const where = and(...conditions);
  const [rows, total] = await Promise.all([
    database.select().from(reconciliationCases).where(where).orderBy(desc(reconciliationCases.updatedAt)).limit(limit).offset(offset),
    database.select({ count: count() }).from(reconciliationCases).where(where),
  ]);
  return { cases: rows.map(caseView), total: Number(total[0]?.count ?? 0), limit, offset };
}

export async function listReconciliationReviewCases(database: typeof db, workspaceId: string, filters: { limit?: number; offset?: number } = {}) {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);
  const [rows, total] = await Promise.all([
    database.select().from(reconciliationCases).where(and(eq(reconciliationCases.workspaceId, workspaceId), inArray(reconciliationCases.status, ["open", "prepared"]))).orderBy(desc(reconciliationCases.severity), desc(reconciliationCases.updatedAt)).limit(limit).offset(offset),
    database.select({ count: count() }).from(reconciliationCases).where(and(eq(reconciliationCases.workspaceId, workspaceId), inArray(reconciliationCases.status, ["open", "prepared"]))),
  ]);
  return { cases: rows.map(caseView), total: Number(total[0]?.count ?? 0), limit, offset };
}

export async function getReconciliationCase(database: typeof db, workspaceId: string, caseId: string) {
  const row = await requireCase(database, workspaceId, caseId);
  const [events, effects] = await Promise.all([
    database.select().from(reconciliationCaseEvents).where(eq(reconciliationCaseEvents.caseId, row.id)).orderBy(asc(reconciliationCaseEvents.createdAt)).limit(200),
    database.select().from(reconciliationEffects).where(eq(reconciliationEffects.caseId, row.id)).orderBy(desc(reconciliationEffects.createdAt)).limit(50),
  ]);
  return { case: caseView(row), events, effects };
}

export async function listReconciliationLogs(database: typeof db, workspaceId: string, filters: { limit?: number; offset?: number; state?: string } = {}) {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);
  const where = and(eq(reconciliationEvents.workspaceId, workspaceId), filters.state ? eq(reconciliationEvents.state, filters.state as NonNullable<typeof reconciliationEvents.$inferInsert.state>) : undefined);
  const [rows, total] = await Promise.all([
    database.select().from(reconciliationEvents).where(where).orderBy(desc(reconciliationEvents.receivedAt)).limit(limit).offset(offset),
    database.select({ count: count() }).from(reconciliationEvents).where(where),
  ]);
  return {
    logs: rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      eventType: row.eventType,
      entityType: row.entityType,
      externalEntityId: row.externalEntityId,
      state: row.state,
      attempts: row.attempts,
      lastError: row.lastError,
      occurredAt: row.occurredAt.toISOString(),
      receivedAt: row.receivedAt.toISOString(),
      processedAt: row.processedAt?.toISOString() ?? null,
      correlationId: row.correlationId,
    })),
    total: Number(total[0]?.count ?? 0),
    limit,
    offset,
  };
}

const reversibleActions = new Set(["set_activity_due_date", "assign_activity", "set_work_request_due_date", "link_identity", "complete_activity", "complete_work_request"]);

export async function listReconciliationChanges(
  database: typeof db,
  workspaceId: string,
  filters: { caseId?: string; status?: string; limit?: number; offset?: number } = {},
) {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);
  const where = and(
    eq(reconciliationEffects.workspaceId, workspaceId),
    filters.caseId ? eq(reconciliationEffects.caseId, filters.caseId) : undefined,
    filters.status ? eq(reconciliationEffects.status, filters.status) : undefined,
  );
  const rows = await database.select().from(reconciliationEffects).where(where).orderBy(desc(reconciliationEffects.createdAt)).limit(limit).offset(offset);
  return rows.map((effect) => ({
    id: effect.id,
    caseId: effect.caseId,
    actionType: effect.actionType,
    status: effect.status,
    resourceType: effect.resourceType,
    resourceId: effect.resourceId,
    reversible: reversibleActions.has(effect.actionType),
    error: effect.error,
    appliedAt: effect.appliedAt?.toISOString() ?? null,
    revertedAt: effect.revertedAt?.toISOString() ?? null,
    createdAt: effect.createdAt.toISOString(),
  }));
}

export async function previewReconciliationBatch(database: typeof db, workspaceId: string, caseIds: string[]) {
  const unique = [...new Set(caseIds)].slice(0, 50);
  if (!unique.length) return [];
  const rows = await database.select().from(reconciliationCases).where(and(eq(reconciliationCases.workspaceId, workspaceId), inArray(reconciliationCases.id, unique)));
  return rows.map((row) => ({ ...caseView(row), canApply: ["open", "prepared"].includes(row.status), requiresReview: row.proposal.action === "manual_review" || row.status === "open" }));
}

export async function applyEligibleReconciliationCases(
  database: typeof db,
  workspaceId: string,
  actor: Actor,
  input: { caseIds?: string[]; limit?: number } = {},
) {
  const config = await getReconciliationConfig(database, workspaceId);
  if (!config.enabled) throw badRequest("reconciliation_disabled");
  if (config.mode !== "controlled_automatic") throw badRequest("reconciliation_controlled_automatic_required");
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const conditions = [
    eq(reconciliationCases.workspaceId, workspaceId),
    inArray(reconciliationCases.status, ["open", "prepared"]),
    input.caseIds?.length ? inArray(reconciliationCases.id, [...new Set(input.caseIds)].slice(0, 200)) : undefined,
  ];
  const rows = await database.select().from(reconciliationCases).where(and(...conditions)).orderBy(asc(reconciliationCases.createdAt)).limit(limit);
  const results: Array<Record<string, unknown>> = [];
  let applied = 0;
  for (const row of rows) {
    if (!eligibleForAutomaticApply(row, config.rules)) continue;
    const permissions = permissionsForProposal(row.proposal as unknown as ReconciliationProposal);
    const autoActor = await resolveReconciliationActor(database, workspaceId, ["reconciliation.apply.workspace", ...permissions]);
    if (!autoActor) {
      results.push({ caseId: row.id, errorCode: "reconciliation_actor_unavailable" });
      continue;
    }
    try {
      const result = await applyReconciliationCase(database, workspaceId, row.id, autoActor, { expectedVersion: row.version, idempotencyKey: `eligible:${row.id}:${row.version}` });
      applied += 1;
      results.push({ caseId: row.id, effectId: result.effect?.id, replayed: result.replayed });
    } catch (error) {
      results.push({ caseId: row.id, errorCode: error instanceof Error ? error.message : "reconciliation_apply_failed" });
    }
  }
  return { applied, evaluated: rows.length, results };
}

export async function getReconciliationEffect(database: typeof db, workspaceId: string, effectId: string) {
  const [effect] = await database.select().from(reconciliationEffects).where(and(eq(reconciliationEffects.workspaceId, workspaceId), eq(reconciliationEffects.id, effectId))).limit(1);
  if (!effect) throw notFound("reconciliation_effect_not_found");
  return { ...effect, reversible: reversibleActions.has(effect.actionType) };
}

export async function revertReconciliationEffect(database: typeof db, workspaceId: string, effectId: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const transactional = tx as unknown as typeof db;
    const [effect] = await transactional.select().from(reconciliationEffects).where(and(eq(reconciliationEffects.workspaceId, workspaceId), eq(reconciliationEffects.id, effectId))).for("update");
    if (!effect) throw notFound("reconciliation_effect_not_found");
    if (effect.status === "reverted") return { effect, replayed: true };
    if (effect.status !== "applied") throw conflict("reconciliation_effect_not_applied");
    if (!reversibleActions.has(effect.actionType)) throw conflict("reconciliation_effect_not_reversible");
    const access = await resolveMembershipPermissions(transactional, actor.membershipId);
    if (!access || access.membership.workspaceId !== workspaceId || !hasPermission(access.permissions, "reconciliation.apply.workspace")) throw forbidden("permission_denied");
    const before = effect.before;
    switch (effect.actionType) {
      case "set_activity_due_date": {
        const activityId = typeof effect.receipt.activityId === "string" ? effect.receipt.activityId : effect.resourceId;
        if (!activityId) throw conflict("reconciliation_effect_target_missing");
        const [current] = await transactional.select().from(activities).where(and(eq(activities.workspaceId, workspaceId), eq(activities.id, activityId))).limit(1);
        if (!current) throw notFound("activity_not_found");
        const dueAt = typeof before.dueAt === "string" ? before.dueAt : null;
        await updateActivity(transactional, current.id, { dueAt, expectedVersion: current.version }, { ...actor, scope: "workspace" });
        break;
      }
      case "assign_activity": {
        const activityId = typeof effect.receipt.activityId === "string" ? effect.receipt.activityId : effect.resourceId;
        if (!activityId) throw conflict("reconciliation_effect_target_missing");
        const previousOwner = typeof before.ownerMembershipId === "string" ? before.ownerMembershipId : null;
        if (!previousOwner) throw conflict("reconciliation_effect_not_reversible");
        const [current] = await transactional.select().from(activities).where(and(eq(activities.workspaceId, workspaceId), eq(activities.id, activityId))).limit(1);
        if (!current) throw notFound("activity_not_found");
        await assignActivity(transactional, current.id, { ownerMembershipId: previousOwner, expectedVersion: current.version }, { ...actor, scope: "workspace" });
        break;
      }
      case "set_work_request_due_date": {
        const workRequestId = typeof effect.receipt.workRequestId === "string" ? effect.receipt.workRequestId : effect.resourceId;
        if (!workRequestId) throw conflict("reconciliation_effect_target_missing");
        const [current] = await transactional.select().from(workRequests).where(and(eq(workRequests.workspaceId, workspaceId), eq(workRequests.id, workRequestId))).limit(1);
        if (!current) throw notFound("work_request_not_found");
        const resourceAccess = await resolveResourceAccess(transactional, workspaceId, actor.membershipId);
        await updateWorkRequest(transactional, current.id, { dueDate: typeof before.dueDate === "string" ? before.dueDate : null }, { ...actor, access: resourceAccess });
        break;
      }
      case "link_identity": {
        const connectorConfigId = typeof before.connectorConfigId === "string" ? before.connectorConfigId : null;
        const externalId = typeof before.externalId === "string" ? before.externalId : null;
        if (!connectorConfigId || !externalId) throw conflict("reconciliation_effect_target_missing");
        if (typeof before.linkId === "string" && typeof before.crmEntityId === "string") {
          await transactional.update(reconciliationIdentityLinks).set({ crmEntityId: before.crmEntityId, updatedAt: new Date() }).where(and(eq(reconciliationIdentityLinks.workspaceId, workspaceId), eq(reconciliationIdentityLinks.id, before.linkId)));
        } else {
          await transactional.delete(reconciliationIdentityLinks).where(and(
            eq(reconciliationIdentityLinks.workspaceId, workspaceId),
            eq(reconciliationIdentityLinks.connectorConfigId, connectorConfigId),
            eq(reconciliationIdentityLinks.provider, String(before.provider ?? "")),
            eq(reconciliationIdentityLinks.externalEntityType, String(before.externalEntityType ?? "")),
            eq(reconciliationIdentityLinks.externalId, externalId),
          ));
        }
        break;
      }
      case "complete_activity": {
        const activityId = typeof effect.receipt.activityId === "string" ? effect.receipt.activityId : effect.resourceId;
        if (!activityId || before.status === "completed") throw conflict("reconciliation_effect_not_reversible");
        const [current] = await transactional.select().from(activities).where(and(eq(activities.workspaceId, workspaceId), eq(activities.id, activityId))).limit(1);
        if (!current) throw notFound("activity_not_found");
        if (current.status === "completed") await reopenActivity(transactional, current.id, { ...actor, scope: "workspace" });
        break;
      }
      case "complete_work_request": {
        const workRequestId = typeof effect.receipt.workRequestId === "string" ? effect.receipt.workRequestId : effect.resourceId;
        if (!workRequestId || before.status === "done") throw conflict("reconciliation_effect_not_reversible");
        const [current] = await transactional.select().from(workRequests).where(and(eq(workRequests.workspaceId, workspaceId), eq(workRequests.id, workRequestId))).limit(1);
        if (!current) throw notFound("work_request_not_found");
        if (current.status === "done") {
          const resourceAccess = await resolveResourceAccess(transactional, workspaceId, actor.membershipId);
          const restoreStatus = typeof before.status === "string" && ["new", "todo", "in_progress", "waiting"].includes(before.status) ? before.status as "new" | "todo" | "in_progress" | "waiting" : "new";
          await updateWorkRequest(transactional, current.id, { status: restoreStatus }, { ...actor, access: resourceAccess });
        }
        break;
      }
      default:
        throw conflict("reconciliation_effect_not_reversible");
    }
    const now = new Date();
    const [updated] = await transactional.update(reconciliationEffects).set({ status: "reverted", revertedAt: now, updatedAt: now }).where(and(eq(reconciliationEffects.workspaceId, workspaceId), eq(reconciliationEffects.id, effectId))).returning();
    if (effect.caseId) await recordCaseEvent(transactional, workspaceId, effect.caseId, "effect_reverted", actor.membershipId, `revert:${effectId}`, { effectId, actionType: effect.actionType });
    await createAuditLog(transactional, { action: "reconciliation.effect.reverted", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "reconciliation_effect", resourceId: effectId, metadata: { actionType: effect.actionType, caseId: effect.caseId } });
    return { effect: updated!, replayed: false };
  });
}

function eligibleForAutomaticApply(row: CaseRow, rules: ReconciliationRules) {
  const proposal = row.proposal as unknown as ReconciliationProposal;
  if (row.caseType === "exact_duplicate_contacts" && proposal.action === "merge_contacts" && rules.autoMergeExactIdentity) return true;
  if (row.caseType === "exact_duplicate_opportunities" && proposal.action === "merge_leads" && rules.autoMergeExactOpportunities) return true;
  if (row.caseType === "activity_completed_evidence" && proposal.action === "complete_activity" && rules.autoCompleteActivityFromExternalEvidence) return true;
  if (row.caseType === "work_request_completion_evidence" && proposal.action === "complete_work_request" && rules.autoCompleteWorkRequestFromServiceEvidence) return true;
  return rules.autoApplySafeRules && isSafeAutomaticAction(proposal);
}

export async function processNextReconciliationEvent(database: typeof db, claimed: ClaimedReconciliationEvent) {
  const heartbeat = setInterval(() => {
    void heartbeatReconciliationEvent(database, claimed).catch(() => undefined);
  }, 30_000);
  heartbeat.unref?.();
  try {
    const result = await processReconciliationEvent(database, claimed.event.workspaceId, {
      id: claimed.event.id,
      workspaceId: claimed.event.workspaceId,
      connectorConfigId: claimed.event.connectorConfigId,
      provider: claimed.event.provider,
      externalEventId: claimed.event.externalEventId,
      eventType: claimed.event.eventType,
      externalEntityId: claimed.event.externalEntityId,
      occurredAt: claimed.event.occurredAt,
      payload: claimed.event.payload,
    });
    await finishReconciliationEvent(database, claimed, { state: result.cases.length ? "processed" : "ignored" });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "reconciliation_event_failed";
    const failures = claimed.event.failures + 1;
    const dead = failures >= claimed.event.maxFailures;
    await finishReconciliationEvent(database, claimed, { state: dead ? "dead" : "failed", error: message, delayMs: dead ? undefined : retryDelayForFailures(failures) });
    if (!dead) throw error;
    return { cases: [], applied: 0, dead: true };
  } finally {
    clearInterval(heartbeat);
  }
}

export async function processReconciliationEvent(
  database: typeof db,
  workspaceId: string,
  event: {
    id: string;
    workspaceId: string;
    connectorConfigId: string;
    provider: string;
    externalEventId: string;
    eventType: string;
    externalEntityId: string | null;
    occurredAt: Date;
    payload: Record<string, unknown>;
  },
) {
  const config = await getReconciliationConfig(database, workspaceId);
  if (!config.enabled) return { cases: [], applied: 0 };
  const findings = await findingsForEvent(database, event, config.rules);
  const cases: string[] = [];
  let applied = 0;
  for (const finding of findings) {
    const upserted = await upsertFinding(database, workspaceId, event.connectorConfigId, config.mode, finding);
    const row = upserted.case;
    cases.push(row.id);
    if (upserted.created || upserted.changed) await notifyReconciliationCase(database, row, config.rules);
    if (config.mode === "controlled_automatic" && config.rules.autoApplySafeRules && isSafeAutomaticAction(row.proposal as unknown as ReconciliationProposal)) {
      const actor = await resolveReconciliationActor(database, workspaceId, permissionsForProposal(row.proposal as unknown as ReconciliationProposal));
      if (actor) {
        try {
          await applyReconciliationCase(database, workspaceId, row.id, actor, { expectedVersion: row.version, idempotencyKey: `auto:${row.id}:${row.version}` });
          applied += 1;
        } catch {
          /* The case remains prepared/open with the failure recorded below. */
        }
      }
    }
  }
  return { cases, applied };
}

export async function upsertFinding(
  database: typeof db,
  workspaceId: string,
  connectorConfigId: string | null,
  mode: ReconciliationMode,
  finding: ReconciliationFinding,
): Promise<{ case: CaseRow; created: boolean; changed: boolean }> {
  const existing = await database
    .select()
    .from(reconciliationCases)
    .where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.fingerprint, finding.fingerprint)))
    .limit(1);
  const now = new Date();
  const caseClass = finding.caseClass ?? caseClassForFinding(finding.caseType);
  const priority = finding.priority ?? (finding.severity === "critical" ? "urgent" : finding.severity === "warning" ? "high" : "normal");
  if (existing[0]) {
    const row = existing[0];
    const next = {
      connectorConfigId,
      provider: finding.provider,
      caseType: finding.caseType,
      entityType: finding.entityType,
      entityId: finding.entityId ?? null,
      externalEntityId: finding.externalEntityId ?? null,
      contactId: finding.contactId ?? null,
      leadId: finding.leadId ?? null,
      activityId: finding.activityId ?? null,
      workRequestId: finding.workRequestId ?? null,
      caseClass,
      classification: finding.classification,
      objective: finding.objective ?? row.objective,
      priority,
      ownerMembershipId: finding.ownerMembershipId ?? row.ownerMembershipId,
      dueAt: finding.dueAt ? new Date(finding.dueAt) : row.dueAt,
      lastEvidenceAt: now,
      confidence: finding.confidence,
      severity: finding.severity,
      title: finding.title,
      summary: finding.summary,
      evidence: finding.evidence,
      conflicts: finding.conflicts ?? [],
      proposal: finding.proposal,
      automationMode: mode,
      policyVersion: reconciliationRuleVersion,
      ruleVersion: reconciliationRuleVersion,
    };
    const { lastEvidenceAt: _lastEvidenceAt, ...comparableNext } = next;
    const changed = stableJson(comparableNext) !== stableJson({
      connectorConfigId: row.connectorConfigId,
      provider: row.provider,
      caseType: row.caseType,
      entityType: row.entityType,
      entityId: row.entityId,
      externalEntityId: row.externalEntityId,
      contactId: row.contactId,
      leadId: row.leadId,
      activityId: row.activityId,
      workRequestId: row.workRequestId,
      caseClass: row.caseClass,
      classification: row.classification,
      objective: row.objective,
      priority: row.priority,
      ownerMembershipId: row.ownerMembershipId,
      dueAt: row.dueAt?.toISOString() ?? null,
      confidence: row.confidence,
      severity: row.severity,
      title: row.title,
      summary: row.summary,
      evidence: row.evidence,
      conflicts: row.conflicts,
      proposal: row.proposal,
      automationMode: row.automationMode,
      policyVersion: row.policyVersion,
      ruleVersion: row.ruleVersion,
    });
    if (!changed) {
      const [touched] = await database
        .update(reconciliationCases)
        .set({ lastSeenAt: now, lastEvidenceAt: now, updatedAt: now })
        .where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.id, row.id)))
        .returning();
      return { case: touched!, created: false, changed: false };
    }
    if (["applied", "dismissed", "superseded"].includes(row.status)) {
      await recordCaseEvent(database, workspaceId, row.id, "evidence_changed_protected", null, null, { status: row.status, classification: finding.classification, evidenceCount: finding.evidence.length });
      await syncCaseEvidence(database, workspaceId, row.id, finding);
      return { case: { ...row, lastEvidenceAt: now }, created: false, changed: false };
    }
    const reopened = row.status === "resolved";
    const [updated] = await database
      .update(reconciliationCases)
      .set({
        ...next,
        lastSeenAt: now,
        version: row.version + 1,
        status: reopened ? "open" : row.status,
        resolvedAt: reopened ? null : row.resolvedAt,
        statusReason: reopened ? null : row.statusReason,
        appliedAt: reopened ? null : row.appliedAt,
        updatedAt: now,
      })
      .where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.id, row.id), eq(reconciliationCases.version, row.version)))
      .returning();
    if (!updated) throw conflict("reconciliation_case_version_changed");
    await recordCaseEvent(database, workspaceId, row.id, reopened ? "reopened" : "updated", null, null, {
      previousStatus: row.status,
      previousClassification: row.classification,
      classification: finding.classification,
      previousCaseClass: row.caseClass,
      caseClass,
      evidenceCount: finding.evidence.length,
    });
    await syncCaseEvidence(database, workspaceId, row.id, finding);
    return { case: updated!, created: false, changed: true };
  }
  const [row] = await database
    .insert(reconciliationCases)
    .values({
      workspaceId,
      connectorConfigId,
      provider: finding.provider,
      caseType: finding.caseType,
      entityType: finding.entityType,
      entityId: finding.entityId ?? null,
      externalEntityId: finding.externalEntityId ?? null,
      contactId: finding.contactId ?? null,
      leadId: finding.leadId ?? null,
      activityId: finding.activityId ?? null,
      workRequestId: finding.workRequestId ?? null,
      fingerprint: finding.fingerprint,
      status: "open",
      caseClass,
      severity: finding.severity,
      classification: finding.classification,
      objective: finding.objective ?? null,
      priority,
      ownerMembershipId: finding.ownerMembershipId ?? null,
      dueAt: finding.dueAt ? new Date(finding.dueAt) : null,
      lastEvidenceAt: now,
      confidence: finding.confidence,
      title: finding.title,
      summary: finding.summary,
      evidence: finding.evidence,
      conflicts: finding.conflicts ?? [],
      proposal: finding.proposal,
      automationMode: mode,
      policyVersion: reconciliationRuleVersion,
      ruleVersion: reconciliationRuleVersion,
      updatedAt: now,
    })
    .returning();
  await recordCaseEvent(database, workspaceId, row!.id, "detected", null, null, { classification: finding.classification, caseClass, evidenceCount: finding.evidence.length });
  await syncCaseEvidence(database, workspaceId, row!.id, finding);
  return { case: row!, created: true, changed: true };
}

function caseClassForFinding(caseType: string): "data_quality" | "commercial_intent" | "service_request" | "sla" | "task" | "complaint" | "financial" | "contact_only" {
  if (["new_quo_opportunity", "new_slack_opportunity", "recurring_service_review", "conversation_existing_opportunity"].includes(caseType)) return "commercial_intent";
  if (["quote_accepted_review", "quote_rejected_review", "jobber_quote_unlinked"].includes(caseType)) return "commercial_intent";
  if (caseType === "invoice_not_payment") return "financial";
  if (["activity_missing_due_date", "work_request_missing_due", "work_request_missing_owner", "duplicate_activity", "work_request_completion_evidence", "activity_completed_evidence"].includes(caseType)) return "task";
  return "data_quality";
}

async function syncCaseEvidence(database: typeof db, workspaceId: string, caseId: string, finding: ReconciliationFinding) {
  for (const evidence of finding.evidence.slice(0, 50)) {
    const sourceType = typeof evidence.type === "string" ? evidence.type : "evidence";
    const sourceId = evidenceSourceId(evidence);
    const fingerprint = caseFingerprint([caseId, sourceType, sourceId, stableJson(evidence)]);
    const occurredAt = evidenceDate(evidence);
    await database.insert(reconciliationEvidence).values({
      workspaceId,
      caseId,
      sourceProvider: finding.provider,
      sourceType,
      sourceId,
      occurredAt,
      fingerprint,
      data: evidence,
    }).onConflictDoUpdate({
      target: [reconciliationEvidence.caseId, reconciliationEvidence.fingerprint],
      set: { data: evidence, sourceId, occurredAt, observedAt: new Date() },
    });
  }
  const references = findingReferences(finding);
  for (const reference of references) {
    await database.insert(reconciliationCaseReferences).values({
      workspaceId,
      caseId,
      provider: reference.provider,
      referenceType: reference.referenceType,
      externalId: reference.externalId,
      metadata: reference.metadata ?? {},
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: [reconciliationCaseReferences.caseId, reconciliationCaseReferences.provider, reconciliationCaseReferences.referenceType, reconciliationCaseReferences.externalId],
      set: { lastSeenAt: new Date(), metadata: reference.metadata ?? {}, updatedAt: new Date() },
    });
  }
}

function findingReferences(finding: ReconciliationFinding) {
  const references: Array<{ provider: string; referenceType: string; externalId: string; metadata?: Record<string, unknown> }> = [];
  const add = (provider: string, referenceType: string, externalId: string | null | undefined, metadata?: Record<string, unknown>) => {
    if (!externalId) return;
    if (references.some((item) => item.provider === provider && item.referenceType === referenceType && item.externalId === externalId)) return;
    references.push({ provider, referenceType, externalId, metadata });
  };
  add(finding.provider, finding.entityType, finding.externalEntityId);
  add("crm", "activity", finding.activityId);
  add("crm", "work_request", finding.workRequestId);
  for (const evidence of finding.evidence.slice(0, 50)) {
    const type = typeof evidence.type === "string" ? evidence.type : "";
    add(finding.provider, type, evidenceSourceId(evidence), { evidenceType: type });
  }
  return references;
}

function evidenceSourceId(evidence: Record<string, unknown>): string | null {
  for (const key of ["conversationId", "jobId", "quoteId", "invoiceId", "clientId", "messageTs", "serviceId", "workRequestId", "activityId", "leadId", "eventId", "taskId"]) {
    const value = evidence[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

function evidenceDate(evidence: Record<string, unknown>): Date | null {
  for (const key of ["occurredAt", "completedAt", "scheduledAt", "createdAt", "receivedAt"]) {
    const value = evidence[key];
    if (typeof value !== "string") continue;
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return date;
  }
  return null;
}

export async function reclassifyReconciliationCases(
  database: typeof db,
  workspaceId: string,
  actor: Actor,
  input: {
    caseIds?: string[];
    limit?: number;
    target?: "contact_only" | "no_commercial_intent";
    createContacts?: boolean;
    reason?: string;
  } = {},
) {
  const limit = Math.min(Math.max(input.limit ?? 100, 1), 500);
  const target = input.target ?? "contact_only";
  const conditions = [
    eq(reconciliationCases.workspaceId, workspaceId),
    inArray(reconciliationCases.status, ["open", "prepared"]),
    input.caseIds?.length
      ? inArray(reconciliationCases.id, [...new Set(input.caseIds)].slice(0, 500))
      : inArray(reconciliationCases.caseType, ["new_quo_opportunity", "new_slack_opportunity", "recurring_service_review", "quo_intent_review", "quo_contact_only"]),
  ];
  const rows = await database.select().from(reconciliationCases).where(and(...conditions)).orderBy(asc(reconciliationCases.createdAt)).limit(limit);
  const results: Array<Record<string, unknown>> = [];
  let resolved = 0;
  let contactsCreated = 0;
  let skipped = 0;
  for (const row of rows) {
    if (["applied", "dismissed", "superseded", "resolved"].includes(row.status)) {
      skipped += 1;
      results.push({ caseId: row.id, skipped: true });
      continue;
    }
    const proposal = row.proposal as unknown as ReconciliationProposal;
    let contactId = row.contactId;
    if (input.createContacts !== false && !contactId) {
      const proposedContact = proposal.action === "create_contact" || proposal.action === "create_contact_and_lead" ? proposal.contact : null;
      if (proposedContact && (proposedContact.email || proposedContact.phone)) {
        try {
          contactId = await createContactId(database, actor, proposedContact, row);
          contactsCreated += 1;
        } catch {
          results.push({ caseId: row.id, contactError: true });
        }
      }
    }
    const now = new Date();
    const reason = input.reason ?? (target === "contact_only" ? "contact_only_no_commercial_intent" : "no_commercial_intent_confirmed");
    const [updated] = await database.update(reconciliationCases).set({
      caseClass: "contact_only",
      classification: "contact_only",
      status: "resolved",
      statusReason: reason,
      contactId: contactId ?? row.contactId,
      proposal: { action: "manual_review", reason: "Contato preservado para uso futuro; nenhuma oportunidade foi criada porque a intenção comercial não foi comprovada." },
      reviewedByMembershipId: actor.membershipId,
      reviewedAt: now,
      resolvedAt: now,
      version: row.version + 1,
      updatedAt: now,
    }).where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.id, row.id), eq(reconciliationCases.version, row.version))).returning();
    if (!updated) {
      skipped += 1;
      results.push({ caseId: row.id, versionChanged: true });
      continue;
    }
    resolved += 1;
    await recordCaseEvent(database, workspaceId, row.id, "contact_only_classified", actor.membershipId, null, {
      previousStatus: row.status,
      previousCaseType: row.caseType,
      previousClassification: row.classification,
      contactId,
      reason,
    });
    await createAuditLog(database, {
      action: "reconciliation.case.contact_only_classified",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      workspaceId,
      resourceType: "reconciliation_case",
      resourceId: row.id,
      metadata: { caseType: row.caseType, contactId, reason },
    });
    results.push({ caseId: row.id, contactId, resolved: true });
  }
  return { evaluated: rows.length, resolved, contactsCreated, skipped, results };
}
export async function applyReconciliationCase(
  database: typeof db,
  workspaceId: string,
  caseId: string,
  actor: Actor,
  input: { expectedVersion?: number; idempotencyKey?: string },
) {
  return database.transaction(async (transaction) => {
    return applyReconciliationCaseInTransaction(transaction as unknown as typeof db, workspaceId, caseId, actor, input);
  });
}

async function applyReconciliationCaseInTransaction(
  database: typeof db,
  workspaceId: string,
  caseId: string,
  actor: Actor,
  input: { expectedVersion?: number; idempotencyKey?: string },
) {
  const caseRow = await requireCase(database, workspaceId, caseId);
  if (caseRow.status === "dismissed") throw badRequest("reconciliation_case_dismissed");
  if (caseRow.status === "applied" || caseRow.status === "resolved") {
    const [receipt] = await database
      .select()
      .from(reconciliationEffects)
      .where(and(eq(reconciliationEffects.workspaceId, workspaceId), eq(reconciliationEffects.caseId, caseId), eq(reconciliationEffects.status, "applied")))
      .orderBy(desc(reconciliationEffects.appliedAt))
      .limit(1);
    if (receipt) return { case: caseView(caseRow), effect: receipt!, replayed: true };
    throw badRequest("reconciliation_case_already_applied");
  }
  if (input.expectedVersion && input.expectedVersion !== caseRow.version) throw conflict("reconciliation_case_version_changed");
  const config = await getReconciliationConfig(database, workspaceId);
  if (!config.enabled) throw badRequest("reconciliation_disabled");
  if (config.mode === "observe") throw badRequest("reconciliation_observe_mode");
  await assertProposalPermissions(database, actor, caseRow.proposal as unknown as ReconciliationProposal);

  const idempotencyKey = input.idempotencyKey ?? `case:${caseRow.id}:v${caseRow.version}`;
  const existing = await database
    .select()
    .from(reconciliationEffects)
    .where(and(eq(reconciliationEffects.workspaceId, workspaceId), eq(reconciliationEffects.idempotencyKey, idempotencyKey)))
    .limit(1);
  if (existing[0] && existing[0].caseId !== caseRow.id) throw conflict("reconciliation_idempotency_conflict");
  if (existing[0]?.status === "applied") {
    return { case: caseView(caseRow), effect: existing[0]!, replayed: true };
  }
  const effectId = existing[0]?.id ?? randomUUID();
  if (!existing[0]) {
    await database.insert(reconciliationEffects).values({
      id: effectId,
      workspaceId,
      caseId: caseRow.id,
      actionType: String((caseRow.proposal as unknown as ReconciliationProposal).action),
      idempotencyKey,
      status: "pending",
      before: { caseVersion: caseRow.version, status: caseRow.status },
      updatedAt: new Date(),
    });
  } else {
    await database.update(reconciliationEffects).set({ updatedAt: new Date(), error: null }).where(eq(reconciliationEffects.id, effectId));
  }

  try {
    const receipt = await executeProposal(database, actor, caseRow);
    const now = new Date();
    const [effect] = await database
      .update(reconciliationEffects)
      .set({ status: "applied", resourceType: receipt.resourceType, resourceId: receipt.resourceId ?? null, before: receipt.before ?? {}, after: receipt.after ?? {}, receipt: receipt.receipt, appliedAt: now, updatedAt: now, error: null })
      .where(eq(reconciliationEffects.id, effectId))
      .returning();
    const [updated] = await database
      .update(reconciliationCases)
      .set({ status: receipt.resolved ? "resolved" : "applied", reviewedByMembershipId: actor.membershipId, reviewedAt: now, appliedAt: now, resolvedAt: receipt.resolved ? now : null, version: caseRow.version + 1, updatedAt: now })
      .where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.id, caseId), eq(reconciliationCases.version, caseRow.version)))
      .returning();
    if (!updated) throw conflict("reconciliation_case_version_changed");
    await recordCaseEvent(database, workspaceId, caseId, "applied", actor.membershipId, idempotencyKey, { effectId, receipt });
    await createAuditLog(database, { action: "reconciliation.case.applied", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "reconciliation_case", resourceId: caseId, metadata: { actionType: caseRow.proposal.action, effectId } });
    return { case: caseView(updated), effect, replayed: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : "reconciliation_apply_failed";
    await database.update(reconciliationEffects).set({ status: "failed", error: message, updatedAt: new Date() }).where(eq(reconciliationEffects.id, effectId));
    await recordCaseEvent(database, workspaceId, caseId, "failed", actor.membershipId, null, { error: message });
    throw error;
  }
}

export async function dismissReconciliationCase(
  database: typeof db,
  workspaceId: string,
  caseId: string,
  actor: Actor,
  input: { reason?: string; expectedVersion?: number },
) {
  const caseRow = await requireCase(database, workspaceId, caseId);
  if (input.expectedVersion && input.expectedVersion !== caseRow.version) throw conflict("reconciliation_case_version_changed");
  if (["applied", "dismissed", "superseded"].includes(caseRow.status)) throw conflict("reconciliation_case_not_open");
  const now = new Date();
  const [updated] = await database
    .update(reconciliationCases)
    .set({ status: "dismissed", resolvedAt: now, reviewedAt: now, reviewedByMembershipId: actor.membershipId, statusReason: input.reason?.slice(0, 2000) ?? "dismissed", version: caseRow.version + 1, updatedAt: now })
    .where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.id, caseId), eq(reconciliationCases.version, caseRow.version)))
    .returning();
  if (!updated) throw conflict("reconciliation_case_version_changed");
  await recordCaseEvent(database, workspaceId, caseId, "dismissed", actor.membershipId, null, { reason: input.reason ?? null, previousStatus: caseRow.status, previousClassification: caseRow.classification });
  await createAuditLog(database, { action: "reconciliation.case.dismissed", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "reconciliation_case", resourceId: caseId, metadata: { reason: input.reason ?? null } });
  return { case: caseView(updated) };
}

export async function markCasePrepared(database: typeof db, workspaceId: string, caseId: string, expectedVersion: number) {
  const caseRow = await requireCase(database, workspaceId, caseId);
  if (caseRow.version !== expectedVersion) throw conflict("reconciliation_case_version_changed");
  if (caseRow.status !== "open") return caseView(caseRow);
  const [updated] = await database
    .update(reconciliationCases)
    .set({ status: "prepared", version: caseRow.version + 1, updatedAt: new Date() })
    .where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.id, caseId), eq(reconciliationCases.version, caseRow.version)))
    .returning();
  if (!updated) throw conflict("reconciliation_case_version_changed");
  await recordCaseEvent(database, workspaceId, caseId, "prepared", null, null, { action: caseRow.proposal.action });
  return caseView(updated!);
}

async function executeProposal(database: typeof db, actor: Actor, caseRow: CaseRow): Promise<{ resourceType: string; resourceId?: string; before?: Record<string, unknown>; after: Record<string, unknown>; receipt: Record<string, unknown>; resolved?: boolean }> {
  const proposal = caseRow.proposal as ReconciliationProposal;
  const caseTag = `reconciliation:${caseRow.id}`;
  switch (proposal.action) {
    case "create_contact": {
      const existing = await findContactByReconciliationCase(database, actor.workspaceId, caseRow.id);
      const contactId = existing?.id ?? await createContactId(database, actor, proposal.contact, caseRow);
      if (caseRow.externalEntityId && caseRow.connectorConfigId) await storeIdentityLink(database, { workspaceId: actor.workspaceId, connectorConfigId: caseRow.connectorConfigId, provider: caseRow.provider, externalEntityType: caseRow.provider === "jobber" ? "client" : "contact", externalId: caseRow.externalEntityId, crmEntityType: "contact", crmEntityId: contactId, evidence: { reconciliationCaseId: caseRow.id } });
      return { resourceType: "contact", resourceId: contactId, after: { contactId }, receipt: { contactId, caseId: caseRow.id } };
    }
    case "create_contact_and_lead": {
      const contactId = (await findContactByReconciliationCase(database, actor.workspaceId, caseRow.id))?.id ?? await createContactId(database, actor, proposal.contact, caseRow);
      const lead = await ensureProposalLead(database, actor, caseRow, contactId, proposal.lead);
      return { resourceType: "lead", resourceId: lead.id, after: { contactId, leadId: lead.id }, receipt: { contactId, leadId: lead.id, caseId: caseRow.id, leadCreated: lead.created } };
    }
    case "create_lead": {
      const lead = await ensureProposalLead(database, actor, caseRow, proposal.contactId ?? null, proposal.lead);
      return { resourceType: "lead", resourceId: lead.id, after: { leadId: lead.id }, receipt: { leadId: lead.id, caseId: caseRow.id, leadCreated: lead.created } };
    }
    case "create_activity": {
      const activity = await ensureProposalActivity(database, actor, caseRow, proposal.activity);
      return { resourceType: "activity", resourceId: activity.id, after: { activityId: activity.id }, receipt: { activityId: activity.id, caseId: caseRow.id, activityCreated: activity.created } };
    }
    case "set_activity_due_date": {
      const [current] = await database.select().from(activities).where(and(eq(activities.workspaceId, actor.workspaceId), eq(activities.id, proposal.activityId))).limit(1);
      if (!current) throw notFound("activity_not_found");
      if (current.dueAt?.toISOString() === new Date(proposal.dueAt).toISOString()) return { resourceType: "activity", resourceId: current.id, before: { dueAt: current.dueAt.toISOString() }, after: { dueAt: current.dueAt.toISOString() }, receipt: { activityId: current.id, unchanged: true } };
      await updateActivity(database, current.id, { dueAt: new Date(proposal.dueAt).toISOString(), expectedVersion: current.version }, { ...actor, scope: "workspace" });
      return { resourceType: "activity", resourceId: current.id, before: { dueAt: current.dueAt?.toISOString() ?? null }, after: { dueAt: proposal.dueAt }, receipt: { activityId: current.id, dueAt: proposal.dueAt } };
    }
    case "assign_activity": {
      const [current] = await database.select().from(activities).where(and(eq(activities.workspaceId, actor.workspaceId), eq(activities.id, proposal.activityId))).limit(1);
      if (!current) throw notFound("activity_not_found");
      const { assignActivity } = await import("../activities/activity.service.js");
      await assignActivity(database, current.id, { ownerMembershipId: proposal.ownerMembershipId, expectedVersion: current.version }, { ...actor, scope: "workspace" });
      return { resourceType: "activity", resourceId: current.id, before: { ownerMembershipId: current.ownerMembershipId }, after: { ownerMembershipId: proposal.ownerMembershipId }, receipt: { activityId: current.id, ownerMembershipId: proposal.ownerMembershipId } };
    }
    case "set_work_request_due_date": {
      const [current] = await database.select().from(workRequests).where(and(eq(workRequests.workspaceId, actor.workspaceId), eq(workRequests.id, proposal.workRequestId))).limit(1);
      if (!current) throw notFound("work_request_not_found");
      const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
      await updateWorkRequest(database, current.id, { dueDate: proposal.dueDate }, { ...actor, access });
      return { resourceType: "work_request", resourceId: current.id, before: { dueDate: current.dueDate?.toISOString() ?? null }, after: { dueDate: proposal.dueDate }, receipt: { workRequestId: current.id, dueDate: proposal.dueDate } };
    }
    case "link_identity": {
      if (!caseRow.connectorConfigId) throw badRequest("reconciliation_connection_required");
      const [existing] = await database.select().from(reconciliationIdentityLinks).where(and(
        eq(reconciliationIdentityLinks.workspaceId, actor.workspaceId),
        eq(reconciliationIdentityLinks.connectorConfigId, caseRow.connectorConfigId),
        eq(reconciliationIdentityLinks.provider, caseRow.provider),
        eq(reconciliationIdentityLinks.externalEntityType, proposal.externalEntityType),
        eq(reconciliationIdentityLinks.externalId, proposal.externalId),
      )).limit(1);
      await storeIdentityLink(database, { workspaceId: actor.workspaceId, connectorConfigId: caseRow.connectorConfigId, provider: caseRow.provider, externalEntityType: proposal.externalEntityType, externalId: proposal.externalId, crmEntityType: "contact", crmEntityId: proposal.contactId, confidence: proposal.confidence, evidence: { reconciliationCaseId: caseRow.id } });
      return { resourceType: "contact", resourceId: proposal.contactId, before: { linkId: existing?.id ?? null, crmEntityId: existing?.crmEntityId ?? null, connectorConfigId: caseRow.connectorConfigId, provider: caseRow.provider, externalEntityType: proposal.externalEntityType, externalId: proposal.externalId }, after: { externalId: proposal.externalId }, receipt: { contactId: proposal.contactId, externalId: proposal.externalId, linked: true } };
    }
    case "merge_contacts": {
      const result = await mergeContactGroup(database, actor.workspaceId, proposal.contactIds, actor);
      return { resourceType: "contact", resourceId: result.survivorId ?? undefined, after: result, receipt: { ...result, caseId: caseRow.id } };
    }
    case "merge_leads": {
      const result = await mergeOpportunityGroup(database, actor.workspaceId, proposal.leadIds, actor);
      return { resourceType: "lead", resourceId: result.survivorId ?? undefined, after: result, receipt: { ...result, caseId: caseRow.id } };
    }
    case "complete_activity": {
      const [current] = await database.select().from(activities).where(and(eq(activities.workspaceId, actor.workspaceId), eq(activities.id, proposal.activityId))).limit(1);
      if (!current) throw notFound("activity_not_found");
      if (current.status === "completed") return { resourceType: "activity", resourceId: current.id, before: { status: current.status }, after: { status: "completed" }, receipt: { activityId: current.id, unchanged: true } };
      await completeActivity(database, current.id, { ...actor, scope: "workspace" });
      return { resourceType: "activity", resourceId: current.id, before: { status: current.status }, after: { status: "completed" }, receipt: { activityId: current.id, status: "completed", evidence: proposal.evidence } };
    }
    case "complete_work_request": {
      const [current] = await database.select().from(workRequests).where(and(eq(workRequests.workspaceId, actor.workspaceId), eq(workRequests.id, proposal.workRequestId))).limit(1);
      if (!current) throw notFound("work_request_not_found");
      if (current.status === "done") return { resourceType: "work_request", resourceId: current.id, before: { status: current.status }, after: { status: "done" }, receipt: { workRequestId: current.id, unchanged: true } };
      const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
      await completeWorkRequest(database, current.id, { ...actor, access });
      return { resourceType: "work_request", resourceId: current.id, before: { status: current.status }, after: { status: "done" }, receipt: { workRequestId: current.id, status: "done", evidence: proposal.evidence } };
    }
    case "flag_lead_review": {
      const [lead] = await database.select().from(leads).where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, proposal.leadId))).limit(1);
      if (!lead) throw notFound("lead_not_found");
      const activity = await ensureProposalActivity(database, actor, caseRow, {
        title: `Revisar oportunidade: ${lead.title}`,
        description: proposal.reason,
        type: "task",
        priority: "high",
        leadId: lead.id,
        contactId: lead.primaryContactId,
        visibility: "workspace",
      });
      return { resourceType: "activity", resourceId: activity.id, after: { activityId: activity.id }, receipt: { activityId: activity.id, leadId: lead.id } };
    }
    case "manual_review":
      return { resourceType: "reconciliation_case", resourceId: caseRow.id, after: {}, receipt: { caseId: caseRow.id, manual: true }, resolved: true };
    case "dismiss":
      return { resourceType: "reconciliation_case", resourceId: caseRow.id, after: {}, receipt: { caseId: caseRow.id, dismissed: true }, resolved: true };
    default:
      throw badRequest("reconciliation_action_unsupported");
  }
}

async function createContactId(database: typeof db, actor: Actor, proposal: Extract<ReconciliationProposal, { action: "create_contact" | "create_contact_and_lead" }>["contact"], caseRow: CaseRow) {
  const result = await createContact(database, {
    addresses: [],
    customFields: { ...(proposal.customFields ?? {}), reconciliationCaseId: caseRow.id },
    emails: proposal.email ? [{ email: proposal.email, isPrimary: true, label: caseRow.provider }] : [],
    firstName: proposal.firstName,
    forced: true,
    fullName: proposal.fullName,
    lastName: proposal.lastName,
    phones: proposal.phone ? [{ isPrimary: true, label: caseRow.provider, phone: proposal.phone }] : [],
    primaryEmail: proposal.email,
    primaryPhone: proposal.phone,
    tags: [...new Set(["reconciliation", ...(proposal.tags ?? [])])],
    type: "person",
  }, actor);
  if (!("contact" in result) || !result.contact) throw badRequest("reconciliation_contact_create_failed");
  return result.contact.id;
}

async function findContactByReconciliationCase(database: typeof db, workspaceId: string, caseId: string) {
  const [row] = await database
    .select()
    .from(contacts)
    .where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt), sql`${contacts.customFields}->>'reconciliationCaseId' = ${caseId}`))
    .limit(1);
  return row;
}

async function ensureProposalLead(database: typeof db, actor: Actor, caseRow: CaseRow, contactId: string | null, proposal: Extract<ReconciliationProposal, { action: "create_lead" | "create_contact_and_lead" }>["lead"]) {
  const [existing] = await database
    .select()
    .from(leads)
    .where(and(eq(leads.workspaceId, actor.workspaceId), isNull(leads.archivedAt), sql`${leads.customFields}->>'reconciliationCaseId' = ${caseRow.id}`))
    .limit(1);
  if (existing) return { id: existing.id, created: false };
  const { lead } = await createLead(database, {
    contactLinks: contactId ? [{ contactId, role: "primary" }] : [],
    customFields: { ...(proposal.customFields ?? {}), reconciliationCaseId: caseRow.id },
    description: proposal.description,
    ownerMembershipId: proposal.ownerMembershipId,
    pipelineId: proposal.pipelineId,
    primaryContactId: contactId ?? undefined,
    source: proposal.source,
    stageId: proposal.stageId,
    tags: [...new Set(["reconciliation", ...(proposal.tags ?? [])])],
    title: proposal.title,
    valueAmount: proposal.valueAmount,
    valueCurrency: proposal.valueCurrency,
  }, actor, { auditMetadata: { reconciliationCaseId: caseRow.id, source: caseRow.provider }, emitAutomationEvents: false });
  return { id: lead.id, created: true };
}

async function ensureProposalActivity(database: typeof db, actor: Actor, caseRow: CaseRow, proposal: Extract<ReconciliationProposal, { action: "create_activity" }>["activity"] | { title: string; description?: string; type?: "task" | "call" | "meeting" | "email_followup" | "note" | "visit"; priority?: "low" | "medium" | "high" | "urgent"; dueAt?: string | null; ownerMembershipId?: string; contactId?: string | null; leadId?: string | null; visibility?: "workspace" | "team" | "personal" }) {
  const marker = `[reconciliation:${caseRow.id}]`;
  const [existing] = await database
    .select()
    .from(activities)
    .where(and(eq(activities.workspaceId, actor.workspaceId), isNull(activities.archivedAt), sql`${activities.description} like ${`%${marker}%`}`))
    .limit(1);
  if (existing) return { id: existing.id, created: false };
  const activity = await createActivity(database, {
    allDay: false,
    calendarSyncEnabled: false,
    contactId: proposal.contactId,
    description: [proposal.description, marker].filter(Boolean).join("\n\n"),
    dueAt: proposal.dueAt ?? null,
    leadId: proposal.leadId,
    ownerMembershipId: proposal.ownerMembershipId,
    priority: proposal.priority ?? "medium",
    reminderChannel: "none",
    reminderMinutes: [],
    tags: [],
    timezone: "UTC",
    title: proposal.title,
    type: proposal.type ?? "task",
    visibility: proposal.visibility ?? "workspace",
  }, actor);
  return { id: activity.id, created: true };
}

async function recordCaseEvent(database: typeof db, workspaceId: string, caseId: string, type: string, actorMembershipId: string | null, idempotencyKey: string | null, data: Record<string, unknown>) {
  await database.insert(reconciliationCaseEvents).values({ workspaceId, caseId, type, actorMembershipId, idempotencyKey, data }).onConflictDoNothing();
}

async function requireCase(database: typeof db, workspaceId: string, caseId: string) {
  const [row] = await database.select().from(reconciliationCases).where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.id, caseId))).limit(1);
  if (!row) throw notFound("reconciliation_case_not_found");
  return row;
}

export async function resolveReconciliationActor(database: typeof db, workspaceId: string, permissions: string[]) {
  const [pipeline] = await database.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.isDefault, true), isNull(pipelines.archivedAt))).limit(1);
  const ownerId = pipeline?.ownerMembershipId ?? pipeline?.createdByMembershipId;
  const rows = await database.select().from(workspaceMemberships).where(and(eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt))).limit(100);
  const ordered = ownerId ? [...rows.filter((row) => row.id === ownerId), ...rows.filter((row) => row.id !== ownerId)] : rows;
  for (const membership of ordered) {
    const access = await resolveMembershipPermissions(database, membership.id);
    if (access?.membership.workspaceId === workspaceId && permissions.every((permission) => hasPermission(access.permissions, permission))) return { membershipId: membership.id, userId: membership.userId, workspaceId };
  }
  return undefined;
}

async function assertProposalPermissions(database: typeof db, actor: Actor, proposal: ReconciliationProposal) {
  const access = await resolveMembershipPermissions(database, actor.membershipId);
  if (!access || access.membership.workspaceId !== actor.workspaceId) throw forbidden("permission_denied");
  for (const permission of permissionsForProposal(proposal)) if (!hasPermission(access.permissions, permission)) throw forbidden("permission_denied");
}

function permissionsForProposal(proposal: ReconciliationProposal): string[] {
  switch (proposal.action) {
    case "create_contact":
      return ["contacts.create.workspace"];
    case "link_identity":
      return ["contacts.update.workspace"];
    case "create_contact_and_lead":
      return ["contacts.create.workspace", "leads.create.workspace"];
    case "create_lead":
      return ["leads.create.workspace"];
    case "create_activity":
    case "flag_lead_review":
      return ["activities.create.workspace"];
    case "set_activity_due_date":
    case "assign_activity":
      return ["activities.update.workspace"];
    case "set_work_request_due_date":
      return ["work_requests.update.workspace"];
    case "merge_contacts":
      return ["contacts.update.workspace", "leads.update.workspace"];
    case "merge_leads":
      return ["leads.update.workspace", "leads.move.workspace"];
    case "complete_activity":
      return ["activities.complete.workspace"];
    case "complete_work_request":
      return ["work_requests.complete.workspace"];
    case "manual_review":
    case "dismiss":
      return ["reconciliation.apply.workspace"];
    default:
      return ["reconciliation.apply.workspace"];
  }
}

function isSafeAutomaticAction(proposal: ReconciliationProposal | Record<string, unknown>) {
  return ["set_activity_due_date", "assign_activity", "set_work_request_due_date", "link_identity"].includes(String((proposal as { action?: string }).action ?? ""));
}

function caseView(row: CaseRow) {
  return {
    id: row.id,
    provider: row.provider,
    caseType: row.caseType,
    entityType: row.entityType,
    entityId: row.entityId,
    externalEntityId: row.externalEntityId,
    contactId: row.contactId,
    leadId: row.leadId,
    activityId: row.activityId,
    workRequestId: row.workRequestId,
    status: row.status,
    statusReason: row.statusReason,
    severity: row.severity,
    caseClass: row.caseClass,
    classification: row.classification,
    objective: row.objective,
    priority: row.priority,
    ownerMembershipId: row.ownerMembershipId,
    dueAt: row.dueAt?.toISOString() ?? null,
    lastEvidenceAt: row.lastEvidenceAt?.toISOString() ?? null,
    supersededByCaseId: row.supersededByCaseId,
    ruleVersion: row.ruleVersion,
    confidence: row.confidence,
    title: row.title,
    summary: row.summary,
    evidence: row.evidence,
    conflicts: row.conflicts,
    proposal: row.proposal,
    automationMode: row.automationMode,
    version: row.version,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    reviewedByMembershipId: row.reviewedByMembershipId,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    appliedAt: row.appliedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function contactOperationalTimeline(database: typeof db, workspaceId: string, contactId: string, limit = 200) {
  const [contact] = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId))).limit(1);
  if (!contact) throw notFound("contact_not_found");
  const [leadRows, activityRows, requestRows, conversationRows, messageRows, callRows, serviceRows, caseRows, auditRows] = await Promise.all([
    database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), or(eq(leads.primaryContactId, contactId), sql`exists (select 1 from lead_contact_links lcl where lcl.lead_id=${leads.id} and lcl.contact_id=${contactId})`))).orderBy(desc(leads.updatedAt)).limit(100),
    database.select().from(activities).where(and(eq(activities.workspaceId, workspaceId), eq(activities.contactId, contactId))).orderBy(desc(activities.createdAt)).limit(100),
    database.select().from(workRequests).where(and(eq(workRequests.workspaceId, workspaceId), eq(workRequests.contactId, contactId))).orderBy(desc(workRequests.createdAt)).limit(100),
    database.select().from(communicationConversations).where(and(eq(communicationConversations.workspaceId, workspaceId), eq(communicationConversations.contactId, contactId))).orderBy(desc(communicationConversations.lastActivityAt)).limit(100),
    database.select().from(communicationMessages).where(and(eq(communicationMessages.workspaceId, workspaceId), eq(communicationMessages.contactId, contactId))).orderBy(desc(communicationMessages.sentAt)).limit(100),
    database.select().from(communicationCalls).where(and(eq(communicationCalls.workspaceId, workspaceId), eq(communicationCalls.contactId, contactId))).orderBy(desc(communicationCalls.startedAt)).limit(100),
    database.select().from(crmServices).where(and(eq(crmServices.workspaceId, workspaceId), eq(crmServices.contactId, contactId))).orderBy(desc(crmServices.scheduledAt)).limit(100),
    database.select().from(reconciliationCases).where(and(eq(reconciliationCases.workspaceId, workspaceId), eq(reconciliationCases.contactId, contactId))).orderBy(desc(reconciliationCases.updatedAt)).limit(100),
    database.select().from(auditLogs).where(and(eq(auditLogs.workspaceId, workspaceId), eq(auditLogs.resourceType, "contact"), eq(auditLogs.resourceId, contactId))).orderBy(desc(auditLogs.createdAt)).limit(100),
  ]);
  const leadIds = new Set(leadRows.map((lead) => lead.id));
  const items = [
    ...leadRows.map((lead) => ({ type: "lead", id: lead.id, at: lead.updatedAt.toISOString(), title: lead.title, source: lead.source, state: lead.status, metadata: { stageId: lead.stageId, pipelineId: lead.pipelineId, recordKind: lead.recordKind, valueAmount: lead.valueAmount, valueCurrency: lead.valueCurrency } })),
    ...activityRows.map((activity) => ({ type: "activity", id: activity.id, at: (activity.completedAt ?? activity.dueAt ?? activity.createdAt).toISOString(), title: activity.title, source: "crm", state: activity.status, metadata: { type: activity.type, priority: activity.priority, dueAt: activity.dueAt?.toISOString() ?? null, leadId: activity.leadId } })),
    ...requestRows.map((request) => ({ type: "work_request", id: request.id, at: (request.completedAt ?? request.dueDate ?? request.createdAt).toISOString(), title: request.title, source: "crm", state: request.status, metadata: { priority: request.priority, dueDate: request.dueDate?.toISOString() ?? null, relatedProjectRef: request.relatedProjectRef } })),
    ...conversationRows.map((conversation) => ({ type: "conversation", id: conversation.id, at: (conversation.lastActivityAt ?? conversation.createdAt).toISOString(), title: conversation.title ?? `Conversa ${conversation.provider}`, source: conversation.provider, state: conversation.status, metadata: { externalId: conversation.externalId, leadId: conversation.leadId } })),
    ...messageRows.map((message) => ({ type: "message", id: message.id, at: (message.sentAt ?? message.receivedAt ?? message.createdAt).toISOString(), title: `${message.direction} ${message.provider}`, source: message.provider, state: message.status, metadata: { conversationId: message.conversationId, fromAddress: message.fromAddress } })),
    ...callRows.map((call) => ({ type: "call", id: call.id, at: (call.startedAt ?? call.createdAt).toISOString(), title: `LigaÃ§Ã£o ${call.direction}`, source: call.provider, state: call.status, metadata: { durationSeconds: call.durationSeconds, conversationId: call.conversationId } })),
    ...serviceRows.map((service) => ({ type: "service", id: service.id, at: (service.completedAt ?? service.scheduledAt ?? service.createdAt).toISOString(), title: service.title, source: service.provider, state: service.status, metadata: { externalId: service.externalId, jobExternalId: service.jobExternalId, leadId: service.leadId } })),
    ...caseRows.map((row) => ({ type: "reconciliation_case", id: row.id, at: row.updatedAt.toISOString(), title: row.title, source: row.provider, state: row.status, metadata: { caseType: row.caseType, severity: row.severity, leadId: row.leadId } })),
    ...auditRows.map((row) => ({ type: "audit", id: row.id, at: row.createdAt.toISOString(), title: row.action, source: "crm", state: "recorded", metadata: { resourceType: row.resourceType, resourceId: row.resourceId } })),
  ].sort((left, right) => right.at.localeCompare(left.at)).slice(0, limit);
  return { contact: { id: contact.id, fullName: contact.fullName, primaryEmail: contact.primaryEmail, primaryPhone: contact.primaryPhone }, leadIds: [...leadIds], items };
}
