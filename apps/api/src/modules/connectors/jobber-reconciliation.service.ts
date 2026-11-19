import {
  connectorConfigs, contactEmails, contactPhones, contacts, jobberClients, jobberCrmLinks, jobberCrmOperations,
  jobberJobs, jobberVisits, leadContactLinks, leadTags, leads, pipelineStages, pipelines, type db,
} from "@scalyns/db";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { badRequest, conflict, forbidden } from "../../shared/http/errors.js";
import { hasPermission, resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { cacheInvalidate } from "../../shared/cache.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { createContact, updateContact } from "../contacts/contacts.service.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { assertLeadAction, createLead, moveLead, updateLead } from "../pipelines/pipeline.service.js";
import { syncJobberServiceHistory } from "../services/service-history.service.js";
import { phoneMatchKey, phonesMatch } from "../../shared/phone.js";
import { contactFallbackName, isTechnicalContactName } from "../../shared/contact-name.js";

type Actor = { workspaceId: string; membershipId: string; userId: string };
type Config = typeof connectorConfigs.$inferSelect;
type Job = typeof jobberJobs.$inferSelect;
type Client = typeof jobberClients.$inferSelect;
type Lead = typeof leads.$inferSelect;
type JobOptions = { leadId?: string; source?: string; requireCompleted?: boolean };

/** The connection lock serializes imports, bulk clicks and retries; each record and its link commit together. */
export async function jobberTransaction<T>(database: typeof db, configId: string, actor: Actor, operation: (database: typeof db, config: Config) => Promise<T>) {
  const result = await database.transaction(async (tx) => {
    const database = tx as unknown as typeof db;
    const [config] = await tx.select().from(connectorConfigs).where(and(eq(connectorConfigs.id, configId), eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.connectorKey, "jobber"))).for("update");
    if (!config) throw badRequest("jobber_not_connected");
    await assertIntegrationUse(database, actor.workspaceId, config.id, "jobber.project");
    return operation(database, config);
  });
  cacheInvalidate(`analytics:${actor.workspaceId}:`);
  return result;
}

export async function reconcileJobberClient(database: typeof db, configId: string, clientId: string, actor: Actor, preferredContactId?: string) {
  return jobberTransaction(database, configId, actor, async (database, config) => {
    const client = await loadClient(database, config, clientId);
    if (!client) throw badRequest("jobber_client_not_found");
    const contact = await resolveContact(database, config, client, actor, preferredContactId, true);
    const jobs = await database.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, actor.workspaceId), eq(jobberJobs.connectorConfigId, config.id), eq(jobberJobs.clientJobberId, client.jobberId)));
    await enrichContact(database, config, client, contact.id, actor, recurrenceStats(jobs));
    await syncJobberServiceHistory(database, actor.workspaceId, config.id, { jobberIds: jobs.map((item) => item.jobberId), refreshContactIds: [contact.id] });
    return { ok: true, contactId: contact.id, created: contact.created, restored: contact.restored, duplicate: !contact.created, outcome: contact.created ? "created" : "updated" };
  });
}

