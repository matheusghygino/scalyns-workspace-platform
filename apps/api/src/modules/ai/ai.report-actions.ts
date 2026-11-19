import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  aiReportActions, aiReportEffects, aiReportItems, communicationCalls, communicationConversations,
  communicationConversationParticipants, communicationIdentities, communicationMessages,
  contacts, fieldDefinitions, leads, pipelineStages, pipelines, type db,
} from "@scalyns/db";
import type { AiReportFact, AiRuleConfig, AiSource } from "@scalyns/api-contracts";
import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { hasPermission, resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { createActivity } from "../activities/activity.service.js";
import { createActivitySchema } from "../activities/activity.validators.js";
import { createWorkRequest } from "../work-requests/work-request.service.js";
import { createWorkRequestSchema } from "../work-requests/work-request.validators.js";
import { createLead, getLead, moveLead, updateLead } from "../pipelines/pipeline.service.js";
import { createLeadSchema } from "../pipelines/pipeline.validators.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { findContactDuplicates } from "../contacts/contacts.repository.js";
import { createContact, getContact, updateContact } from "../contacts/contacts.service.js";
import { aiHash, aiLeadHash } from "./ai.context.js";
import { aiRuleConnections, findAiRule, type AiActor } from "./ai.policy.js";
import { aiConfigSchema } from "./ai.validators.js";
import { findReport, type ReportRow } from "./ai.report-service.js";
import { recordAcquisitionRequest } from "../acquisition/acquisition-cycle.service.js";

type Item = typeof aiReportItems.$inferSelect;
type LeadRow = typeof leads.$inferSelect;
type PipelineRow = typeof pipelines.$inferSelect;
const normalized = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();
const contactBuiltins = new Set(["fullName", "firstName", "lastName", "email", "phone"]);
const leadBuiltins = new Set(["title", "description"]);
const phoneDigits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");
const phonesFromKey = (key: string) => key.startsWith("phone:") ? key.slice(6).split(",").map(phoneDigits).filter(Boolean) : [];
const fieldAllowed = (target: "contact" | "lead", key: string, config: AiRuleConfig) =>
  target === "contact" ? contactBuiltins.has(key) || (config.allowedContactFields ?? []).includes(key) : leadBuiltins.has(key) || config.allowedFields.includes(key);
const customFieldValue = (dataType: string, value: string): unknown => {
  if (dataType === "number") { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : value; }
  if (dataType === "boolean") return value === "true" ? true : value === "false" ? false : value;
  if (dataType === "multi_select") return value.split(",").map((entry) => entry.trim()).filter(Boolean);
  return value;
};
function fieldValues(facts: AiReportFact[], config: AiRuleConfig) {
  const contact: Record<string, string> = {}, lead: Record<string, string> = {};
  for (const fact of facts) for (const field of fact.fields ?? []) {
    if (!fieldAllowed(field.target, field.key, config)) continue;
    const value = field.value.trim();
    if (!value) continue;
    if (field.target === "contact") contact[field.key] = value; else lead[field.key] = value;
  }
  return { contact, lead };
}
function leadRank(lead: LeadRow, pipeline: PipelineRow) {
  if (lead.archivedAt) return 4;
  if (lead.status === "lost") return 3;
  if (pipeline.purpose === "customers") return 0;
  if (pipeline.purpose === "reactivation") return 1;
  if (pipeline.purpose === "sales") return 2;
  return 2;
}
async function leadRows(database: typeof db, workspaceId: string, item: Item, contactId: string | null) {
  const rows = item.leadId
    ? await database.select({ lead: leads, pipeline: pipelines }).from(leads).innerJoin(pipelines, and(eq(pipelines.id, leads.pipelineId), eq(pipelines.workspaceId, leads.workspaceId))).where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, item.leadId)))
    : contactId
      ? await database.select({ lead: leads, pipeline: pipelines }).from(leads).innerJoin(pipelines, and(eq(pipelines.id, leads.pipelineId), eq(pipelines.workspaceId, leads.workspaceId))).where(and(
        eq(leads.workspaceId, workspaceId),
        or(eq(leads.primaryContactId, contactId), sql`exists (select 1 from lead_contact_links lcl where lcl.lead_id=${leads.id} and lcl.contact_id=${contactId})`),
      ))
      : [];
  return rows.sort((a, b) => leadRank(a.lead, a.pipeline) - leadRank(b.lead, b.pipeline) || b.lead.updatedAt.getTime() - a.lead.updatedAt.getTime());
}
async function contactRows(database: typeof db, workspaceId: string, item: Item, phones: string[], email: string | undefined) {
  if (item.contactId) {
    const [contact] = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, item.contactId), isNull(contacts.archivedAt))).limit(1);
    if (contact) return { contact, ambiguous: false };
  }
  const duplicates = await findContactDuplicates(database, workspaceId, { phones, emails: email ? [email] : [] });
  return { contact: duplicates.contacts.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0] ?? null, ambiguous: duplicates.contacts.length > 1 };
}
async function openStage(database: typeof db, workspaceId: string, pipelineId: string) {
  const [stage] = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipelineId), eq(pipelineStages.type, "open"), isNull(pipelineStages.archivedAt))).orderBy(pipelineStages.order).limit(1);
  return stage ?? null;
}
async function pipelineTarget(database: typeof db, workspaceId: string, key: "sales" | "re_engagement", purpose: "sales" | "reactivation") {
  const [pipeline] = await database.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt), or(eq(pipelines.key, key), eq(pipelines.purpose, purpose)))).orderBy(sql`${pipelines.isDefault} desc`, pipelines.createdAt).limit(1);
  if (!pipeline) return null;
  const stage = await openStage(database, workspaceId, pipeline.id);
  return stage ? { pipeline, stage } : null;
}
async function salesTarget(database: typeof db, workspaceId: string) { return pipelineTarget(database, workspaceId, "sales", "sales"); }
async function reopenTarget(database: typeof db, workspaceId: string, pipeline: PipelineRow) {
  if (pipeline.purpose === "customers") {
    const reactivation = await pipelineTarget(database, workspaceId, "re_engagement", "reactivation");
    if (reactivation) return reactivation;
  }
  const stage = await openStage(database, workspaceId, pipeline.id);
  return stage ? { pipeline, stage } : null;
}
function contactPayload(name: string, phones: string[], fields: Record<string, string>) {
  return {
    ...fields,
    ...(!fields.fullName && name ? { fullName: name } : {}),
    ...(!fields.phone && phones[0] ? { phone: phones[0] } : {}),
  };
}

