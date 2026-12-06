import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  communicationIdentities,
  contactEmails,
  contactPhones,
  contacts,
  jobberCrmLinks,
  leads,
  reconciliationIdentityLinks,
  type db,
} from "@scalyns/db";

import { phoneMatchKey } from "../../shared/phone.js";
import { normalizedEmail } from "./reconciliation.model.js";

export type IdentityEvidence = {
  type: string;
  value?: string | null;
  entityId?: string | null;
  confidence: number;
};

export type IdentityResolution = {
  status: "matched" | "none" | "ambiguous";
  contact?: typeof contacts.$inferSelect;
  candidates: Array<{ id: string; name: string | null; matchedBy: string }>;
  evidence: IdentityEvidence[];
};

export async function resolveContactIdentity(
  database: typeof db,
  input: {
    workspaceId: string;
    connectorConfigId: string;
    provider: string;
    externalEntityType?: string;
    externalId?: string | null;
    phone?: string | null;
    email?: string | null;
    communicationIdentityId?: string | null;
  },
): Promise<IdentityResolution> {
  const evidence: IdentityEvidence[] = [];
  const candidates = new Map<string, { id: string; name: string | null; matchedBy: string }>();

  const addContact = async (id: string, matchedBy: string) => {
    if (candidates.has(id)) return;
    const [contact] = await database
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, input.workspaceId), eq(contacts.id, id), isNull(contacts.archivedAt)))
      .limit(1);
    if (contact) candidates.set(id, { id, name: contact.fullName ?? contact.primaryPhone ?? contact.primaryEmail, matchedBy });
  };

  if (input.communicationIdentityId) {
    const [identity] = await database
      .select()
      .from(communicationIdentities)
      .where(and(eq(communicationIdentities.workspaceId, input.workspaceId), eq(communicationIdentities.id, input.communicationIdentityId)))
      .limit(1);
    if (identity?.contactId) {
      await addContact(identity.contactId, "communication_identity");
      evidence.push({ type: "communication_identity", entityId: identity.id, confidence: 100 });
    }
  }

  if (input.externalId) {
    const [link] = await database
      .select()
      .from(reconciliationIdentityLinks)
      .where(and(
        eq(reconciliationIdentityLinks.workspaceId, input.workspaceId),
        eq(reconciliationIdentityLinks.connectorConfigId, input.connectorConfigId),
        eq(reconciliationIdentityLinks.provider, input.provider),
        eq(reconciliationIdentityLinks.externalEntityType, input.externalEntityType ?? "contact"),
        eq(reconciliationIdentityLinks.externalId, input.externalId),
        eq(reconciliationIdentityLinks.crmEntityType, "contact"),
      ))
      .limit(1);
    if (link) {
      await addContact(link.crmEntityId, "external_identity_link");
      evidence.push({ type: "external_identity_link", value: input.externalId, entityId: link.crmEntityId, confidence: link.confidence });
    }
  }

  if (input.provider === "jobber" && input.externalId) {
    const [link] = await database
      .select()
      .from(jobberCrmLinks)
      .where(and(
        eq(jobberCrmLinks.workspaceId, input.workspaceId),
        eq(jobberCrmLinks.connectorConfigId, input.connectorConfigId),
        eq(jobberCrmLinks.jobberEntity, input.externalEntityType ?? "client"),
        eq(jobberCrmLinks.jobberId, input.externalId),
        eq(jobberCrmLinks.crmEntity, "contact"),
      ))
      .limit(1);
    if (link) {
      await addContact(link.crmId, "jobber_crm_link");
      evidence.push({ type: "jobber_crm_link", value: input.externalId, entityId: link.crmId, confidence: 100 });
    }
  }

  const email = normalizedEmail(input.email);
  if (email) {
    const primary = await database
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, input.workspaceId), isNull(contacts.archivedAt), eq(contacts.primaryEmail, email)));
    const child = await database
      .select({ id: contactEmails.contactId })
      .from(contactEmails)
      .innerJoin(contacts, and(eq(contacts.id, contactEmails.contactId), eq(contacts.workspaceId, input.workspaceId), isNull(contacts.archivedAt)))
      .where(eq(contactEmails.email, email));
    for (const row of [...primary, ...child]) await addContact(row.id, "normalized_email");
    if (primary.length || child.length) evidence.push({ type: "normalized_email", value: email, confidence: 95 });
  }

  const phone = phoneMatchKey(input.phone);
  if (phone) {
    const rows = await database
      .select({ id: contacts.id, primaryPhone: contacts.primaryPhone })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, input.workspaceId), isNull(contacts.archivedAt)));
    for (const row of rows) if (phoneMatchKey(row.primaryPhone) === phone) await addContact(row.id, "normalized_phone");
    const childRows = await database
      .select({ id: contactPhones.contactId, phone: contactPhones.phone })
      .from(contactPhones)
      .innerJoin(contacts, and(eq(contacts.id, contactPhones.contactId), eq(contacts.workspaceId, input.workspaceId), isNull(contacts.archivedAt)));
    for (const row of childRows) if (phoneMatchKey(row.phone) === phone) await addContact(row.id, "normalized_phone");
    if (rows.some((row) => phoneMatchKey(row.primaryPhone) === phone) || childRows.some((row) => phoneMatchKey(row.phone) === phone)) {
      evidence.push({ type: "normalized_phone", value: phone, confidence: 90 });
    }
  }

  const resolved = [...candidates.values()];
  if (resolved.length === 1) {
    const [contact] = await database
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, input.workspaceId), eq(contacts.id, resolved[0]!.id)))
      .limit(1);
    return { status: "matched", contact, candidates: resolved, evidence };
  }
  if (resolved.length > 1) return { status: "ambiguous", candidates: resolved, evidence };
  return { status: "none", candidates: [], evidence };
}

