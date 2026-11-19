import { and, asc, eq, exists, inArray, isNull, or, sql } from "drizzle-orm";
import {
  aiReconciliationItems,
  aiReconciliationRuns,
  aiRules,
  communicationConversationParticipants,
  communicationConversations,
  communicationCalls,
  communicationMessages,
  contactPhones,
  contacts,
  leadContactLinks,
  leads,
  pipelines,
  pipelineStages,
  type db,
} from "@scalyns/db";
import type { ApiEnv } from "../../shared/env.js";
import type { Logger } from "../../shared/logger.js";
import {
  finishIntegrationJob,
  withIntegrationLease,
  type ClaimedIntegrationJob,
} from "../integrations/integration.queue.js";
import type { IntegrationExecution } from "../integrations/integration.execution.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { aiConfigSchema, aiPromptVersion } from "./ai.validators.js";
import { aiRuleConnections } from "./ai.policy.js";
import { enqueueAiAnalysis } from "./ai.service.js";
import { reconcileCustomerLifecycle } from "../lifecycle/lifecycle.service.js";
import { createContact } from "../contacts/contacts.service.js";
import { createLead } from "../pipelines/pipeline.service.js";
import { syncQuoCommunications } from "../communications/communication.service.js";
import { startOfYesterday } from "./ai.window.js";