export async function proposeReportActions(database: typeof db, report: ReportRow, item: Item, config: AiRuleConfig) {
  if (config.mode === "summary" || item.warnings.includes("ai_evidence_fallback")) return;
  const outputs = item.outputs as unknown as AiReportFact[];
  const sources = item.sources as unknown as AiSource[];
  const active = outputs.filter((fact) => fact.area !== "spam");
  if (!active.length) return;

  const values = fieldValues(active, config);
  const phones = [...new Set([...phonesFromKey(item.personKey), ...(values.contact.phone ? [phoneDigits(values.contact.phone)] : [])].filter(Boolean))];
  let { contact, ambiguous } = await contactRows(database, report.workspaceId, item, phones, values.contact.email);
  const targetRows = await leadRows(database, report.workspaceId, item, contact?.id ?? null);
  const target = targetRows[0];
  if (!contact && target?.lead.primaryContactId) {
    const [linked] = await database.select().from(contacts).where(and(eq(contacts.workspaceId, report.workspaceId), eq(contacts.id, target.lead.primaryContactId), isNull(contacts.archivedAt))).limit(1);
    contact = linked ?? null; ambiguous = false;
  }

  const evidence = [...new Map(active.flatMap((fact) => fact.evidence).filter((entry) => !entry.sourceId.startsWith("metadata:")).map((entry) => [entry.sourceId, entry])).values()].slice(0, 12);
  if (!evidence.length) return;
  const summary = active[0]!.summary;
  const requestEvidenceIds = [...new Set(active.filter((fact) => fact.area === "sales" && fact.outcomes.some((outcome) => ["new_lead", "qualified", "service_booked", "visit_booked"].includes(outcome))).flatMap((fact) => fact.evidence).filter((entry) => sources.some((source) => source.id === entry.sourceId && source.speaker === "external")).map((entry) => entry.sourceId))];
  const contactValues = contactPayload(values.contact.fullName ?? item.name, phones, values.contact);
  const personName = String(contactValues.fullName ?? item.name);
  const ownerMembershipId = typeof item.context.ownerMembershipId === "string" ? item.context.ownerMembershipId : null;
  const base = { workspaceId: report.workspaceId, reportId: report.id, itemId: item.id, evidence, ownerMembershipId };
  const add = async (input: { kind: string; title: string; description: string; payload: Record<string, unknown>; key: Record<string, unknown> }) =>
    database.insert(aiReportActions).values({ ...base, kind: input.kind, title: input.title, description: input.description, priority: "normal", payload: input.payload, dedupeKey: aiHash({ person: item.personKey, ...input.key }) }).onConflictDoNothing();

  const canCreateContact = Boolean(phones[0] || values.contact.phone || values.contact.email);
  if (!contact && !ambiguous && canCreateContact) {
    if (target) {
      await add({ kind: "contact_create", title: `Criar contato: ${personName}`, description: `Criar contato a partir do atendimento com ${personName}.`, payload: { leadId: target.lead.id, contact: contactValues }, key: { kind: "contact_create", contact: contactValues } });
    } else {
      const sales = await salesTarget(database, report.workspaceId);
      if (sales) await add({
        kind: "lead_create", title: `Criar lead em ${sales.pipeline.name}: ${personName}`,
        description: `Criar contato e card em ${sales.pipeline.name} (${sales.stage.name}) a partir deste atendimento.`,
        payload: { pipelineId: sales.pipeline.id, stageId: sales.stage.id, pipelineName: sales.pipeline.name, contact: contactValues, lead: values.lead, title: values.lead.title ?? personName, description: values.lead.description ?? summary, source: "Quo AI" },
        key: { kind: "lead_create", contact: contactValues, lead: values.lead, pipeline: sales.pipeline.id },
      });
    }
  } else if (contact && Object.keys(values.contact).length) {
    await add({ kind: "contact_update", title: `Atualizar contato: ${personName}`, description: `Adicionar ou atualizar dados do contato a partir do atendimento.`, payload: { contactId: contact.id, contact: values.contact }, key: { kind: "contact_update", contact: contact.id, fields: values.contact } });
  }

  if (target) {
    const reopen = target.lead.status === "lost" || Boolean(target.lead.archivedAt);
    const fields = values.lead;
    if (reopen || Object.keys(fields).length || requestEvidenceIds.length) {
      const destination = reopen ? await reopenTarget(database, report.workspaceId, target.pipeline) : null;
      if (!reopen || destination) await add({
        kind: reopen ? "lead_reopen" : "lead_update",
        title: `${reopen ? "Reabrir" : "Atualizar"} lead em ${(destination?.pipeline ?? target.pipeline).name}: ${target.lead.title}`,
        description: `${reopen ? "Reabrir o card e atualizar" : "Atualizar"} os dados do lead a partir deste atendimento.`,
        payload: { leadId: target.lead.id, pipelineId: target.pipeline.id, pipelineName: target.pipeline.name, fromStageId: target.lead.stageId, reopenPipelineId: destination?.pipeline.id ?? null, reopenStageId: destination?.stage.id ?? null, snapshotHash: aiLeadHash(target.lead), lead: fields, requestEvidenceIds },
        key: { kind: reopen ? "lead_reopen" : "lead_update", lead: target.lead.id, fields, requests: requestEvidenceIds },
      });
    }
  } else if (contact) {
    const sales = await salesTarget(database, report.workspaceId);
    if (sales) await add({
      kind: "lead_create", title: `Criar lead em ${sales.pipeline.name}: ${personName}`,
      description: `Criar um card em ${sales.pipeline.name} (${sales.stage.name}) para este atendimento.`,
      payload: { pipelineId: sales.pipeline.id, stageId: sales.stage.id, pipelineName: sales.pipeline.name, contactId: contact.id, contact: values.contact, lead: values.lead, title: values.lead.title ?? personName, description: values.lead.description ?? summary, source: "Quo AI" },
      key: { kind: "lead_create", contact: contact.id, pipeline: sales.pipeline.id },
    });
  }

  for (const fact of active) {
    for (const task of fact.actions) {
      if (task.kind === "activity" && !config.planner?.activities || task.kind === "work_request" && !config.planner?.workRequests) continue;
      const taskEvidence = fact.evidence.filter((entry) => task.evidenceIds.includes(entry.sourceId) && !entry.sourceId.startsWith("metadata:"));
      if (!taskEvidence.length) continue;
      const events = [...new Set(taskEvidence.map((entry) => sources.find((source) => source.id === entry.sourceId)?.resourceId).filter(Boolean))].sort();
      const dedupeKey = aiHash({ ...(events.length ? {} : { person: item.personKey }), kind: task.kind, intent: task.intent, ...(task.intent === "other" || task.kind === "work_request" ? { title: normalized(task.title) } : {}), events });
      await database.insert(aiReportActions).values({ ...base, kind: task.kind, title: task.title, description: task.description, priority: task.priority, dueAt: task.dueAt ? new Date(task.dueAt) : null, payload: { intent: task.intent, boardId: config.planner?.workRequestBoardId ?? null }, evidence: taskEvidence, dedupeKey }).onConflictDoNothing();
    }
  }

  if (!target || target.lead.pipelineId !== String(report.config.pipelineId) || target.lead.status !== "open") return;
  const stages = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, report.workspaceId), eq(pipelineStages.pipelineId, target.lead.pipelineId), isNull(pipelineStages.archivedAt)));
  const current = stages.find((stage) => stage.id === target.lead.stageId);
  if (!current) return;
  const candidates = active.flatMap((fact) => fact.outcomes.map((outcome) => ({ fact, outcome, at: Math.max(0, ...fact.evidence.map((entry) => Date.parse(sources.find((source) => source.id === entry.sourceId)?.occurredAt ?? "" ) || 0)) }))).sort((a, b) => b.at - a.at);
  for (const candidate of candidates) {
    const outcome = candidate.outcome === "service_booked" ? "schedule_cleaning" : candidate.outcome === "service_completed" ? "job_completed" : candidate.outcome;
    const mapping = config.reconciliation.stageMappings.find((entry) => entry.outcome === outcome);
    const stage = stages.find((entry) => entry.id === mapping?.stageId);
    if (!stage || stage.id === target.lead.stageId || stage.type === "archived") continue;
    if (stage.type === "lost" ? outcome !== "lost" : stage.type === "won" ? outcome !== "won" : stage.type !== "open" || stage.order <= current.order) continue;
    const stageEvidence = candidate.fact.evidence.filter((entry) => !entry.sourceId.startsWith("metadata:"));
    if (!stageEvidence.length) continue;
    await database.insert(aiReportActions).values({
      ...base, kind: "stage", title: `${current.name} → ${stage.name}`, description: candidate.fact.summary, evidence: stageEvidence,
      dedupeKey: aiHash({ person: item.personKey, kind: "stage", from: current.id, to: stage.id, events: stageEvidence.map((entry) => sources.find((source) => source.id === entry.sourceId)?.resourceId).sort() }),
      payload: { stageId: stage.id, fromStageId: target.lead.stageId, pipelineId: target.lead.pipelineId, snapshotHash: aiLeadHash(target.lead), outcome },
    }).onConflictDoNothing();
    break;
  }
}
export interface ReportActionReview {
  id: string; expectedVersion: number; action: "apply" | "discard";
  ownerMembershipId?: string | null; dueAt?: string | null; boardId?: string;
}