export async function reconcileJobberJob(database: typeof db, configId: string, jobId: string, actor: Actor, options: JobOptions = {}) {
  return jobberTransaction(database, configId, actor, async (database, config) => {
    const [job] = await database.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, actor.workspaceId), eq(jobberJobs.connectorConfigId, config.id), eq(jobberJobs.jobberId, jobId)));
    if (!job) throw badRequest("jobber_job_not_found");
    if (isCancelledJobberJob(job)) throw conflict("jobber_job_cancelled");
    const client = job.clientJobberId ? await loadClient(database, config, job.clientJobberId) : undefined;
    const plan = await pipelinePlan(database, config);
    const customerJobs = job.clientJobberId ? await database.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, actor.workspaceId), eq(jobberJobs.connectorConfigId, config.id), eq(jobberJobs.clientJobberId, job.clientJobberId))) : [job];
    const visits = await database.select().from(jobberVisits).where(and(eq(jobberVisits.workspaceId, actor.workspaceId), eq(jobberVisits.connectorConfigId, config.id), eq(jobberVisits.jobJobberId, job.jobberId)));
    const completed = isCompletedJobberJob(job) || (!isExplicitlyRecurring(job) && visits.length > 0 && visits.every(isCompletedJobberVisit));
    if (options.requireCompleted && !completed) throw conflict("jobber_job_not_completed");
    const recurring = recurrenceStats(customerJobs.map((item) => item.jobberId === job.jobberId && completed ? { ...item, jobStatus: "completed", completedAt: jobCompletionDate(job, visits) ?? null } : item));
    const matchedContact = client ? await findContact(database, config, client) : undefined;
    let lead = await findLead(database, config, job, plan.pipeline.id, matchedContact?.id, options.leadId);
    const previousStatus = lead?.status;
    let contactId = matchedContact?.id ?? lead?.primaryContactId ?? undefined;
    let contactCreated = false;
    if (client) {
      const contact = await resolveContact(database, config, client, actor, contactId);
      contactId = contact.id; contactCreated = contact.created;
      await enrichContact(database, config, client, contactId, actor, recurring);
    }

    const source = options.source ?? "reconciliation";
    const leadCreated = !lead;
    const jobDate = externalDate(job.jobberCreatedAt);

    // Additional services belong to the existing customer record. Do not replace the original sale's
    // amount/date with whichever job happened to be processed last.
    const existingJobLinks = lead ? await database.select().from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, actor.workspaceId), eq(jobberCrmLinks.connectorConfigId, config.id), eq(jobberCrmLinks.crmEntity, "lead"), eq(jobberCrmLinks.crmId, lead.id), eq(jobberCrmLinks.jobberEntity, "job"))) : [];
    const previousIds = [lead?.customFields.jobberPrimaryJobId, lead?.customFields.jobberJobId, ...(Array.isArray(lead?.customFields.jobberJobIds) ? lead.customFields.jobberJobIds : [])].filter((id): id is string => typeof id === "string");
    const relatedIds = new Set([...existingJobLinks.map((link) => link.jobberId), ...previousIds, job.jobberId]);
    const linkedJobs = customerJobs.filter((item) => relatedIds.has(item.jobberId));
    if (!linkedJobs.some((item) => item.jobberId === job.jobberId)) linkedJobs.push(job);
    linkedJobs.sort((a, b) => (a.jobberCreatedAt?.getTime() ?? a.createdAt.getTime()) - (b.jobberCreatedAt?.getTime() ?? b.createdAt.getTime()) || a.jobberId.localeCompare(b.jobberId));
    const historyLinks = await database.select().from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, actor.workspaceId), eq(jobberCrmLinks.connectorConfigId, config.id), eq(jobberCrmLinks.jobberEntity, "job"), eq(jobberCrmLinks.crmEntity, "lead"), inArray(jobberCrmLinks.jobberId, customerJobs.map((item) => item.jobberId))));
    const eligibleHistory = customerJobs.filter((item) => !isCancelledJobberJob(item) && !historyLinks.some((link) => link.jobberId === item.jobberId && link.crmId !== lead?.id));
    const completedHistory = eligibleHistory.filter(isCompletedJobberJob).sort((a, b) => (jobCompletionDate(a, [])?.getTime() ?? a.jobberCreatedAt?.getTime() ?? a.createdAt.getTime()) - (jobCompletionDate(b, [])?.getTime() ?? b.jobberCreatedAt?.getTime() ?? b.createdAt.getTime()));
    const primaryJob = linkedJobs.find((item) => item.jobberId === lead?.customFields.jobberPrimaryJobId) ?? (!lead ? completedHistory[0] : undefined) ?? linkedJobs[0]!;
    relatedIds.add(primaryJob.jobberId);
    const completedCustomer = completed || !lead && completedHistory.length > 0;
    const firstCompletedAt = completedHistory[0] ? jobCompletionDate(completedHistory[0], []) : undefined;
    const currentCompletedAt = completed ? jobCompletionDate(job, visits) : undefined;
    const completionAt = currentCompletedAt ?? firstCompletedAt;
    const wonAt = firstCompletedAt ?? currentCompletedAt;
    const finalize = options.requireCompleted === true;
    const stage = await desiredStage(database, config, plan, lead, completedCustomer, recurring.recurring, job, visits, { finalize });
    const isWon = stage.type === "won";
    const closedAt = isWon ? wonAt : undefined;
    const primaryAmount = jobAmount(primaryJob);
    const currency = primaryJob.currency || plan.currency;
    const fields = {
      ...lead?.customFields, ...jobFacts(primaryJob), ...recurrenceFields(recurring),
      jobberConnectionId: config.id, jobberPrimaryJobId: primaryJob.jobberId,
      jobberClientId: job.clientJobberId, jobberClientCreatedAt: client?.jobberCreatedAt?.toISOString(),
      jobberJobIds: [...relatedIds], jobberLatestJobId: job.jobberId,
      jobberLatestJobStatus: job.jobStatus, jobberLatestJobValueAmount: jobAmount(job),
      jobberLatestJobValueCurrency: job.currency || plan.currency,
      jobberCompletionDateKnown: completedCustomer ? Boolean(completionAt) : lead?.customFields.jobberCompletionDateKnown,
      jobberReconciledAt: new Date().toISOString(),
      ...(completionAt ? { jobberCompletedAt: completionAt.toISOString(), jobberCompletedAtSource: "service_completed" } : {}),
    };
    // Store the external event separately. An unavailable completion date is never inferred from updatedAt.
    if (isWon && wonAt && (leadCreated || lead?.status !== "won" || primaryJob.jobberId === job.jobberId)) {
      Object.assign(fields, { jobberClosedAt: wonAt.toISOString(), jobberWonAt: wonAt.toISOString(), jobberClosedAtSource: "service_completed" });
    }

    if (!lead) {
      await requireActorPermission(database, actor, "leads.create.workspace");
      if (stage.type === "won") await requireActorPermission(database, actor, "leads.move.workspace");
      const result = await createLead(database, {
        title: [client?.name || job.clientName, primaryJob.jobNumber ? `Job #${primaryJob.jobNumber}` : primaryJob.title].filter(Boolean).join(" · ") || "Jobber service",
        description: `Jobber customer: ${client?.name || job.clientName || "-"}\nService: ${job.title || "-"}\nStatus: ${job.jobStatus || "-"}\nType: ${job.jobType || "-"}\nJobber ID: ${job.jobberId}`,
        pipelineId: plan.pipeline.id, stageId: stage.id, source: "Jobber", customFields: fields, scheduledAt: primaryJob.startAt?.toISOString(),
        primaryContactId: contactId, contactLinks: contactId ? [{ contactId, role: "primary" }] : [],
        valueAmount: primaryAmount, valueCurrency: currency, tags: recurring.recurring ? ["source:jobber", plan.recurringTag] : ["source:jobber"],
      }, actor, { createdAt: externalDate(primaryJob.jobberCreatedAt) || jobDate, acquiredAt: externalDate(primaryJob.jobberCreatedAt) || jobDate || null, acquisitionDateSource: "jobber_job_created_at", closedAt, auditMetadata: { provider: "jobber", connectorConfigId: config.id, jobberJobId: job.jobberId, source } });
      lead = result.lead;
    } else {
      await assertLeadAction(database, actor, lead.id, "update");
      const existingContacts = await database.select().from(leadContactLinks).where(eq(leadContactLinks.leadId, lead.id));
      const existingTags = await database.select().from(leadTags).where(and(eq(leadTags.workspaceId, actor.workspaceId), eq(leadTags.leadId, lead.id)));
      lead = await updateLead(database, lead.id, {
        customFields: fields, valueAmount: primaryAmount ?? lead.valueAmount ?? undefined, valueCurrency: primaryAmount ? currency : lead.valueCurrency,
        primaryContactId: lead.primaryContactId || contactId,
        contactLinks: contactId && !existingContacts.some((link) => link.contactId === contactId) ? [...existingContacts.map((link) => ({ contactId: link.contactId, role: link.role })), { contactId, role: lead.primaryContactId ? "other" : "primary" }] : undefined,
        tags: recurring.recurring ? [...new Set([...existingTags.map((row) => row.tag), plan.recurringTag])] : undefined,
      }, { ...actor, scope: "workspace" }, { emitAutomationEvents: false });
      if (stage.id !== lead.stageId) {
        const movedAt = isWon ? wonAt : completionAt;
        lead = await moveLead(database, lead.id, { stageId: stage.id }, { ...actor, scope: "workspace" }, {
          occurredAt: movedAt, runPostMoveEffects: false,
          auditMetadata: { provider: "jobber", connectorConfigId: config.id, jobberJobId: job.jobberId, source, externalOccurredAt: movedAt?.toISOString() },
        });
      } else if (lead.status === "won" && closedAt && primaryJob.jobberId === job.jobberId && lead.customFields.jobberClosedAtSource) {
        await database.update(leads).set({ closedAt, commercialClosedAt: lead.recordKind === "opportunity" && !lead.commercialFrozenAt ? closedAt : undefined }).where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, lead.id)));
      }
    }
    const facts = { ...jobFacts(job), ...recurring, contactId, leadId: lead.id, stageId: stage.id, status: lead.status, source, jobberRevision: jobberJobRevision(job), jobberVisitRevisions: visits.map(jobberVisitRevision).sort() };
    await writeLink(database, config, "job", job.jobberId, "lead", lead.id, source, facts);
    if (contactId) await writeLink(database, config, "job", job.jobberId, "contact", contactId, source);
    await recordReconciliation(database, config, job.jobberId, lead.id, facts);
    await syncJobberServiceHistory(database, actor.workspaceId, config.id, { jobberIds: [job.jobberId], refreshLeadIds: [lead.id], visitIds: visits.map((visit) => visit.jobberId) });
    await createAuditLog(database, { action: "jobber.lead.reconciled", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId: actor.workspaceId, resourceType: "lead", resourceId: lead.id, metadata: { jobberJobId: job.jobberId, created: leadCreated, status: lead.status, stageId: stage.id, recurring: recurring.recurring } });
    return { ok: true, leadId: lead.id, contactId, created: leadCreated, contactCreated, duplicate: !leadCreated, outcome: leadCreated ? "created" : "updated", stageId: stage.id, status: lead.status, previousStatus, recurring: recurring.recurring };
  });
}

