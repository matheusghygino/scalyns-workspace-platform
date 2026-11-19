import { contacts, connectorConfigs, crmServices, leads, leadContactLinks, lifecycleConfigs, pipelineStages, pipelines, seedNativePipelines, workspaceMemberships, type db } from "@scalyns/db";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { badRequest } from "../../shared/http/errors.js";
import { hasPermission, resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { createLead, moveLead, updateLead } from "../pipelines/pipeline.service.js";
import { collectContactServiceEvents, integrationLinkedContactIds } from "./lifecycle.events.js";
import { classifyLifecycle, computeLifecycleFacts, defaultLifecycleConfig, type LifecycleConfig } from "./lifecycle.model.js";
import { refreshServiceSummaries } from "../services/service-history.service.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };

export async function getLifecycleConfig(database: typeof db, workspaceId: string): Promise<LifecycleConfig> {
  const [row] = await database.select().from(lifecycleConfigs).where(eq(lifecycleConfigs.workspaceId, workspaceId)).limit(1);
  if (!row) return { ...defaultLifecycleConfig };
  return {
    inactiveDays: intValue(row.inactiveDays, defaultLifecycleConfig.inactiveDays),
    cadenceToleranceDays: intValue(row.cadenceToleranceDays, defaultLifecycleConfig.cadenceToleranceDays),
    recurringIntervalMinDays: intValue(row.thresholds?.recurringIntervalMinDays, defaultLifecycleConfig.recurringIntervalMinDays),
    recurringIntervalMaxDays: intValue(row.thresholds?.recurringIntervalMaxDays, defaultLifecycleConfig.recurringIntervalMaxDays),
  };
}

export async function updateLifecycleConfig(database: typeof db, workspaceId: string, input: Partial<LifecycleConfig>): Promise<LifecycleConfig> {
  const current = await getLifecycleConfig(database, workspaceId);
  const next = { ...current, ...sanitizeConfig(input) };
  await database.insert(lifecycleConfigs).values({
    workspaceId,
    inactiveDays: String(next.inactiveDays),
    cadenceToleranceDays: String(next.cadenceToleranceDays),
    thresholds: { recurringIntervalMinDays: next.recurringIntervalMinDays, recurringIntervalMaxDays: next.recurringIntervalMaxDays },
    updatedAt: new Date(),
  }).onConflictDoUpdate({ target: lifecycleConfigs.workspaceId, set: { inactiveDays: String(next.inactiveDays), cadenceToleranceDays: String(next.cadenceToleranceDays), thresholds: { recurringIntervalMinDays: next.recurringIntervalMinDays, recurringIntervalMaxDays: next.recurringIntervalMaxDays }, updatedAt: new Date() } });
  return next;
}

/** Reclassify integration-linked contacts into the native portfolio pipelines, preserving Sales opportunities. */
export async function reconcileCustomerLifecycle(database: typeof db, workspaceId: string, actor: Actor) {
  await seedNativePipelines(database, workspaceId, actor.membershipId);
  const config = await getLifecycleConfig(database, workspaceId);
  const [salesPipeline, followUpPipeline, reEngagementPipeline] = await Promise.all([
    pipelineByKey(database, workspaceId, "sales"),
    pipelineByKey(database, workspaceId, "follow_up"),
    pipelineByKey(database, workspaceId, "re_engagement"),
  ]);
  const stageByKey = async (pipelineId: string) => {
    const stages = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipelineId), isNull(pipelineStages.archivedAt))).orderBy(pipelineStages.order);
    return new Map(stages.map((stage) => [stage.key, stage]));
  };
  const [followUpStages, reEngagementStages, salesStages] = await Promise.all([stageByKey(followUpPipeline.id), stageByKey(reEngagementPipeline.id), stageByKey(salesPipeline.id)]);

  const contactIds = await integrationLinkedContactIds(database, workspaceId);
  let customersCreated = 0;
  let customersMoved = 0;
  let titlesEnriched = 0;

  for (const contactId of contactIds) {
    const [contact] = await database.select().from(contacts).where(and(eq(contacts.id, contactId), eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))).limit(1);
    if (!contact) continue;
    const events = await collectContactServiceEvents(database, workspaceId, contactId);
    const facts = computeLifecycleFacts(events, new Date(), config);
    const [completed] = await database.select({ count: sql<number>`count(*)::int` }).from(crmServices).where(and(eq(crmServices.workspaceId, workspaceId), eq(crmServices.contactId, contactId), eq(crmServices.status, "completed"), eq(crmServices.countsAsService, true)));
    facts.serviceCount = Math.max(facts.serviceCount, completed?.count ?? 0); facts.isClient = facts.serviceCount > 0;
    const decision = classifyLifecycle(facts);
    if (decision.pipelineKey === "sales") continue;

    const contactName = contact.fullName || [contact.firstName, contact.lastName].filter(Boolean).join(" ") || undefined;
    const cardPipeline = decision.pipelineKey === "re_engagement" ? reEngagementPipeline : followUpPipeline;
    const cardStages = decision.pipelineKey === "re_engagement" ? reEngagementStages : followUpStages;
    const stage = cardStages.get(decision.stageKey) ?? cardStages.get(decision.pipelineKey === "re_engagement" ? "eligible" : "active")!;

    const existing = await findCustomerCard(database, workspaceId, [followUpPipeline.id, reEngagementPipeline.id], contactId);
    const [origin] = await database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), eq(leads.primaryContactId, contactId), eq(leads.recordKind, "opportunity"), sql`coalesce(${leads.commercialStatus},${leads.status})='won'`, isNull(leads.archivedAt))).orderBy(asc(leads.commercialClosedAt), asc(leads.createdAt)).limit(1);
    const fields = { ...existing?.customFields, lifecycleFirstServiceAt: facts.firstServiceAt, lifecycleLastServiceAt: facts.lastServiceAt, lifecycleNextServiceAt: facts.nextServiceAt, lifecycleLastContactAt: facts.lastContactAt, lifecycleServiceCount: facts.serviceCount, lifecycleRecurring: facts.recurring, lifecycleCompletedValue: facts.completedValue, lifecycleCurrency: facts.currency, lifecycleSource: "native" };
    if (!existing) {
      await createLead(database, {
        title: contactName ?? (contact.primaryPhone ? `Customer ${contact.primaryPhone}` : "Customer"),
        pipelineId: cardPipeline.id, stageId: stage.id, source: "Lifecycle", customFields: fields, tags: [`lifecycle:${decision.pipelineKey}`],
        primaryContactId: contactId, contactLinks: [{ contactId, role: "primary" }], valueAmount: origin?.commercialValueAmount ?? origin?.valueAmount ?? undefined, valueCurrency: origin?.valueCurrency ?? facts.currency ?? "BRL",
      }, actor, { emitAutomationEvents: false, recordKind: "customer", originOpportunityId: origin?.id, closedAt: facts.firstServiceAt ? new Date(facts.firstServiceAt) : undefined });
      customersCreated += 1;
    } else {
      if (!existing.originOpportunityId && origin) await database.update(leads).set({ originOpportunityId: origin.id }).where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, existing.id)));
      const title = contactName && isPhoneTitle(existing.title) ? contactName : existing.title;
      if (JSON.stringify(existing.customFields) !== JSON.stringify(fields) || title !== existing.title) {
        await updateLead(database, existing.id, { customFields: fields, title }, { ...actor, scope: "workspace" }, { emitAutomationEvents: false });
      }
      if (existing.status !== "lost" && (existing.pipelineId !== cardPipeline.id || existing.stageId !== stage.id)) {
        await moveLead(database, existing.id, { pipelineId: cardPipeline.id, stageId: stage.id }, { ...actor, scope: "workspace" }, { emitAutomationEvents: false, runPostMoveEffects: false });
        customersMoved += 1;
      }
    }

    if (contactName) {
      const salesCards = await database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), eq(leads.pipelineId, salesPipeline.id), eq(leads.primaryContactId, contactId), isNull(leads.archivedAt))).limit(20);
      const openSalesCards = salesCards.filter((card) => card.status === "open" && card.recordKind === "opportunity");
      const firstSalesStage = [...salesStages.values()].sort((a, b) => a.order - b.order).find((stage) => stage.type === "open");
      const wonSalesStage = [...salesStages.values()].find((stage) => stage.type === "won");
      // A client who already completed a service must not remain as a new Sales opportunity.
      // Cards already in a review stage are left for the human "Job completed -> Done" step.
      if (firstSalesStage && wonSalesStage && facts.firstServiceAt) {
        for (const card of openSalesCards) {
          if (card.stageId !== firstSalesStage.id) continue;
          await moveLead(database, card.id, { stageId: wonSalesStage.id }, { ...actor, scope: "workspace" }, { occurredAt: new Date(facts.firstServiceAt), emitAutomationEvents: false, runPostMoveEffects: false });
          customersMoved += 1;
        }
      }
      for (const lead of salesCards) if (isPhoneTitle(lead.title)) { await updateLead(database, lead.id, { title: contactName }, { ...actor, scope: "workspace" }, { emitAutomationEvents: false }); titlesEnriched += 1; }
    }
  }

  await refreshServiceSummaries(database, workspaceId);
  return { contactsChecked: contactIds.length, customersCreated, customersMoved, titlesEnriched, config };
}