async function parseCustomFields(database: typeof db, workspaceId: string, entityType: "contact" | "lead", values: Record<string, string>) {
  const definitions = await database.select().from(fieldDefinitions).where(and(
    eq(fieldDefinitions.entityType, entityType),
    eq(fieldDefinitions.isSystem, false),
    or(eq(fieldDefinitions.workspaceId, workspaceId), isNull(fieldDefinitions.workspaceId)),
  ));
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!key.startsWith("custom.")) continue;
    const field = definitions.find((entry) => entry.key === key.slice(7));
    if (!field) continue;
    fields[field.key] = customFieldValue(field.dataType, value);
  }
  return fields;
}
function contactValues(payload: Record<string, unknown>) {
  const value = payload.contact;
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, string> : {};
}
async function ensureContact(database: typeof db, actionId: string, payload: Record<string, unknown>, actor: AiActor, report: ReportRow, ownerMembershipId: string | null) {
  const values = contactValues(payload);
  if (typeof payload.contactId === "string") {
    const current = await getContact(database, { contactId: payload.contactId, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
    return current.contact;
  }
  const customFields = await parseCustomFields(database, actor.workspaceId, "contact", values);
  const emails = values.email ? [{ email: values.email, isPrimary: true, label: "Quo" }] : [];
  const phones = values.phone ? [{ phone: values.phone, isPrimary: true, label: "Quo" }] : [];
  const created = await createContact(database, {
    addresses: [], customFields, emails, forced: false,
    firstName: values.firstName, fullName: values.fullName ?? values.firstName, lastName: values.lastName,
    ownerMembershipId: ownerMembershipId ?? undefined, phones, primaryEmail: values.email, primaryPhone: values.phone, tags: [], type: "person",
  }, actor, { auditMetadata: { aiReportId: report.id, aiReportActionId: actionId } });
  if ("warning" in created) throw conflict("ai_contact_duplicate");
  return created.contact;
}
async function updateContactFromAction(database: typeof db, contactId: string, values: Record<string, string>, actor: AiActor) {
  const current = await getContact(database, { contactId, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
  const emails = [...current.emails.map((row) => ({ email: row.email, isPrimary: row.isPrimary, label: row.label ?? undefined }))];
  if (values.email && !emails.some((row) => row.email.toLowerCase() === values.email!.toLowerCase())) emails.push({ email: values.email, isPrimary: false, label: "Quo" });
  const phones = [...current.phones.map((row) => ({ phone: row.phone, isPrimary: row.isPrimary, label: row.label ?? undefined }))];
  if (values.phone && !phones.some((row) => phoneDigits(row.phone) === phoneDigits(values.phone))) phones.push({ phone: values.phone, isPrimary: false, label: "Quo" });
  const customFields = await parseCustomFields(database, actor.workspaceId, "contact", values);
  return updateContact(database, contactId, {
    customFields: Object.keys(customFields).length ? customFields : undefined,
    emails: emails.length !== current.emails.length ? emails : undefined,
    phones: phones.length !== current.phones.length ? phones : undefined,
    primaryEmail: values.email ?? undefined, primaryPhone: values.phone ?? undefined,
    fullName: values.fullName ?? undefined, firstName: values.firstName ?? undefined, lastName: values.lastName ?? undefined,
  }, { ...actor, scope: "workspace" });
}
async function linkCrmRecord(database: typeof db, item: Item, contactId: string | null, leadId: string | null) {
  const conversationIds = item.conversationId ? [item.conversationId] : [];
  if (contactId) {
    if (leadId) await database.update(leads).set({ primaryContactId: contactId }).where(and(eq(leads.workspaceId, item.workspaceId), eq(leads.id, leadId), isNull(leads.primaryContactId)));
    if (conversationIds.length) await database.update(communicationConversations).set({ contactId, updatedAt: new Date() }).where(and(
      eq(communicationConversations.workspaceId, item.workspaceId), inArray(communicationConversations.id, conversationIds), isNull(communicationConversations.contactId),
    ));
    if (conversationIds.length) await database.update(communicationMessages).set({ contactId }).where(and(eq(communicationMessages.workspaceId, item.workspaceId), inArray(communicationMessages.conversationId, conversationIds), isNull(communicationMessages.contactId)));
    if (conversationIds.length) await database.update(communicationConversationParticipants).set({ contactId }).where(and(eq(communicationConversationParticipants.workspaceId, item.workspaceId), inArray(communicationConversationParticipants.conversationId, conversationIds), isNull(communicationConversationParticipants.contactId)));
    if (item.callIds.length) await database.update(communicationCalls).set({ contactId }).where(and(eq(communicationCalls.workspaceId, item.workspaceId), inArray(communicationCalls.id, item.callIds), isNull(communicationCalls.contactId)));
    const phones = phonesFromKey(item.personKey);
    if (phones.length) await database.update(communicationIdentities).set({ contactId, updatedAt: new Date() }).where(and(eq(communicationIdentities.workspaceId, item.workspaceId), isNull(communicationIdentities.contactId), inArray(communicationIdentities.phone, phones)));
  }
  if (leadId) {
    if (conversationIds.length) await database.update(communicationConversations).set({ leadId, updatedAt: new Date() }).where(and(eq(communicationConversations.workspaceId, item.workspaceId), inArray(communicationConversations.id, conversationIds), isNull(communicationConversations.leadId)));
    if (conversationIds.length) await database.update(communicationMessages).set({ leadId }).where(and(eq(communicationMessages.workspaceId, item.workspaceId), inArray(communicationMessages.conversationId, conversationIds), isNull(communicationMessages.leadId)));
    if (conversationIds.length) await database.update(communicationConversationParticipants).set({ leadId }).where(and(eq(communicationConversationParticipants.workspaceId, item.workspaceId), inArray(communicationConversationParticipants.conversationId, conversationIds), isNull(communicationConversationParticipants.leadId)));
    if (item.callIds.length) await database.update(communicationCalls).set({ leadId }).where(and(eq(communicationCalls.workspaceId, item.workspaceId), inArray(communicationCalls.id, item.callIds), isNull(communicationCalls.leadId)));
  }
  await database.update(aiReportItems).set({ contactId: contactId ?? undefined, leadId: leadId ?? undefined, updatedAt: new Date() }).where(and(eq(aiReportItems.workspaceId, item.workspaceId), eq(aiReportItems.reportId, item.reportId), eq(aiReportItems.personKey, item.personKey)));
}
async function leadCreateFromAction(database: typeof db, payload: Record<string, unknown>, values: Record<string, string>, actor: AiActor, report: ReportRow, actionId: string, ownerMembershipId: string | null, occurredAt: Date | null) {
  const contact = await ensureContact(database, actionId, payload, actor, report, ownerMembershipId);
  const leadValues = payload.lead && typeof payload.lead === "object" ? payload.lead as Record<string, string> : values;
  const customFields = await parseCustomFields(database, actor.workspaceId, "lead", leadValues);
  const created = await createLead(database, createLeadSchema.parse({
    contactLinks: [{ contactId: contact.id, role: "primary" }], customFields, description: leadValues.description ?? undefined,
    ownerMembershipId: ownerMembershipId ?? undefined, pipelineId: String(payload.pipelineId), primaryContactId: contact.id,
    source: String(payload.source ?? "Quo AI"), stageId: String(payload.stageId), title: String(payload.title ?? contact.fullName ?? "Quo lead"),
  }), actor, { acquiredAt: occurredAt, acquisitionDateSource: occurredAt ? "quo_report_evidence" : "historical_date_unknown", auditMetadata: { aiReportId: report.id, aiReportActionId: actionId }, emitAutomationEvents: false });
  return { contact, lead: created.lead };
}
async function updateLeadFromAction(database: typeof db, leadId: string, payload: Record<string, unknown>, actor: AiActor, ownerMembershipId: string | null, reportId: string) {
  const current = await getLead(database, { leadId, scope: "workspace", ...actor });
  const values = payload.lead && typeof payload.lead === "object" ? payload.lead as Record<string, string> : {};
  const customFields = await parseCustomFields(database, actor.workspaceId, "lead", values);
  const contactId = typeof payload.contactId === "string" ? payload.contactId : current.primaryContactId;
  const changed = Object.entries(customFields).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(current.customFields[key])) || values.description !== undefined && values.description !== current.description || values.title !== undefined && values.title !== current.title || contactId !== current.primaryContactId || ownerMembershipId !== null && ownerMembershipId !== current.ownerMembershipId;
  if (!changed) return current;
  const updated = await updateLead(database, leadId, {
    customFields: Object.keys(customFields).length ? { ...current.customFields, ...customFields } : undefined,
    description: values.description ?? undefined, primaryContactId: contactId ?? undefined,
    title: values.title ?? undefined, ownerMembershipId: ownerMembershipId ?? undefined,
  }, { ...actor, scope: "workspace" }, { emitAutomationEvents: false });
  // Rebase only matching snapshots from this reviewed plan. A preceding human/external edit
  // leaves a different hash and therefore still invalidates the proposed stage transition.
  if (current.pipelineId === updated.pipelineId && current.stageId === updated.stageId && current.status === updated.status) await database.update(aiReportActions).set({
    payload: sql`jsonb_set(${aiReportActions.payload},'{snapshotHash}',to_jsonb(${aiLeadHash(updated)}::text))`,
  }).where(and(eq(aiReportActions.workspaceId, actor.workspaceId), eq(aiReportActions.reportId, reportId), eq(aiReportActions.kind, "stage"), eq(aiReportActions.state, "suggested"),
    sql`${aiReportActions.payload}->>'snapshotHash'=${aiLeadHash(current)}`,
    sql`exists (select 1 from ai_report_items i where i.id=${aiReportActions.itemId} and i.workspace_id=${actor.workspaceId} and i.report_id=${reportId} and i.lead_id=${leadId})`));
  return updated;
}
export async function reviewReportActions(database: typeof db, reportId: string, changes: ReportActionReview[], actor: AiActor) {
  const report = await findReport(database, reportId, actor, "apply");
  if (!["ready", "partial"].includes(report.state)) throw conflict("ai_report_not_ready");
  const principal = await resolveMembershipPermissions(database, actor.membershipId);
  const currentRule = await findAiRule(database, actor.workspaceId, report.ruleId);
  const currentPermissions = aiConfigSchema.parse(currentRule.config);
  if (changes.some((change) => change.action === "apply")) {
    await assertIntegrationUse(database, actor.workspaceId, String(report.config.connectionId), "ai.apply");
    await aiRuleConnections(database, currentRule, "apply");
  }
  const results: Array<{ id: string; state: string; resourceId?: string; resourceType?: string; errorCode?: string }> = [];
  for (const change of changes) {
    try {
      const result = await database.transaction(async (tx) => {
        const database = tx as unknown as typeof db;
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`report-review:${actor.workspaceId}:${report.id}`},0))`);
        const [action] = await tx.select().from(aiReportActions).where(and(eq(aiReportActions.id, change.id), eq(aiReportActions.reportId, report.id), eq(aiReportActions.workspaceId, actor.workspaceId))).for("update");
        if (!action) throw notFound("ai_report_action_not_found");
        if (action.state === "applied") return { id: action.id, state: action.state, resourceId: action.resourceId!, resourceType: action.resourceType! };
        if (action.state !== "suggested" || action.version !== change.expectedVersion) throw conflict("ai_analysis_changed");
        if (change.action === "discard") {
          await tx.update(aiReportActions).set({ state: "discarded", version: action.version + 1, updatedAt: new Date() }).where(eq(aiReportActions.id, action.id));
          await createAuditLog(database, { action: "ai.report.action.discarded", workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "ai_report", resourceId: report.id, metadata: { actionId: action.id } });
          return { id: action.id, state: "discarded" };
        }
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor.workspaceId + action.dedupeKey},0))`);
        const [effect] = await tx.select().from(aiReportEffects).where(and(eq(aiReportEffects.workspaceId, actor.workspaceId), eq(aiReportEffects.dedupeKey, action.dedupeKey)));
        const [item] = await tx.select().from(aiReportItems).where(and(eq(aiReportItems.id, action.itemId), eq(aiReportItems.workspaceId, actor.workspaceId)));
        if (!item) throw notFound("ai_report_action_not_found");
        if (item.warnings.includes("ai_evidence_fallback")) throw badRequest("ai_report_evidence_required");
        if (item.leadId) await getLead(database, { ...actor, scope: "workspace", leadId: item.leadId });
        let resourceId = effect?.resourceId, resourceType = effect?.resourceType;
        const ownerMembershipId = change.ownerMembershipId === undefined ? action.ownerMembershipId ?? actor.membershipId : change.ownerMembershipId ?? actor.membershipId;
        const dueAt = change.dueAt === undefined ? action.dueAt?.toISOString() ?? null : change.dueAt;
        const provenance = `\n\nDaily AI report ${report.id} · conversation ${item.conversationId} · action ${action.id}\n${action.evidence.map((entry) => `${entry.sourceId}: ${entry.quote}`).join("\n")}`;
        const evidenceDates = (item.sources as unknown as AiSource[]).filter((source) => action.evidence.some((entry) => entry.sourceId === source.id) && !source.id.startsWith("metadata:")).map((source) => Date.parse(source.occurredAt)).filter(Number.isFinite);
        const occurredAt = evidenceDates.length ? new Date(Math.min(...evidenceDates)) : null;
        if (!effect) {
          if (action.kind === "contact_create") {
            const contact = await ensureContact(database, action.id, action.payload, actor, report, ownerMembershipId);
            await linkCrmRecord(database, item, contact.id, typeof action.payload.leadId === "string" ? action.payload.leadId : item.leadId);
            resourceId = contact.id; resourceType = "contact";
          } else if (action.kind === "contact_update") {
            if (typeof action.payload.contactId !== "string") throw badRequest("contact_not_found");
            const contact = await updateContactFromAction(database, action.payload.contactId, contactValues(action.payload), actor);
            await linkCrmRecord(database, item, contact.id, typeof action.payload.leadId === "string" ? action.payload.leadId : item.leadId);
            resourceId = contact.id; resourceType = "contact";
          } else if (action.kind === "lead_create") {
            const created = await leadCreateFromAction(database, action.payload, {}, actor, report, action.id, ownerMembershipId, occurredAt);
            await linkCrmRecord(database, item, created.contact.id, created.lead.id);
            resourceId = created.lead.id; resourceType = "lead";
          } else if (action.kind === "lead_update") {
            const lead = await updateLeadFromAction(database, String(action.payload.leadId), action.payload, actor, ownerMembershipId, report.id);
            const requestSources = (item.sources as unknown as AiSource[]).filter((source) => source.speaker === "external" && Array.isArray(action.payload.requestEvidenceIds) && action.payload.requestEvidenceIds.includes(source.id) && action.evidence.some((entry) => entry.sourceId === source.id) && Number.isFinite(Date.parse(source.occurredAt)));
            if (requestSources.length) await recordAcquisitionRequest(database, {
              workspaceId: actor.workspaceId, requestKey: `quo_request:${lead.id}:${aiHash(requestSources.map((source) => source.resourceId).sort())}`,
              leadId: lead.id, contactId: lead.primaryContactId, occurredAt: new Date(Math.min(...requestSources.map((source) => Date.parse(source.occurredAt)))),
              source: "Quo", dateSource: "quo_report_request", metadata: { aiReportId: report.id, aiReportActionId: action.id },
            });
            await linkCrmRecord(database, item, typeof action.payload.contactId === "string" ? action.payload.contactId : item.contactId, lead.id);
            resourceId = lead.id; resourceType = "lead";
          } else if (action.kind === "lead_reopen") {
            const lead = await getLead(database, { ...actor, scope: "workspace", leadId: String(action.payload.leadId) });
            if (lead.archivedAt || lead.status === "lost") {
              const target = typeof action.payload.reopenStageId === "string"
                ? (await tx.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, actor.workspaceId), eq(pipelineStages.id, action.payload.reopenStageId), eq(pipelineStages.type, "open"), isNull(pipelineStages.archivedAt))).limit(1))[0]
                : (await tx.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, actor.workspaceId), eq(pipelineStages.pipelineId, lead.pipelineId), eq(pipelineStages.type, "open"), isNull(pipelineStages.archivedAt))).orderBy(pipelineStages.order).limit(1))[0];
              if (!target) throw badRequest("ai_transition_not_authorized");
              await moveLead(database, lead.id, { stageId: target.id, ...(target.pipelineId !== lead.pipelineId ? { pipelineId: target.pipelineId } : {}) }, { ...actor, scope: "workspace" }, { occurredAt: occurredAt ?? undefined, runPostMoveEffects: false, emitAutomationEvents: false });
              if (lead.archivedAt) await tx.update(leads).set({ archivedAt: null, updatedAt: new Date() }).where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, lead.id)));
            }
            const updated = await updateLeadFromAction(database, lead.id, action.payload, actor, ownerMembershipId, report.id);
            await linkCrmRecord(database, item, typeof action.payload.contactId === "string" ? action.payload.contactId : item.contactId, updated.id);
            resourceId = updated.id; resourceType = "lead";
          } else if (action.kind === "activity") {
            if (!currentPermissions.planner.activities) throw badRequest("ai_planner_not_authorized");
            if (!principal || !hasPermission(principal.permissions, "activities.create.workspace")) throw badRequest("ai_activity_create_denied");
            const created = await createActivity(database, createActivitySchema.parse({ title: action.title, description: (action.description + provenance).slice(0, 5000), type: action.payload.intent === "call_customer" ? "call" : action.payload.intent === "send_quote" ? "email_followup" : "task", priority: action.priority === "normal" ? "medium" : action.priority, dueAt, ownerMembershipId, visibility: "workspace", leadId: item.leadId, contactId: item.contactId, timezone: report.timezone }), actor);
            resourceId = created.id; resourceType = "activity";
          } else if (action.kind === "work_request") {
            if (!currentPermissions.planner.workRequests) throw badRequest("ai_planner_not_authorized");
            const boardId = change.boardId ?? action.payload.boardId;
            if (typeof boardId !== "string") throw badRequest("ai_work_request_board_required");
            const created = await createWorkRequest(database, createWorkRequestSchema.parse({ title: action.title, description: (action.description + provenance).slice(0, 5000), priority: action.priority, dueDate: dueAt ? new Date(dueAt).toISOString() : null, ownerMembershipId, boardId, contactId: item.contactId, relatedProjectRef: item.leadId ? `lead:${item.leadId}` : null, customFields: { aiReportId: report.id, aiReportActionId: action.id, aiConversationId: item.conversationId, ...(item.leadId ? { leadId: item.leadId } : {}) } }), actor);
            resourceId = created.id; resourceType = "work_request";
          } else {
            if (!item.leadId) throw badRequest("ai_lead_not_eligible");
            const lead = await getLead(database, { ...actor, scope: "workspace", leadId: item.leadId });
            if (aiLeadHash(lead) !== action.payload.snapshotHash || lead.stageId !== action.payload.fromStageId || lead.status !== "open") throw conflict("ai_lead_changed");
            const rule = await findAiRule(database, actor.workspaceId, report.ruleId);
            const currentConfig = aiConfigSchema.parse(rule.config);
            if (!rule.enabled || !currentConfig.reconciliation.stageMappings.some((entry) => entry.stageId === action.payload.stageId && entry.outcome === action.payload.outcome)) throw badRequest("ai_transition_not_authorized");
            const [target] = await tx.select().from(pipelineStages).where(and(eq(pipelineStages.id, String(action.payload.stageId)), eq(pipelineStages.workspaceId, actor.workspaceId), eq(pipelineStages.pipelineId, lead.pipelineId), isNull(pipelineStages.archivedAt)));
            const [from] = await tx.select().from(pipelineStages).where(eq(pipelineStages.id, lead.stageId));
            if (!target || !from || (target.type === "lost" ? action.payload.outcome !== "lost" : target.type === "won" ? action.payload.outcome !== "won" : target.type !== "open" || target.order <= from.order)) throw badRequest("ai_transition_not_authorized");
            await moveLead(database, lead.id, { stageId: target.id, ...(target.type === "lost" ? { lostReason: action.description } : {}) }, { ...actor, scope: "workspace" }, { occurredAt: occurredAt ?? undefined, runPostMoveEffects: false, emitAutomationEvents: false, auditMetadata: { aiReportId: report.id, aiReportActionId: action.id, evidence: action.evidence } });
            resourceId = lead.id; resourceType = "lead";
          }
          await tx.insert(aiReportEffects).values({ workspaceId: actor.workspaceId, dedupeKey: action.dedupeKey, resourceId: resourceId!, resourceType: resourceType! });
        }
        await tx.update(aiReportActions).set({ state: "applied", resourceId, resourceType, ownerMembershipId, dueAt: dueAt ? new Date(dueAt) : null, errorCode: null, version: action.version + 1, updatedAt: new Date() }).where(eq(aiReportActions.id, action.id));
        await createAuditLog(database, { action: "ai.report.action.applied", workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "ai_report", resourceId: report.id, metadata: { actionId: action.id, kind: action.kind, resourceId, reused: Boolean(effect) } });
        return { id: action.id, state: "applied", resourceId: resourceId!, resourceType: resourceType! };
      });
      results.push(result);
    } catch (error) {
      const errorCode = error instanceof Error && /^(ai_|permission_|invalid_|work_request)/.test(error.message) ? error.message : "ai_report_action_failed";
      await database.update(aiReportActions).set({ errorCode, updatedAt: new Date() }).where(and(eq(aiReportActions.id, change.id), eq(aiReportActions.reportId, report.id), eq(aiReportActions.workspaceId, actor.workspaceId), eq(aiReportActions.state, "suggested")));
      results.push({ id: change.id, state: "suggested", errorCode });
    }
  }
  return { results };
}