export async function reconcileJobberVisit(database: typeof db, configId: string, visitId: string, leadId: string, actor: Actor) {
  return jobberTransaction(database, configId, actor, async (database, config) => {
    const [visit] = await database.select().from(jobberVisits).where(and(eq(jobberVisits.workspaceId, actor.workspaceId), eq(jobberVisits.connectorConfigId, config.id), eq(jobberVisits.jobberId, visitId)));
    if (!visit) throw badRequest("jobber_visit_not_found");
    const [job] = visit.jobJobberId ? await database.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, actor.workspaceId), eq(jobberJobs.connectorConfigId, config.id), eq(jobberJobs.jobberId, visit.jobJobberId))) : [];
    if (job) await reconcileJobberJob(database, config.id, job.jobberId, actor, { leadId, source: "service_progress" });
    const [lead] = await database.select().from(leads).where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, leadId), isNull(leads.archivedAt)));
    if (!lead) throw badRequest("jobber_link_target_not_found");
    const completed = isCompletedJobberVisit(visit);
    const updated = await updateLead(database, lead.id, { customFields: { ...lead.customFields, jobberVisitId: visit.jobberId, jobberVisitStatus: visit.visitStatus, jobberLastVisitStartAt: visit.startAt?.toISOString(), jobberLastVisitCompletedAt: visit.completedAt?.toISOString() } }, { ...actor, scope: "workspace" });
    let stageId = updated.stageId;
    if (!job && lead.status === "open") {
      const stages = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, actor.workspaceId), eq(pipelineStages.pipelineId, lead.pipelineId), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order));
      const ops = object(config.config.jobberOps);
      // A completed visit waits in the review stage; only an explicit human close moves it to Won.
      const stage = completed && !lead.customFields.jobberRecurring
        ? stages.find((item) => item.id === ops.completedStageId) ?? stages.find((item) => item.key === "job_completed") ?? stages.find((item) => /job\s*complet/i.test(item.name) && item.type === "open") ?? stages.find((item) => item.type === "won")
        : stages.find((item) => item.type === "open" && (item.id === ops.scheduledStageId || item.key === "service_scheduled" || /service\s*schedul|agendad/i.test(item.name))) ?? stages.find((item) => item.type === "open");
      if (!stage) throw badRequest("jobber_stage_mapping_invalid");
      if (stage.id !== lead.stageId) {
        await moveLead(database, lead.id, { stageId: stage.id }, { ...actor, scope: "workspace" }, { occurredAt: completed ? externalDate(visit.completedAt || visit.endAt) : undefined, runPostMoveEffects: false, auditMetadata: { provider: "jobber", jobberVisitId: visit.jobberId } });
        stageId = stage.id;
      }
    }
    await writeLink(database, config, "visit", visit.jobberId, "lead", lead.id, "service_progress", { stageId, visitRevision: jobberVisitRevision(visit) });
    return { ok: true, leadId, stageId, outcome: "updated" };
  });
}