async function pipelineByKey(database: typeof db, workspaceId: string, key: string) {
  const [pipeline] = await database.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.key, key), isNull(pipelines.archivedAt))).limit(1);
  if (!pipeline) throw badRequest(`native_pipeline_missing:${key}`);
  return pipeline;
}

async function findCustomerCard(database: typeof db, workspaceId: string, pipelineIds: string[], contactId: string) {
  const byPrimary = await database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), eq(leads.primaryContactId, contactId), eq(leads.recordKind, "customer"), isNull(leads.archivedAt)));
  const match = byPrimary.find((lead) => pipelineIds.includes(lead.pipelineId));
  if (match) return match;
  const linked = await database.select().from(leadContactLinks).where(eq(leadContactLinks.contactId, contactId));
  const linkedIds = linked.map((link) => link.leadId);
  if (!linkedIds.length) return undefined;
  const rows = linkedIds.length ? await database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), eq(leads.recordKind, "customer"), inArray(leads.id, linkedIds), isNull(leads.archivedAt))) : [];
  return rows.find((lead) => pipelineIds.includes(lead.pipelineId) && linkedIds.includes(lead.id));
}

function isPhoneTitle(value: string | null) {
  if (!value) return true;
  const digits = value.replace(/[^0-9+]/g, "");
  return /^\+?\d{7,}$/.test(digits) || value.toLowerCase().startsWith("cliente ") || value.toLowerCase().startsWith("customer ");
}

