import {
  acquisitionLeads, activities, aiActionApplications, aiAnalyses, aiReconciliationItems, aiReportItems,
  automationRuns, communicationCalls, communicationConversationParticipants, communicationConversations,
  communicationIdentities, communicationMessages, contactAddresses, contactEmailPreferences, contactEmails,
  contactPhones, contactSmsPreferences, contactTags, contacts, crmAcquisitionRequests, crmFileUploadReservations,
  crmFiles, crmServices, emailCampaignRecipients, emailEvents, emailMessages, emailThreads, employees, erpCustomers,
  erpQuotes, erpVendors, jobberCrmLinks, jobberCrmOperations, leadContactLinks, leadNotes,
  leadStageMovements, leadTags, leads, pipelineStages, pipelines, reconciliationCases, reconciliationIdentityLinks,
  smsCampaignRecipients, workRequests, type db,
} from "@scalyns/db";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { phoneMatchKey } from "../../shared/phone.js";
import { contactFallbackName, isTechnicalContactName } from "../../shared/contact-name.js";
import { badRequest } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };
const phoneLikeName = (value: string | null | undefined, phone?: string | null) => isTechnicalContactName(value, phone);

type ExactOpportunityDuplicateGroup = {
  primaryContactId: string;
  survivorLeadId: string;
  leadIds: string[];
  jobExternalIds: string[];
  conversationExternalIds: string[];
  evidence: Array<Record<string, unknown>>;
};

/** A read-only CRM reconciliation report: pipelines, duplicate identities, misclassified clients,
 * activities and work requests. Actions are explicit; nothing is mutated by this report. */