export async function reconcileJobberRecurrence(database: typeof db, configId: string, leadId: string, actor: Actor) {
  return jobberTransaction(database, configId, actor, async (database, config) => {
    const [lead] = await database.select().from(leads).where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, leadId), isNull(leads.archivedAt)));
    if (!lead) throw badRequest("jobber_link_target_not_found");
    const linked = await database.select().from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, actor.workspaceId), eq(jobberCrmLinks.connectorConfigId, config.id), eq(jobberCrmLinks.jobberEntity, "job"), eq(jobberCrmLinks.crmEntity, "lead"), eq(jobberCrmLinks.crmId, leadId)));
    const jobs = await database.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, actor.workspaceId), eq(jobberJobs.connectorConfigId, config.id)));
    const matched = jobs.filter((job) => linked.some((link) => link.jobberId === job.jobberId) || lead.customFields.jobberJobId === job.jobberId || job.clientJobberId && job.clientJobberId === lead.customFields.jobberClientId);
    if (!matched.length || !recurrenceStats(matched).recurring) throw conflict("jobber_recurring_evidence_required");
    const job = matched.find((job) => job.jobberId === lead.customFields.jobberPrimaryJobId) ?? matched[0]!;
    return reconcileJobberJob(database, config.id, job.jobberId, actor, { leadId, source: "recurring_review" });
  });
}

async function findLead(database: typeof db, config: Config, job: Job, pipelineId: string, contactId?: string, explicitId?: string) {
  const [linked] = await database.select().from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, config.workspaceId), eq(jobberCrmLinks.connectorConfigId, config.id), eq(jobberCrmLinks.jobberEntity, "job"), eq(jobberCrmLinks.jobberId, job.jobberId), eq(jobberCrmLinks.crmEntity, "lead")));
  if (explicitId || linked) {
    if (explicitId && linked && linked.crmId !== explicitId) throw conflict("jobber_job_already_linked");
    const [lead] = await database.select().from(leads).where(and(eq(leads.workspaceId, config.workspaceId), eq(leads.id, explicitId || linked!.crmId)));
    if (!lead || lead.archivedAt) throw conflict("jobber_linked_lead_unavailable");
    return lead;
  }
  const workspaceLeads = await database.select().from(leads).where(and(eq(leads.workspaceId, config.workspaceId), isNull(leads.archivedAt)));
  const exact = workspaceLeads.filter((lead) => (!lead.customFields.jobberConnectionId || lead.customFields.jobberConnectionId === config.id) && (lead.customFields.jobberJobId === job.jobberId || Array.isArray(lead.customFields.jobberJobIds) && lead.customFields.jobberJobIds.includes(job.jobberId)));
  if (exact.length > 1) throw conflict("jobber_lead_match_ambiguous");
  if (exact[0]) return exact[0];
  const candidates = workspaceLeads.filter((lead) => lead.pipelineId === pipelineId && lead.recordKind === "opportunity");
  const linkedContacts = contactId ? await database.select().from(leadContactLinks).where(eq(leadContactLinks.contactId, contactId)) : [];
  const contactLeads = new Set(linkedContacts.map((link) => link.leadId));
  const matching = candidates.filter((lead) => (!lead.customFields.jobberConnectionId || lead.customFields.jobberConnectionId === config.id) && (
    job.clientJobberId && lead.customFields.jobberClientId === job.clientJobberId || contactId && (lead.primaryContactId === contactId || contactLeads.has(lead.id))
  ));
  const open = matching.filter((lead) => lead.status === "open");
  if (open.length === 1) return open[0];
  if (open.length > 1) throw conflict("jobber_lead_match_ambiguous");
  const won = matching.filter((lead) => lead.status === "won");
  if (won.length === 1) return won[0];
  if (won.length > 1) throw conflict("jobber_lead_match_ambiguous");
  return undefined;
}

