import { and, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import {
  acquisitionLeads, communicationCalls, communicationMessages, contactEmails, contactPhones, contacts, crmAcquisitionRequests,
  crmServices, jobberCrmLinks, jobberRequests, leadContactLinks, leads, leadSources, leadTags, pipelines, users, workspaceMemberships, type db,
} from "@scalyns/db";
import { integrationReadWhere } from "../integrations/integration.policy.js";
import { leadAnalyticsVisibilityWhere } from "../pipelines/pipeline.repository.js";
import { normalizeAnalyticsFilters } from "../analytics/analytics.period.js";
import { acquisitionPolicyVersion, computeAcquisitionCycles, businessPeriodContains, type AcquisitionDemand, type AcquisitionCycle, type AcquisitionService } from "./acquisition-cycle.model.js";
import { phoneMatchKey } from "../../shared/phone.js";

export function validBusinessDate(value: unknown): Date | null {
  if (!value || typeof value !== "string" && !(value instanceof Date)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getUTCFullYear() >= 1900 && date.getTime() <= Date.now() + 86_400_000 ? date : null;
}
export function normalizeAcquisitionSource(value: string | null | undefined) {
  const raw = (value ?? "").trim();
  if (/google[ _-]*local|local[ _-]*services|^lsa$|^gls$/i.test(raw)) return "google_local_services";
  if (/google[ _-]*ads/i.test(raw)) return "google_ads";
  return raw || "No source";
}
export function leadBusinessDate(lead: { acquiredAt: Date | null; acquisitionDateSource: string | null; createdAt: Date; source: string | null; customFields: Record<string, unknown>; recordKind: string; commercialStatus: string | null }) {
  if (lead.acquisitionDateSource) return { at: lead.acquiredAt, source: lead.acquisitionDateSource, reactivation: !/import|jobber_job|unknown/.test(lead.acquisitionDateSource) };
  if (lead.acquiredAt) return { at: lead.acquiredAt, source: "business_date", reactivation: true };
  for (const key of ["acquiredAt", "originalCreatedAt", "original_created_at", "jobberRequestCreatedAt", "created_at", "jobberCreatedAt"]) {
    const at = validBusinessDate(lead.customFields[key]);
    if (at) return { at, source: key, reactivation: key === "jobberRequestCreatedAt" || key === "acquiredAt" };
  }
  const imported = /import|lifecycle|quo (ai|reconciliation)|jobber/i.test(lead.source ?? "") || Object.keys(lead.customFields).some((key) => /^(jobber|external|original|import|krayin)/i.test(key));
  if (imported || lead.recordKind === "customer" && !lead.commercialStatus) return { at: null, source: "historical_date_unknown", reactivation: false };
  return { at: lead.createdAt, source: "legacy_card_created_at", reactivation: false };
}

export async function recordAcquisitionRequest(database: typeof db, input: { workspaceId: string; requestKey: string; leadId?: string | null; contactId?: string | null; occurredAt: Date; source: string; dateSource: string; metadata?: Record<string, unknown> }) {
  if (!validBusinessDate(input.occurredAt)) return;
  await database.insert(crmAcquisitionRequests).values({ ...input, source: normalizeAcquisitionSource(input.source) }).onConflictDoNothing();
}

/** Resolve explicit lineage first. Phone/email resolves only a unique contact, never a name match. */
export async function loadAcquisitionModel(database: typeof db, workspaceId: string, scope: SQL, options: { timezone?: string; includeUnmatched?: boolean } = {}) {
  return database.transaction((tx) => readAcquisitionModel(tx as unknown as typeof db, workspaceId, scope, options), { isolationLevel: "repeatable read", accessMode: "read only" });
}

async function readAcquisitionModel(database: typeof db, workspaceId: string, scope: SQL, options: { timezone?: string; includeUnmatched?: boolean }) {
  const timezone = options.timezone ?? "America/New_York";
  const asOf = new Date();
  const [cardRows, contactRows, phoneRows, emailRows, links, tags, visibleRows, requestRows, arrivalRows, serviceRows, jobberRequestRows, providerLinks, firstMessages, owners] = await Promise.all([
    database.select({ lead: leads, pipeline: pipelines, sourceName: leadSources.name }).from(leads).innerJoin(pipelines, and(eq(pipelines.id, leads.pipelineId), eq(pipelines.workspaceId, leads.workspaceId))).leftJoin(leadSources, and(eq(leadSources.workspaceId, leads.workspaceId), sql`${leadSources.id}::text=${leads.source}`)).where(eq(leads.workspaceId, workspaceId)),
    database.select().from(contacts).where(eq(contacts.workspaceId, workspaceId)),
    database.select({ contactId: contactPhones.contactId, phone: contactPhones.phone }).from(contactPhones).innerJoin(contacts, eq(contacts.id, contactPhones.contactId)).where(eq(contacts.workspaceId, workspaceId)),
    database.select({ contactId: contactEmails.contactId, email: contactEmails.email }).from(contactEmails).innerJoin(contacts, eq(contacts.id, contactEmails.contactId)).where(eq(contacts.workspaceId, workspaceId)),
    database.select({ leadId: leadContactLinks.leadId, contactId: leadContactLinks.contactId, role: leadContactLinks.role }).from(leadContactLinks).innerJoin(leads, eq(leads.id, leadContactLinks.leadId)).where(eq(leads.workspaceId, workspaceId)),
    database.select().from(leadTags).where(eq(leadTags.workspaceId, workspaceId)),
    database.select({ id: leads.id }).from(leads).where(and(eq(leads.workspaceId, workspaceId), scope)),
    database.select().from(crmAcquisitionRequests).where(eq(crmAcquisitionRequests.workspaceId, workspaceId)),
    database.select().from(acquisitionLeads).where(and(eq(acquisitionLeads.workspaceId, workspaceId), or(isNull(acquisitionLeads.connectorConfigId),
      sql`case when ${acquisitionLeads.source}='google_local_services' then ${integrationReadWhere(workspaceId, "local_services.read", acquisitionLeads.connectorConfigId)} when ${acquisitionLeads.source}='jobber' then ${integrationReadWhere(workspaceId, "jobber.read", acquisitionLeads.connectorConfigId)} when ${acquisitionLeads.source}='quo' then ${integrationReadWhere(workspaceId, "communications.read", acquisitionLeads.connectorConfigId)} else ${integrationReadWhere(workspaceId, "ads.read", acquisitionLeads.connectorConfigId)} end`))),
    database.select().from(crmServices).where(and(eq(crmServices.workspaceId, workspaceId), or(eq(crmServices.provider, "manual"), integrationReadWhere(workspaceId, "jobber.read", crmServices.connectorConfigId)))),
    database.select().from(jobberRequests).where(and(eq(jobberRequests.workspaceId, workspaceId), integrationReadWhere(workspaceId, "jobber.read", jobberRequests.connectorConfigId))),
    database.select().from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, workspaceId), integrationReadWhere(workspaceId, "jobber.read", jobberCrmLinks.connectorConfigId))),
    database.execute(sql`select 'message' kind,conversation_id,contact_id,lead_id,min(coalesce(received_at,sent_at,created_at)) at from communication_messages where workspace_id=${workspaceId} and direction='inbound' and nullif(trim(body),'') is not null and ${integrationReadWhere(workspaceId, "communications.read", communicationMessages.connectorConfigId)} group by conversation_id,contact_id,lead_id
      union all select 'call' kind,conversation_id,contact_id,lead_id,min(started_at) at from communication_calls where workspace_id=${workspaceId} and direction='inbound' and started_at is not null and ${integrationReadWhere(workspaceId, "communications.read", communicationCalls.connectorConfigId)} group by conversation_id,contact_id,lead_id`),
    database.select({ id: workspaceMemberships.id, name: users.name }).from(workspaceMemberships).innerJoin(users, eq(users.id, workspaceMemberships.userId)).where(eq(workspaceMemberships.workspaceId, workspaceId)),
  ]);
  const visibleIds = new Set(visibleRows.map((row) => row.id));
  const parent = new Map<string, string>();
  const root = (key: string): string => { const old = parent.get(key); if (!old) { parent.set(key, key); return key; } if (old === key) return key; const result = root(old); parent.set(key, result); return result; };
  const join = (a: string, b: string) => { const first = root(a), second = root(b); if (first !== second) parent.set(first > second ? first : second, first > second ? second : first); };
  const cards = new Map(cardRows.map((row) => [row.lead.id, row]));
  const knownContacts = new Set(contactRows.map((row) => row.id));
  const activeContacts = new Set(contactRows.filter((row) => !row.archivedAt).map((row) => row.id));
  for (const row of cardRows) {
    root(`lead:${row.lead.id}`);
    if (row.lead.primaryContactId && knownContacts.has(row.lead.primaryContactId)) join(`lead:${row.lead.id}`, `contact:${row.lead.primaryContactId}`);
    if (row.lead.originOpportunityId && cards.has(row.lead.originOpportunityId)) join(`lead:${row.lead.id}`, `lead:${row.lead.originOpportunityId}`);
    if (!row.lead.primaryContactId) {
      const primary = links.filter((link) => link.leadId === row.lead.id && link.role === "primary" && activeContacts.has(link.contactId));
      if (primary.length === 1) join(`lead:${row.lead.id}`, `contact:${primary[0]!.contactId}`);
    }
  }
  const identifiers = new Map<string, Set<string>>();
  const phone = (value?: string | null) => phoneMatchKey(value) ?? "";
  const identify = (key: string, id: string) => { if (!key || !activeContacts.has(id)) return; const matches = identifiers.get(key) ?? new Set(); matches.add(id); identifiers.set(key, matches); };
  for (const contact of contactRows) { if (contact.primaryPhone) identify(`p:${phone(contact.primaryPhone)}`, contact.id); if (contact.primaryEmail) identify(`e:${contact.primaryEmail.toLowerCase().trim()}`, contact.id); }
  for (const row of phoneRows) identify(`p:${phone(row.phone)}`, row.contactId);
  for (const row of emailRows) identify(`e:${row.email.toLowerCase().trim()}`, row.contactId);
  const matchingContacts = (phoneValue?: string | null, emailValue?: string | null) => new Set([...(phoneValue ? identifiers.get(`p:${phone(phoneValue)}`) ?? [] : []), ...(emailValue ? identifiers.get(`e:${emailValue.toLowerCase().trim()}`) ?? [] : [])]);
  const contactFor = (phoneValue?: string | null, emailValue?: string | null) => {
    const matches = matchingContacts(phoneValue, emailValue);
    return matches.size === 1 ? [...matches][0]! : null;
  };
  const keyFor = (contactId: string | null, leadId: string | null, fallback: string) => leadId && cards.has(leadId) ? root(`lead:${leadId}`) : contactId && knownContacts.has(contactId) ? root(`contact:${contactId}`) : root(fallback);
  const visibleKeys = new Set([...visibleIds].map((id) => root(`lead:${id}`)));
  const eventVisible = (key: string, leadId: string | null) => leadId && cards.has(leadId) ? visibleIds.has(leadId) : visibleKeys.has(key);
  const cardContact = (leadId: string | null) => leadId ? cards.get(leadId)?.lead.primaryContactId ?? null : null;
  const demands: AcquisitionDemand[] = [];
  const fromCard = (id: string | null) => {
    const row = id ? cards.get(id) : undefined;
    return {
      pipelineId: row?.lead.commercialPipelineId ?? row?.lead.pipelineId ?? null, stageId: row?.lead.commercialStageId ?? row?.lead.stageId ?? null,
      ownerMembershipId: row?.lead.ownerMembershipId ?? null, valueAmount: row?.lead.commercialValueAmount ?? row?.lead.valueAmount ?? null,
      valueCurrency: row?.lead.commercialValueCurrency ?? row?.lead.valueCurrency ?? null,
      lostAt: (row?.lead.commercialStatus ?? row?.lead.status) === "lost" ? row?.lead.commercialClosedAt ?? row?.lead.closedAt ?? null : null,
      lostReason: row?.lead.lostReason ?? null, tags: tags.filter((tag) => tag.leadId === id).map((tag) => tag.tag),
    };
  };
  for (const { lead, sourceName } of cardRows) {
    if (lead.recordKind === "customer" && !lead.commercialStatus) continue;
    const business = leadBusinessDate(lead);
    demands.push({ ...fromCard(lead.id), id: `card:${lead.id}`, customerKey: root(`lead:${lead.id}`), occurredAt: business.at, dateSource: business.source,
      allowReactivation: business.reactivation, source: normalizeAcquisitionSource(sourceName ?? lead.source), leadId: lead.id, contactId: lead.primaryContactId, name: lead.title, visible: visibleIds.has(lead.id) });
  }
  for (const request of requestRows) {
    const key = keyFor(request.contactId, request.leadId, `request:${request.id}`);
    demands.push({ ...fromCard(request.leadId), id: `request:${request.id}`, customerKey: key, occurredAt: request.occurredAt, dateSource: request.dateSource, source: normalizeAcquisitionSource(request.source), leadId: request.leadId, contactId: request.contactId, name: cards.get(request.leadId ?? "")?.lead.title ?? "Customer request", allowReactivation: request.metadata.allowReactivation !== false, visible: eventVisible(key, request.leadId) });
  }
  const uniqueArrivals = [...new Map([...arrivalRows].sort((a, b) => Number(Boolean(a.crmContactId || a.crmLeadId)) - Number(Boolean(b.crmContactId || b.crmLeadId))).map((arrival) => [`${arrival.connectorConfigId ?? "local"}:${arrival.source}:${arrival.sourceId}`, arrival])).values()];
  for (const arrival of uniqueArrivals) {
    const contactId = arrival.crmContactId ?? contactFor(arrival.contactPhone, arrival.contactEmail);
    const key = keyFor(contactId, arrival.crmLeadId, arrival.contactPhone ? `p:${phone(arrival.contactPhone)}` : arrival.contactEmail ? `e:${arrival.contactEmail.toLowerCase().trim()}` : `arrival:${arrival.source}:${arrival.sourceId}`);
    const representative = arrival.crmLeadId ?? cardRows.find((row) => root(`lead:${row.lead.id}`) === key && visibleIds.has(row.lead.id))?.lead.id ?? null;
    const hasKnownCard = cardRows.some((row) => root(`lead:${row.lead.id}`) === key);
    demands.push({ ...fromCard(representative), id: `arrival:${arrival.id}`, customerKey: key, occurredAt: arrival.arrivedAt, dateSource: "source_arrived_at", source: normalizeAcquisitionSource(arrival.source), leadId: representative, contactId, name: arrival.contactName ?? "Source lead", allowReactivation: true, ambiguousIdentity: !contactId && !arrival.crmLeadId && matchingContacts(arrival.contactPhone, arrival.contactEmail).size > 1, visible: eventVisible(key, representative) || Boolean(options.includeUnmatched && !hasKnownCard && !arrival.crmLeadId) });
  }
  for (const request of jobberRequestRows) {
    const linkedLead = providerLinks.find((link) => link.connectorConfigId === request.connectorConfigId && link.jobberEntity === "request" && link.jobberId === request.jobberId && link.crmEntity === "lead")?.crmId ?? null;
    const contactId = providerLinks.find((link) => link.connectorConfigId === request.connectorConfigId && link.jobberEntity === "client" && link.jobberId === request.clientJobberId && link.crmEntity === "contact")?.crmId ?? contactFor(request.phone, request.email) ?? cardContact(linkedLead);
    const key = keyFor(contactId, linkedLead, `jobber:${request.connectorConfigId}:${request.clientJobberId ?? request.jobberId}`);
    demands.push({ ...fromCard(linkedLead), id: `jobber_request:${request.id}`, customerKey: key, occurredAt: request.jobberCreatedAt, dateSource: "jobber_request_created_at", source: normalizeAcquisitionSource(request.source || "Jobber"), leadId: linkedLead, contactId, name: request.contactName ?? request.clientName ?? request.title ?? "Jobber request", allowReactivation: true, visible: eventVisible(key, linkedLead) });
  }
  // A thread's first known inbound is historical entry evidence, never a new cycle for every message.
  for (const row of (firstMessages as unknown as { rows: Array<{ kind: string; conversation_id: string | null; contact_id: string | null; lead_id: string | null; at: string }> }).rows) {
    const key = keyFor(row.contact_id, row.lead_id, `conversation:${row.conversation_id}`);
    if (!eventVisible(key, row.lead_id)) continue;
    const card = cards.get(row.lead_id ?? "");
    demands.push({ ...fromCard(row.lead_id), id: `quo_first:${row.kind}:${row.conversation_id ?? "standalone"}:${row.lead_id ?? row.contact_id ?? "unlinked"}`, customerKey: key, occurredAt: validBusinessDate(row.at), dateSource: row.kind === "call" ? "quo_first_inbound_call" : "quo_first_inbound", source: normalizeAcquisitionSource(card?.sourceName ?? card?.lead.source ?? "Quo"), leadId: row.lead_id, contactId: row.contact_id, name: card?.lead.title ?? "Quo contact", allowReactivation: false, visible: true });
  }
  const completedServices: AcquisitionService[] = serviceRows.filter((service) => service.countsAsService && service.status === "completed").map((service) => {
    const key = keyFor(service.contactId, service.leadId, `service:${service.id}`);
    return { id: service.id, customerKey: key, leadId: service.leadId, contactId: service.contactId,
      occurredAt: service.occurredAt ?? (service.scheduledAt && service.scheduledAt <= asOf ? service.scheduledAt : service.completedAt), visible: visibleKeys.has(key) };
  });
  const model = computeAcquisitionCycles(demands, completedServices, { timezone, asOf });
  for (const cycle of model.cycles) {
    if (cycle.kind !== "reactivated") continue;
    // Never reuse the original card's sale amount for a customer's subsequent acquisition.
    const first = serviceRows.find((service) => service.id === cycle.serviceIds[0]);
    if (first?.valueAmount !== null && first?.valueAmount !== undefined && !/recurring/i.test(String(first.metadata.jobType ?? ""))) {
      cycle.valueAmount = first.valueAmount; cycle.valueCurrency = first.valueCurrency;
    }
  }
  return { ...model, demands, completedServices, serviceRows, cardRows, visibleIds, owners, arrivals: uniqueArrivals, timezone, asOf, policyVersion: acquisitionPolicyVersion };
}