export async function reconciliationOverview(database: typeof db, workspaceId: string) {
  const [pipelineRows, stageRows, leadRows, contactRows, phoneRows, emailRows, serviceRows, activityStats, requestStats] = await Promise.all([
    database.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt))).orderBy(asc(pipelines.createdAt)),
    database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order)),
    database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt))),
    database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))),
    database.select({ contactId: contactPhones.contactId, phone: contactPhones.phone }).from(contactPhones).innerJoin(contacts, and(eq(contacts.id, contactPhones.contactId), eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))),
    database.select({ contactId: contactEmails.contactId, email: contactEmails.email }).from(contactEmails).innerJoin(contacts, and(eq(contacts.id, contactEmails.contactId), eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))),
    database.select({ contactId: crmServices.contactId, leadId: crmServices.leadId, count: sql<number>`count(*)::int`, firstAt: sql<string | null>`min(coalesce(${crmServices.occurredAt}, ${crmServices.scheduledAt}, ${crmServices.completedAt}))` }).from(crmServices).where(and(eq(crmServices.workspaceId, workspaceId), eq(crmServices.status, "completed"), eq(crmServices.countsAsService, true))).groupBy(crmServices.contactId, crmServices.leadId),
    database.select({
      open: sql<number>`count(*) filter (where ${activities.status} not in ('completed','canceled'))::int`,
      overdue: sql<number>`count(*) filter (where ${activities.status} not in ('completed','canceled') and ${activities.dueAt} < now())::int`,
      unassigned: sql<number>`count(*) filter (where ${activities.status} not in ('completed','canceled') and ${activities.ownerMembershipId} is null)::int`,
    }).from(activities).where(and(eq(activities.workspaceId, workspaceId), isNull(activities.archivedAt))),
    database.select({
      open: sql<number>`count(*) filter (where ${workRequests.status} not in ('done','canceled','archived'))::int`,
      overdue: sql<number>`count(*) filter (where ${workRequests.status} not in ('done','canceled','archived') and ${workRequests.dueDate} < now())::int`,
      unassigned: sql<number>`count(*) filter (where ${workRequests.status} not in ('done','canceled','archived') and ${workRequests.ownerMembershipId} is null)::int`,
    }).from(workRequests).where(and(eq(workRequests.workspaceId, workspaceId), isNull(workRequests.archivedAt))),
  ]);

  const countByStage = new Map<string, number>();
  for (const lead of leadRows) countByStage.set(lead.stageId, (countByStage.get(lead.stageId) ?? 0) + 1);
  const pipelinesReport = pipelineRows.map((pipeline) => ({
    id: pipeline.id, name: pipeline.name, purpose: pipeline.purpose,
    stages: stageRows.filter((stage) => stage.pipelineId === pipeline.id).map((stage) => ({ id: stage.id, key: stage.key, name: stage.name, order: stage.order, type: stage.type, count: countByStage.get(stage.id) ?? 0 })),
  }));

  const serviceByContact = new Map<string, { count: number; firstAt: string | null }>();
  const serviceByLead = new Map<string, { count: number; firstAt: string | null }>();
  for (const row of serviceRows) {
    if (row.contactId) serviceByContact.set(row.contactId, { count: Number(row.count), firstAt: row.firstAt });
    if (row.leadId) serviceByLead.set(row.leadId, { count: Number(row.count), firstAt: row.firstAt });
  }
  const stagesById = new Map(stageRows.map((stage) => [stage.id, stage]));
  const firstOpenByPipeline = new Map<string, string>();
  for (const pipeline of pipelineRows) {
    const first = stageRows.filter((stage) => stage.pipelineId === pipeline.id && stage.type === "open").sort((a, b) => a.order - b.order)[0];
    if (first) firstOpenByPipeline.set(pipeline.id, first.id);
  }
  const misstaged = leadRows
    .filter((lead) => lead.recordKind === "opportunity" && lead.status === "open" && firstOpenByPipeline.get(lead.pipelineId) === lead.stageId)
    .flatMap((lead) => {
      const facts = serviceByLead.get(lead.id) ?? (lead.primaryContactId ? serviceByContact.get(lead.primaryContactId) : undefined);
      return facts ? [{ leadId: lead.id, title: lead.title, pipelineId: lead.pipelineId, stageId: lead.stageId, stageName: stagesById.get(lead.stageId)?.name ?? "", contactId: lead.primaryContactId, serviceCount: facts.count, firstServiceAt: facts.firstAt }] : [];
    });

  const contactById = new Map(contactRows.map((contact) => [contact.id, contact]));
  const phoneGroups = new Map<string, Set<string>>();
  const emailGroups = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string | null, id: string) => { if (!key) return; const set = map.get(key) ?? new Set<string>(); set.add(id); map.set(key, set); };
  for (const contact of contactRows) add(phoneGroups, phoneMatchKey(contact.primaryPhone), contact.id);
  for (const row of phoneRows) add(phoneGroups, phoneMatchKey(row.phone), row.contactId);
  for (const contact of contactRows) add(emailGroups, contact.primaryEmail?.trim().toLowerCase() ?? null, contact.id);
  for (const row of emailRows) add(emailGroups, row.email.trim().toLowerCase(), row.contactId);
  const duplicates = [
    ...[...phoneGroups.entries()].filter(([, ids]) => ids.size > 1).map(([key, ids]) => ({ kind: "phone" as const, key, contacts: [...ids].flatMap((id) => { const contact = contactById.get(id); return contact ? [{ id, name: contact.fullName, phone: contact.primaryPhone, email: contact.primaryEmail }] : []; }) })),
    ...[...emailGroups.entries()].filter(([, ids]) => ids.size > 1).map(([key, ids]) => ({ kind: "email" as const, key, contacts: [...ids].flatMap((id) => { const contact = contactById.get(id); return contact ? [{ id, name: contact.fullName, phone: contact.primaryPhone, email: contact.primaryEmail }] : []; }) })),
  ];
  const phoneOnly = contactRows.filter((contact) => phoneLikeName(contact.fullName) && [...(phoneGroups.get(phoneMatchKey(contact.primaryPhone) ?? "") ?? [])].some((id) => id !== contact.id && !phoneLikeName(contactById.get(id)?.fullName)))
    .map((contact) => ({ id: contact.id, name: contact.fullName, phone: contact.primaryPhone }));
  const leadById = new Map(leadRows.map((lead) => [lead.id, lead]));
  const leadDuplicates = (await findExactOpportunityDuplicateGroups(database, workspaceId)).map((group) => ({
    contactId: group.primaryContactId,
    contactName: contactById.get(group.primaryContactId)?.fullName ?? null,
    kind: "sales" as const,
    survivorLeadId: group.survivorLeadId,
    leads: group.leadIds.flatMap((id) => {
      const lead = leadById.get(id);
      return lead ? [{ id: lead.id, pipelineId: lead.pipelineId, pipelineName: pipelineRows.find((pipeline) => pipeline.id === lead.pipelineId)?.name ?? "", stageId: lead.stageId, stageName: stagesById.get(lead.stageId)?.name ?? "", status: lead.status, title: lead.title, createdAt: lead.createdAt }] : [];
    }),
    jobExternalIds: group.jobExternalIds,
    conversationExternalIds: group.conversationExternalIds,
  }));

  return {
    generatedAt: new Date().toISOString(),
    pipelines: pipelinesReport,
    misstaged,
    duplicates,
    leadDuplicates,
    phoneOnly,
    activities: activityStats[0] ?? { open: 0, overdue: 0, unassigned: 0 },
    workRequests: requestStats[0] ?? { open: 0, overdue: 0, unassigned: 0 },
  };
}

/** Groups only cards that represent one current operational record. Closed Sales cards are
 * deliberately excluded: separate won/lost opportunities are commercial history, not duplicates. */
/** Only merge open opportunities that prove the exact same external event: the same primary
 * contact AND the same Jobber job IDs AND the same Quo conversation IDs. Different jobs, quotes,
 * conversations or absence of external evidence keep cards separate. */