async function findContact(database: typeof db, config: Config, client: Client, restore?: Actor) {
  const [link] = await database.select().from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, config.workspaceId), eq(jobberCrmLinks.connectorConfigId, config.id), eq(jobberCrmLinks.jobberEntity, "client"), eq(jobberCrmLinks.jobberId, client.jobberId), eq(jobberCrmLinks.crmEntity, "contact")));
  if (link) {
    const [contact] = await database.select().from(contacts).where(and(eq(contacts.workspaceId, config.workspaceId), eq(contacts.id, link.crmId)));
    if (contact && !contact.archivedAt) return contact;
    if (contact?.archivedAt) {
      if (!restore) throw conflict("jobber_contact_restore_required");
      await requireActorPermission(database, restore, "contacts.update.workspace");
      const [restored] = await database.update(contacts).set({ archivedAt: null, updatedAt: new Date() }).where(and(eq(contacts.workspaceId, config.workspaceId), eq(contacts.id, contact.id))).returning();
      await createAuditLog(database, { action: "contact.restored.jobber", actorMembershipId: restore.membershipId, actorUserId: restore.userId, workspaceId: config.workspaceId, resourceType: "contact", resourceId: contact.id, metadata: { connectorConfigId: config.id, jobberClientId: client.jobberId } });
      return restored;
    }
    // A dangling link must not permanently block an explicit import. Only repair it in a mutation.
    if (!restore) throw conflict("jobber_contact_restore_required");
    await database.delete(jobberCrmLinks).where(and(eq(jobberCrmLinks.id, link.id), eq(jobberCrmLinks.workspaceId, config.workspaceId)));
    await createAuditLog(database, { action: "jobber.contact_link.repaired", actorMembershipId: restore.membershipId, actorUserId: restore.userId, workspaceId: config.workspaceId, resourceType: "integration", resourceId: config.id, metadata: { jobberClientId: client.jobberId, unavailableContactId: link.crmId } });
  }
  const rows = await database.select().from(contacts).where(and(eq(contacts.workspaceId, config.workspaceId), isNull(contacts.archivedAt)));
  const exact = rows.filter((contact) => contact.customFields.jobberClientId === client.jobberId && (!contact.customFields.jobberConnectionId || contact.customFields.jobberConnectionId === config.id));
  if (exact.length > 1) throw conflict("jobber_contact_match_ambiguous");
  if (exact[0]) return exact[0];
  const identifiers = clientIdentifiers(client);
  const [emails, phones] = await Promise.all([
    database.select({ id: contacts.id, email: contactEmails.email }).from(contactEmails).innerJoin(contacts, and(eq(contacts.id, contactEmails.contactId), eq(contacts.workspaceId, config.workspaceId), isNull(contacts.archivedAt))),
    database.select({ id: contacts.id, phone: contactPhones.phone }).from(contactPhones).innerJoin(contacts, and(eq(contacts.id, contactPhones.contactId), eq(contacts.workspaceId, config.workspaceId), isNull(contacts.archivedAt))),
  ]);
  const phoneIds = new Set<string>();
  for (const contact of rows) if (phoneMatches(contact.primaryPhone, identifiers.phones)) phoneIds.add(contact.id);
  for (const phone of phones) if (phoneMatches(phone.phone, identifiers.phones)) phoneIds.add(phone.id);
  if (phoneIds.size > 1) throw conflict("jobber_contact_match_ambiguous");
  if (phoneIds.size) return rows.find((contact) => phoneIds.has(contact.id));
  const emailIds = new Set<string>();
  for (const contact of rows) if (identifiers.emails.includes((contact.primaryEmail || "").trim().toLowerCase())) emailIds.add(contact.id);
  for (const email of emails) if (identifiers.emails.includes(email.email.trim().toLowerCase())) emailIds.add(email.id);
  if (emailIds.size > 1) throw conflict("jobber_contact_match_ambiguous");
  if (emailIds.size) return rows.find((contact) => emailIds.has(contact.id));
  return undefined;
}

