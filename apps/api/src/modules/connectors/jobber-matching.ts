import type { contactAddresses, contacts, jobberClients, jobberJobs, leadContactLinks, leads, organizations } from "@scalyns/db";
import { phoneMatchKey, phonesMatch } from "../../shared/phone.js";

type ContactRow = typeof contacts.$inferSelect;
type ContactAddressRow = typeof contactAddresses.$inferSelect;
type OrganizationRow = typeof organizations.$inferSelect;
type JobberClient = typeof jobberClients.$inferSelect;
type JobberJob = typeof jobberJobs.$inferSelect;
type LeadRow = typeof leads.$inferSelect;
type LeadContactLink = typeof leadContactLinks.$inferSelect;

export interface ContactProfile {
  contact: ContactRow;
  emails: string[];
  phones: string[];
  addresses: string[];
  organization?: OrganizationRow;
}

export interface ContactCandidate {
  address?: string;
  contactId: string;
  email?: string;
  name: string;
  organizationName?: string;
  phone?: string;
  reason: string;
  score: number;
  strategy: "external id" | "email" | "phone";
}

export interface LeadCandidate {
  contactName?: string;
  email?: string;
  leadId: string;
  phone?: string;
  reason: string;
  score: number;
  stageId: string;
  status: string;
  strategy: "external id" | "customer" | "contact" | "details";
  title: string;
}

export function normalizePhone(value?: string | null) {
  return phoneMatchKey(value) ?? "";
}
export function phoneMatchKeys(value?: string | null) {
  const key = phoneMatchKey(value);
  return key ? [key] : [];
}
export function phoneMatch(left?: string | null, right?: string | null) {
  return phonesMatch(left, right);
}
export function normalizeEmail(value?: string | null) {
  return (value ?? "").trim().toLowerCase();
}
export function normalizeName(value?: string | null) {
  return (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function buildContactProfiles(
  contactRows: ContactRow[],
  emails: Array<{ contactId: string; email: string }>,
  phones: Array<{ contactId: string; phone: string }>,
  addressRows: ContactAddressRow[],
  organizationRows: OrganizationRow[],
): ContactProfile[] {
  const emailsByContact = new Map<string, string[]>();
  const phonesByContact = new Map<string, string[]>();
  const addressesByContact = new Map<string, string[]>();
  const organizationsById = new Map(organizationRows.map((organization) => [organization.id, organization]));
  for (const email of emails) emailsByContact.set(email.contactId, [...(emailsByContact.get(email.contactId) ?? []), email.email]);
  for (const phone of phones) phonesByContact.set(phone.contactId, [...(phonesByContact.get(phone.contactId) ?? []), phone.phone]);
  for (const address of addressRows) {
    const value = [address.street, address.city, address.state, address.postalCode, address.country].filter(Boolean).join(", ");
    if (value) addressesByContact.set(address.contactId, [...(addressesByContact.get(address.contactId) ?? []), value]);
  }
  return contactRows.map((contact) => ({
    addresses: addressesByContact.get(contact.id) ?? [],
    contact,
    emails: [contact.primaryEmail, ...(emailsByContact.get(contact.id) ?? [])].map(normalizeEmail).filter(Boolean),
    organization: contact.organizationId ? organizationsById.get(contact.organizationId) : undefined,
    phones: [contact.primaryPhone, ...(phonesByContact.get(contact.id) ?? [])].map(normalizePhone).filter(Boolean),
  }));
}

export function contactIdentifiers(client: JobberClient) {
  const raw = objectValue(client.rawPayload);
  const emails = [client.primaryEmail, ...arrayValue(raw.defaultEmails), ...arrayValue(raw.emails).map((item) => typeof item === "string" ? item : stringValue(objectValue(item).address) ?? stringValue(objectValue(item).email))]
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim())).map(normalizeEmail);
  const phones = [client.primaryPhone, ...arrayValue(raw.phones).map((item) => typeof item === "string" ? item : stringValue(objectValue(item).number) ?? stringValue(objectValue(item).phone))]
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim())).map(normalizePhone);
  return { emails: [...new Set(emails)], phones: [...new Set(phones)] };
}