export async function findExactOpportunityDuplicateGroups(database: typeof db, workspaceId: string): Promise<ExactOpportunityDuplicateGroup[]> {
  const leadRows = await database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt), eq(leads.status, "open"), eq(leads.recordKind, "opportunity"))).orderBy(asc(leads.createdAt));
  const leadIds = leadRows.map((lead) => lead.id);
  if (leadIds.length < 2) return [];
  const [jobLinks, conversations] = await Promise.all([
    database.select({ crmId: jobberCrmLinks.crmId, connectorConfigId: jobberCrmLinks.connectorConfigId, jobberEntity: jobberCrmLinks.jobberEntity, jobberId: jobberCrmLinks.jobberId }).from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, workspaceId), eq(jobberCrmLinks.crmEntity, "lead"), inArray(jobberCrmLinks.crmId, leadIds), inArray(jobberCrmLinks.jobberEntity, ["job", "visit"]))),
    database.select({ leadId: communicationConversations.leadId, connectorConfigId: communicationConversations.connectorConfigId, provider: communicationConversations.provider, externalId: communicationConversations.externalId }).from(communicationConversations).where(and(eq(communicationConversations.workspaceId, workspaceId), inArray(communicationConversations.leadId, leadIds), isNull(communicationConversations.archivedAt))),
  ]);
  const external = new Map<string, { jobs: Set<string>; conversations: Set<string> }>();
  const ensure = (leadId: string) => {
    const current = external.get(leadId) ?? { jobs: new Set<string>(), conversations: new Set<string>() };
    external.set(leadId, current);
    return current;
  };
  for (const link of jobLinks) if (link.jobberEntity === "job") ensure(link.crmId).jobs.add(`${link.connectorConfigId}:${link.jobberId}`);
  for (const conversation of conversations) if (conversation.leadId && conversation.provider === "quo") ensure(conversation.leadId).conversations.add(`${conversation.connectorConfigId}:${conversation.externalId}`);
  for (const lead of leadRows) {
    const current = ensure(lead.id);
    const jobberConnectionId = typeof lead.customFields.jobberConnectionId === "string" ? lead.customFields.jobberConnectionId : null;
    for (const value of [lead.customFields.jobberPrimaryJobId, lead.customFields.jobberJobId, ...(Array.isArray(lead.customFields.jobberJobIds) ? lead.customFields.jobberJobIds : [])]) if (typeof value === "string" && value) current.jobs.add(`${jobberConnectionId ?? "unknown"}:${value}`);
    if (typeof lead.customFields.quoConversationId === "string" && lead.customFields.quoConversationId) current.conversations.add(`unknown:${lead.customFields.quoConversationId}`);
  }
  const byKey = new Map<string, typeof leadRows>();
  for (const lead of leadRows) {
    if (!lead.primaryContactId) continue;
    const ids = external.get(lead.id);
    const jobs = [...(ids?.jobs ?? [])].sort();
    const conversationIds = [...(ids?.conversations ?? [])].sort();
    if (!jobs.length && !conversationIds.length) continue;
    const key = `${lead.primaryContactId}\u0000${jobs.join(",")}\u0000${conversationIds.join(",")}`;
    byKey.set(key, [...(byKey.get(key) ?? []), lead]);
  }
  const groups: ExactOpportunityDuplicateGroup[] = [];
  for (const [key, rows] of byKey) {
    if (rows.length < 2) continue;
    const [primaryContactId, jobsPart, conversationsPart] = key.split("\u0000");
    const survivor = [...rows].sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id))[0]!;
    groups.push({
      primaryContactId: primaryContactId!,
      survivorLeadId: survivor.id,
      leadIds: rows.map((lead) => lead.id).sort(),
      jobExternalIds: jobsPart ? jobsPart.split(",") : [],
      conversationExternalIds: conversationsPart ? conversationsPart.split(",") : [],
      evidence: rows.map((lead) => ({ type: "lead", leadId: lead.id, title: lead.title, createdAt: lead.createdAt.toISOString(), jobExternalIds: [...(external.get(lead.id)?.jobs ?? [])].sort(), conversationExternalIds: [...(external.get(lead.id)?.conversations ?? [])].sort() })),
    });
  }
  return groups;
}

export async function mergeOpportunityGroup(database: typeof db, workspaceId: string, leadIds: string[], actor: Actor) {
  const uniqueIds = [...new Set(leadIds)];
  if (uniqueIds.length < 2) return { archived: 0, merged: 0, survivorId: uniqueIds[0] ?? null };
  return database.transaction(async (tx) => {
    const transactional = tx as unknown as typeof db;
    const current = await transactional.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), inArray(leads.id, uniqueIds), isNull(leads.archivedAt), eq(leads.status, "open"))).orderBy(asc(leads.createdAt)).for("update");
    if (current.length < 2) return { archived: 0, merged: 0, survivorId: current[0]?.id ?? null };
    const groups = await findExactOpportunityDuplicateGroups(transactional, workspaceId);
    const matched = groups.find((group) => uniqueIds.every((id) => group.leadIds.includes(id)));
    if (!matched) throw badRequest("opportunity_exact_identity_not_proven");
    const survivor = current.find((lead) => lead.id === matched.survivorLeadId) ?? current[0]!;
    for (const duplicate of current.filter((lead) => lead.id !== survivor.id)) await mergeLeadInto(transactional, workspaceId, survivor, duplicate);
    await createAuditLog(transactional, { action: "lead.exact_duplicates.merged", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "lead", resourceId: survivor.id, metadata: { archivedLeadIds: current.filter((lead) => lead.id !== survivor.id).map((lead) => lead.id), jobExternalIds: matched.jobExternalIds, conversationExternalIds: matched.conversationExternalIds } });
    return { archived: current.length - 1, merged: current.length - 1, survivorId: survivor.id };
  });
}

export type ExactContactDuplicateGroup = {
  name: string;
  email: string;
  survivorId: string;
  duplicateIds: string[];
  conflicts: Array<{ contactId: string; reason: string }>;
  evidence: Array<Record<string, unknown>>;
};