async function resolveContact(database: typeof db, config: Config, client: Client, actor: Actor, preferredId?: string, allowRestore = false) {
  const [previous] = allowRestore ? await database.select({ id: contacts.id, archivedAt: contacts.archivedAt }).from(jobberCrmLinks).innerJoin(contacts, and(eq(contacts.id, jobberCrmLinks.crmId), eq(contacts.workspaceId, config.workspaceId))).where(and(eq(jobberCrmLinks.connectorConfigId, config.id), eq(jobberCrmLinks.workspaceId, config.workspaceId), eq(jobberCrmLinks.jobberEntity, "client"), eq(jobberCrmLinks.jobberId, client.jobberId), eq(jobberCrmLinks.crmEntity, "contact"))) : [];
  let contact;
  if (preferredId) {
    [contact] = await database.select().from(contacts).where(and(eq(contacts.workspaceId, config.workspaceId), eq(contacts.id, preferredId), isNull(contacts.archivedAt)));
    if (!contact) throw badRequest("jobber_link_target_not_found");
  } else contact = await findContact(database, config, client, allowRestore ? actor : undefined);
  const created = !contact;
  if (!contact) {
    await requireActorPermission(database, actor, "contacts.create.workspace");
    const identifiers = clientIdentifiers(client);
    const name = !isTechnicalContactName(client.name, identifiers.phones[0]) ? client.name!.trim() : contactFallbackName(identifiers.phones[0], identifiers.emails[0]);
    const result = await createContact(database, {
      addresses: [], emails: identifiers.emails.map((email, index) => ({ email, label: "Jobber", isPrimary: index === 0 })),
      phones: identifiers.phones.map((phone, index) => ({ phone, label: "Jobber", isPrimary: index === 0 })),
      firstName: name.split(/\s+/)[0], fullName: name, forced: true, tags: ["source:jobber"], type: "person",
      customFields: { jobberClientId: client.jobberId, jobberConnectionId: config.id },
    }, actor, { createdAt: externalDate(client.jobberCreatedAt), auditMetadata: { provider: "jobber", jobberClientId: client.jobberId, connectorConfigId: config.id } });
    if (!("contact" in result) || !result.contact) throw badRequest("jobber_contact_create_failed");
    contact = result.contact;
  }
  await writeLink(database, config, "client", client.jobberId, "contact", contact.id, created ? "created" : "matched");
  return { id: contact.id, created, restored: Boolean(previous?.archivedAt && previous.id === contact.id) };
}

async function enrichContact(database: typeof db, config: Config, client: Client, contactId: string, actor: Actor, recurring: ReturnType<typeof recurrenceStats>) {
  await requireActorPermission(database, actor, "contacts.update.workspace");
  const [contact] = await database.select().from(contacts).where(and(eq(contacts.id, contactId), eq(contacts.workspaceId, config.workspaceId), isNull(contacts.archivedAt))).limit(1);
  const providerName = !isTechnicalContactName(client.name, contact?.primaryPhone) ? client.name?.trim() : undefined;
  const currentName = contact?.fullName?.trim() || [contact?.firstName, contact?.lastName].filter(Boolean).join(" ");
  const shouldEnrichFallback = Boolean(contact && providerName && (!currentName || isFallbackContactName(currentName, contact.primaryPhone)));
  await updateContact(database, contactId, { ...(shouldEnrichFallback ? { fullName: providerName, firstName: providerName!.split(/\s+/)[0], lastName: providerName!.split(/\s+/).slice(1).join(" ") || undefined } : {}), customFields: { jobberClientId: client.jobberId, jobberConnectionId: config.id, jobberClientCreatedAt: client.jobberCreatedAt?.toISOString(), jobberCreatedAt: client.jobberCreatedAt?.toISOString(), jobberUpdatedAt: client.jobberUpdatedAt?.toISOString(), jobberWebUri: client.jobberWebUri, ...recurrenceFields(recurring) } }, { ...actor, scope: "workspace" });
}

function isFallbackContactName(name: string, phone?: string | null) { return isTechnicalContactName(name, phone); }

async function pipelinePlan(database: typeof db, config: Config) {
  const ops = object(config.config.jobberOps); const automation = object(ops.automation);
  const [pipeline] = await database.select().from(pipelines).where(and(eq(pipelines.workspaceId, config.workspaceId), isNull(pipelines.archivedAt), typeof ops.pipelineId === "string" ? eq(pipelines.id, ops.pipelineId) : undefined)).orderBy(desc(pipelines.isDefault), asc(pipelines.createdAt)).limit(1);
  if (!pipeline) throw badRequest("jobber_pipeline_required");
  const stages = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, config.workspaceId), eq(pipelineStages.pipelineId, pipeline.id), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order));
  const mapped = (id: unknown, type?: string) => {
    if (typeof id !== "string" || !id) return undefined;
    const stage = stages.find((item) => item.id === id && (type ? item.type === type : ["open", "won"].includes(item.type)));
    if (!stage) throw badRequest("jobber_stage_mapping_invalid");
    return stage;
  };
  const byKey = (keys: string[], type?: string) => stages.find((stage) => keys.includes(stage.key) && (!type || stage.type === type));
  const byName = (pattern: RegExp, type?: string) => stages.find((stage) => pattern.test(stage.name) && (!type || stage.type === type));
  const open = byKey(["service_scheduled", "scheduled"], "open") ?? byName(/service\s*schedul|agendad/i, "open");
  return {
    pipeline, stages,
    initial: mapped(automation.initialStageId, "open") || stages.find((stage) => stage.type === "open"),
    won: mapped(automation.wonStageId, "won") || byKey(["done", "won"], "won") || stages.find((stage) => stage.type === "won"),
    recurring: mapped(ops.recurringStageId),
    scheduled: mapped(ops.scheduledStageId, "open") ?? mapped(automation.scheduledStageId, "open") ?? open,
    // A completed service stops at the review stage until a human confirms "Done".
    completed: mapped(ops.completedStageId) ?? mapped(automation.completedStageId) ?? byKey(["job_completed", "completed"], "open") ?? byName(/job\s*complet|servi[cç]o\s*conclu|conclu[ií]d/i, "open"),
    currency: typeof automation.currency === "string" ? automation.currency : "USD",
    recurringTag: typeof ops.recurringTag === "string" ? ops.recurringTag : "recurring",
  };
}

