import { and, eq, isNull } from "drizzle-orm";
import { communicationChannels, emailAccounts, type db } from "@scalyns/db";
import { assistantCommands, assistantCommandNames, type AssistantActionPreview, type AssistantActionResult, type AssistantCommandName } from "@scalyns/api-contracts";
import { activityPermissionScope, type ActivityScope } from "../../shared/rbac/activity-scope.js";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { hasPermission } from "../../shared/rbac/permission-checks.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { createActivity, completeActivity, getActivity, updateActivity } from "../activities/activity.service.js";
import { createContact } from "../contacts/contacts.service.js";
import { createContactSchema } from "../contacts/contacts.validators.js";
import { getDailyReport, listDailyReports } from "../ai/ai.report-service.js";
import { reviewReportActions } from "../ai/ai.report-actions.js";
import { archiveAutomation, createAutomation, getAutomationDto, setAutomationStatus, updateAutomation, validateAutomationDefinition } from "../automations/automation.service.js";
import { automationDefinitionSchema, type AutomationDefinition } from "../automations/automation.definition.js";
import type { CreateAutomationInput } from "../automations/automation.validators.js";
import { createExpense, createInvoice, createOrder, createQuote, getCustomer } from "../erp/erp.service.js";
import { createExpenseSchema, createInvoiceSchema, createOrderSchema, createQuoteSchema } from "../erp/erp.validators.js";
import { archiveLead, archiveLeadBatch, archivePipeline, archiveStage, createLead, createLeadNote, createPipeline, createStage, getLead, getPipeline, previewLeadArchiveBatch, restoreLead, updateLead, updatePipeline, updateStage } from "../pipelines/pipeline.service.js";
import { archiveActivity, cancelActivity } from "../activities/activity.service.js";
import { findStageById } from "../pipelines/pipeline.repository.js";
import { createLeadSchema } from "../pipelines/pipeline.validators.js";
import { archiveTemplate, createCampaign, cancelCampaign, createTemplate, estimateCampaignRecipients, getCampaign, getTemplate, updateCampaign, updateTemplate } from "../email/email.service.js";
import { createCampaignSchema, createTemplateSchema, updateTemplateSchema } from "../email/email.validators.js";
import { emailTemplateHasUnsubscribe, sanitizeEmailHtml } from "../email/email.sanitize.js";
import { createSmsCampaign, cancelSmsCampaign, estimateSmsCampaignRecipients, getSmsCampaign, updateSmsCampaign } from "../sms-marketing/sms-marketing.service.js";
import { activateMarketingSequence, archiveMarketingSequence, cancelMarketingEnrollment, createMarketingSequence, enrollLeadInSequence, getMarketingSequence, pauseMarketingSequence, updateMarketingSequence, validateMarketingSequenceDraft, type SequenceDraft } from "../marketing-sequences/marketing-sequence.service.js";
import { createSequenceSchema, enrollmentCancelSchema, enrollmentCreateSchema, sequenceTargetSchema, updateSequenceSchema } from "../marketing-sequences/marketing-sequence.validators.js";
import { createSmsCampaignSchema } from "../sms-marketing/sms-marketing.validators.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { applyEligibleReconciliationCases, applyReconciliationCase, dismissReconciliationCase, getReconciliationCase, getReconciliationConfig, getReconciliationEffect, reclassifyReconciliationCases, revertReconciliationEffect, updateReconciliationConfig } from "../reconciliation/reconciliation.service.js";
import { requestReconciliationScan } from "../reconciliation/reconciliation.runs.js";
import { calculateDocumentTotals, FinancialError } from "@scalyns/erp-domain";

type Access = NonNullable<Awaited<ReturnType<typeof resolveMembershipPermissions>>>;
type Actor = { membershipId: string; userId: string; workspaceId: string };
type LeadScope = "self" | "team" | "workspace";
export interface PreparedAssistantCommand {
  input: Record<string, unknown>;
  preview: AssistantActionPreview;
  execute: (database: typeof db, access: Access) => Promise<AssistantActionResult>;
}

function leadScope(access: Access, action: "read" | "create" | "update" | "move" | "assign" | "archive"): LeadScope | null {
  return (["workspace", "team", "self"] as const).find((scope) => hasPermission(access.permissions, `leads.${action}.${scope}`)) ?? null;
}
function activityScope(access: Access, action: "read" | "update" | "complete" | "assign" | "delete"): ActivityScope | null { return activityPermissionScope(access, action); }
function canUseMemory(access: Access, name: AssistantCommandName): boolean {
  if (!access.appKeys.includes(assistantCommands[name].app)) return false;
  switch (name) {
    case "crm_prepare_contact_create":
      return hasPermission(access.permissions, "contacts.create.workspace");
    case "crm_prepare_lead_create":
      return leadScope(access, "create") !== null;
    case "crm_prepare_lead_note":
    case "crm_prepare_lead_update":
      return leadScope(access, "update") !== null;
    case "crm_prepare_activity_create":
      return hasPermission(access.permissions, "activities.create.workspace");
    case "crm_prepare_activity_update":
      return activityScope(access, "update") !== null;
    case "crm_prepare_activity_complete":
      return activityScope(access, "complete") !== null;
    case "crm_prepare_pipeline_create":
    case "crm_prepare_pipeline_update":
    case "crm_prepare_pipeline_archive":
    case "crm_prepare_stage_create":
    case "crm_prepare_stage_update":
    case "crm_prepare_stage_archive":
      return access.isAdmin;
    case "crm_prepare_email_campaign_draft":
    case "crm_prepare_email_campaign_update":
    case "crm_prepare_email_campaign_cancel":
      return hasPermission(access.permissions, "email.campaigns.manage.workspace");
    case "crm_prepare_sms_campaign_draft":
    case "crm_prepare_sms_campaign_update":
    case "crm_prepare_sms_campaign_cancel":
      return hasPermission(access.permissions, "sms.campaigns.manage.workspace");
    case "crm_prepare_report_actions":
      return access.isAdmin && hasPermission(access.permissions, "ai.analyses.apply");
    case "crm_prepare_automation_draft":
    case "crm_prepare_automation_update":
    case "crm_prepare_automation_activate":
    case "crm_prepare_automation_pause":
    case "crm_prepare_automation_archive":
      return hasPermission(access.permissions, "automations.manage.workspace");
    case "crm_prepare_email_template_create":
    case "crm_prepare_email_template_update":
    case "crm_prepare_email_template_archive":
      return hasPermission(access.permissions, "email.templates.manage.workspace");
    case "crm_prepare_marketing_sequence_create":
    case "crm_prepare_marketing_sequence_update":
    case "crm_prepare_marketing_sequence_pause":
    case "crm_prepare_marketing_sequence_archive":
      return hasPermission(access.permissions, "email.sequences.manage.workspace");
    case "crm_prepare_marketing_sequence_activate":
    case "crm_prepare_marketing_enrollment_create":
    case "crm_prepare_marketing_enrollment_cancel":
      return hasPermission(access.permissions, "email.sequences.send.workspace");
    case "crm_prepare_lead_archive":
    case "crm_prepare_lead_restore":
    case "crm_prepare_lead_archive_batch":
      return Boolean(leadScope(access, "archive"));
    case "crm_prepare_activity_archive":
      return Boolean(activityPermissionScope(access, "delete"));
    case "crm_prepare_activity_cancel":
      return Boolean(activityPermissionScope(access, "complete"));
    case "crm_prepare_reconciliation_case_apply":
    case "crm_prepare_reconciliation_case_dismiss":
    case "crm_prepare_reconciliation_contact_only_reclassify":
    case "crm_prepare_reconciliation_apply_eligible":
    case "crm_prepare_reconciliation_effect_revert":
      return hasPermission(access.permissions, "reconciliation.apply.workspace");
    case "crm_prepare_reconciliation_scan":
    case "crm_prepare_reconciliation_config_update":
      return hasPermission(access.permissions, "reconciliation.manage.workspace");
    case "erp_prepare_quote_draft": return hasPermission(access.permissions, "erp.create_quote");
    case "erp_prepare_order_draft": return hasPermission(access.permissions, "erp.create_order");
    case "erp_prepare_expense_draft": return hasPermission(access.permissions, "erp.manage_expenses");
    case "erp_prepare_invoice_draft": return hasPermission(access.permissions, "erp.create_invoice");
  }
}
export function canUseAssistantCommand(access: Access, name: AssistantCommandName) { return canUseMemory(access, name); }
export function availableAssistantCommandNames(access: Access, apps?: Array<"crm" | "erp">) {
  return assistantCommandNames.filter((name) => (!apps || apps.includes(assistantCommands[name].app)) && canUseMemory(access, name));
}
function requireCommand(access: Access, name: AssistantCommandName) { if (!canUseMemory(access, name)) throw forbidden("permission_denied"); }
function requireLead(access: Access, action: "read" | "update" | "move" | "assign" | "archive"): LeadScope {
  const scope = leadScope(access, action);
  if (!scope) throw forbidden("permission_denied");
  return scope;
}
function requireActivity(access: Access, action: "read" | "update" | "complete" | "assign" | "delete"): ActivityScope {
  const scope = activityScope(access, action);
  if (!scope) throw forbidden("permission_denied");
  return scope;
}
function dateLabel(value?: string | null) { return value ? value : "sem prazo"; }
function detailList(values: Array<string | false | null | undefined>) { return values.filter((value): value is string => Boolean(value)); }
function normalizeMoney(value: number | string) { return String(value); }
function documentTotals(lines: Array<{ quantity: number; unitPrice: number | string; discountAmount?: number | string; discountPercent?: number | string }>) {
  try { return calculateDocumentTotals(lines); }
  catch (error) { if (error instanceof FinancialError) throw badRequest(error.code); throw error; }
}
async function preflightAutomationActivation(database: typeof db, workspaceId: string, definition: AutomationDefinition) {
  const steps = definition.steps.flatMap((step) => step.type === "branch" ? [...step.config.then, ...step.config.else] : [step]);
  for (const step of steps) {
    if (step.type === "send_sms") {
      const [channel] = await database.select().from(communicationChannels).where(and(
        eq(communicationChannels.id, step.config.channelId),
        eq(communicationChannels.workspaceId, workspaceId),
        eq(communicationChannels.provider, "quo"),
        isNull(communicationChannels.archivedAt),
      )).limit(1);
      if (!channel) throw badRequest("automation_sms_channel_not_found");
      if (!channel.connectorConfigId) throw badRequest("automation_sms_channel_without_connection");
      if (channel.status !== "connected") throw badRequest("automation_sms_channel_unavailable");
      const sender = channel.externalId ?? channel.address;
      if (!sender || (!/^PN[\w-]+$/.test(sender) && !/^\+[1-9]\d{1,14}$/.test(sender))) throw badRequest("automation_sms_sender_invalid");
      await assertIntegrationUse(database, workspaceId, channel.connectorConfigId, "sms.send");
    }
    if (step.type === "send_email") {
      const [account] = await database.select({ id: emailAccounts.id, smtpHost: emailAccounts.smtpHost, smtpPort: emailAccounts.smtpPort }).from(emailAccounts).where(and(
        eq(emailAccounts.id, step.config.accountId),
        eq(emailAccounts.workspaceId, workspaceId),
        isNull(emailAccounts.archivedAt),
      )).limit(1);
      if (!account) throw badRequest("automation_email_account_not_found");
      if (!account.smtpHost || !account.smtpPort) throw badRequest("automation_email_account_missing_smtp_config");
    }
  }
}

