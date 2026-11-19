import {
  acquisitionLeads, activities, aiActionApplications, aiAnalyses, aiReconciliationItems, aiReportItems,
  automationRuns, communicationCalls, communicationConversationParticipants, communicationConversations,
  communicationIdentities, communicationMessages, contactEmails, contactPhones, contacts, crmAcquisitionRequests,
  crmFileUploadReservations, crmFiles, crmServices, emailCampaignRecipients, emailEvents, emailMessages,
  emailThreads, erpQuotes, jobberCrmLinks, jobberCrmOperations, leadContactLinks, leadNotes,
  leadStageMovements, leadTags, leads, pipelineStages, pipelines, smsCampaignRecipients, workRequests, type db,
} from "@scalyns/db";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { phoneMatchKey } from "../../shared/phone.js";
import { contactFallbackName, isTechnicalContactName } from "../../shared/contact-name.js";
import { badRequest } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };
const phoneLikeName = (value: string | null | undefined, phone?: string | null) => isTechnicalContactName(value, phone);

type DuplicateLeadGroup = {
  contactId: string;
  contactName: string | null;
  kind: "customer" | "sales";
  leads: Array<{ id: string; pipelineId: string; pipelineName: string; stageId: string; stageName: string; status: string; title: string; createdAt: Date }>;
  survivorLeadId: string;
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
  const leadDuplicates = duplicateLeadGroups(leadRows, pipelineRows, stageRows, contactById);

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
function duplicateLeadGroups(
  leadRows: Array<typeof leads.$inferSelect>,
  pipelineRows: Array<typeof pipelines.$inferSelect>,
  stageRows: Array<typeof pipelineStages.$inferSelect>,
  contactById: Map<string, typeof contacts.$inferSelect>,
): DuplicateLeadGroup[] {
  const pipelineById = new Map(pipelineRows.map((pipeline) => [pipeline.id, pipeline]));
  const stageById = new Map(stageRows.map((stage) => [stage.id, stage]));
  const groups = new Map<string, typeof leadRows>();
  for (const lead of leadRows) {
    if (!lead.primaryContactId) continue;
    const pipeline = pipelineById.get(lead.pipelineId);
    const isSales = pipeline?.key === "sales" && lead.recordKind === "opportunity" && lead.status === "open";
    const isCustomer = lead.recordKind === "customer" && ["follow_up", "re_engagement"].includes(pipeline?.key ?? "");
    if (!isSales && !isCustomer) continue;
    const key = `${isSales ? "sales" : "customer"}:${lead.primaryContactId}`;
    groups.set(key, [...(groups.get(key) ?? []), lead]);
  }

  return [...groups.entries()].flatMap(([key, group]) => {
    if (group.length < 2) return [];
    const kind = key.startsWith("sales:") ? "sales" : "customer";
    const sorted = [...group].sort((left, right) => {
      if (kind === "sales") {
        const stageDifference = (stageById.get(right.stageId)?.order ?? 0) - (stageById.get(left.stageId)?.order ?? 0);
        if (stageDifference) return stageDifference;
      }
      if (kind === "customer") {
        const activeDifference = Number(left.status === "lost") - Number(right.status === "lost");
        if (activeDifference) return activeDifference;
      }
      return left.createdAt.getTime() - right.createdAt.getTime();
    });
    const survivor = sorted[0]!;
    return [{
      contactId: survivor.primaryContactId!,
      contactName: contactById.get(survivor.primaryContactId!)?.fullName ?? null,
      kind,
      survivorLeadId: survivor.id,
      leads: sorted.map((lead) => ({
        id: lead.id,
        pipelineId: lead.pipelineId,
        pipelineName: pipelineById.get(lead.pipelineId)?.name ?? "",
        stageId: lead.stageId,
        stageName: stageById.get(lead.stageId)?.name ?? "",
        status: lead.status,
        title: lead.title,
        createdAt: lead.createdAt,
      })),
    }];
  });
}

/** Merge contacts whose normalized phone is identical. A named record always wins over a
 * phone-only fallback; otherwise the oldest record is kept. Links, conversations and service
 * history move to the survivor and the duplicate is archived. */
export async function mergeDuplicateContacts(database: typeof db, workspaceId: string, actor: Actor) {
  const [contactRows, phoneRows, emailRows] = await Promise.all([
    database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))).orderBy(asc(contacts.createdAt)),
    database.select({ contactId: contactPhones.contactId, phone: contactPhones.phone }).from(contactPhones).innerJoin(contacts, and(eq(contacts.id, contactPhones.contactId), eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))),
    database.select({ contactId: contactEmails.contactId, email: contactEmails.email }).from(contactEmails).innerJoin(contacts, and(eq(contacts.id, contactEmails.contactId), eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))),
  ]);
  const groups = duplicateContactGroups(contactRows, phoneRows, emailRows);
  const byId = new Map(contactRows.map((contact) => [contact.id, contact]));
  let merged = 0, archived = 0;
  for (const ids of groups) {
    if (ids.length < 2) continue;
    const sorted = [...ids].sort((a, b) => Number(phoneLikeName(byId.get(a)?.fullName, byId.get(a)?.primaryPhone)) - Number(phoneLikeName(byId.get(b)?.fullName, byId.get(b)?.primaryPhone)));
    const survivor = byId.get(sorted[0]!)!;
    for (const duplicateId of sorted.slice(1)) {
      if (!byId.has(duplicateId)) continue;
      await mergeContactInto(database, actor, survivor.id, duplicateId);
      merged += 1; archived += 1;
    }
  }
  if (merged) await createAuditLog(database, { action: "contact.duplicates.merged", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "contact", metadata: { merged } });
  return { merged, archived };
}

