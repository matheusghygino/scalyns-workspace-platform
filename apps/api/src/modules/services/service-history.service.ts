import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { contacts, crmServices, jobberCrmLinks, jobberJobs, jobberVisits, leads, type db } from "@scalyns/db";
import { createAuditLog } from "../audit/audit.repository.js";
import { badRequest, conflict } from "../../shared/http/errors.js";

const normalized = (value: string | null) => (value ?? "").toLowerCase().replace(/[^a-z]+/g, "");
const cancelled = (value: string | null) => ["cancelled", "canceled", "deleted"].includes(normalized(value));
const past = (value: Date | null | undefined) => value && Number.isFinite(value.getTime()) && value.getTime() <= Date.now() ? value : null;
const complete = (value: string | null, date: Date | null) => Boolean(past(date)) || ["complete", "completed", "done", "closed", "archived"].includes(normalized(value));
type Service = typeof crmServices.$inferInsert;

async function saveService(database: typeof db, values: Service) {
  await database.insert(crmServices).values(values).onConflictDoUpdate({
    target: [crmServices.workspaceId, crmServices.connectorConfigId, crmServices.provider, crmServices.sourceEntity, crmServices.externalId],
    set: { ...values, updatedAt: new Date() },
    setWhere: sql`(${crmServices.contactId},${crmServices.leadId},${crmServices.title},${crmServices.status},${crmServices.scheduledAt},${crmServices.completedAt},${crmServices.occurredAt},${crmServices.countsAsService},${crmServices.valueAmount},${crmServices.valueCurrency},${crmServices.metadata}) is distinct from (excluded.contact_id,excluded.lead_id,excluded.title,excluded.status,excluded.scheduled_at,excluded.completed_at,excluded.occurred_at,excluded.counts_as_service,excluded.value_amount,excluded.value_currency,excluded.metadata)`,
  });
}