export async function prepareAssistantCommand(database: typeof db, actor: Actor, access: Access, name: AssistantCommandName, rawInput: unknown): Promise<PreparedAssistantCommand> {
  requireCommand(access, name);
  switch (name) {
    case "crm_prepare_contact_create": {
      const input = assistantCommands[name].input.parse(rawInput);
      const contact = createContactSchema.parse({
        ...input,
        forced: input.forceDuplicate,
      });
      return {
        input,
        preview: {
          title: "Criar contato",
          summary: `O contato “${input.fullName ?? ([input.firstName, input.lastName].filter(Boolean).join(" ") || "Novo contato")}” será criado.`,
          details: detailList([input.primaryEmail && `E-mail: ${input.primaryEmail}`, input.primaryPhone && `Telefone: ${input.primaryPhone}`, input.organizationId && `Organização: ${input.organizationId}`]),
          warnings: input.forceDuplicate ? ["A criação ignora o alerta de possível duplicidade."] : ["Possíveis duplicidades serão bloqueadas para revisão antes da criação."],
        },
        execute: async (tx) => {
          const result = await createContact(tx, contact, actor);
          if ("warning" in result) throw conflict("contact_duplicate_review_required");
          return { message: "Contato criado.", resourceId: result.contact.id, resourceType: "contact" };
        },
      };
    }
    case "crm_prepare_lead_create": {
      const input = assistantCommands[name].input.parse(rawInput);
      const lead = createLeadSchema.parse(input);
      const pipeline = await getPipeline(database, actor.workspaceId, lead.pipelineId, actor.membershipId);
      const stage = await findStageById(database, actor.workspaceId, lead.stageId);
      if (!stage || stage.pipelineId !== lead.pipelineId) throw badRequest("stage_does_not_belong_to_pipeline");
      return {
        input,
        preview: {
          title: "Criar card",
          summary: `O card “${lead.title}” será criado em “${pipeline.name}”.`,
          details: detailList([`Etapa: ${stage.name}`, lead.primaryContactId && `Contato principal: ${lead.primaryContactId}`, lead.ownerMembershipId && `Responsável: ${lead.ownerMembershipId}`, lead.valueAmount !== undefined && `Valor: ${lead.valueAmount} ${lead.valueCurrency}`]),
          warnings: ["Criar o card pode disparar automações de criação e iniciar métricas de aquisição."],
        },
        execute: async (tx) => {
          const result = await createLead(tx, lead, actor);
          return { message: "Card criado.", resourceId: result.lead.id, resourceType: "lead" };
        },
      };
    }
    case "crm_prepare_lead_note": {
      const input = assistantCommands[name].input.parse(rawInput);
      const lead = await getLead(database, { leadId: input.leadId, membershipId: actor.membershipId, scope: requireLead(access, "read"), workspaceId: actor.workspaceId }, { includeHistory: false });
      requireLead(access, "update");
      return {
        input,
        preview: { title: "Adicionar nota ao card", summary: `A nota será adicionada a “${lead.title}”.`, details: [input.body.slice(0, 500)], warnings: [] },
        execute: async (tx) => {
          const note = await createLeadNote(tx, input.leadId, { body: input.body }, { ...actor, scope: requireLead(access, "update") });
          return { message: "Nota adicionada ao card.", resourceId: note.id, resourceType: "lead_note" };
        },
      };
    }
    case "crm_prepare_lead_update": {
      const input = assistantCommands[name].input.parse(rawInput);
      const lead = await getLead(database, { leadId: input.leadId, membershipId: actor.membershipId, scope: requireLead(access, "read"), workspaceId: actor.workspaceId }, { includeHistory: false });
      if (input.expectedUpdatedAt && input.expectedUpdatedAt !== lead.updatedAt.toISOString()) throw conflict("lead_changed");
      const expectedUpdatedAt = lead.updatedAt.toISOString();
      requireLead(access, "update");
      if (input.stageId) requireLead(access, "move");
      if (input.ownerMembershipId) requireLead(access, "assign");
      const changes = detailList([
        input.title !== undefined && `Título: “${lead.title}” → “${input.title}”`,
        input.description !== undefined && "Descrição do card será atualizada.",
        input.valueAmount !== undefined && `Valor: ${lead.valueAmount ?? "vazio"} → ${normalizeMoney(input.valueAmount)}`,
        input.valueCurrency !== undefined && `Moeda: ${lead.valueCurrency} → ${input.valueCurrency}`,
        input.stageId !== undefined && `Etapa será alterada para ${input.stageId}.`,
        input.ownerMembershipId !== undefined && `Responsável será alterado para ${input.ownerMembershipId}.`,
      ]);
      return {
        input: { ...input, expectedUpdatedAt },
        preview: {
          title: "Atualizar card",
          summary: `Alterações em “${lead.title}”.`,
          details: changes,
          warnings: detailList([
            input.stageId !== undefined && "Mover o card pode disparar automações, notificações e alterar indicadores do pipeline.",
            input.ownerMembershipId !== undefined && "Alterar o responsável pode mudar a visibilidade do card.",
          ]),
        },
        execute: async (tx) => {
          await updateLead(tx, input.leadId, {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.valueAmount !== undefined ? { valueAmount: input.valueAmount } : {}),
            ...(input.valueCurrency !== undefined ? { valueCurrency: input.valueCurrency } : {}),
            ...(input.stageId !== undefined ? { stageId: input.stageId } : {}),
            ...(input.ownerMembershipId !== undefined ? { ownerMembershipId: input.ownerMembershipId } : {}),
          }, { ...actor, scope: requireLead(access, "update") });
          return { message: "Card atualizado.", resourceId: input.leadId, resourceType: "lead" };
        },
      };
    }
    case "crm_prepare_activity_create": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "activities.create.workspace")) throw forbidden("permission_denied");
      if (input.ownerMembershipId) requireActivity(access, "assign");
      if (input.leadId) await getLead(database, { leadId: input.leadId, membershipId: actor.membershipId, scope: requireLead(access, "read"), workspaceId: actor.workspaceId }, { includeHistory: false });
      const parsed = {
        ...input,
        allDay: false,
        calendarSyncEnabled: false,
        priority: input.priority ?? "medium",
        reminderChannel: "none" as const,
        reminderMinutes: [],
        tags: [],
        timezone: "UTC",
        type: input.type ?? "task",
        visibility: "personal" as const,
      };
      return {
        input,
        preview: { title: "Criar atividade", summary: `A atividade “${parsed.title}” será criada.`, details: detailList([`Tipo: ${parsed.type}`, `Prazo: ${dateLabel(parsed.dueAt)}`, parsed.leadId && `Vinculada ao card ${parsed.leadId}`]), warnings: [] },
        execute: async (tx) => {
          const activity = await createActivity(tx, parsed, actor);
          return { message: "Atividade criada.", resourceId: activity.id, resourceType: "activity" };
        },
      };
    }
    case "crm_prepare_activity_update": {
      const input = assistantCommands[name].input.parse(rawInput);
      const current = await getActivity(database, { activityId: input.activityId, membershipId: actor.membershipId, scope: requireActivity(access, "read"), workspaceId: actor.workspaceId });
      if (input.expectedVersion && input.expectedVersion !== current.version) throw conflict("activity_version_changed");
      const expectedVersion = current.version;
      const changes = detailList([
        input.title !== undefined && `Título: “${current.title}” → “${input.title}”`,
        input.description !== undefined && "Descrição será atualizada.",
        input.dueAt !== undefined && `Prazo: ${dateLabel(current.dueAt?.toISOString())} → ${dateLabel(input.dueAt)}`,
        input.priority !== undefined && `Prioridade: ${current.priority} → ${input.priority}`,
      ]);
      return {
        input: { ...input, expectedVersion },
        preview: { title: "Atualizar atividade", summary: `Alterações em “${current.title}”.`, details: changes, warnings: [] },
        execute: async (tx) => {
          await updateActivity(tx, input.activityId, {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.dueAt !== undefined ? { dueAt: input.dueAt } : {}),
            ...(input.priority !== undefined ? { priority: input.priority } : {}),
            expectedVersion,
          }, { ...actor, scope: requireActivity(access, "update") });
          return { message: "Atividade atualizada.", resourceId: input.activityId, resourceType: "activity" };
        },
      };
    }
    case "crm_prepare_activity_complete": {
      const input = assistantCommands[name].input.parse(rawInput);
      const current = await getActivity(database, { activityId: input.activityId, membershipId: actor.membershipId, scope: requireActivity(access, "read"), workspaceId: actor.workspaceId });
      requireActivity(access, "complete");
      return {
        input,
        preview: { title: "Concluir atividade", summary: `A atividade “${current.title}” será concluída.`, details: [`Prazo atual: ${dateLabel(current.dueAt?.toISOString())}`], warnings: ["Concluir uma atividade pode disparar automações de conclusão."] },
        execute: async (tx) => {
          await completeActivity(tx, input.activityId, { ...actor, scope: requireActivity(access, "complete") });
          return { message: "Atividade concluída.", resourceId: input.activityId, resourceType: "activity" };
        },
      };
    }
    case "crm_prepare_pipeline_create": {
      const input = assistantCommands[name].input.parse(rawInput);
      return {
        input,
        preview: { title: "Criar pipeline", summary: `O pipeline “${input.name}” será criado.`, details: [`Visibilidade: ${input.visibility}`], warnings: [] },
        execute: async (tx) => {
          const pipeline = await createPipeline(tx, input, actor);
          return { message: "Pipeline criado.", resourceId: pipeline.id, resourceType: "pipeline" };
        },
      };
    }
    case "crm_prepare_pipeline_update": {
      const input = assistantCommands[name].input.parse(rawInput);
      const pipeline = await getPipeline(database, actor.workspaceId, input.pipelineId, actor.membershipId);
      if (input.expectedUpdatedAt && input.expectedUpdatedAt !== pipeline.updatedAt.toISOString()) throw conflict("pipeline_changed");
      const expectedUpdatedAt = pipeline.updatedAt.toISOString();
      return {
        input: { ...input, expectedUpdatedAt },
        preview: { title: "Atualizar pipeline", summary: `Alterações em “${pipeline.name}”.`, details: detailList([input.name !== undefined && `Nome: “${pipeline.name}” → “${input.name}”`, input.description !== undefined && "Descrição será atualizada.", input.color !== undefined && "Cor será atualizada.", input.icon !== undefined && "Ícone será atualizado."]), warnings: [] },
        execute: async (tx) => {
          const updated = await updatePipeline(tx, input.pipelineId, { name: input.name, description: input.description, color: input.color, icon: input.icon }, actor);
          return { message: "Pipeline atualizado.", resourceId: updated.id, resourceType: "pipeline" };
        },
      };
    }
    case "crm_prepare_pipeline_archive": {
      const input = assistantCommands[name].input.parse(rawInput);
      const pipeline = await getPipeline(database, actor.workspaceId, input.pipelineId, actor.membershipId);
      if (input.expectedUpdatedAt && input.expectedUpdatedAt !== pipeline.updatedAt.toISOString()) throw conflict("pipeline_changed");
      return {
        input: { ...input, expectedUpdatedAt: pipeline.updatedAt.toISOString() },
        preview: { title: "Arquivar pipeline", summary: `O pipeline “${pipeline.name}” será arquivado.`, details: ["Os cards não serão arquivados por esta ação."], warnings: ["Pipelines padrão não podem ser arquivados."] },
        execute: async (tx) => { await archivePipeline(tx, input.pipelineId, actor); return { message: "Pipeline arquivado.", resourceId: input.pipelineId, resourceType: "pipeline" }; },
      };
    }
    case "crm_prepare_stage_create": {
      const input = assistantCommands[name].input.parse(rawInput);
      const pipeline = await getPipeline(database, actor.workspaceId, input.pipelineId, actor.membershipId);
      return {
        input,
        preview: { title: "Criar etapa", summary: `A etapa “${input.name}” será criada em “${pipeline.name}”.`, details: detailList([input.order !== undefined && `Ordem: ${input.order}`, input.type && `Tipo: ${input.type}`]), warnings: [] },
        execute: async (tx) => { const stage = await createStage(tx, input.pipelineId, input, actor); return { message: "Etapa criada.", resourceId: stage.id, resourceType: "pipeline_stage" }; },
      };
    }
    case "crm_prepare_stage_update": {
      const input = assistantCommands[name].input.parse(rawInput);
      const stage = await findStageById(database, actor.workspaceId, input.stageId);
      if (!stage) throw notFound("stage_not_found");
      await getPipeline(database, actor.workspaceId, stage.pipelineId, actor.membershipId);
      if (input.expectedUpdatedAt && input.expectedUpdatedAt !== stage.updatedAt.toISOString()) throw conflict("stage_changed");
      const expectedUpdatedAt = stage.updatedAt.toISOString();
      return {
        input: { ...input, expectedUpdatedAt },
        preview: { title: "Atualizar etapa", summary: `Alterações em “${stage.name}”.`, details: detailList([input.name !== undefined && `Nome: “${stage.name}” → “${input.name}”`, input.order !== undefined && `Ordem: ${stage.order} → ${input.order}`, input.type !== undefined && `Tipo: ${stage.type} → ${input.type}`]), warnings: input.type !== undefined ? ["Alterar o tipo da etapa pode alterar o status comercial dos cards movidos para ela."] : [] },
        execute: async (tx) => { const updated = await updateStage(tx, input.stageId, { name: input.name, color: input.color, order: input.order, probability: input.probability, type: input.type }, actor); return { message: "Etapa atualizada.", resourceId: updated.id, resourceType: "pipeline_stage" }; },
      };
    }
    case "crm_prepare_stage_archive": {
      const input = assistantCommands[name].input.parse(rawInput);
      const stage = await findStageById(database, actor.workspaceId, input.stageId);
      if (!stage) throw notFound("stage_not_found");
      await getPipeline(database, actor.workspaceId, stage.pipelineId, actor.membershipId);
      if (input.expectedUpdatedAt && input.expectedUpdatedAt !== stage.updatedAt.toISOString()) throw conflict("stage_changed");
      return {
        input: { ...input, expectedUpdatedAt: stage.updatedAt.toISOString() },
        preview: { title: "Arquivar etapa", summary: `A etapa “${stage.name}” será arquivada.`, details: [], warnings: ["Etapas terminais ou que possuam cards não podem ser arquivadas."] },
        execute: async (tx) => { await archiveStage(tx, input.stageId, actor); return { message: "Etapa arquivada.", resourceId: input.stageId, resourceType: "pipeline_stage" }; },
      };
    }
    case "crm_prepare_email_campaign_draft": {
      const input = assistantCommands[name].input.parse(rawInput);
      const campaign = createCampaignSchema.parse({ ...input, status: "draft" });
      const estimate = await estimateCampaignRecipients(database, { segmentConfig: campaign.segmentConfig }, actor);
      return {
        input,
        preview: { title: "Criar campanha de e-mail em rascunho", summary: `A campanha “${input.name}” será criada como rascunho.`, details: [`Assunto: ${input.subject}`, `Público estimado: ${estimate.deliverable} entregável(eis), ${estimate.optedOut} opt-out.`], warnings: ["Nenhum agendamento, teste ou envio será realizado."] },
        execute: async (tx) => { const created = await createCampaign(tx, campaign, actor); if (!created) throw new ApiError(503, "assistant_action_unavailable", "assistant_action_unavailable"); return { message: "Campanha de e-mail criada como rascunho.", resourceId: created.id, resourceType: "email_campaign" }; },
      };
    }
    case "crm_prepare_sms_campaign_draft": {
      const input = assistantCommands[name].input.parse(rawInput);
      const campaign = createSmsCampaignSchema.parse({ ...input, status: "draft" });
      const estimate = await estimateSmsCampaignRecipients(database, { segmentConfig: campaign.segmentConfig }, actor);
      return {
        input,
        preview: { title: "Criar campanha SMS em rascunho", summary: `A campanha “${input.name}” será criada como rascunho.`, details: [`Público estimado: ${estimate.deliverable} entregável(eis), ${estimate.optedOut} opt-out.`], warnings: ["Nenhum agendamento, teste ou envio será realizado."] },
        execute: async (tx) => { const created = await createSmsCampaign(tx, campaign, { ...actor, secretsEncryptionKey: undefined }); if (!created) throw new ApiError(503, "assistant_action_unavailable", "assistant_action_unavailable"); return { message: "Campanha SMS criada como rascunho.", resourceId: created.id, resourceType: "sms_campaign" }; },
      };
    }
    case "crm_prepare_report_actions": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!access.isAdmin || !hasPermission(access.permissions, "ai.analyses.apply")) throw forbidden("permission_denied");
      let reportId = input.reportId;
      if (!reportId) {
        const latest = await listDailyReports(database, actor, false);
        reportId = latest.reports.find((report) => report.state === "ready" || report.state === "partial")?.id;
        if (!reportId) throw notFound("ai_report_not_found");
      }
      const report = await getDailyReport(database, reportId, actor);
      if (!["ready", "partial"].includes(report.state)) throw conflict("ai_report_not_ready");
      const requested = input.expectedVersions ? new Map(input.expectedVersions.map((entry) => [entry.id, entry.version])) : null;
      const actions = (report.actions ?? []).filter((action) => {
        if (action.state !== "suggested") return false;
        if (requested) return requested.get(action.id) === action.version;
        return !input.actionIds || input.actionIds.includes(action.id);
      });
      if (!actions.length) throw notFound("ai_report_action_not_found");
      const expectedVersions = actions.map((action) => ({ id: action.id, version: action.version }));
      return {
        input: { reportId, expectedVersions },
        preview: {
          title: "Aplicar resumo do dia",
          summary: `${actions.length} ação(ões) pendente(s) do relatório “${report.name}” serão aplicadas.`,
          details: actions.slice(0, 8).map((action) => `${action.kind}: ${action.title}`),
          warnings: ["A aplicação pode atualizar cards, criar contatos/atividades e mover etapas. Revise os itens antes de confirmar."],
        },
        execute: async (tx) => {
          const { results } = await reviewReportActions(tx, reportId!, expectedVersions.map((entry) => ({ id: entry.id, expectedVersion: entry.version, action: "apply" as const })), actor);
          const applied = results.filter((result) => result.state === "applied").length;
          return { message: `${applied} ação(ões) aplicada(s) do relatório diário.`, resourceId: reportId, resourceType: "ai_report" };
        },
      };
    }
    case "crm_prepare_automation_draft": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "automations.manage.workspace")) throw forbidden("permission_denied");
      const definition = "definition" in input ? automationDefinitionSchema.parse(input.definition) : automationDefinitionSchema.parse({
        version: 2,
        trigger: input.trigger.type === "lead.created" ? { type: "lead.created" as const, ...(input.trigger.pipelineId ? { pipelineId: input.trigger.pipelineId } : {}) }
          : input.trigger.type === "lead.moved" ? { type: "lead.moved" as const, ...(input.trigger.pipelineId ? { pipelineId: input.trigger.pipelineId } : {}), ...(input.trigger.stageId ? { stageId: input.trigger.stageId } : {}), ...(input.trigger.fromStageId ? { fromStageId: input.trigger.fromStageId } : {}) }
          : input.trigger.type === "lead.stage_dwell" ? { type: "lead.stage_dwell" as const, pipelineId: input.trigger.pipelineId, stageId: input.trigger.stageId, days: input.trigger.days }
          : input.trigger.type === "lead.status_changed" ? { type: "lead.status_changed" as const, status: input.trigger.status, ...(input.trigger.pipelineId ? { pipelineId: input.trigger.pipelineId } : {}) }
          : { type: "manual" as const },
        steps: input.actions.map((action, index) => {
          const id = `step-${index + 1}`;
          if (action.type === "create_activity") return { id, type: "create_activity" as const, config: { title: action.title, activityType: action.activityType ?? "task", dueInMinutes: action.dueInMinutes ?? 1440, priority: action.priority ?? "medium", ...(action.description ? { description: action.description } : {}), assignToOwner: true } };
          if (action.type === "create_note") return { id, type: "create_note" as const, config: { body: action.body } };
          if (action.type === "move_stage") return { id, type: "move_stage" as const, config: { ...(action.pipelineId ? { pipelineId: action.pipelineId } : {}), stageId: action.stageId } };
          if (action.type === "send_sms") return { id, type: "send_sms" as const, config: { channelId: action.channelId, content: action.content } };
          if (action.type === "send_email") return { id, type: "send_email" as const, config: { accountId: action.accountId, ...(action.templateId ? { templateId: action.templateId } : {}), ...(action.subject ? { subject: action.subject } : {}), ...(action.textBody ? { textBody: action.textBody } : {}) } };
          if (action.type === "enroll_in_sequence") return { id, type: "enroll_in_sequence" as const, config: { sequenceId: action.sequenceId } };
          if (action.type === "cancel_sequence_enrollment") return { id, type: "cancel_sequence_enrollment" as const, config: { sequenceId: action.sequenceId } };
          return { id, type: "update_lead" as const, config: { ...(action.description ? { description: action.description } : {}), ...(action.addTags ? { addTags: action.addTags } : {}) } };
        }),
      }) as AutomationDefinition;
      await validateAutomationDefinition(database, actor.workspaceId, definition, false);
      const allSteps = definition.steps.flatMap((step) => step.type === "branch" ? [...step.config.then, ...step.config.else] : [step]);
      const createInput: CreateAutomationInput = { actions: [], conditions: [], description: input.description, definition, name: input.name, status: "draft", triggerConfig: {}, triggerType: definition.trigger.type };
      return {
        input,
        preview: {
          title: "Criar automação em rascunho",
          summary: `A automação “${input.name}” será criada como rascunho, sem ativação.`,
          details: [`Gatilho: ${definition.trigger.type}${definition.trigger.status ? ` para ${definition.trigger.status === "lost" ? "Lost" : "Won"}` : ""}${definition.trigger.days !== undefined ? ` após ${definition.trigger.days} dia(s)` : ""}`, `${definition.steps.length} passo(s) serão configurados.`, definition.conditions?.rules.length ? `${definition.conditions.rules.length} condição(ões).` : "Sem condições adicionais."],
          warnings: detailList(["A automação não será ativada por esta ação. Revise o rascunho e ative em uma confirmação separada.", allSteps.some((action) => action.type === "send_sms") && "O SMS não será enviado enquanto a automação permanecer em rascunho.", allSteps.some((action) => action.type === "send_email") && "O e-mail não será enviado enquanto a automação permanecer em rascunho."]),
        },
        execute: async (tx) => {
          const flow = await createAutomation(tx, createInput, actor);
          return { message: "Automação criada como rascunho.", resourceId: flow.id, resourceType: "automation" };
        },
      };
    }
    case "crm_prepare_automation_update": {
      const input = assistantCommands[name].input.parse(rawInput);
      const flow = await getAutomationDto(database, input.automationId, actor);
      if (!["draft", "paused"].includes(flow.status)) throw conflict("automation_not_editable");
      if (input.expectedVersion !== undefined && input.expectedVersion !== flow.version) throw conflict("automation_changed");
      const definition = input.definition ? await validateAutomationDefinition(database, actor.workspaceId, automationDefinitionSchema.parse(input.definition), false) : null;
      return {
        input: { ...input, expectedVersion: flow.version },
        preview: {
          title: "Atualizar automação",
          summary: `A automação “${flow.name}” será atualizada.`,
          details: detailList([input.name !== undefined && `Nome: “${flow.name}” → “${input.name}”`, input.description !== undefined && "Descrição será atualizada.", definition && `Nova definição: ${definition.steps.length} passo(s), gatilho ${definition.trigger.type}.`]),
          warnings: ["A automação continua sem ativação por esta ação. Se a definição mudar, ative e revise os efeitos em uma confirmação separada."],
        },
        execute: async (tx) => {
          const updated = await updateAutomation(tx, input.automationId, { name: input.name, description: input.description, ...(definition ? { definition } : {}), expectedVersion: flow.version }, actor);
          return { message: "Automação atualizada.", resourceId: updated?.id ?? input.automationId, resourceType: "automation" };
        },
      };
    }
    case "crm_prepare_automation_activate": {
      const input = assistantCommands[name].input.parse(rawInput);
      const flow = await getAutomationDto(database, input.automationId, actor);
      if (flow.status === "active") throw conflict("automation_already_active");
      const definition = automationDefinitionSchema.parse(flow.definition);
      await validateAutomationDefinition(database, actor.workspaceId, definition, true);
      await preflightAutomationActivation(database, actor.workspaceId, definition);
      return {
        input,
        preview: {
          title: "Ativar automação",
          summary: `A automação “${flow.name}” será ativada.`,
          details: [`Gatilho: ${definition.trigger.type}${definition.trigger.status ? ` para ${definition.trigger.status === "lost" ? "Lost" : "Won"}` : ""}${definition.trigger.days !== undefined ? ` após ${definition.trigger.days} dia(s)` : ""}`, `${definition.steps.length} etapa(s) configuradas.`],
          warnings: ["Após a ativação, a automação pode executar ações reais, incluindo envio de e-mail/SMS e alterações em cards."],
        },
        execute: async (tx) => {
          const updated = await setAutomationStatus(tx, input.automationId, "active", actor);
          return { message: "Automação ativada.", resourceId: updated?.id ?? input.automationId, resourceType: "automation" };
        },
      };
    }
    case "crm_prepare_automation_pause": {
      const input = assistantCommands[name].input.parse(rawInput);
      const flow = await getAutomationDto(database, input.automationId, actor);
      if (flow.status !== "active") throw conflict("automation_not_active");
      return {
        input,
        preview: { title: "Pausar automação", summary: `A automação “${flow.name}” será pausada.`, details: ["Novos eventos deixarão de executar esta automação."], warnings: [] },
        execute: async (tx) => {
          const updated = await setAutomationStatus(tx, input.automationId, "paused", actor);
          return { message: "Automação pausada.", resourceId: updated?.id ?? input.automationId, resourceType: "automation" };
        },
      };
    }
    case "crm_prepare_automation_archive": {
      const input = assistantCommands[name].input.parse(rawInput);
      const flow = await getAutomationDto(database, input.automationId, actor);
      return {
        input,
        preview: { title: "Arquivar automação", summary: `A automação “${flow.name}” será arquivada.`, details: [], warnings: ["O histórico de execuções é preservado, mas a automação não poderá mais ser ativada."] },
        execute: async (tx) => {
          await archiveAutomation(tx, input.automationId, actor);
          return { message: "Automação arquivada.", resourceId: input.automationId, resourceType: "automation" };
        },
      };
    }
    case "crm_prepare_email_template_create": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "email.templates.manage.workspace")) throw forbidden("permission_denied");
      const htmlBody = sanitizeEmailHtml(input.htmlBody);
      if (!htmlBody?.trim() && !input.textBody?.trim()) throw badRequest("email_template_content_required");
      const parsed = createTemplateSchema.parse({ ...input, htmlBody, status: "draft" });
      return {
        input: { ...input, htmlBody },
        preview: {
          title: "Criar template de e-mail em rascunho",
          summary: `O template “${input.name}” será criado como rascunho.`,
          details: detailList([`Assunto: ${input.subject}`, input.variables.length ? `Variáveis: ${input.variables.join(", ")}` : "Sem variáveis declaradas.", htmlBody && !emailTemplateHasUnsubscribe(htmlBody) && "O HTML não contém link de descadastro."]),
          warnings: ["O HTML será sanitizado. Nenhuma campanha será criada e nenhum e-mail será enviado.", "O template ficará em rascunho; a ativação e o envio são ações separadas."],
        },
        execute: async (tx) => {
          const template = await createTemplate(tx, parsed, actor);
          return { message: "Template de e-mail criado como rascunho.", resourceId: template.id, resourceType: "email_template" };
        },
      };
    }
    case "crm_prepare_email_template_update": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "email.templates.manage.workspace")) throw forbidden("permission_denied");
      const existing = await getTemplate(database, input.templateId, actor.workspaceId);
      const htmlBody = sanitizeEmailHtml(input.htmlBody);
      if (input.htmlBody !== undefined && !htmlBody?.trim() && input.textBody === undefined) throw badRequest("email_template_content_required");
      const changes = {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.htmlBody !== undefined ? { htmlBody } : {}),
        ...(input.textBody !== undefined ? { textBody: input.textBody } : {}),
        ...(input.designJson !== undefined ? { designJson: input.designJson } : {}),
        ...(input.editorType !== undefined ? { editorType: input.editorType } : {}),
        ...(input.folderName !== undefined ? { folderName: input.folderName } : {}),
        ...(input.previewText !== undefined ? { previewText: input.previewText } : {}),
        ...(input.variables !== undefined ? { variables: input.variables } : {}),
      };
      const parsed = updateTemplateSchema.parse(changes);
      return {
        input: { ...input, ...(input.htmlBody !== undefined ? { htmlBody } : {}) },
        preview: {
          title: "Atualizar template de e-mail",
          summary: `O template “${existing.name}” será atualizado.`,
          details: detailList([input.name !== undefined && `Nome: “${existing.name}” → “${input.name}”`, input.subject !== undefined && `Assunto: ${input.subject}`, htmlBody && !emailTemplateHasUnsubscribe(htmlBody) && "O HTML não contém link de descadastro."]),
          warnings: ["O HTML será sanitizado. Nenhuma campanha será criada e nenhum e-mail será enviado.", "Alterações em templates usados por campanhas ou automações afetam os próximos envios."],
        },
        execute: async (tx) => {
          const updated = await updateTemplate(tx, input.templateId, parsed, actor);
          return { message: "Template de e-mail atualizado.", resourceId: updated.id, resourceType: "email_template" };
        },
      };
    }
    case "crm_prepare_email_template_archive": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "email.templates.manage.workspace")) throw forbidden("permission_denied");
      const existing = await getTemplate(database, input.templateId, actor.workspaceId);
      return {
        input,
        preview: { title: "Arquivar template de e-mail", summary: `O template “${existing.name}” será arquivado.`, details: [], warnings: ["Nenhum e-mail será enviado. Campanhas já existentes não serão alteradas."] },
        execute: async (tx) => {
          await archiveTemplate(tx, input.templateId, actor);
          return { message: "Template de e-mail arquivado.", resourceId: input.templateId, resourceType: "email_template" };
        },
      };
    }
    case "crm_prepare_marketing_sequence_create": {
      const parsed = createSequenceSchema.parse(assistantCommands[name].input.parse(rawInput));
      const draft: SequenceDraft = { ...parsed, steps: parsed.steps };
      await validateMarketingSequenceDraft(database, actor.workspaceId, draft);
      return {
        input: parsed,
        preview: {
          title: "Criar sequência de marketing em rascunho",
          summary: `A sequência “${parsed.name}” será criada como rascunho.`,
          details: [`Fuso: ${parsed.timezone}`, `${parsed.steps.length} passo(s) de e-mail.`, `Espera inicial: ${parsed.entryWaitDays} dia(s).`, `Limite: ${parsed.initialDailyLimit}/dia por ${parsed.rampUpDays} dia(s), depois ${parsed.dailyLimit}/dia.`],
          warnings: ["Nenhuma inscrição será criada e nenhum e-mail será enviado por esta ação.", "A ativação exige validação de conta, templates e unsubscribe em uma confirmação separada."],
        },
        execute: async (tx) => {
          const sequence = await createMarketingSequence(tx, draft, actor);
          return { message: "Sequência de marketing criada como rascunho.", resourceId: sequence.id, resourceType: "marketing_sequence" };
        },
      };
    }
    case "crm_prepare_marketing_sequence_update": {
      const parsed = updateSequenceSchema.parse(assistantCommands[name].input.parse(rawInput));
      const existing = await getMarketingSequence(database, actor.workspaceId, parsed.sequenceId);
      if (existing.status === "active") throw conflict("marketing_sequence_active");
      const candidate: SequenceDraft = {
        dailyLimit: parsed.dailyLimit ?? existing.dailyLimit,
        description: parsed.description ?? existing.description,
        eligibilityPipelineId: parsed.eligibilityPipelineId ?? existing.eligibilityPipelineId!,
        eligibilityStageId: parsed.eligibilityStageId ?? existing.eligibilityStageId!,
        emailAccountId: parsed.emailAccountId ?? existing.emailAccountId!,
        entryWaitDays: parsed.entryWaitDays ?? existing.entryWaitDays,
        initialDailyLimit: parsed.initialDailyLimit ?? existing.initialDailyLimit,
        landingUrl: parsed.landingUrl === undefined ? existing.landingUrl : parsed.landingUrl,
        name: parsed.name ?? existing.name,
        rampUpDays: parsed.rampUpDays ?? existing.rampUpDays,
        sendHour: parsed.sendHour ?? existing.sendHour,
        sendMinute: parsed.sendMinute ?? existing.sendMinute,
        steps: parsed.steps ?? existing.steps,
        timezone: parsed.timezone ?? existing.timezone,
      };
      await validateMarketingSequenceDraft(database, actor.workspaceId, candidate);
      return {
        input: { ...parsed, expectedVersion: existing.version },
        preview: { title: "Atualizar sequência de marketing", summary: `A sequência “${existing.name}” será atualizada.`, details: [`Versão atual: ${existing.version}`, `${candidate.steps.length} passo(s) configurado(s).`], warnings: ["A sequência continua sem ativação por esta ação."] },
        execute: async (tx) => {
          const updated = await updateMarketingSequence(tx, parsed.sequenceId, { ...parsed, expectedVersion: existing.version }, actor);
          return { message: "Sequência de marketing atualizada.", resourceId: updated.id, resourceType: "marketing_sequence" };
        },
      };
    }
    case "crm_prepare_marketing_sequence_activate": {
      const input = sequenceTargetSchema.parse(assistantCommands[name].input.parse(rawInput));
      const existing = await getMarketingSequence(database, actor.workspaceId, input.sequenceId);
      if (existing.status === "active") throw conflict("marketing_sequence_active");
      return {
        input: { ...input, expectedVersion: existing.version },
        preview: { title: "Ativar sequência de marketing", summary: `A sequência “${existing.name}” será ativada.`, details: [`${existing.steps.length} passo(s).`, `Espera inicial: ${existing.entryWaitDays} dia(s).`, `Limites: ${existing.initialDailyLimit} → ${existing.dailyLimit} por dia.`], warnings: ["Inscrições existentes poderão voltar a gerar entregas após a ativação.", "A ativação valida conta de envio, templates e unsubscribe."] },
        execute: async (tx) => {
          const updated = await activateMarketingSequence(tx, input.sequenceId, actor, existing.version);
          return { message: "Sequência de marketing ativada.", resourceId: updated.id, resourceType: "marketing_sequence" };
        },
      };
    }
    case "crm_prepare_marketing_sequence_pause": {
      const input = sequenceTargetSchema.parse(assistantCommands[name].input.parse(rawInput));
      const existing = await getMarketingSequence(database, actor.workspaceId, input.sequenceId);
      if (existing.status !== "active") throw conflict("marketing_sequence_not_active");
      return {
        input: { ...input, expectedVersion: existing.version },
        preview: { title: "Pausar sequência de marketing", summary: `A sequência “${existing.name}” será pausada.`, details: ["Novas entregas não serão processadas."], warnings: ["Entregas já agendadas permanecem pendentes até a retomada ou cancelamento."] },
        execute: async (tx) => {
          const updated = await pauseMarketingSequence(tx, input.sequenceId, actor, existing.version);
          return { message: "Sequência de marketing pausada.", resourceId: updated.id, resourceType: "marketing_sequence" };
        },
      };
    }
    case "crm_prepare_marketing_sequence_archive": {
      const input = sequenceTargetSchema.parse(assistantCommands[name].input.parse(rawInput));
      const existing = await getMarketingSequence(database, actor.workspaceId, input.sequenceId);
      return {
        input: { ...input, expectedVersion: existing.version },
        preview: { title: "Arquivar sequência de marketing", summary: `A sequência “${existing.name}” será arquivada.`, details: ["Inscrições ativas serão canceladas.", "Entregas pendentes serão canceladas."], warnings: ["O histórico permanece preservado; a sequência não poderá mais ser ativada."] },
        execute: async (tx) => {
          await archiveMarketingSequence(tx, input.sequenceId, actor, existing.version);
          return { message: "Sequência de marketing arquivada.", resourceId: input.sequenceId, resourceType: "marketing_sequence" };
        },
      };
    }
    case "crm_prepare_marketing_enrollment_create": {
      const parsed = enrollmentCreateSchema.parse(assistantCommands[name].input.parse(rawInput));
      const sequence = await getMarketingSequence(database, actor.workspaceId, parsed.sequenceId);
      if (sequence.status !== "active") throw conflict("marketing_sequence_not_active");
      return {
        input: parsed,
        preview: { title: "Inscrever lead em sequência", summary: `O lead será inscrito na sequência “${sequence.name}”.`, details: [`Espera inicial: ${sequence.entryWaitDays} dia(s).`, parsed.enteredAt ? `Entrada informada: ${parsed.enteredAt}` : "Entrada agora."], warnings: ["Nenhum e-mail será enviado imediatamente.", "A inscrição é única por contato/sequência enquanto estiver ativa."] },
        execute: async (tx) => {
          const enrollment = await enrollLeadInSequence(tx, parsed.sequenceId, { enteredAt: parsed.enteredAt, idempotencyKey: parsed.idempotencyKey, leadId: parsed.leadId }, actor);
          return { message: "Lead inscrito na sequência.", resourceId: enrollment.id, resourceType: "marketing_enrollment" };
        },
      };
    }
    case "crm_prepare_marketing_enrollment_cancel": {
      const parsed = enrollmentCancelSchema.parse(assistantCommands[name].input.parse(rawInput));
      return {
        input: parsed,
        preview: { title: "Cancelar inscrição em sequência", summary: `A inscrição ${parsed.enrollmentId} será cancelada.`, details: ["Entregas pendentes serão canceladas."], warnings: ["Esta ação não pode ser desfeita; uma nova inscrição exigirá nova confirmação."] },
        execute: async (tx) => {
          const enrollment = await cancelMarketingEnrollment(tx, parsed.enrollmentId, actor, parsed.reason ?? "manual");
          return { message: "Inscrição cancelada.", resourceId: enrollment.id, resourceType: "marketing_enrollment" };
        },
      };
    }
    case "crm_prepare_email_campaign_update": {
      const input = assistantCommands[name].input.parse(rawInput);
      const { campaign } = await getCampaign(database, input.campaignId, actor);
      if (campaign.status !== "draft") throw conflict("campaign_not_editable");
      const changes = {
        ...(input.emailAccountId !== undefined ? { emailAccountId: input.emailAccountId } : {}),
        ...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.segmentConfig !== undefined ? { segmentConfig: input.segmentConfig } : {}),
        ...(input.resendUnopenedAfterHours !== undefined ? { resendUnopenedAfterHours: input.resendUnopenedAfterHours } : {}),
      };
      const parsed = createCampaignSchema.partial().parse(changes);
      const estimate = parsed.segmentConfig ? await estimateCampaignRecipients(database, { segmentConfig: parsed.segmentConfig }, actor) : null;
      return {
        input,
        preview: {
          title: "Atualizar campanha de e-mail",
          summary: `A campanha “${campaign.name}” será atualizada como rascunho.`,
          details: detailList([input.name !== undefined && `Nome: “${campaign.name}” → “${input.name}”`, input.subject !== undefined && `Assunto: ${input.subject}`, estimate ? `Público estimado: ${estimate.deliverable} entregável(eis), ${estimate.optedOut} opt-out.` : null]),
          warnings: ["Nenhum agendamento, teste ou envio será realizado."],
        },
        execute: async (tx) => {
          const updated = await updateCampaign(tx, input.campaignId, parsed, actor);
          return { message: "Campanha de e-mail atualizada.", resourceId: updated?.id ?? input.campaignId, resourceType: "email_campaign" };
        },
      };
    }
    case "crm_prepare_email_campaign_cancel": {
      const input = assistantCommands[name].input.parse(rawInput);
      const { campaign } = await getCampaign(database, input.campaignId, actor);
      if (campaign.status === "completed") throw conflict("campaign_not_cancellable");
      return {
        input,
        preview: { title: "Cancelar campanha de e-mail", summary: `A campanha “${campaign.name}” será cancelada.`, details: ["Entregas pendentes serão canceladas."], warnings: ["A campanha não poderá voltar a enviar após o cancelamento."] },
        execute: async (tx) => {
          const result = await cancelCampaign(tx, input.campaignId, actor);
          return { message: "Campanha de e-mail cancelada.", resourceId: result?.campaignId ?? input.campaignId, resourceType: "email_campaign" };
        },
      };
    }
    case "crm_prepare_sms_campaign_update": {
      const input = assistantCommands[name].input.parse(rawInput);
      const { campaign } = await getSmsCampaign(database, input.campaignId, actor);
      if (campaign.status !== "draft") throw conflict("sms_campaign_not_editable");
      const changes = {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.body !== undefined ? { body: input.body } : {}),
        ...(input.channelId !== undefined ? { channelId: input.channelId } : {}),
        ...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
        ...(input.segmentConfig !== undefined ? { segmentConfig: input.segmentConfig } : {}),
      };
      const parsed = createSmsCampaignSchema.partial().parse(changes);
      const estimate = parsed.segmentConfig ? await estimateSmsCampaignRecipients(database, { segmentConfig: parsed.segmentConfig }, actor) : null;
      return {
        input,
        preview: {
          title: "Atualizar campanha SMS",
          summary: `A campanha “${campaign.name}” será atualizada como rascunho.`,
          details: detailList([input.name !== undefined && `Nome: “${campaign.name}” → “${input.name}”`, input.body !== undefined && "Mensagem SMS será atualizada.", estimate ? `Público estimado: ${estimate.deliverable} entregável(eis), ${estimate.optedOut} opt-out.` : null]),
          warnings: ["Nenhum agendamento, teste ou envio será realizado."],
        },
        execute: async (tx) => {
          const updated = await updateSmsCampaign(tx, input.campaignId, parsed, actor);
          return { message: "Campanha SMS atualizada.", resourceId: updated?.id ?? input.campaignId, resourceType: "sms_campaign" };
        },
      };
    }
    case "crm_prepare_sms_campaign_cancel": {
      const input = assistantCommands[name].input.parse(rawInput);
      const { campaign } = await getSmsCampaign(database, input.campaignId, actor);
      if (campaign.status === "completed") throw conflict("sms_campaign_not_cancellable");
      return {
        input,
        preview: { title: "Cancelar campanha SMS", summary: `A campanha “${campaign.name}” será cancelada.`, details: ["Entregas pendentes serão canceladas."], warnings: ["A campanha não poderá voltar a enviar após o cancelamento."] },
        execute: async (tx) => {
          const result = await cancelSmsCampaign(tx, input.campaignId, actor);
          return { message: "Campanha SMS cancelada.", resourceId: result?.campaignId ?? input.campaignId, resourceType: "sms_campaign" };
        },
      };
    }
    case "crm_prepare_lead_archive": {
      const input = assistantCommands[name].input.parse(rawInput);
      const scope = requireLead(access, "read");
      const lead = await getLead(database, { leadId: input.leadId, membershipId: actor.membershipId, scope, workspaceId: actor.workspaceId }, { includeHistory: false });
      const eligibility = await previewLeadArchiveBatch(database, actor.workspaceId, actor.membershipId, [{ leadId: input.leadId, expectedUpdatedAt: input.expectedUpdatedAt }]);
      if (!eligibility.items[0]?.eligible) {
        const reason = eligibility.items[0]?.reason ?? "lead_archive_blocked";
        if (reason === "lead_not_found" || reason === "not_found") throw notFound("lead_not_found");
        if (reason === "permission_denied" || reason === "forbidden") throw forbidden("permission_denied");
        throw conflict(reason);
      }
      return {
        input,
        preview: {
          title: "Arquivar oportunidade",
          summary: `A oportunidade “${lead.title}” será arquivada de forma reversível.`,
          details: detailList([`Status preservado: ${lead.status}`, `Motivo: ${input.reason}`]),
          warnings: ["Clientes e oportunidades com serviço agendado são bloqueados.", "O arquivamento não marca o card como perdido ou ganho e pode ser restaurado."],
        },
        execute: async (tx) => {
          const archived = await archiveLead(tx, input.leadId, { ...actor, scope: requireLead(access, "archive") }, { expectedUpdatedAt: input.expectedUpdatedAt, reason: input.reason });
          return { message: "Oportunidade arquivada de forma reversível.", resourceId: archived?.id ?? input.leadId, resourceType: "lead" };
        },
      };
    }
    case "crm_prepare_lead_restore": {
      const input = assistantCommands[name].input.parse(rawInput);
      return {
        input,
        preview: {
          title: "Restaurar oportunidade",
          summary: "A oportunidade arquivada voltará a aparecer nas listas e relatórios.",
          details: [`Oportunidade: ${input.leadId}`, `Motivo: ${input.reason}`],
          warnings: ["O status comercial e o histórico são preservados; nenhum card novo será criado."],
        },
        execute: async (tx) => {
          const restored = await restoreLead(tx, input.leadId, { ...actor, scope: requireLead(access, "archive") }, { reason: input.reason });
          return { message: "Oportunidade restaurada.", resourceId: restored.id, resourceType: "lead" };
        },
      };
    }
    case "crm_prepare_lead_archive_batch": {
      const input = assistantCommands[name].input.parse(rawInput);
      const preview = await previewLeadArchiveBatch(database, actor.workspaceId, actor.membershipId, input.items);
      if (!preview.eligible) throw badRequest("lead_archive_batch_empty");
      return {
        input,
        preview: {
          title: "Arquivar oportunidades em lote",
          summary: `${preview.eligible} oportunidade(s) elegível(is); ${preview.blocked} bloqueada(s).`,
          details: detailList([`Solicitadas: ${input.items.length}`, `Elegíveis: ${preview.eligible}`, `Bloqueadas: ${preview.blocked}`, `Motivo: ${input.reason}`]),
          warnings: ["Cada item é revalidado individualmente; falhas parciais são devolvidas no receipt.", "Clientes e oportunidades com serviço agendado permanecem ativos."],
        },
        execute: async (tx) => {
          const result = await archiveLeadBatch(tx, { ...actor, scope: requireLead(access, "archive") }, input.items, input.reason);
          return { message: `${result.archived} oportunidade(s) arquivada(s); ${result.failed} falha(s).`, resourceType: "lead_batch", results: result.results };
        },
      };
    }
    case "crm_prepare_activity_archive": {
      const input = assistantCommands[name].input.parse(rawInput);
      const activity = await getActivity(database, { activityId: input.activityId, membershipId: actor.membershipId, scope: requireActivity(access, "read"), workspaceId: actor.workspaceId });
      return {
        input,
        preview: {
          title: "Arquivar atividade",
          summary: `A atividade “${activity.title}” será arquivada de forma reversível.`,
          details: detailList([`Status atual: ${activity.status}`, `Motivo: ${input.reason}`]),
          warnings: ["O arquivamento não conclui a atividade e não dispara automações de conclusão."],
        },
        execute: async (tx) => {
          await archiveActivity(tx, input.activityId, { ...actor, scope: requireActivity(access, "delete") }, { expectedVersion: input.expectedVersion });
          return { message: "Atividade arquivada.", resourceId: input.activityId, resourceType: "activity" };
        },
      };
    }
    case "crm_prepare_activity_cancel": {
      const input = assistantCommands[name].input.parse(rawInput);
      const activity = await getActivity(database, { activityId: input.activityId, membershipId: actor.membershipId, scope: requireActivity(access, "read"), workspaceId: actor.workspaceId });
      if (input.expectedVersion && activity.version !== input.expectedVersion) throw conflict("activity_version_changed");
      return {
        input,
        preview: {
          title: "Cancelar atividade obsoleta",
          summary: `A atividade “${activity.title}” será cancelada.`,
          details: detailList([`Status atual: ${activity.status}`, `Motivo: ${input.reason}`]),
          warnings: ["Cancelar não marca a atividade como concluída e não dispara automações de conclusão."],
        },
        execute: async (tx) => {
          await cancelActivity(tx, input.activityId, { ...actor, scope: requireActivity(access, "complete") }, { expectedVersion: input.expectedVersion });
          return { message: "Atividade cancelada.", resourceId: input.activityId, resourceType: "activity" };
        },
      };
    }
    case "crm_prepare_reconciliation_case_apply": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "reconciliation.apply.workspace")) throw forbidden("permission_denied");
      const config = await getReconciliationConfig(database, actor.workspaceId);
      if (!config.enabled) throw badRequest("reconciliation_disabled");
      if (config.mode === "observe") throw badRequest("reconciliation_observe_mode");
      const current = await getReconciliationCase(database, actor.workspaceId, input.caseId);
      if (current.case.version !== input.expectedVersion) throw conflict("reconciliation_case_version_changed");
      if (["applied", "resolved", "dismissed"].includes(current.case.status)) throw conflict("reconciliation_case_not_open");
      const action = typeof current.case.proposal === "object" && current.case.proposal && "action" in current.case.proposal ? String(current.case.proposal.action) : "unknown";
      return {
        input,
        preview: {
          title: "Aplicar decisão de conciliação",
          summary: current.case.title,
          details: detailList([`Tipo: ${current.case.caseType}`, `Confiança: ${current.case.confidence}%`, `Ação proposta: ${action}`, `Versão revisada: ${current.case.version}`]),
          warnings: [
            "A versão, as evidências, o tenant e as permissões serão revalidados antes da escrita.",
            action === "merge_contacts" ? "Esta ação arquiva contatos duplicados após prova de identidade; a revisão humana é obrigatória." : "A ação será registrada com receipt e histórico auditável.",
          ],
        },
        execute: async (tx) => {
          const result = await applyReconciliationCase(tx, actor.workspaceId, input.caseId, actor, { expectedVersion: input.expectedVersion, idempotencyKey: `assistant:${input.caseId}:${input.expectedVersion}` });
          const effect = result.effect;
          if (!effect) throw new ApiError(503, "reconciliation_effect_unavailable", "reconciliation_effect_unavailable");
          return { message: result.replayed ? "Decisão de conciliação já aplicada; receipt reutilizado." : "Decisão de conciliação aplicada.", ...(effect.resourceId ? { resourceId: effect.resourceId } : {}), resourceType: effect.resourceType ?? "reconciliation_case" };
        },
      };
    }
    case "crm_prepare_reconciliation_case_dismiss": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "reconciliation.apply.workspace")) throw forbidden("permission_denied");
      const current = await getReconciliationCase(database, actor.workspaceId, input.caseId);
      if (current.case.version !== input.expectedVersion) throw conflict("reconciliation_case_version_changed");
      if (["applied", "resolved", "dismissed"].includes(current.case.status)) throw conflict("reconciliation_case_not_open");
      return {
        input,
        preview: {
          title: "Descartar caso de conciliação",
          summary: current.case.title,
          details: detailList([`Tipo: ${current.case.caseType}`, `Versão revisada: ${current.case.version}`, `Motivo: ${input.reason}`]),
          warnings: ["O caso não será aplicado e ficará registrado como descartado para auditoria."],
        },
        execute: async (tx) => {
          const result = await dismissReconciliationCase(tx, actor.workspaceId, input.caseId, actor, { expectedVersion: input.expectedVersion, reason: input.reason });
          return { message: "Caso de conciliação descartado.", resourceId: result.case.id, resourceType: "reconciliation_case" };
        },
      };
    }
    case "crm_prepare_reconciliation_contact_only_reclassify": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "reconciliation.apply.workspace")) throw forbidden("permission_denied");
      return {
        input,
        preview: {
          title: "Reclassificar casos Quo como somente contato",
          summary: "Casos sem evidência comercial serão resolvidos sem criar oportunidades.",
          details: detailList([input.caseIds?.length ? `Casos indicados: ${input.caseIds.length}` : "Casos Quo elegíveis", `Limite: ${input.limit}`, input.createContacts ? "Criar contatos identificáveis ausentes" : "Não criar contatos ausentes"]),
          warnings: ["Nenhuma oportunidade, campanha ou mensagem será criada.", "Casos modificados depois desta prévia são ignorados de forma segura."],
        },
        execute: async (tx) => {
          const result = await reclassifyReconciliationCases(tx, actor.workspaceId, actor, { ...input, target: "contact_only" });
          return { message: `${result.resolved} caso(s) reclassificado(s); ${result.contactsCreated} contato(s) criado(s).`, resourceType: "reconciliation_batch" };
        },
      };
    }
    case "crm_prepare_reconciliation_scan": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "reconciliation.manage.workspace")) throw forbidden("permission_denied");
      return {
        input,
        preview: { title: input.mode === "full" ? "Varredura completa de conciliação" : "Varredura incremental de conciliação", summary: "O worker executará a varredura de forma assíncrona.", details: [`Modo: ${input.mode}`, "Eventos e casos permanecem idempotentes."], warnings: ["A varredura completa pode levar mais tempo e não altera registros por si só."] },
        execute: async (tx) => {
          const result = await requestReconciliationScan(tx, actor.workspaceId, actor, { mode: input.mode, requestId: input.requestId });
          return { message: result.coalesced ? "Varredura já estava pendente ou em execução; execução existente reutilizada." : "Varredura solicitada.", resourceId: result.run.id, resourceType: "reconciliation_scan" };
        },
      };
    }
    case "crm_prepare_reconciliation_config_update": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "reconciliation.manage.workspace")) throw forbidden("permission_denied");
      return {
        input,
        preview: { title: "Atualizar configuração de conciliação", summary: "A política da instância será alterada após confirmação.", details: detailList([input.mode && `Modo: ${input.mode}`, input.timezone && `Timezone: ${input.timezone}`, input.enabled !== undefined && `Ativo: ${input.enabled}`, input.rules && `${Object.keys(input.rules).length} regra(s) alterada(s)`]), warnings: ["Modo automático controlado deve ser habilitado apenas após validar as regras seguras."] },
        execute: async (tx) => {
          await updateReconciliationConfig(tx, actor.workspaceId, input);
          return { message: "Configuração de conciliação atualizada.", resourceType: "reconciliation_config" };
        },
      };
    }
    case "crm_prepare_reconciliation_apply_eligible": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "reconciliation.apply.workspace")) throw forbidden("permission_denied");
      return {
        input,
        preview: { title: "Aplicar casos elegíveis de conciliação", summary: "Somente casos elegíveis pelas regras automáticas serão aplicados.", details: [`Limite: ${input.limit}`, input.caseIds?.length ? `Casos indicados: ${input.caseIds.length}` : "Todos os casos elegíveis"], warnings: ["Casos ambíguos, merges não comprovados e revisão manual são ignorados."] },
        execute: async (tx) => {
          const result = await applyEligibleReconciliationCases(tx, actor.workspaceId, actor, input);
          return { message: `${result.applied} caso(s) aplicado(s), ${result.evaluated} avaliado(s).`, resourceType: "reconciliation_batch" };
        },
      };
    }
    case "crm_prepare_reconciliation_effect_revert": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "reconciliation.apply.workspace")) throw forbidden("permission_denied");
      const effect = await getReconciliationEffect(database, actor.workspaceId, input.effectId);
      if (!effect.reversible) throw badRequest("reconciliation_effect_not_reversible");
      return {
        input,
        preview: { title: "Reverter alteração de conciliação", summary: `A ação ${effect.actionType} será revertida.`, details: [`Status atual: ${effect.status}`, effect.resourceType ? `Recurso: ${effect.resourceType}` : "Sem recurso externo"], warnings: ["A reversão é bloqueada se o estado atual não corresponder ao efeito aplicado."] },
        execute: async (tx) => {
          const result = await revertReconciliationEffect(tx, actor.workspaceId, input.effectId, actor);
          return { message: result.replayed ? "Alteração já revertida." : "Alteração revertida.", ...(effect.resourceId ? { resourceId: effect.resourceId } : {}), resourceType: effect.resourceType ?? "reconciliation_effect" };
        },
      };
    }
    case "erp_prepare_quote_draft": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "erp.create_quote")) throw forbidden("permission_denied");
      const customer = await getCustomer(database, input.customerId, actor);
      const parsed = createQuoteSchema.parse({ ...input, currency: input.currency ?? "BRL" });
      const totals = documentTotals(parsed.lines);
      return {
        input,
        preview: { title: "Criar orçamento em rascunho", summary: `Orçamento para ${customer.displayName} com ${parsed.lines.length} linha(s).`, details: [`Total calculado: ${totals.total} ${parsed.currency}`, "O documento será criado como rascunho."], warnings: ["Nenhum envio, emissão ou pagamento será realizado."] },
        execute: async (tx) => {
          const quote = await createQuote(tx, parsed, actor);
          return { message: "Orçamento criado em rascunho.", ...(quote ? { resourceId: quote.id } : {}), resourceType: "erp_quote" };
        },
      };
    }
    case "erp_prepare_order_draft": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "erp.create_order")) throw forbidden("permission_denied");
      const customer = await getCustomer(database, input.customerId, actor);
      const parsed = createOrderSchema.parse({ ...input, currency: input.currency ?? "BRL" });
      const totals = documentTotals(parsed.lines);
      return {
        input,
        preview: { title: "Criar pedido em rascunho", summary: `Pedido para ${customer.displayName} com ${parsed.lines.length} linha(s).`, details: [`Total calculado: ${totals.total} ${parsed.currency}`, "O documento será criado como rascunho."], warnings: ["Nenhum envio, emissão ou pagamento será realizado."] },
        execute: async (tx) => {
          const order = await createOrder(tx, parsed, actor);
          return { message: "Pedido criado em rascunho.", ...(order ? { resourceId: order.id } : {}), resourceType: "erp_order" };
        },
      };
    }
    case "erp_prepare_invoice_draft": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "erp.create_invoice")) throw forbidden("permission_denied");
      const customer = await getCustomer(database, input.customerId, actor);
      const parsed = createInvoiceSchema.parse({ ...input, currency: input.currency ?? "BRL" });
      const totals = documentTotals(parsed.lines);
      return {
        input,
        preview: { title: "Criar fatura em rascunho", summary: `Fatura para ${customer.displayName} com ${parsed.lines.length} linha(s).`, details: [`Total calculado: ${totals.total} ${parsed.currency}`, "O documento será criado como rascunho."], warnings: ["Nenhum envio, emissão ou pagamento será realizado."] },
        execute: async (tx) => {
          const invoice = await createInvoice(tx, parsed, actor);
          return { message: "Fatura criada em rascunho.", ...(invoice ? { resourceId: invoice.id } : {}), resourceType: "erp_invoice" };
        },
      };
    }
    case "erp_prepare_expense_draft": {
      const input = assistantCommands[name].input.parse(rawInput);
      if (!hasPermission(access.permissions, "erp.manage_expenses")) throw forbidden("permission_denied");
      const expense = createExpenseSchema.parse({ ...input, status: "draft", currency: input.currency ?? "BRL" });
      return {
        input,
        preview: { title: "Criar despesa em rascunho", summary: `A despesa “${input.description}” será criada como rascunho.`, details: [`Valor: ${input.amount} ${input.currency ?? "BRL"}`, "Nenhum pagamento será registrado."], warnings: [] },
        execute: async (tx) => {
          const created = await createExpense(tx, expense, actor);
          return { message: "Despesa criada em rascunho.", resourceId: created.id, resourceType: "erp_expense" };
        },
      };
    }
  }
}
