import type { db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { forbidden, notFound } from "../../shared/http/errors.js";
import { getVisibleMembershipIds } from "../../shared/rbac/contact-scope.js";
import { assertContactReferences } from "../../shared/rbac/contact-references.js";
import { phoneMatchKey } from "../../shared/phone.js";
import { archiveContactRecord, archiveWorkspaceContacts, countContacts, createContactRecord, findContactById, findContactDuplicates, findContacts, findContactTags, updateContactRecord } from "./contacts.repository.js";

type Scope = "self" | "team" | "workspace";

export async function listContacts(database: typeof db, input: { filters: Parameters<typeof findContacts>[2]; membershipId: string; scope: Scope; workspaceId: string }) {
  const membershipIds = await getVisibleMembershipIds(database, input.workspaceId, input.membershipId, input.scope);

  return findContacts(database, { workspaceId: input.workspaceId, membershipIds }, input.filters);
}

export async function countVisibleContacts(database: typeof db, input: { filters: Omit<Parameters<typeof findContacts>[2], "limit" | "page">; membershipId: string; scope: Scope; workspaceId: string }) {
  const membershipIds = await getVisibleMembershipIds(database, input.workspaceId, input.membershipId, input.scope);
  return countContacts(database, { workspaceId: input.workspaceId, membershipIds }, input.filters);
}

export async function searchContacts(database: typeof db, input: { membershipId: string; q: string; scope: Scope; workspaceId: string; limit: number }) {
  return listContacts(database, { filters: { page: 1, limit: input.limit, search: input.q }, membershipId: input.membershipId, scope: input.scope, workspaceId: input.workspaceId });
}

export async function listContactTags(database: typeof db, input: { search?: string; workspaceId: string }) {
  return findContactTags(database, input.workspaceId, input.search);
}

export async function getContact(database: typeof db, input: { contactId: string; membershipId: string; scope: Scope; workspaceId: string }) {
  const membershipIds = await getVisibleMembershipIds(database, input.workspaceId, input.membershipId, input.scope);
  const contact = await findContactById(database, { workspaceId: input.workspaceId, membershipIds }, input.contactId);

  if (!contact) {
    throw notFound("contact_not_found");
  }

  return contact;
}

export async function createContact(
  database: typeof db,
  input: {
    addresses: Array<{ city?: string; country?: string; isPrimary?: boolean; label?: string; postalCode?: string; state?: string; street?: string }>;
    customFields: Record<string, unknown>;
    emails: Array<{ email: string; isPrimary?: boolean; label?: string }>;
    firstName?: string;
    forced: boolean;
    fullName?: string;
    lastName?: string;
    organizationId?: string;
    ownerMembershipId?: string;
    phones: Array<{ isPrimary?: boolean; label?: string; phone: string }>;
    primaryEmail?: string;
    primaryPhone?: string;
    tags: string[];
    type: "person" | "organization";
  },
  actor: { membershipId: string; userId: string; workspaceId: string },
  options: { auditMetadata?: Record<string, unknown>; createdAt?: Date } = {},
) {
  await assertContactReferences(database, actor.workspaceId, input);
  const emails = normalizeEmailRows(input.emails, input.primaryEmail);
  const phones = normalizePhoneRows(input.phones, input.primaryPhone);
  const primaryEmail = emails.find((email) => email.isPrimary)?.email;
  const primaryPhone = phones.find((phone) => phone.isPrimary)?.phone;
  const fullName = input.fullName ?? ([input.firstName, input.lastName].filter(Boolean).join(" ") || undefined);
  const primaryAddress = input.addresses.find((address) => address.isPrimary) ?? input.addresses[0];
  const duplicates = await findContactDuplicates(database, actor.workspaceId, { city: primaryAddress?.city?.toLowerCase(), emails: emails.map((email) => email.email), fullName, organizationId: input.organizationId, phones: phones.map((phone) => normalizePhone(phone.phone)) });
  const hasDuplicates = duplicates.contacts.length > 0 || duplicates.organizations.length > 0;

  if (hasDuplicates && !input.forced) {
    return { warning: "possible_duplicate" as const, duplicates };
  }

  const contact = await createContactRecord(database, {
    addresses: input.addresses,
    createdByMembershipId: actor.membershipId,
    createdAt: options.createdAt,
    customFields: input.customFields,
    emails,
    firstName: input.firstName,
    fullName,
    lastName: input.lastName,
    organizationId: input.organizationId,
    ownerMembershipId: input.ownerMembershipId ?? actor.membershipId,
    phones,
    primaryEmail,
    primaryPhone,
    tags: input.tags,
    type: input.type,
    workspaceId: actor.workspaceId,
  });

  await createAuditLog(database, { action: "contact.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: options.auditMetadata, resourceId: contact.id, resourceType: "contact", workspaceId: actor.workspaceId });

  return { contact };
}

export async function updateContact(database: typeof db, contactId: string, input: Partial<Parameters<typeof createContact>[1]>, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }) {
  const existing = await getContact(database, { contactId, membershipId: actor.membershipId, scope: actor.scope, workspaceId: actor.workspaceId });
  await assertContactReferences(database, actor.workspaceId, input);

  if (actor.scope === "self" && existing.contact.ownerMembershipId !== actor.membershipId) {
    throw forbidden("contact_scope_denied");
  }

  const emails = input.emails ? normalizeEmailRows(input.emails, input.primaryEmail) : undefined;
  const phones = input.phones ? normalizePhoneRows(input.phones, input.primaryPhone) : undefined;
  const primaryEmail = emails?.find((email) => email.isPrimary)?.email ?? input.primaryEmail;
  const primaryPhone = phones?.find((phone) => phone.isPrimary)?.phone ?? input.primaryPhone;

  const contact = await updateContactRecord(database, actor.workspaceId, contactId, {
    addresses: input.addresses,
    customFields: input.customFields ? { ...existing.contact.customFields, ...input.customFields } : undefined,
    emails,
    firstName: input.firstName,
    fullName: input.fullName,
    lastName: input.lastName,
    organizationId: input.organizationId,
    ownerMembershipId: input.ownerMembershipId,
    phones,
    primaryEmail,
    primaryPhone,
    tags: input.tags,
    type: input.type,
  });

  if (!contact) {
    throw notFound("contact_not_found");
  }

  await createAuditLog(database, { action: "contact.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: contact.id, resourceType: "contact", workspaceId: actor.workspaceId });

  return contact;
}

function normalizeEmailRows(rows: Array<{ email: string; isPrimary?: boolean; label?: string }>, primaryEmail?: string) {
  const values = rows.length > 0 ? rows : primaryEmail ? [{ email: primaryEmail, isPrimary: true, label: "work" }] : [];
  const normalized = values.map((row) => ({ ...row, email: row.email.toLowerCase().trim(), isPrimary: row.isPrimary ?? false }));
  if (normalized.length === 1) {
    normalized[0]!.isPrimary = true;
  }
  if (normalized.length > 1 && !normalized.some((row) => row.isPrimary)) {
    normalized[0]!.isPrimary = true;
  }
  let primarySeen = false;
  return normalized.map((row) => {
    if (!row.isPrimary) return row;
    if (primarySeen) return { ...row, isPrimary: false };
    primarySeen = true;
    return row;
  });
}

function normalizePhoneRows(rows: Array<{ isPrimary?: boolean; label?: string; phone: string }>, primaryPhone?: string) {
  const values = rows.length > 0 ? rows : primaryPhone ? [{ phone: primaryPhone, isPrimary: true, label: "work" }] : [];
  const normalized = values.map((row) => ({ ...row, isPrimary: row.isPrimary ?? false }));
  if (normalized.length === 1) {
    normalized[0]!.isPrimary = true;
  }
  if (normalized.length > 1 && !normalized.some((row) => row.isPrimary)) {
    normalized[0]!.isPrimary = true;
  }
  let primarySeen = false;
  return normalized.map((row) => {
    if (!row.isPrimary) return row;
    if (primarySeen) return { ...row, isPrimary: false };
    primarySeen = true;
    return row;
  });
}

function normalizePhone(phone: string) {
  return phoneMatchKey(phone) ?? phone.replace(/\D/g, "");
}

export async function archiveContact(database: typeof db, contactId: string, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }) {
  const existing = await getContact(database, { contactId, membershipId: actor.membershipId, scope: actor.scope, workspaceId: actor.workspaceId });

  if (actor.scope === "self" && existing.contact.ownerMembershipId !== actor.membershipId) {
    throw forbidden("contact_scope_denied");
  }

  const contact = await archiveContactRecord(database, actor.workspaceId, contactId);

  if (!contact) {
    throw notFound("contact_not_found");
  }

  await createAuditLog(database, { action: "contact.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: contact.id, resourceType: "contact", workspaceId: actor.workspaceId });
}

export async function archiveAllContacts(database: typeof db, actor: { membershipId: string; userId: string; workspaceId: string }) {
  const deleted = await archiveWorkspaceContacts(database, actor.workspaceId);
  await createAuditLog(database, { action: "contacts.bulk_archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { deleted }, resourceType: "contact", workspaceId: actor.workspaceId });
  return { deleted };
}