/** Called inside the import/reconciliation transaction: one visit is one occurrence; jobs supply a fallback/value only. */
export async function syncJobberServiceHistory(database: typeof db, workspaceId: string, connectionId: string, options: { jobberIds?: string[]; refreshContactIds?: string[]; refreshLeadIds?: string[]; visitIds?: string[] } = {}) {
  const condition = and(eq(jobberJobs.workspaceId, workspaceId), eq(jobberJobs.connectorConfigId, connectionId), options.jobberIds?.length ? inArray(jobberJobs.jobberId, options.jobberIds) : undefined);
  const visitCondition = and(
    eq(jobberVisits.workspaceId, workspaceId),
    eq(jobberVisits.connectorConfigId, connectionId),
    options.visitIds?.length || options.jobberIds?.length
      ? or(options.visitIds?.length ? inArray(jobberVisits.jobberId, options.visitIds) : undefined, options.jobberIds?.length ? inArray(jobberVisits.jobJobberId, options.jobberIds) : undefined)
      : undefined,
  );
  const [jobs, visits, links, activeContacts, activeLeads] = await Promise.all([
    database.select().from(jobberJobs).where(condition),
    database.select().from(jobberVisits).where(visitCondition),
    database.select().from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, workspaceId), eq(jobberCrmLinks.connectorConfigId, connectionId))),
    database.select({ id: contacts.id, customFields: contacts.customFields }).from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))),
    database.select({ id: leads.id }).from(leads).where(and(eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt))),
  ]);
  const contactIds = new Set(activeContacts.map((item) => item.id)); const leadIds = new Set(activeLeads.map((item) => item.id));
  const clientLinks = new Map<string, string>();
  for (const contact of activeContacts) {
    const clientId = contact.customFields.jobberClientId; const connection = contact.customFields.jobberConnectionId;
    if (typeof clientId === "string" && (!connection || connection === connectionId)) clientLinks.set(clientId, contact.id);
  }
  for (const item of links.filter((item) => item.jobberEntity === "client" && item.crmEntity === "contact" && contactIds.has(item.crmId))) clientLinks.set(item.jobberId, item.crmId);
  const jobLinks = new Map(links.filter((item) => item.jobberEntity === "job" && item.crmEntity === "lead" && leadIds.has(item.crmId)).map((item) => [item.jobberId, item.crmId]));
  const jobsById = new Map(jobs.map((job) => [job.jobberId, job]));
  for (const visit of visits) {
    const job = jobsById.get(visit.jobJobberId ?? "");
    const completed = complete(visit.visitStatus, visit.completedAt) || visit.isComplete === "true";
    const status = cancelled(visit.visitStatus) || !completed && cancelled(job?.jobStatus ?? null) ? "cancelled" : completed ? "completed" : visit.startAt ? "scheduled" : "unknown";
    const completedAt = completed ? past(visit.completedAt) ?? past(visit.endAt) ?? past(visit.startAt) : null;
    await saveService(database, {
      workspaceId, connectorConfigId: connectionId, provider: "jobber", sourceEntity: "visit", externalId: visit.jobberId,
      jobExternalId: visit.jobJobberId, contactId: clientLinks.get(visit.clientJobberId ?? job?.clientJobberId ?? "") ?? null,
      leadId: jobLinks.get(visit.jobJobberId ?? "") ?? null, title: visit.title || job?.title || "Jobber service", status,
      scheduledAt: visit.startAt, completedAt, countsAsService: true, valueAmount: null, valueCurrency: job?.currency ?? null,
      occurredAt: status === "completed" ? past(visit.startAt) ?? completedAt : null,
      occurredDateSource: status === "completed" ? past(visit.startAt) ? "confirmed_schedule" : completedAt ? "completed_at" : null : null,
      metadata: { completionDateSource: past(visit.completedAt) ? "completed_at" : completedAt ? "confirmed_schedule" : null, jobType: job?.jobType ?? null },
    });
  }
  for (const job of jobs) {
    const hasVisits = visits.some((visit) => visit.jobJobberId === job.jobberId);
    const completed = complete(job.jobStatus, job.completedAt);
    const value = job.totalAmount ?? job.total;
    const amount = value !== null && value.trim() && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value).toFixed(2) : null;
    await saveService(database, {
      workspaceId, connectorConfigId: connectionId, provider: "jobber", sourceEntity: "job", externalId: job.jobberId,
      jobExternalId: job.jobberId, contactId: clientLinks.get(job.clientJobberId ?? "") ?? null, leadId: jobLinks.get(job.jobberId) ?? null,
      title: job.title || "Jobber service", status: cancelled(job.jobStatus) ? "cancelled" : completed ? "completed" : job.startAt ? "scheduled" : "unknown",
      scheduledAt: job.startAt, completedAt: completed ? past(job.completedAt) ?? past(job.endAt) : null, countsAsService: !hasVisits,
      occurredAt: completed && !cancelled(job.jobStatus) ? past(job.startAt) ?? past(job.completedAt) ?? past(job.endAt) : null,
      occurredDateSource: completed && !cancelled(job.jobStatus) ? past(job.startAt) ? "confirmed_schedule" : "completed_at" : null,
      valueAmount: amount, valueCurrency: job.currency, valueBasis: "job_total", metadata: { jobType: job.jobType, visitsImported: hasVisits },
    });
  }
  await refreshServiceSummaries(database, workspaceId, { contactIds: options.refreshContactIds, leadIds: options.refreshLeadIds });
}

export async function refreshServiceSummaries(database: typeof db, workspaceId: string, options: { contactIds?: string[]; leadIds?: string[] } = {}) {
  const leadFilter = options.leadIds?.length
    ? sql`and l.id in (${sql.join(options.leadIds.map((id) => sql`${id}::uuid`), sql`, `)})`
    : options.contactIds?.length
      ? sql`and (l.primary_contact_id in (${sql.join(options.contactIds.map((id) => sql`${id}::uuid`), sql`, `)}) or exists (select 1 from lead_contact_links lcl where lcl.lead_id=l.id and lcl.contact_id in (${sql.join(options.contactIds.map((id) => sql`${id}::uuid`), sql`, `)})))`
      : sql``;
  await database.execute(sql`
    with facts as (
      select l.id,
        min(case when s.status='completed' and s.counts_as_service then coalesce(s.occurred_at,case when s.scheduled_at<=now() then s.scheduled_at else s.completed_at end) end) first_at,
        max(case when s.status='completed' and s.counts_as_service then coalesce(s.occurred_at,case when s.scheduled_at<=now() then s.scheduled_at else s.completed_at end) end) last_at,
        min(s.scheduled_at) filter(where s.status='scheduled' and s.counts_as_service and s.scheduled_at>now()) next_at,
        count(s.id) filter(where s.status='completed' and s.counts_as_service)::int completed_count
      from leads l left join crm_services s on s.workspace_id=l.workspace_id and (s.contact_id=l.primary_contact_id or s.lead_id=l.id)
      where l.workspace_id=${workspaceId} and l.archived_at is null ${leadFilter} group by l.id
    ), schedules as (
      select l.id,coalesce(
        (select min(s.scheduled_at) from crm_services s where s.workspace_id=l.workspace_id and s.status<>'cancelled' and s.counts_as_service and s.provider='jobber' and s.connector_config_id::text=l.custom_fields->>'jobberConnectionId' and s.job_external_id=coalesce(l.custom_fields->>'jobberPrimaryJobId',l.custom_fields->>'jobberJobId')),
        case when l.record_kind='customer' then coalesce(f.next_at,f.last_at) end,l.scheduled_at
      ) scheduled_at from leads l join facts f on f.id=l.id
    ) update leads l set first_service_at=f.first_at,last_service_at=f.last_at,next_service_at=f.next_at,completed_service_count=f.completed_count,
      scheduled_at=sc.scheduled_at,scheduled_source=case when l.custom_fields->>'jobberConnectionId' is not null and sc.scheduled_at is not null then 'jobber' else l.scheduled_source end,
      updated_at=now()
    from facts f join schedules sc on sc.id=f.id where l.id=f.id and l.workspace_id=${workspaceId}
      and (l.first_service_at,l.last_service_at,l.next_service_at,l.completed_service_count,l.scheduled_at) is distinct from (f.first_at,f.last_at,f.next_at,f.completed_count,sc.scheduled_at)
  `);
}