/** Explicitly merge a reviewed identity group. The caller supplies only contacts shown by
 * an exact phone/e-mail match; survivor selection remains deterministic and auditable. */
export async function mergeContactGroup(database: typeof db, workspaceId: string, contactIds: string[], actor: Actor) {
  const uniqueIds = [...new Set(contactIds)];
  if (uniqueIds.length < 2) return { archived: 0, merged: 0, survivorId: uniqueIds[0] ?? null };
  await normalizeTechnicalContactNames(database, workspaceId);
  return database.transaction(async (tx) => {
    const transactional = tx as unknown as typeof db;
    const rows = await transactional.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, uniqueIds), isNull(contacts.archivedAt))).orderBy(asc(contacts.createdAt)).for("update");
    if (rows.length < 2) return { archived: 0, merged: 0, survivorId: rows[0]?.id ?? null };
    const [phoneRows, emailRows] = await Promise.all([
      transactional.select({ contactId: contactPhones.contactId, phone: contactPhones.phone }).from(contactPhones).where(inArray(contactPhones.contactId, rows.map((contact) => contact.id))),
      transactional.select({ contactId: contactEmails.contactId, email: contactEmails.email }).from(contactEmails).where(inArray(contactEmails.contactId, rows.map((contact) => contact.id))),
    ]);
    const exactIdentity = duplicateContactGroups(rows, phoneRows, emailRows).some((group) => group.length === rows.length);
    if (!exactIdentity) throw badRequest("contact_identity_not_proven");
    const sorted = [...rows].sort((left, right) => Number(phoneLikeName(left.fullName, left.primaryPhone)) - Number(phoneLikeName(right.fullName, right.primaryPhone)));
    const survivor = sorted[0]!;
    for (const duplicate of sorted.slice(1)) await mergeContactInto(transactional, actor, survivor.id, duplicate.id);
    await createAuditLog(transactional, { action: "contact.group.merged", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "contact", resourceId: survivor.id, metadata: { archivedContactIds: sorted.slice(1).map((contact) => contact.id) } });
    return { archived: sorted.length - 1, merged: sorted.length - 1, survivorId: survivor.id };
  });
}

/** Consolidates duplicate operational cards after contact identities have been normalized.
 * The losing card is archived, while all operational links are moved to the survivor. */