/** Exact identity only: normalized full name AND normalized primary e-mail must both match.
 * Secondary e-mails, shared organizations and transitive phone/e-mail graphs never merge contacts. */
export async function findExactContactDuplicateGroups(database: typeof db, workspaceId: string): Promise<ExactContactDuplicateGroup[]> {
  const contactRows = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))).orderBy(asc(contacts.createdAt));
  const byKey = new Map<string, Array<typeof contacts.$inferSelect>>();
  for (const contact of contactRows) {
    const name = normalizeContactName(contact.fullName);
    const email = normalizeContactEmail(contact.primaryEmail);
    if (!name || !email) continue;
    const key = `${name}\u0000${email}`;
    byKey.set(key, [...(byKey.get(key) ?? []), contact]);
  }
  const candidateIds = [...byKey.values()].filter((rows) => rows.length > 1).flatMap((rows) => rows.map((row) => row.id));
  const external = await loadContactExternalIdentities(database, workspaceId, candidateIds);
  const groups: ExactContactDuplicateGroup[] = [];
  for (const [key, rows] of byKey) {
    if (rows.length < 2) continue;
    const [name, email] = key.split("\u0000");
    const sorted = [...rows].sort((left, right) => Number(phoneLikeName(left.fullName, left.primaryPhone)) - Number(phoneLikeName(right.fullName, right.primaryPhone)) || left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id));
    const survivor = sorted[0]!;
    const conflicts: ExactContactDuplicateGroup["conflicts"] = [];
    for (const duplicate of sorted.slice(1)) {
      const reasons: string[] = [];
      if (survivor.organizationId && duplicate.organizationId && survivor.organizationId !== duplicate.organizationId) reasons.push("different_organization");
      const survivorExternal = external.get(survivor.id) ?? new Set<string>();
      const duplicateExternal = external.get(duplicate.id) ?? new Set<string>();
      if (survivorExternal.size && duplicateExternal.size && !sameStringSet(survivorExternal, duplicateExternal)) reasons.push("different_external_identity");
      for (const reason of reasons) conflicts.push({ contactId: duplicate.id, reason });
    }
    groups.push({
      name: name!,
      email: email!,
      survivorId: survivor.id,
      duplicateIds: conflicts.length ? [] : sorted.slice(1).map((contact) => contact.id),
      conflicts,
      evidence: [
        { type: "normalized_name", value: name },
        { type: "primary_email", value: email },
        ...sorted.map((contact) => ({ type: "contact", contactId: contact.id, createdAt: contact.createdAt.toISOString(), externalIds: [...(external.get(contact.id) ?? [])] })),
      ],
    });
  }
  return groups;
}

/** Merge only exact name + primary e-mail matches with no conflicting external identity. */
export async function mergeDuplicateContacts(database: typeof db, workspaceId: string, actor: Actor) {
  const groups = await findExactContactDuplicateGroups(database, workspaceId);
  let merged = 0, archived = 0;
  for (const group of groups) {
    if (!group.duplicateIds.length) continue;
    const result = await mergeContactGroup(database, workspaceId, [group.survivorId, ...group.duplicateIds], actor);
    merged += result.merged;
    archived += result.archived;
  }
  if (merged) await createAuditLog(database, { action: "contact.duplicates.merged", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "contact", metadata: { merged, archived } });
  return { merged, archived };
}

/** Explicit merge still requires the same exact name and primary e-mail and no external conflict. */
export async function mergeContactGroup(database: typeof db, workspaceId: string, contactIds: string[], actor: Actor) {
  const uniqueIds = [...new Set(contactIds)];
  if (uniqueIds.length < 2) return { archived: 0, merged: 0, survivorId: uniqueIds[0] ?? null };
  await normalizeTechnicalContactNames(database, workspaceId);
  return database.transaction(async (tx) => {
    const transactional = tx as unknown as typeof db;
    const rows = await transactional.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, uniqueIds), isNull(contacts.archivedAt))).orderBy(asc(contacts.createdAt)).for("update");
    if (rows.length < 2) return { archived: 0, merged: 0, survivorId: rows[0]?.id ?? null };
    const names = new Set(rows.map((contact) => normalizeContactName(contact.fullName)));
    const emails = new Set(rows.map((contact) => normalizeContactEmail(contact.primaryEmail)));
    if (names.size !== 1 || emails.size !== 1 || ![...names][0] || ![...emails][0]) throw badRequest("contact_exact_identity_not_proven");
    const external = await loadContactExternalIdentities(transactional, workspaceId, rows.map((contact) => contact.id));
    const survivor = [...rows].sort((left, right) => Number(phoneLikeName(left.fullName, left.primaryPhone)) - Number(phoneLikeName(right.fullName, right.primaryPhone)) || left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id))[0]!;
    for (const duplicate of rows.filter((contact) => contact.id !== survivor.id)) {
      if (survivor.organizationId && duplicate.organizationId && survivor.organizationId !== duplicate.organizationId) throw badRequest("contact_organization_conflict");
      const survivorExternal = external.get(survivor.id) ?? new Set<string>();
      const duplicateExternal = external.get(duplicate.id) ?? new Set<string>();
      if (survivorExternal.size && duplicateExternal.size && !sameStringSet(survivorExternal, duplicateExternal)) throw badRequest("contact_external_identity_conflict");
    }
    for (const duplicate of rows.filter((contact) => contact.id !== survivor.id)) await mergeContactInto(transactional, actor, survivor.id, duplicate.id);
    await createAuditLog(transactional, { action: "contact.group.merged", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "contact", resourceId: survivor.id, metadata: { archivedContactIds: rows.filter((contact) => contact.id !== survivor.id).map((contact) => contact.id), identity: "exact_name_primary_email" } });
    return { archived: rows.length - 1, merged: rows.length - 1, survivorId: survivor.id };
  });
}