async function desiredStage(database: typeof db, config: Config, plan: Awaited<ReturnType<typeof pipelinePlan>>, lead: Lead | undefined, completed: boolean, recurring: boolean, job: Job, visits: Array<typeof jobberVisits.$inferSelect>, options: { finalize?: boolean } = {}) {
  let stages = plan.stages;
  if (lead && lead.pipelineId !== plan.pipeline.id) stages = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, config.workspaceId), eq(pipelineStages.pipelineId, lead.pipelineId), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order));
  const current = lead ? stages.find((stage) => stage.id === lead.stageId) : undefined;
  if (completed) {
    const won = lead?.pipelineId && lead.pipelineId !== plan.pipeline.id ? stages.find((stage) => stage.type === "won") : plan.won;
    if (options.finalize) {
      if (!won) throw badRequest("jobber_won_stage_required");
      return lead?.status === "won" && current && current.type === "won" ? current : won;
    }
    const review = plan.completed && stages.some((stage) => stage.id === plan.completed!.id) ? stages.find((stage) => stage.id === plan.completed!.id) : undefined;
    if (review && review.type !== "won") return review;
    if (!won) throw badRequest("jobber_won_stage_required");
    return lead?.status === "won" && current ? current : won;
  }
  if (lead && lead.status !== "open" && current) return current;
  const target = recurring ? plan.recurring : job.startAt || visits.some((visit) => visit.startAt && !isCompletedJobberVisit(visit)) ? plan.scheduled : undefined;
  if (target && stages.some((stage) => stage.id === target.id) && (!current || target.type === "won" || target.order >= current.order)) return target;
  const initial = current || plan.initial;
  if (!initial) throw badRequest("jobber_open_stage_required");
  return initial;
}

export function recurrenceStats(jobs: Job[]) {
  const relevant = jobs.filter((job) => !isCancelledJobberJob(job));
  const dates = relevant.map((job) => externalDate(job.completedAt || job.startAt)).filter((date): date is Date => Boolean(date)).sort((a, b) => a.getTime() - b.getTime());
  const unique = [...new Set(dates.filter((date) => date.getTime() >= Date.now() - 180 * 86_400_000).map((date) => date.toISOString().slice(0, 10)))];
  const interval = unique.length > 1 ? Math.round((Date.parse(unique.at(-1)!) - Date.parse(unique[0]!)) / (unique.length - 1) / 86_400_000) : null;
  const explicit = relevant.some(isExplicitlyRecurring);
  const recurring = explicit || interval !== null && interval >= 1 && interval <= 70;
  const totals: Record<string, bigint> = {};
  for (const job of relevant) {
    const amount = jobAmount(job); if (!amount) continue;
    const currency = job.currency || "unknown";
    totals[currency] = (totals[currency] ?? 0n) + BigInt(amount.replace(".", ""));
  }
  const nextDate = relevant.map((job) => job.startAt).filter((date): date is Date => Boolean(date && date.getTime() > Date.now())).sort((a, b) => a.getTime() - b.getTime())[0];
  return { recurring, jobberRecurring: recurring, jobberRecurringSource: explicit ? "job_type" : recurring ? "job_history" : null, jobberJobCount: relevant.length, jobberCompletedJobCount: relevant.filter(isCompletedJobberJob).length, jobberAverageIntervalDays: interval, jobberLastServiceAt: dates.at(-1)?.toISOString() || null, jobberNextServiceAt: nextDate?.toISOString() || null, jobberServiceValueTotals: Object.fromEntries(Object.entries(totals).map(([currency, cents]) => [currency, `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`])) };
}
function recurrenceFields(stats: ReturnType<typeof recurrenceStats>) { return Object.fromEntries(Object.entries(stats).filter(([key]) => key !== "recurring")); }