export async function findOpenLeadForContact(database: typeof db, workspaceId: string, contactId: string) {
  const [lead] = await database
    .select()
    .from(leads)
    .where(and(eq(leads.workspaceId, workspaceId), eq(leads.primaryContactId, contactId), eq(leads.recordKind, "opportunity"), eq(leads.status, "open"), isNull(leads.archivedAt)))
    .limit(1);
  return lead;
}

export async function findCustomerCardForContact(database: typeof db, workspaceId: string, contactId: string) {
  const [lead] = await database
    .select()
    .from(leads)
    .where(and(eq(leads.workspaceId, workspaceId), eq(leads.primaryContactId, contactId), eq(leads.recordKind, "customer"), isNull(leads.archivedAt)))
    .limit(1);
  return lead;
}

export async function storeIdentityLink(
  database: typeof db,
  input: {
    workspaceId: string;
    connectorConfigId: string;
    provider: string;
    externalEntityType: string;
    externalId: string;
    crmEntityType: string;
    crmEntityId: string;
    confidence?: number;
    evidence?: Record<string, unknown>;
  },
) {
  await database
    .insert(reconciliationIdentityLinks)
    .values({
      workspaceId: input.workspaceId,
      connectorConfigId: input.connectorConfigId,
      provider: input.provider,
      externalEntityType: input.externalEntityType,
      externalId: input.externalId,
      crmEntityType: input.crmEntityType,
      crmEntityId: input.crmEntityId,
      confidence: input.confidence ?? 100,
      evidence: input.evidence ?? {},
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [reconciliationIdentityLinks.connectorConfigId, reconciliationIdentityLinks.provider, reconciliationIdentityLinks.externalEntityType, reconciliationIdentityLinks.externalId],
      set: { crmEntityType: input.crmEntityType, crmEntityId: input.crmEntityId, confidence: input.confidence ?? 100, evidence: input.evidence ?? {}, updatedAt: new Date() },
    });
}

export async function leadMatchesContact(database: typeof db, workspaceId: string, contactId: string) {
  const rows = await database
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt), inArray(leads.primaryContactId, [contactId])))
    .limit(1);
  return rows[0];
}