export function normalizeContactName(value: string | null | undefined): string | null {
  const normalized = (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  return normalized || null;
}

export function normalizeContactEmail(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase() ?? "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized : null;
}

function sameStringSet(left: Set<string>, right: Set<string>) {
  if (left.size !== right.size) return false;
  for (const value of left) if (!right.has(value)) return false;
  return true;
}

async function loadContactExternalIdentities(database: typeof db, workspaceId: string, contactIds: string[]) {
  const result = new Map<string, Set<string>>();
  if (!contactIds.length) return result;
  const add = (contactId: string, value: string) => result.set(contactId, new Set([...(result.get(contactId) ?? []), value]));
  const [jobberLinks, identityLinks, communicationRows] = await Promise.all([
    database.select({ crmId: jobberCrmLinks.crmId, connectorConfigId: jobberCrmLinks.connectorConfigId, jobberId: jobberCrmLinks.jobberId }).from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, workspaceId), eq(jobberCrmLinks.crmEntity, "contact"), inArray(jobberCrmLinks.crmId, contactIds))),
    database.select({ crmEntityId: reconciliationIdentityLinks.crmEntityId, connectorConfigId: reconciliationIdentityLinks.connectorConfigId, provider: reconciliationIdentityLinks.provider, externalEntityType: reconciliationIdentityLinks.externalEntityType, externalId: reconciliationIdentityLinks.externalId }).from(reconciliationIdentityLinks).where(and(eq(reconciliationIdentityLinks.workspaceId, workspaceId), eq(reconciliationIdentityLinks.crmEntityType, "contact"), inArray(reconciliationIdentityLinks.crmEntityId, contactIds))),
    database.select({ contactId: communicationIdentities.contactId, connectorConfigId: communicationIdentities.connectorConfigId, provider: communicationIdentities.provider, externalId: communicationIdentities.externalId }).from(communicationIdentities).where(and(eq(communicationIdentities.workspaceId, workspaceId), inArray(communicationIdentities.contactId, contactIds))),
  ]);
  for (const link of jobberLinks) add(link.crmId, `jobber:${link.connectorConfigId}:${link.jobberId}`);
  for (const link of identityLinks) add(link.crmEntityId, `${link.provider}:${link.connectorConfigId}:${link.externalEntityType}:${link.externalId}`);
  for (const link of communicationRows) if (link.contactId) add(link.contactId, `${link.provider}:${link.connectorConfigId}:${link.externalId}`);
  return result;
}

/** Consolidates duplicate operational cards after contact identities have been normalized.
 * The losing card is archived, while all operational links are moved to the survivor. */
export async function mergeDuplicateLeads(database: typeof db, workspaceId: string, actor: Actor) {
  const groups = await findExactOpportunityDuplicateGroups(database, workspaceId);
  let archived = 0;
  for (const group of groups) {
    const result = await mergeOpportunityGroup(database, workspaceId, group.leadIds, actor);
    archived += result.archived;
  }
  if (archived) await createAuditLog(database, { action: "lead.exact_duplicates.merged", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "lead", metadata: { archived, groups: groups.length } });
  return { archived, groups: groups.length, merged: archived };
}

/** Contact and card reconciliation must run in that order because a contact merge can expose
 * several cards that now share the same primary contact. */
export async function reconcileDuplicateRecords(database: typeof db, workspaceId: string, actor: Actor) {
  const namesNormalized = await normalizeTechnicalContactNames(database, workspaceId);
  const contactsResult = await mergeDuplicateContacts(database, workspaceId, actor);
  const leadsResult = await mergeDuplicateLeads(database, workspaceId, actor);
  return { contactsMerged: contactsResult.merged, contactsArchived: contactsResult.archived, leadsMerged: leadsResult.merged, leadsArchived: leadsResult.archived, leadGroups: leadsResult.groups, namesNormalized };
}

async function normalizeTechnicalContactNames(database: typeof db, workspaceId: string) {
  const rows = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt)));
  let renamed = 0;
  for (const contact of rows) {
    if (!isTechnicalContactName(contact.fullName, contact.primaryPhone)) continue;
    const name = contactFallbackName(contact.primaryPhone, contact.primaryEmail);
    if (contact.fullName === name && contact.firstName === name) continue;
    await database.update(contacts).set({ fullName: name, firstName: name, lastName: null, updatedAt: new Date() }).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contact.id)));
    renamed += 1;
  }
  return renamed;
}