/** Daily reconciliation is a durable fan-out boundary. Each conversation remains independently reviewable. */
export async function executeAiReconciliationJob(
  database: typeof db,
  env: ApiEnv,
  logger: Logger,
  claimed: ClaimedIntegrationJob,
) {
  try {
    const [run] = await database
      .select()
      .from(aiReconciliationRuns)
      .where(
        and(
          eq(aiReconciliationRuns.workspaceId, claimed.job.workspaceId),
          eq(aiReconciliationRuns.jobId, claimed.job.id),
        ),
      )
      .limit(1);
    if (!run) throw new Error("ai_reconciliation_run_not_found");
    if (run.state === "canceled") {
      await finishIntegrationJob(database, claimed, {
        state: "dead",
        attemptState: "failed",
        code: "ai_reconciliation_canceled",
      });
      return;
    }
    if (claimed.job.failures >= claimed.job.maxFailures) {
      await finishIntegrationJob(database, claimed, {
        state: "dead",
        attemptState: "failed",
        code: "ai_reconciliation_retry_exhausted",
      });
      return;
    }
    const [rule] = await database
      .select()
      .from(aiRules)
      .where(and(eq(aiRules.workspaceId, run.workspaceId), eq(aiRules.id, run.ruleId)))
      .limit(1);
    if (!rule) throw new Error("ai_rule_not_found");
    const principal = await resolveMembershipPermissions(database, rule.runAsMembershipId);
    if (!principal || principal.membership.workspaceId !== run.workspaceId)
      throw new Error("permission_denied");
    const config = aiConfigSchema.parse(rule.config);
    const [rulePipeline] = await database.select({ purpose: pipelines.purpose }).from(pipelines).where(and(eq(pipelines.workspaceId, run.workspaceId), eq(pipelines.id, rule.pipelineId))).limit(1);
    if (!rulePipeline) throw new Error("ai_pipeline_not_found");
    const { connection, source } = await aiRuleConnections(database, rule, "analyze");
    // The run is visible as running while Quo is refreshed. Without this, a long
    // reconciliation sync looks indefinitely queued in the monitoring panel.
    await withIntegrationLease(database, claimed, async (tx) => {
      await tx
        .update(aiReconciliationRuns)
        .set({ state: "running", startedAt: new Date() })
        .where(
          and(
            eq(aiReconciliationRuns.id, run.id),
            eq(aiReconciliationRuns.state, "pending"),
          ),
        );
    });
    // Refresh every configured Quo number before selecting the daily analysis window.
    // The execution hooks renew the job lease between pages; a full Quo pass can
    // legitimately exceed the 120s integration lease.
    const execution: IntegrationExecution = {
      jobId: claimed.job.id,
      attempt: claimed.job.attempts,
      completedEntities: [],
      beforeNetwork: () => withIntegrationLease(database, claimed, async () => undefined),
      persist: (operation) => withIntegrationLease(database, claimed, operation),
      effect: (operation) => withIntegrationLease(database, claimed, operation),
    };
    const freshEnough =
      source.lastSyncAt && Date.now() - source.lastSyncAt.getTime() < 120_000;
    if (!freshEnough) {
      try {
        await syncQuoCommunications(
          database,
          { connectorConfigId: rule.sourceConnectionId, contactsPages: 2, limit: 50 },
          {
            logger,
            correlationId: claimed.job.correlationId,
            membershipId: principal.membership.id,
            secretsEncryptionKey: env.secretsEncryptionKey,
            userId: principal.membership.userId,
            workspaceId: run.workspaceId,
          },
          execution,
        );
      } catch (error) {
        // The scheduled Quo lane may already be refreshing the same connection.
        // Reconciliation can safely use the current snapshot instead of failing.
        if (!(error instanceof Error && error.message === "quo_sync_already_running")) throw error;
        logger.info(`AI reconciliation ${run.id}: using current Quo snapshot`);
      }
    }
    const windowStart = run.windowStart ?? startOfYesterday(config.reconciliation.timezone, run.createdAt);
    const windowEnd = run.windowEnd ?? undefined;
    const messageActivity = exists(
      database
        .select({ id: communicationMessages.id })
        .from(communicationMessages)
        .where(
          and(
            eq(communicationMessages.workspaceId, run.workspaceId),
            eq(communicationMessages.conversationId, communicationConversations.id),
            eq(communicationMessages.connectorConfigId, rule.sourceConnectionId),
            sql`coalesce(${communicationMessages.sentAt}, ${communicationMessages.receivedAt}, ${communicationMessages.createdAt}) >= ${windowStart}`,
            windowEnd
              ? sql`coalesce(${communicationMessages.sentAt}, ${communicationMessages.receivedAt}, ${communicationMessages.createdAt}) < ${windowEnd}`
              : undefined,
          ),
        ),
    );
    const callActivity = exists(
      database
        .select({ id: communicationCalls.id })
        .from(communicationCalls)
        .where(
          and(
            eq(communicationCalls.workspaceId, run.workspaceId),
            eq(communicationCalls.conversationId, communicationConversations.id),
            eq(communicationCalls.connectorConfigId, rule.sourceConnectionId),
            sql`coalesce(${communicationCalls.startedAt}, ${communicationCalls.createdAt}) >= ${windowStart}`,
            windowEnd
              ? sql`coalesce(${communicationCalls.startedAt}, ${communicationCalls.createdAt}) < ${windowEnd}`
              : undefined,
          ),
        ),
    );
    const activity = [
      ...(config.sources.includes("sms") ? [messageActivity] : []),
      ...(config.sources.includes("calls") ? [callActivity] : []),
    ];
    const conversations = await database
      .select()
      .from(communicationConversations)
      .where(
        and(
          eq(communicationConversations.workspaceId, run.workspaceId),
          eq(communicationConversations.connectorConfigId, rule.sourceConnectionId),
          inArray(communicationConversations.channelId, config.channelIds),
          isNull(communicationConversations.archivedAt),
          or(...activity),
        ),
      )
      .limit(500);
    await withIntegrationLease(database, claimed, async (tx) => {
      await tx
        .update(aiReconciliationRuns)
        .set({ state: "running", totalItems: conversations.length, startedAt: new Date() })
        .where(and(eq(aiReconciliationRuns.id, run.id), eq(aiReconciliationRuns.state, "running")));
    });
    let queued = 0;
    for (const [index, candidate] of conversations.entries()) {
      if (index % 10 === 0) {
        const [current] = await database
          .select({ state: aiReconciliationRuns.state })
          .from(aiReconciliationRuns)
          .where(eq(aiReconciliationRuns.id, run.id))
          .limit(1);
        if (current?.state === "canceled") break;
      }
      const conversation = await ensureConversationBinding(database, candidate, {
        rule,
        config,
        pipelinePurpose: rulePipeline.purpose,
        workspaceId: run.workspaceId,
        membershipId: principal.membership.id,
        userId: principal.membership.userId,
      });
      if (!conversation) continue;
      const fingerprint = `${conversation.id}:${conversation.lastActivityAt?.toISOString() ?? "none"}`;
      const [item] = await database
        .insert(aiReconciliationItems)
        .values({
          workspaceId: run.workspaceId,
          runId: run.id,
          conversationId: conversation.id,
          contactId: conversation.contactId,
          leadId: conversation.leadId,
          fingerprint,
          state: "pending",
        })
        .onConflictDoNothing()
        .returning();
      if (!item || !conversation.leadId) continue;
      try {
        const result = await enqueueAiAnalysis(
          database,
          {
            ruleId: rule.id,
            leadId: conversation.leadId,
            conversationId: conversation.id,
            trigger: "reconciliation",
            requestId: `reconciliation:${run.id}:${item.id}`,
            sourceWindow: windowEnd ? { start: windowStart, end: windowEnd } : undefined,
          },
          {
            workspaceId: run.workspaceId,
            membershipId: principal.membership.id,
            userId: principal.membership.userId,
          },
        );
        await database
          .update(aiReconciliationItems)
          .set({ analysisId: result.analysisId, updatedAt: new Date() })
          .where(eq(aiReconciliationItems.id, item.id));
        if (!result.coalesced) queued++;
      } catch (error) {
        await database
          .update(aiReconciliationItems)
          .set({
            state: "failed",
            errorCode: error instanceof Error ? error.message : "ai_reconciliation_item_failed",
            updatedAt: new Date(),
          })
          .where(eq(aiReconciliationItems.id, item.id));
      }
    }
    await withIntegrationLease(database, claimed, async (tx) => {
      await tx
        .update(aiReconciliationRuns)
        .set({
          state: "completed",
          processedItems: queued,
          completedAt: new Date(),
          summary: { queued, promptVersion: aiPromptVersion, provider: connection.connectorKey, windowStart: windowStart.toISOString(), windowEnd: windowEnd?.toISOString() ?? null },
        })
        .where(and(eq(aiReconciliationRuns.id, run.id), eq(aiReconciliationRuns.state, "running")));
      await createAuditLog(tx, {
        action: "ai.reconciliation.dispatched",
        workspaceId: run.workspaceId,
        actorMembershipId: principal.membership.id,
        actorUserId: principal.membership.userId,
        resourceType: "ai_reconciliation_run",
        resourceId: run.id,
        metadata: { queued, total: conversations.length, windowEnd: windowEnd?.toISOString() ?? null, windowStart: windowStart.toISOString() },
      });
    });
    await finishIntegrationJob(database, claimed, {
      state: "succeeded",
      attemptState: "succeeded",
      result: { queued, total: conversations.length },
    });
    // Reclassify newly created/updated conversations immediately; the analyses still run asynchronously.
    try {
      await reconcileCustomerLifecycle(database, run.workspaceId, { workspaceId: run.workspaceId, membershipId: principal.membership.id, userId: principal.membership.userId });
    } catch { /* lifecycle must not fail the reconciliation dispatch */ }
  } catch (error) {
    if (error instanceof Error && error.message === "integration_lease_lost") return;
    const code =
      error instanceof Error && /^(ai_|permission_|integration_)/.test(error.message)
        ? error.message
        : "ai_reconciliation_failed";
    await finishIntegrationJob(database, claimed, {
      state: "retry",
      attemptState: "failed",
      code,
      failure: true,
      delayMs: 30_000,
    });
    logger.error(`AI reconciliation job ${claimed.job.id}: ${code}`);
  }
}