export async function mergeDuplicateLeads(database: typeof db, workspaceId: string, actor: Actor) {
  const [leadRows, pipelineRows, stageRows, contactRows] = await Promise.all([
    database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt))),
    database.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt))),
    database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), isNull(pipelineStages.archivedAt))),
    database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))),
  ]);
  const groups = duplicateLeadGroups(leadRows, pipelineRows, stageRows, new Map(contactRows.map((contact) => [contact.id, contact])));
  let archived = 0;

  for (const group of groups) {
    await database.transaction(async (tx) => {
      const transactional = tx as unknown as typeof db;
      const current = await transactional.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), inArray(leads.id, group.leads.map((lead) => lead.id)), isNull(leads.archivedAt))).for("update");
      const survivor = current.find((lead) => lead.id === group.survivorLeadId);
      if (!survivor || current.length < 2) return;
      for (const duplicate of current.filter((lead) => lead.id !== survivor.id)) {
        await mergeLeadInto(transactional, workspaceId, survivor, duplicate);
        archived += 1;
      }
    });
  }
  if (archived) await createAuditLog(database, { action: "lead.duplicates.merged", actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId, resourceType: "lead", metadata: { archived, groups: groups.length } });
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

function duplicateContactGroups(
  contactRows: Array<typeof contacts.$inferSelect>,
  phoneRows: Array<{ contactId: string; phone: string }>,
  emailRows: Array<{ contactId: string; email: string }>,
) {
  const parent = new Map(contactRows.map((contact) => [contact.id, contact.id]));
  const find = (id: string): string => {
    const root = parent.get(id) ?? id;
    if (root === id) return root;
    const resolved = find(root); parent.set(id, resolved); return resolved;
  };
  const join = (left: string, right: string) => { const leftRoot = find(left), rightRoot = find(right); if (leftRoot !== rightRoot) parent.set(rightRoot, leftRoot); };
  const identifiers = new Map<string, string>();
  const add = (kind: "email" | "phone", value: string | null | undefined, contactId: string) => {
    const normalized = kind === "phone" ? phoneMatchKey(value) : value?.trim().toLowerCase() || null;
    if (!normalized) return;
    const key = `${kind}:${normalized}`;
    const prior = identifiers.get(key);
    if (prior) join(prior, contactId); else identifiers.set(key, contactId);
  };
  for (const contact of contactRows) { add("phone", contact.primaryPhone, contact.id); add("email", contact.primaryEmail, contact.id); }
  for (const row of phoneRows) add("phone", row.phone, row.contactId);
  for (const row of emailRows) add("email", row.email, row.contactId);
  const groups = new Map<string, string[]>();
  for (const contact of contactRows) {
    const root = find(contact.id); groups.set(root, [...(groups.get(root) ?? []), contact.id]);
  }
  return [...groups.values()].filter((ids) => ids.length > 1);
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
  await database.update(contactPhones).set({ contactId: survivorId }).where(eq(contactPhones.contactId, duplicateId));
  await database.update(contactEmails).set({ contactId: survivorId }).where(eq(contactEmails.contactId, duplicateId));
  await database.update(leadContactLinks).set({ contactId: survivorId }).where(eq(leadContactLinks.contactId, duplicateId));
  await database.update(leads).set({ primaryContactId: survivorId }).where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.primaryContactId, duplicateId)));
  await database.update(crmServices).set({ contactId: survivorId }).where(and(eq(crmServices.workspaceId, actor.workspaceId), eq(crmServices.contactId, duplicateId)));
  await database.update(crmAcquisitionRequests).set({ contactId: survivorId }).where(and(eq(crmAcquisitionRequests.workspaceId, actor.workspaceId), eq(crmAcquisitionRequests.contactId, duplicateId)));
  await database.update(communicationConversations).set({ contactId: survivorId, updatedAt: new Date() }).where(and(eq(communicationConversations.workspaceId, actor.workspaceId), eq(communicationConversations.contactId, duplicateId)));
  await database.update(communicationConversationParticipants).set({ contactId: survivorId }).where(and(eq(communicationConversationParticipants.workspaceId, actor.workspaceId), eq(communicationConversationParticipants.contactId, duplicateId)));
  await database.update(communicationMessages).set({ contactId: survivorId }).where(and(eq(communicationMessages.workspaceId, actor.workspaceId), eq(communicationMessages.contactId, duplicateId)));
  await database.update(communicationCalls).set({ contactId: survivorId }).where(and(eq(communicationCalls.workspaceId, actor.workspaceId), eq(communicationCalls.contactId, duplicateId)));
  await database.update(contacts).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(contacts.workspaceId, actor.workspaceId), eq(contacts.id, duplicateId)));
}