async function mergeLeadInto(database: typeof db, workspaceId: string, survivor: typeof leads.$inferSelect, duplicate: typeof leads.$inferSelect) {
  const now = new Date();
  const [survivorApplications, duplicateApplications] = await Promise.all([
    database.select({ id: aiActionApplications.id, dedupeKey: aiActionApplications.dedupeKey }).from(aiActionApplications).where(and(eq(aiActionApplications.workspaceId, workspaceId), eq(aiActionApplications.leadId, survivor.id))),
    database.select({ id: aiActionApplications.id, dedupeKey: aiActionApplications.dedupeKey }).from(aiActionApplications).where(and(eq(aiActionApplications.workspaceId, workspaceId), eq(aiActionApplications.leadId, duplicate.id))),
  ]);
  const existingKeys = new Set(survivorApplications.map((application) => application.dedupeKey));
  const conflictingApplicationIds = duplicateApplications.filter((application) => existingKeys.has(application.dedupeKey)).map((application) => application.id);
  if (conflictingApplicationIds.length) await database.delete(aiActionApplications).where(and(eq(aiActionApplications.workspaceId, workspaceId), inArray(aiActionApplications.id, conflictingApplicationIds)));

  await Promise.all([
    database.update(activities).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(activities.workspaceId, workspaceId), eq(activities.leadId, duplicate.id))),
    database.update(leadContactLinks).set({ leadId: survivor.id }).where(eq(leadContactLinks.leadId, duplicate.id)),
    database.update(leadTags).set({ leadId: survivor.id }).where(and(eq(leadTags.workspaceId, workspaceId), eq(leadTags.leadId, duplicate.id))),
    database.update(leadNotes).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(leadNotes.workspaceId, workspaceId), eq(leadNotes.leadId, duplicate.id))),
    database.update(leadStageMovements).set({ leadId: survivor.id }).where(and(eq(leadStageMovements.workspaceId, workspaceId), eq(leadStageMovements.leadId, duplicate.id))),
    database.update(crmServices).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(crmServices.workspaceId, workspaceId), eq(crmServices.leadId, duplicate.id))),
    database.update(crmAcquisitionRequests).set({ leadId: survivor.id }).where(and(eq(crmAcquisitionRequests.workspaceId, workspaceId), eq(crmAcquisitionRequests.leadId, duplicate.id))),
    database.update(acquisitionLeads).set({ crmLeadId: survivor.id, updatedAt: now }).where(and(eq(acquisitionLeads.workspaceId, workspaceId), eq(acquisitionLeads.crmLeadId, duplicate.id))),
    database.update(communicationConversations).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(communicationConversations.workspaceId, workspaceId), eq(communicationConversations.leadId, duplicate.id))),
    database.update(communicationIdentities).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(communicationIdentities.workspaceId, workspaceId), eq(communicationIdentities.leadId, duplicate.id))),
    database.update(communicationConversationParticipants).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(communicationConversationParticipants.workspaceId, workspaceId), eq(communicationConversationParticipants.leadId, duplicate.id))),
    database.update(communicationMessages).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(communicationMessages.workspaceId, workspaceId), eq(communicationMessages.leadId, duplicate.id))),
    database.update(communicationCalls).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(communicationCalls.workspaceId, workspaceId), eq(communicationCalls.leadId, duplicate.id))),
    database.update(emailThreads).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(emailThreads.workspaceId, workspaceId), eq(emailThreads.leadId, duplicate.id))),
    database.update(emailMessages).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(emailMessages.workspaceId, workspaceId), eq(emailMessages.leadId, duplicate.id))),
    database.update(emailCampaignRecipients).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(emailCampaignRecipients.workspaceId, workspaceId), eq(emailCampaignRecipients.leadId, duplicate.id))),
    database.update(emailEvents).set({ leadId: survivor.id }).where(and(eq(emailEvents.workspaceId, workspaceId), eq(emailEvents.leadId, duplicate.id))),
    database.update(smsCampaignRecipients).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(smsCampaignRecipients.workspaceId, workspaceId), eq(smsCampaignRecipients.leadId, duplicate.id))),
    database.update(crmFiles).set({ leadId: survivor.id }).where(and(eq(crmFiles.workspaceId, workspaceId), eq(crmFiles.leadId, duplicate.id))),
    database.update(crmFileUploadReservations).set({ leadId: survivor.id }).where(and(eq(crmFileUploadReservations.workspaceId, workspaceId), eq(crmFileUploadReservations.leadId, duplicate.id))),
    database.update(aiAnalyses).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(aiAnalyses.workspaceId, workspaceId), eq(aiAnalyses.leadId, duplicate.id))),
    database.update(aiActionApplications).set({ leadId: survivor.id }).where(and(eq(aiActionApplications.workspaceId, workspaceId), eq(aiActionApplications.leadId, duplicate.id))),
    database.update(aiReconciliationItems).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(aiReconciliationItems.workspaceId, workspaceId), eq(aiReconciliationItems.leadId, duplicate.id))),
    database.update(aiReportItems).set({ leadId: survivor.id, updatedAt: now }).where(and(eq(aiReportItems.workspaceId, workspaceId), eq(aiReportItems.leadId, duplicate.id))),
    database.update(erpQuotes).set({ sourceLeadId: survivor.id, updatedAt: now }).where(and(eq(erpQuotes.workspaceId, workspaceId), eq(erpQuotes.sourceLeadId, duplicate.id))),
    database.update(workRequests).set({ relatedProjectRef: `lead:${survivor.id}`, updatedAt: now }).where(and(eq(workRequests.workspaceId, workspaceId), eq(workRequests.relatedProjectRef, `lead:${duplicate.id}`))),
    database.update(jobberCrmLinks).set({ crmId: survivor.id, updatedAt: now }).where(and(eq(jobberCrmLinks.workspaceId, workspaceId), eq(jobberCrmLinks.crmEntity, "lead"), eq(jobberCrmLinks.crmId, duplicate.id))),
    database.update(jobberCrmOperations).set({ crmId: survivor.id, updatedAt: now }).where(and(eq(jobberCrmOperations.workspaceId, workspaceId), eq(jobberCrmOperations.crmEntity, "lead"), eq(jobberCrmOperations.crmId, duplicate.id))),
    // Pending work for a removed card must not run later and revive its old state.
    database.update(automationRuns).set({ status: "cancelled", cancelledAt: now, completedAt: now, error: "lead_merged" }).where(and(eq(automationRuns.workspaceId, workspaceId), eq(automationRuns.resourceType, "lead"), eq(automationRuns.resourceId, duplicate.id), inArray(automationRuns.status, ["pending", "retry", "running"]))),
    database.update(leads).set({ originOpportunityId: survivor.id, updatedAt: now }).where(and(eq(leads.workspaceId, workspaceId), eq(leads.originOpportunityId, duplicate.id), ne(leads.id, survivor.id))),
  ]);

  await database.update(leads).set({
    acquiredAt: earliest(survivor.acquiredAt, duplicate.acquiredAt),
    firstServiceAt: earliest(survivor.firstServiceAt, duplicate.firstServiceAt),
    lastServiceAt: latest(survivor.lastServiceAt, duplicate.lastServiceAt),
    nextServiceAt: earliest(survivor.nextServiceAt, duplicate.nextServiceAt),
    completedServiceCount: Math.max(survivor.completedServiceCount, duplicate.completedServiceCount),
    updatedAt: now,
  }).where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, survivor.id)));
  await database.update(leads).set({ archivedAt: now, updatedAt: now }).where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, duplicate.id)));
}

