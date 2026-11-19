import type { db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { notFound } from "../../shared/http/errors.js";
import { getVisibleMembershipIds } from "../../shared/rbac/contact-scope.js";
import { assertContactReferences } from "../../shared/rbac/contact-references.js";
import { validateCustomFieldValues } from "../fields/fields.service.js";
import { archiveOrganizationRecord, createOrganizationRecord, findOrganizationById, findOrganizationDuplicates, findOrganizations, updateOrganizationRecord } from "./organizations.repository.js";

type OrganizationActor = { membershipId: string; scope: "self" | "team" | "workspace" };

export async function listOrganizations(database: typeof db, workspaceId: string, filters: { limit: number; page: number; search?: string }, actor: OrganizationActor) {
  return findOrganizations(database, workspaceId, filters, await getVisibleMembershipIds(database, workspaceId, actor.membershipId, actor.scope));
}

export async function getOrganization(database: typeof db, workspaceId: string, organizationId: string, actor: OrganizationActor) {
  const organization = await findOrganizationById(database, workspaceId, organizationId, await getVisibleMembershipIds(database, workspaceId, actor.membershipId, actor.scope));

  if (!organization) {
    throw notFound("organization_not_found");
  }

  return organization;
}

export async function createOrganization(database: typeof db, input: { customFields: Record<string, unknown>; domain?: string; emails: Array<{ email: string; isPrimary?: boolean; label?: string }>; forced: boolean; name: string; ownerMembershipId?: string; phones: Array<{ isPrimary?: boolean; label?: string; phone: string }>; primaryEmail?: string; primaryPhone?: string; sector?: string }, actor: { membershipId: string; userId: string; workspaceId: string }) {
  await assertContactReferences(database, actor.workspaceId, { ownerMembershipId: input.ownerMembershipId });
  await validateCustomFieldValues(database, actor.workspaceId, "organization", input.customFields);
  const emails = normalizeEmailRows(input.emails, input.primaryEmail);
  const phones = normalizePhoneRows(input.phones, input.primaryPhone);
  const primaryEmail = emails.find((email) => email.isPrimary)?.email;
  const primaryPhone = phones.find((phone) => phone.isPrimary)?.phone;
  const duplicates = await findOrganizationDuplicates(database, actor.workspaceId, { domain: input.domain, emails: emails.map((email) => email.email), name: input.name, phones: phones.map((phone) => normalizePhone(phone.phone)) });

  if (duplicates.length > 0 && !input.forced) {
    return { warning: "possible_duplicate" as const, duplicates };
  }

  const organization = await createOrganizationRecord(database, {
    createdByMembershipId: actor.membershipId,
    customFields: input.customFields,
    domain: input.domain,
    emails,
    name: input.name,
    ownerMembershipId: input.ownerMembershipId ?? actor.membershipId,
    phones,
    primaryEmail,
    primaryPhone,
    sector: input.sector || null,
    workspaceId: actor.workspaceId,
  });

  await createAuditLog(database, { action: "organization.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: organization.id, resourceType: "organization", workspaceId: actor.workspaceId });

  return { organization };
}

export async function updateOrganization(database: typeof db, organizationId: string, input: { customFields?: Record<string, unknown>; domain?: string; emails?: Array<{ email: string; isPrimary?: boolean; label?: string }>; name?: string; ownerMembershipId?: string; phones?: Array<{ isPrimary?: boolean; label?: string; phone: string }>; primaryEmail?: string; primaryPhone?: string; sector?: string }, actor: OrganizationActor & { userId: string; workspaceId: string }) {
  const existing = await getOrganization(database, actor.workspaceId, organizationId, actor);
  await assertContactReferences(database, actor.workspaceId, { ownerMembershipId: input.ownerMembershipId });
  const customFields = input.customFields ? { ...existing.customFields, ...input.customFields } : existing.customFields;
  await validateCustomFieldValues(database, actor.workspaceId, "organization", customFields);
  const emails = input.emails ? normalizeEmailRows(input.emails, input.primaryEmail) : undefined;
  const phones = input.phones ? normalizePhoneRows(input.phones, input.primaryPhone) : undefined;
  const organization = await updateOrganizationRecord(database, actor.workspaceId, organizationId, { ...input, customFields: input.customFields ? customFields : undefined, emails, phones, primaryEmail: emails?.find((email) => email.isPrimary)?.email ?? input.primaryEmail, primaryPhone: phones?.find((phone) => phone.isPrimary)?.phone ?? input.primaryPhone, sector: input.sector === undefined ? undefined : input.sector || null });

  if (!organization) {
    throw notFound("organization_not_found");
  }

  await createAuditLog(database, { action: "organization.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: organization.id, resourceType: "organization", workspaceId: actor.workspaceId });

  return organization;
}

function normalizeEmailRows(rows: Array<{ email: string; isPrimary?: boolean; label?: string }>, primaryEmail?: string) {
  const values = rows.length > 0 ? rows : primaryEmail ? [{ email: primaryEmail, isPrimary: true, label: "work" }] : [];
  const normalized = values.map((row) => ({ ...row, email: row.email.toLowerCase().trim(), isPrimary: row.isPrimary ?? false }));
  if (normalized.length === 1) normalized[0]!.isPrimary = true;
  if (normalized.length > 1 && !normalized.some((row) => row.isPrimary)) normalized[0]!.isPrimary = true;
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
  if (normalized.length === 1) normalized[0]!.isPrimary = true;
  if (normalized.length > 1 && !normalized.some((row) => row.isPrimary)) normalized[0]!.isPrimary = true;
  let primarySeen = false;
  return normalized.map((row) => {
    if (!row.isPrimary) return row;
    if (primarySeen) return { ...row, isPrimary: false };
    primarySeen = true;
    return row;
  });
}

function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "");
}

export async function archiveOrganization(database: typeof db, organizationId: string, actor: OrganizationActor & { userId: string; workspaceId: string }) {
  await getOrganization(database, actor.workspaceId, organizationId, actor);
  const organization = await archiveOrganizationRecord(database, actor.workspaceId, organizationId);

  if (!organization) {
    throw notFound("organization_not_found");
  }

  await createAuditLog(database, { action: "organization.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: organization.id, resourceType: "organization", workspaceId: actor.workspaceId });
}