export function isCompletedJobberJob(job: Pick<Job, "completedAt" | "jobStatus">) { return Boolean(externalDate(job.completedAt)) || ["complete", "completed", "closed", "done", "archived"].includes(normalize(job.jobStatus)); }
export function isCancelledJobberJob(job: Pick<Job, "jobStatus">) { return ["cancelled", "canceled", "deleted"].includes(normalize(job.jobStatus)); }
export function isCompletedJobberVisit(visit: Pick<typeof jobberVisits.$inferSelect, "completedAt" | "isComplete" | "visitStatus">) { return Boolean(externalDate(visit.completedAt)) || visit.isComplete === "true" || ["complete", "completed", "done"].includes(normalize(visit.visitStatus)); }
export function jobberVisitRevision(visit: typeof jobberVisits.$inferSelect) { return [visit.visitStatus, visit.isComplete, visit.startAt?.toISOString(), visit.endAt?.toISOString(), visit.completedAt?.toISOString()].join(":"); }
export function jobberJobRevision(job: Job) { return JSON.stringify([job.clientJobberId, job.jobStatus, job.jobType, jobAmount(job), job.currency, job.startAt?.toISOString(), job.endAt?.toISOString(), job.completedAt?.toISOString(), job.jobberUpdatedAt?.toISOString()]); }
function isExplicitlyRecurring(job: Job) { return ["recurring", "recurring job"].includes(normalize(job.jobType)); }
function jobCompletionDate(job: Job, visits: Array<typeof jobberVisits.$inferSelect>) { return externalDate(job.completedAt) || visits.filter(isCompletedJobberVisit).map((visit) => externalDate(visit.completedAt || visit.endAt)).filter((date): date is Date => Boolean(date)).sort((a, b) => b.getTime() - a.getTime())[0] || externalDate(job.endAt); }
function jobAmount(job: Job) { const raw = job.totalAmount ?? job.total; if (raw === null || !raw.trim()) return undefined; const value = Number(raw); return Number.isFinite(value) && value >= 0 ? value.toFixed(2) : undefined; }
function jobFacts(job: Job) { return { jobberJobId: job.jobberId, jobberJobNumber: job.jobNumber, jobberJobStatus: job.jobStatus, jobberJobType: job.jobType, jobberCreatedAt: job.jobberCreatedAt?.toISOString(), jobberUpdatedAt: job.jobberUpdatedAt?.toISOString(), jobberServiceStartAt: job.startAt?.toISOString(), jobberServiceEndAt: job.endAt?.toISOString(), jobberServiceCompletedAt: job.completedAt?.toISOString(), jobberValueAmount: jobAmount(job), jobberValueCurrency: job.currency, jobberWebUri: job.jobberWebUri }; }
function externalDate(date?: Date | null) { return date && Number.isFinite(date.getTime()) && date.getTime() <= Date.now() && date.getTime() >= Date.UTC(2000, 0, 1) ? date : undefined; }
function normalize(value?: string | null) { return (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
function object(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function clientIdentifiers(client: Client) {
  const raw = object(client.rawPayload);
  const emails = [client.primaryEmail, ...(Array.isArray(raw.defaultEmails) ? raw.defaultEmails : []), ...(Array.isArray(raw.emails) ? raw.emails.map((item) => typeof item === "string" ? item : object(item).address || object(item).email) : [])].filter((value): value is string => typeof value === "string" && Boolean(value.trim())).map((value) => value.trim().toLowerCase());
  const phones = [client.primaryPhone, ...(Array.isArray(raw.phones) ? raw.phones.map((item) => typeof item === "string" ? item : object(item).number || object(item).phone) : [])].filter((value): value is string => typeof value === "string" && Boolean(value.trim()));
  return { emails: [...new Set(emails)], phones: [...new Set(phones)] };
}
function phoneMatches(phone: string | null | undefined, candidates: string[]) { return Boolean(phoneMatchKey(phone)) && candidates.some((candidate) => phonesMatch(phone, candidate)); }
async function loadClient(database: typeof db, config: Config, id: string) { const [client] = await database.select().from(jobberClients).where(and(eq(jobberClients.workspaceId, config.workspaceId), eq(jobberClients.connectorConfigId, config.id), eq(jobberClients.jobberId, id))); return client; }
async function requireActorPermission(database: typeof db, actor: Actor, permission: string) { const principal = await resolveMembershipPermissions(database, actor.membershipId); if (!principal || principal.membership.workspaceId !== actor.workspaceId || !hasPermission(principal.permissions, permission)) throw forbidden("permission_denied"); }

async function writeLink(database: typeof db, config: Config, entity: string, jobberId: string, crmEntity: string, crmId: string, source: string, metadata: Record<string, unknown> = {}) {
  await database.insert(jobberCrmLinks).values({ workspaceId: config.workspaceId, connectorConfigId: config.id, jobberEntity: entity, jobberId, crmEntity, crmId, linkSource: source, metadata }).onConflictDoUpdate({ target: [jobberCrmLinks.connectorConfigId, jobberCrmLinks.jobberEntity, jobberCrmLinks.jobberId, jobberCrmLinks.crmEntity], set: { crmId, metadata, updatedAt: new Date() } });
}
async function recordReconciliation(database: typeof db, config: Config, jobberId: string, leadId: string, metadata: Record<string, unknown>) {
  await database.insert(jobberCrmOperations).values({ workspaceId: config.workspaceId, connectorConfigId: config.id, jobberEntity: "job", jobberId, operation: "reconcile_lead", status: "succeeded", crmEntity: "lead", crmId: leadId, metadata, attempts: 1, processedAt: new Date() }).onConflictDoUpdate({ target: [jobberCrmOperations.connectorConfigId, jobberCrmOperations.jobberEntity, jobberCrmOperations.jobberId, jobberCrmOperations.operation], set: { crmId: leadId, metadata, status: "succeeded", attempts: sql`${jobberCrmOperations.attempts} + 1`, processedAt: new Date(), updatedAt: new Date() } });
}