function earliest(left: Date | null, right: Date | null) {
  if (!left) return right;
  if (!right) return left;
  return left < right ? left : right;
}

function latest(left: Date | null, right: Date | null) {
  if (!left) return right;
  if (!right) return left;
  return left > right ? left : right;
}

async function mergeContactInto(database: typeof db, actor: Actor, survivorId: string, duplicateId: string) {
  const now = new Date();
  const [survivor, duplicate] = await Promise.all([
    database.select().from(contacts).where(and(eq(contacts.workspaceId, actor.workspaceId), eq(contacts.id, survivorId))).limit(1),
    database.select().from(contacts).where(and(eq(contacts.workspaceId, actor.workspaceId), eq(contacts.id, duplicateId))).limit(1),
  ]);
  await database.update(contactPhones).set({ contactId: survivorId }).where(eq(contactPhones.contactId, duplicateId));
  await database.update(contactEmails).set({ contactId: survivorId }).where(eq(contactEmails.contactId, duplicateId));
  await database.update(contactAddresses).set({ contactId: survivorId }).where(eq(contactAddresses.contactId, duplicateId));
  const duplicateTags = await database.select({ tag: contactTags.tag }).from(contactTags).where(and(eq(contactTags.workspaceId, actor.workspaceId), eq(contactTags.contactId, duplicateId)));
  if (duplicateTags.length) await database.insert(contactTags).values(duplicateTags.map((row) => ({ contactId: survivorId, workspaceId: actor.workspaceId, tag: row.tag }))).onConflictDoNothing();
  await database.delete(contactTags).where(and(eq(contactTags.workspaceId, actor.workspaceId), eq(contactTags.contactId, duplicateId)));
  await database.update(leadContactLinks).set({ contactId: survivorId }).where(eq(leadContactLinks.contactId, duplicateId));
  await database.update(leads).set({ primaryContactId: survivorId }).where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.primaryContactId, duplicateId)));
  await database.update(crmServices).set({ contactId: survivorId, updatedAt: now }).where(and(eq(crmServices.workspaceId, actor.workspaceId), eq(crmServices.contactId, duplicateId)));
  await database.update(crmAcquisitionRequests).set({ contactId: survivorId }).where(and(eq(crmAcquisitionRequests.workspaceId, actor.workspaceId), eq(crmAcquisitionRequests.contactId, duplicateId)));
  await database.update(acquisitionLeads).set({ crmContactId: survivorId, updatedAt: now }).where(and(eq(acquisitionLeads.workspaceId, actor.workspaceId), eq(acquisitionLeads.crmContactId, duplicateId)));
  await database.update(communicationConversations).set({ contactId: survivorId, updatedAt: now }).where(and(eq(communicationConversations.workspaceId, actor.workspaceId), eq(communicationConversations.contactId, duplicateId)));
  await database.update(communicationConversationParticipants).set({ contactId: survivorId }).where(and(eq(communicationConversationParticipants.workspaceId, actor.workspaceId), eq(communicationConversationParticipants.contactId, duplicateId)));
  await database.update(communicationIdentities).set({ contactId: survivorId, updatedAt: now }).where(and(eq(communicationIdentities.workspaceId, actor.workspaceId), eq(communicationIdentities.contactId, duplicateId)));
  await database.update(communicationMessages).set({ contactId: survivorId }).where(and(eq(communicationMessages.workspaceId, actor.workspaceId), eq(communicationMessages.contactId, duplicateId)));
  await database.update(communicationCalls).set({ contactId: survivorId }).where(and(eq(communicationCalls.workspaceId, actor.workspaceId), eq(communicationCalls.contactId, duplicateId)));
  await database.update(activities).set({ contactId: survivorId, updatedAt: now }).where(and(eq(activities.workspaceId, actor.workspaceId), eq(activities.contactId, duplicateId)));
  await database.update(workRequests).set({ contactId: survivorId, updatedAt: now }).where(and(eq(workRequests.workspaceId, actor.workspaceId), eq(workRequests.contactId, duplicateId)));
  await database.update(reconciliationCases).set({ contactId: survivorId, updatedAt: now }).where(and(eq(reconciliationCases.workspaceId, actor.workspaceId), eq(reconciliationCases.contactId, duplicateId)));
  await database.update(jobberCrmLinks).set({ crmId: survivorId, updatedAt: now }).where(and(eq(jobberCrmLinks.workspaceId, actor.workspaceId), eq(jobberCrmLinks.crmEntity, "contact"), eq(jobberCrmLinks.crmId, duplicateId)));
  await database.update(reconciliationIdentityLinks).set({ crmEntityId: survivorId, updatedAt: now }).where(and(eq(reconciliationIdentityLinks.workspaceId, actor.workspaceId), eq(reconciliationIdentityLinks.crmEntityType, "contact"), eq(reconciliationIdentityLinks.crmEntityId, duplicateId)));
  await Promise.all([
    database.update(emailThreads).set({ contactId: survivorId, updatedAt: now }).where(and(eq(emailThreads.workspaceId, actor.workspaceId), eq(emailThreads.contactId, duplicateId))),
    database.update(emailMessages).set({ contactId: survivorId, updatedAt: now }).where(and(eq(emailMessages.workspaceId, actor.workspaceId), eq(emailMessages.contactId, duplicateId))),
    database.update(emailCampaignRecipients).set({ contactId: survivorId }).where(and(eq(emailCampaignRecipients.workspaceId, actor.workspaceId), eq(emailCampaignRecipients.contactId, duplicateId))),
    database.update(emailEvents).set({ contactId: survivorId }).where(and(eq(emailEvents.workspaceId, actor.workspaceId), eq(emailEvents.contactId, duplicateId))),
    database.update(contactEmailPreferences).set({ contactId: survivorId }).where(and(eq(contactEmailPreferences.workspaceId, actor.workspaceId), eq(contactEmailPreferences.contactId, duplicateId))),
    database.update(smsCampaignRecipients).set({ contactId: survivorId, updatedAt: now }).where(and(eq(smsCampaignRecipients.workspaceId, actor.workspaceId), eq(smsCampaignRecipients.contactId, duplicateId))),
    database.update(contactSmsPreferences).set({ contactId: survivorId }).where(and(eq(contactSmsPreferences.workspaceId, actor.workspaceId), eq(contactSmsPreferences.contactId, duplicateId))),
    database.update(erpCustomers).set({ crmContactId: survivorId, updatedAt: now }).where(and(eq(erpCustomers.workspaceId, actor.workspaceId), eq(erpCustomers.crmContactId, duplicateId))),
    database.update(erpVendors).set({ crmContactId: survivorId, updatedAt: now }).where(and(eq(erpVendors.workspaceId, actor.workspaceId), eq(erpVendors.crmContactId, duplicateId))),
    database.update(erpQuotes).set({ sourceContactId: survivorId, updatedAt: now }).where(and(eq(erpQuotes.workspaceId, actor.workspaceId), eq(erpQuotes.sourceContactId, duplicateId))),
    database.update(employees).set({ linkedContactId: survivorId, updatedAt: now }).where(and(eq(employees.workspaceId, actor.workspaceId), eq(employees.linkedContactId, duplicateId))),
    database.update(aiReconciliationItems).set({ contactId: survivorId, updatedAt: now }).where(and(eq(aiReconciliationItems.workspaceId, actor.workspaceId), eq(aiReconciliationItems.contactId, duplicateId))),
    database.update(aiReportItems).set({ contactId: survivorId, updatedAt: now }).where(and(eq(aiReportItems.workspaceId, actor.workspaceId), eq(aiReportItems.contactId, duplicateId))),
  ]);
  if (!survivor[0]?.organizationId && duplicate[0]?.organizationId) await database.update(contacts).set({ organizationId: duplicate[0].organizationId, updatedAt: now }).where(and(eq(contacts.workspaceId, actor.workspaceId), eq(contacts.id, survivorId)));
  await database.update(contacts).set({ archivedAt: now, updatedAt: now }).where(and(eq(contacts.workspaceId, actor.workspaceId), eq(contacts.id, duplicateId)));
}