export function rankContactCandidates(client: JobberClient, profiles: ContactProfile[]): ContactCandidate[] {
  const identifiers = contactIdentifiers(client);
  const candidates = new Map<string, ContactCandidate>();
  const externalProfiles = profiles.filter((profile) => profile.contact.customFields.jobberClientId === client.jobberId && (!profile.contact.customFields.jobberConnectionId || profile.contact.customFields.jobberConnectionId === client.connectorConfigId));
  const phoneProfiles = profiles.filter((profile) => identifiers.phones.some((phone) => profile.phones.some((candidate) => phoneMatch(candidate, phone))));
  // Do not show an e-mail candidate when Jobber supplied an exact phone match for another contact.
  const identityProfiles = externalProfiles.length ? externalProfiles : phoneProfiles.length ? phoneProfiles : profiles;
  for (const profile of identityProfiles) {
    let score = 0; let strategy: ContactCandidate["strategy"] = "email"; const reasons: string[] = [];
    const external = profile.contact.customFields.jobberClientId === client.jobberId && (!profile.contact.customFields.jobberConnectionId || profile.contact.customFields.jobberConnectionId === client.connectorConfigId);
    if (external) { score = 100; strategy = "external id"; reasons.push("Jobber ID"); }
    if (identifiers.phones.some((phone) => profile.phones.some((candidate) => phoneMatch(candidate, phone)))) { if (score < 99) { score = 99; strategy = "phone"; } reasons.push("telefone idêntico"); }
    else if (identifiers.emails.some((email) => profile.emails.includes(email))) { if (score < 98) { score = 98; strategy = "email"; } reasons.push("e-mail idêntico"); }
    if (!score) continue;
    const address = profile.addresses[0];
    candidates.set(profile.contact.id, {
      address,
      contactId: profile.contact.id,
      email: profile.contact.primaryEmail ?? profile.emails[0],
      name: profile.contact.fullName ?? [profile.contact.firstName, profile.contact.lastName].filter(Boolean).join(" ") ?? "Unnamed contact",
        organizationName: profile.organization?.name,
      phone: profile.contact.primaryPhone ?? profile.phones[0],
      reason: [...new Set(reasons)].join(", "),
      score,
      strategy,
    });
  }
  return [...candidates.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export function bestContactCandidate(candidates: ContactCandidate[]) {
  if (!candidates.length || candidates[0]!.score < 95) return undefined;
  if (candidates.length > 1 && candidates[1]!.score === candidates[0]!.score) return undefined;
  return candidates[0];
}

export function rankLeadCandidates(job: JobberJob, leadsRows: LeadRow[], client: JobberClient | undefined, contactCandidates: ContactCandidate[], linkRows: LeadContactLink[]): LeadCandidate[] {
  const contactIds = new Set(contactCandidates.filter((candidate) => candidate.score >= 95).map((candidate) => candidate.contactId));
  const linkedContactIds = new Map<string, Set<string>>();
  for (const link of linkRows) linkedContactIds.set(link.leadId, new Set([...(linkedContactIds.get(link.leadId) ?? []), link.contactId]));
  const identifiers = client ? contactIdentifiers(client) : undefined;
  const candidates: LeadCandidate[] = [];
  for (const lead of leadsRows) {
    let score = 0; let strategy: LeadCandidate["strategy"] = "details"; const reasons: string[] = [];
    if (lead.customFields.jobberJobId === job.jobberId || Array.isArray(lead.customFields.jobberJobIds) && lead.customFields.jobberJobIds.includes(job.jobberId)) { score = 100; strategy = "external id"; reasons.push("Jobber job"); }
    if (job.clientJobberId && lead.customFields.jobberClientId === job.clientJobberId) { if (score < 96) { score = 96; strategy = "customer"; } reasons.push("cliente Jobber"); }
    const contactSet = linkedContactIds.get(lead.id) ?? new Set(lead.primaryContactId ? [lead.primaryContactId] : []);
    if (lead.primaryContactId && contactIds.has(lead.primaryContactId) || [...contactSet].some((id) => contactIds.has(id))) { if (score < 95) { score = 95; strategy = "contact"; } reasons.push("telefone/e-mail"); }
    const details = normalizeName([lead.title, lead.description, lead.source].filter(Boolean).join(" "));
    if (identifiers && details) {
      if (identifiers.phones.some((phone) => phoneMatchKeys(phone).some((key) => details.replace(/\D/g, "").includes(key)))) { if (score < 84) { score = 84; strategy = "details"; } reasons.push("telefone no lead"); }
       else if (identifiers.emails.some((email) => details.includes(email))) { if (score < 82) { score = 82; strategy = "details"; } reasons.push("e-mail no lead"); }
    }
    if (!score) continue;
    candidates.push({
      contactName: lead.title,
      email: lead.primaryContactId ? undefined : undefined,
      leadId: lead.id,
      phone: undefined,
      reason: [...new Set(reasons)].join(", "),
      score,
      stageId: lead.stageId,
      status: lead.status,
      strategy,
      title: lead.title,
    });
  }
  return candidates.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}
export function bestLeadCandidate(candidates: LeadCandidate[]) {
  if (!candidates.length || candidates[0]!.score < 95) return undefined;
  if (candidates.length > 1 && candidates[1]!.score === candidates[0]!.score) return undefined;
  return candidates[0];
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