/** Periodic worker entry point: reclassify integration-linked contacts for active Quo/Jobber workspaces. */
export async function reconcileDueLifecycle(database: typeof db, options: { batchSize: number }) {
  const active = and(eq(connectorConfigs.enabled, true), eq(connectorConfigs.status, "connected"), inArray(connectorConfigs.connectorKey, ["jobber", "quo"]));
  const [total] = await database.select({ count: sql<number>`count(distinct ${connectorConfigs.workspaceId})::int` }).from(connectorConfigs).where(active);
  const workspaceCount = Number(total?.count ?? 0);
  // Rotate the starting window so large deployments are covered over successive worker runs.
  const offset = workspaceCount > options.batchSize ? (Math.floor(Date.now() / 60_000) % workspaceCount) : 0;
  const configs = await database.select({ workspaceId: connectorConfigs.workspaceId }).from(connectorConfigs).where(active)
    .groupBy(connectorConfigs.workspaceId).orderBy(asc(connectorConfigs.workspaceId)).limit(options.batchSize).offset(offset);
  let processed = 0;
  for (const row of configs) {
    const actor = await resolveLifecycleActor(database, row.workspaceId);
    if (!actor) continue;
    try {
      await reconcileCustomerLifecycle(database, row.workspaceId, actor);
      processed += 1;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("native_pipeline_missing")) continue;
      throw error;
    }
  }
  return { processed };
}

export async function resolveLifecycleActor(database: typeof db, workspaceId: string): Promise<{ workspaceId: string; membershipId: string; userId: string } | undefined> {
  const [pipeline] = await database.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.isDefault, true), isNull(pipelines.archivedAt))).limit(1);
  const ownerId = pipeline?.ownerMembershipId ?? pipeline?.createdByMembershipId;
  const memberships = await database.select().from(workspaceMemberships).where(and(eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt))).limit(100);
  const preferred = memberships.find((membership) => membership.id === ownerId);
  for (const membership of [...(preferred ? [preferred] : []), ...memberships]) {
    const access = await resolveMembershipPermissions(database, membership.id);
    if (access?.membership.workspaceId === workspaceId && hasPermission(access.permissions, "integrations.manage.workspace") && hasPermission(access.permissions, "leads.create.workspace") && hasPermission(access.permissions, "leads.move.workspace")) {
      return { workspaceId, membershipId: membership.id, userId: membership.userId };
    }
  }
  return undefined;
}

function intValue(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallback;
}

function sanitizeConfig(input: Partial<LifecycleConfig>): Partial<LifecycleConfig> {
  const result: Partial<LifecycleConfig> = {};
  if (input.inactiveDays !== undefined) result.inactiveDays = Math.max(1, Math.round(input.inactiveDays));
  if (input.cadenceToleranceDays !== undefined) result.cadenceToleranceDays = Math.max(0, Math.round(input.cadenceToleranceDays));
  if (input.recurringIntervalMinDays !== undefined) result.recurringIntervalMinDays = Math.max(1, Math.round(input.recurringIntervalMinDays));
  if (input.recurringIntervalMaxDays !== undefined) result.recurringIntervalMaxDays = Math.max(1, Math.round(input.recurringIntervalMaxDays));
  return result;
}