export async function leadServiceHistory(database: typeof db, workspaceId: string, lead: { id: string; primaryContactId: string | null }) {
  return database.select().from(crmServices).where(and(eq(crmServices.workspaceId, workspaceId), or(eq(crmServices.leadId, lead.id), lead.primaryContactId ? eq(crmServices.contactId, lead.primaryContactId) : undefined))).orderBy(desc(crmServices.scheduledAt), desc(crmServices.completedAt)).limit(500);
}

export async function createManualService(database: typeof db, input: { requestId?: string; leadId: string; contactId: string | null; title: string; scheduledAt: string; completedAt?: string | null; status: "scheduled" | "completed" | "cancelled"; valueAmount?: string; valueCurrency?: string }, actor: { workspaceId: string; membershipId: string; userId: string }) {
  const id = input.requestId ?? randomUUID();
  const [existing] = await database.select().from(crmServices).where(and(eq(crmServices.workspaceId, actor.workspaceId), eq(crmServices.provider, "manual"), eq(crmServices.sourceEntity, "service"), eq(crmServices.externalId, id)));
  if (existing) {
    if (existing.leadId !== input.leadId || existing.title !== input.title || existing.scheduledAt?.getTime() !== Date.parse(input.scheduledAt) || existing.status !== input.status) throw conflict("service_request_changed");
    return id;
  }
  await saveService(database, { workspaceId: actor.workspaceId, provider: "manual", sourceEntity: "service", externalId: id, leadId: input.leadId, contactId: input.contactId, title: input.title, status: input.status, scheduledAt: new Date(input.scheduledAt), completedAt: input.status === "completed" ? new Date(input.completedAt ?? input.scheduledAt) : null, occurredAt: input.status === "completed" ? new Date(input.completedAt ?? input.scheduledAt) : null, occurredDateSource: input.status === "completed" ? "manual_confirmed" : null, countsAsService: true, valueAmount: input.valueAmount, valueCurrency: input.valueCurrency, valueBasis: "manual" });
  await refreshServiceSummaries(database, actor.workspaceId);
  await createAuditLog(database, { action: "service.created", workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "lead", resourceId: input.leadId, metadata: { externalId: id, status: input.status } });
  return id;
}

export async function updateManualServiceStatus(database: typeof db, workspaceId: string, leadId: string, serviceId: string, status: "completed" | "cancelled", actor: { membershipId: string; userId: string }) {
  const [service] = await database.select().from(crmServices).where(and(eq(crmServices.workspaceId, workspaceId), eq(crmServices.leadId, leadId), eq(crmServices.id, serviceId))).for("update");
  if (!service || service.provider !== "manual") throw badRequest("manual_service_required");
  if (service.status === status) return;
  await database.update(crmServices).set({ status, completedAt: status === "completed" ? new Date() : null, occurredAt: status === "completed" ? past(service.scheduledAt) ?? new Date() : null, occurredDateSource: status === "completed" ? "manual_confirmed" : null, updatedAt: new Date() }).where(eq(crmServices.id, serviceId));
  await refreshServiceSummaries(database, workspaceId);
  await createAuditLog(database, { action: "service.status_changed", workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "lead", resourceId: leadId, metadata: { serviceId, status, previousStatus: service.status } });
}