type ReconciliationActor = { workspaceId: string; membershipId: string; userId: string };

async function ensureConversationBinding(
  database: typeof db,
  conversation: typeof communicationConversations.$inferSelect,
  input: {
    rule: typeof aiRules.$inferSelect;
    config: ReturnType<typeof aiConfigSchema.parse>;
    pipelinePurpose: "sales" | "customers" | "reactivation";
    workspaceId: string;
    membershipId: string;
    userId: string;
  },
) {
  if (conversation.leadId) {
    const [linked] = await database.select({ pipelineId: leads.pipelineId, status: leads.status }).from(leads).where(and(eq(leads.workspaceId, input.workspaceId), eq(leads.id, conversation.leadId), isNull(leads.archivedAt))).limit(1);
    if (!linked || linked.pipelineId !== input.rule.pipelineId || ["lost", "archived"].includes(linked.status)) return null;
    if (conversation.contactId) return conversation;
  }
  const participantRows = await database
    .select()
    .from(communicationConversationParticipants)
    .where(
      and(
        eq(communicationConversationParticipants.workspaceId, input.workspaceId),
        eq(communicationConversationParticipants.conversationId, conversation.id),
      ),
    );
  const phones = [
    ...(conversation.participants ?? []).map((participant) => participant.phone),
    ...participantRows.map((participant) => participant.address),
  ].filter((phone): phone is string => Boolean(phone && normalizePhone(phone).length >= 7));
  const normalizedPhones = [...new Set(phones.map(normalizePhone))];
  if (!normalizedPhones.length) return conversation.leadId ? conversation : null;
  const phoneRows = await database
    .select({ contact: contacts, phone: contactPhones.phone })
    .from(contactPhones)
    .innerJoin(contacts, eq(contacts.id, contactPhones.contactId))
    .where(and(eq(contacts.workspaceId, input.workspaceId), isNull(contacts.archivedAt)));
  const contact = phoneRows.find((row) =>
    normalizedPhones.includes(normalizePhone(row.phone)),
  )?.contact;
  let contactId = conversation.contactId ?? contact?.id;
  if (!contactId && input.config.reconciliation.createMissingLeads) {
    const participantName = participantRows.find((participant) => participant.displayName && !samePhone(participant.displayName, phones[0]))?.displayName;
    const label =
      participantName ??
      (conversation.title && !samePhone(conversation.title, phones[0]) ? conversation.title : undefined) ??
      `Cliente ${phones[0]}`;
    const created = await createContact(
      database,
      {
        addresses: [],
        customFields: {},
        emails: [],
        firstName: label,
        forced: true,
        fullName: label,
        lastName: undefined,
        phones: [{ phone: phones[0]!, isPrimary: true, label: "Quo" }],
        primaryPhone: phones[0],
        tags: [],
        type: "person",
      },
      actor(input),
    );
    if ("contact" in created && created.contact) contactId = created.contact.id;
  }
  if (!contactId) return null;
  let leadId = conversation.leadId;
  if (!leadId) {
    const [linked] = await database
      .select({ lead: leads })
      .from(leads)
      .where(
        and(
          eq(leads.workspaceId, input.workspaceId),
          eq(leads.pipelineId, input.rule.pipelineId),
          isNull(leads.archivedAt),
          input.pipelinePurpose === "sales" ? and(
            eq(leads.status, "open"),
            eq(leads.recordKind, "opportunity"),
            or(
              eq(leads.primaryContactId, contactId),
              exists(database.select({ id: leadContactLinks.leadId }).from(leadContactLinks).where(and(eq(leadContactLinks.contactId, contactId), eq(leadContactLinks.leadId, leads.id)))),
            ),
          ) : or(eq(leads.status, "open"), eq(leads.recordKind, "customer")),
        ),
      )
      .orderBy(asc(leads.createdAt))
      .limit(1);
    leadId = linked?.lead.id ?? null;
  }
  if (!leadId && input.pipelinePurpose !== "sales") {
    const [portfolio] = await database.select({ id: leads.id }).from(leads).where(and(eq(leads.workspaceId, input.workspaceId), eq(leads.primaryContactId, contactId), eq(leads.recordKind, "customer"), isNull(leads.archivedAt))).limit(1);
    if (portfolio) return null;
  }
  if (!leadId && input.config.reconciliation.createMissingLeads) {
    const [entry] = await database.select({ at: sql<string | null>`min(coalesce(${communicationMessages.receivedAt},${communicationMessages.sentAt},${communicationMessages.createdAt}))` }).from(communicationMessages).where(and(eq(communicationMessages.workspaceId, input.workspaceId), eq(communicationMessages.conversationId, conversation.id), eq(communicationMessages.direction, "inbound")));
    const acquiredAt = entry?.at ? new Date(entry.at) : null;
    const [stage] = await database
      .select()
      .from(pipelineStages)
      .where(
        and(
          eq(pipelineStages.workspaceId, input.workspaceId),
          eq(pipelineStages.pipelineId, input.rule.pipelineId),
          eq(pipelineStages.type, "open"),
          isNull(pipelineStages.archivedAt),
        ),
      )
      .orderBy(asc(pipelineStages.order))
      .limit(1);
    if (stage) {
      const created = await createLead(
        database,
        {
          contactLinks: [{ contactId, role: "primary" }],
          pipelineId: input.rule.pipelineId,
          primaryContactId: contactId,
          source: "Quo reconciliation",
          stageId: stage.id,
          tags: [],
          title: conversation.title ?? phones[0] ?? "Quo lead",
        },
        actor(input),
        input.pipelinePurpose === "sales" ? { acquiredAt, acquisitionDateSource: acquiredAt ? "quo_first_inbound" : "historical_date_unknown" } : { recordKind: "customer" },
      );
      leadId = created.lead.id;
    }
  }
  if (!leadId) return null;
  await database
    .update(communicationConversations)
    .set({
      contactId,
      leadId,
      leadLinkSource: "manual",
      updatedAt: new Date(),
    })
    .where(eq(communicationConversations.id, conversation.id));
  await database
    .update(communicationConversationParticipants)
    .set({ contactId, leadId, updatedAt: new Date() })
    .where(eq(communicationConversationParticipants.conversationId, conversation.id));
  await database
    .update(communicationMessages)
    .set({ contactId, leadId, updatedAt: new Date() })
    .where(eq(communicationMessages.conversationId, conversation.id));
  await database
    .update(communicationCalls)
    .set({ contactId, leadId, updatedAt: new Date() })
    .where(eq(communicationCalls.conversationId, conversation.id));
  return {
    ...conversation,
    contactId,
    leadId,
    leadLinkSource: "manual",
  };
}

function actor(input: ReconciliationActor) {
  return { workspaceId: input.workspaceId, membershipId: input.membershipId, userId: input.userId };
}
function normalizePhone(value: string) {
  return value.replace(/\D/g, "");
}

function samePhone(left?: string | null, right?: string | null) {
  return Boolean(left && right && normalizePhone(left) === normalizePhone(right));
}