export type AcquisitionModel = Awaited<ReturnType<typeof loadAcquisitionModel>>;
export function acquisitionDimensionsMatch(model: AcquisitionModel, record: { source: string; pipelineId?: string | null; stageId?: string | null; ownerMembershipId?: string | null; tags?: string[] }, filters: Record<string, unknown>) {
  const source = filters.source ? normalizeAcquisitionSource(model.cardRows.find((row) => row.lead.source === filters.source)?.sourceName ?? String(filters.source)) : null;
  return (!filters.pipelineId || record.pipelineId === filters.pipelineId) && (!filters.stageId || record.stageId === filters.stageId) && (!filters.ownerMembershipId || record.ownerMembershipId === filters.ownerMembershipId) && (!source || record.source === source) && (!filters.tag || record.tags?.includes(String(filters.tag)));
}
export function visibleAcquisitionCycles(model: AcquisitionModel, filters: Record<string, unknown> = {}) {
  return model.cycles.filter((cycle) => cycle.visible && acquisitionDimensionsMatch(model, cycle, filters) && (!filters.status || cycleStatus(cycle) === filters.status));
}
export function visibleSourceArrivals(model: AcquisitionModel, filters: Record<string, unknown> = {}) {
  const period = filters.period as { from?: string; to?: string; endExclusive?: boolean } | undefined;
  const events = new Map(model.demands.filter((demand) => demand.visible && acquisitionDimensionsMatch(model, demand, filters)).map((demand) => [demand.id, demand]));
  return model.arrivals.filter((arrival) => events.has(`arrival:${arrival.id}`) && businessPeriodContains(arrival.arrivedAt, period));
}
export const cycleStatus = (cycle: AcquisitionCycle) => cycle.firstServiceAt ? "won" : cycle.lostAt ? "lost" : "open";
export async function acquisitionBusinessSummary(database: typeof db, actor: { workspaceId: string; membershipId: string; scope?: string }, filters: Record<string, unknown>) {
  filters = normalizeAnalyticsFilters(filters);
  const scope = await leadAnalyticsVisibilityWhere(database, actor.workspaceId, actor.membershipId);
  const model = await loadAcquisitionModel(database, actor.workspaceId, scope, { timezone: typeof filters.timezone === "string" ? filters.timezone : undefined, includeUnmatched: actor.scope === "workspace" });
  const period = filters.period as { from?: string; to?: string; endExclusive?: boolean } | undefined;
  const cycles = visibleAcquisitionCycles(model, filters), acquired = cycles.filter((cycle) => businessPeriodContains(cycle.acquiredAt, period));
  const won = cycles.filter((cycle) => businessPeriodContains(cycle.firstServiceAt, period));
  const selectedServices = new Set(cycles.flatMap((cycle) => cycle.serviceIds));
  const performed = model.completedServices.filter((service) => service.visible && selectedServices.has(service.id) && businessPeriodContains(service.occurredAt, period));
  const firstServices = new Set(model.cycles.map((cycle) => cycle.serviceIds[0]));
  const returningCustomers = new Set(performed.filter((service) => !firstServices.has(service.id)).map((service) => service.customerKey));
  const arrivals = visibleSourceArrivals(model, filters);
  return { model, summary: { newLeads: acquired.length, reactivatedLeads: acquired.filter((cycle) => cycle.kind === "reactivated").length, wonLeads: won.length, returningCustomers: returningCustomers.size, completedServices: performed.length,
    bySource: [...new Set([...arrivals.map((arrival) => normalizeAcquisitionSource(arrival.source)), ...acquired.map((cycle) => cycle.source), ...won.map((cycle) => cycle.source)])].map((source) => ({ source, arrivals: arrivals.filter((arrival) => normalizeAcquisitionSource(arrival.source) === source).length, newLeads: acquired.filter((cycle) => cycle.source === source).length, wonLeads: won.filter((cycle) => cycle.source === source).length })),
    policyVersion: acquisitionPolicyVersion, timezone: model.timezone, asOf: model.asOf.toISOString(), unknownDates: model.decisions.filter((decision) => decision.demand.visible && decision.reason === "unknown_date" && acquisitionDimensionsMatch(model, decision.demand, filters)).length,
    ambiguousIdentities: model.decisions.filter((decision) => decision.demand.visible && decision.reason === "ambiguous_identity" && acquisitionDimensionsMatch(model, decision.demand, filters) && businessPeriodContains(decision.demand.occurredAt, period)).length,
    undatedServices: model.completedServices.filter((service) => service.visible && !service.occurredAt).length } };
}
