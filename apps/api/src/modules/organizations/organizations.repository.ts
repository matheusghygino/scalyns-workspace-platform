import { and, desc, eq, getTableColumns, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { organizationEmails, organizationPhones, organizations, users, workspaceMemberships, type db } from "@scalyns/db";

type OrganizationEmailInput = Omit<typeof organizationEmails.$inferInsert, "organizationId">;
type OrganizationPhoneInput = Omit<typeof organizationPhones.$inferInsert, "organizationId">;

export async function findOrganizations(database: typeof db, workspaceId: string, filters: { limit: number; page: number; search?: string }, membershipIds: string[] | null) {
  const rows = await database
    .select({ createdBy: { email: users.email, id: users.id, name: users.name }, organization: organizations })
    .from(organizations)
    .leftJoin(workspaceMemberships, eq(organizations.createdByMembershipId, workspaceMemberships.id))
    .leftJoin(users, eq(workspaceMemberships.userId, users.id))
    .where(and(eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt), ownerWhere(membershipIds), filters.search ? or(ilike(organizations.name, `%${filters.search}%`), ilike(organizations.sector, `%${filters.search}%`), ilike(organizations.domain, `%${filters.search}%`), ilike(organizations.primaryEmail, `%${filters.search}%`), ilike(organizations.primaryPhone, `%${filters.search}%`), sql`${organizations.customFields}->>'city' ilike ${`%${filters.search}%`}`, sql`${organizations.customFields}->>'state' ilike ${`%${filters.search}%`}`) : undefined))
    .orderBy(desc(organizations.updatedAt))
    .limit(filters.limit)
    .offset((filters.page - 1) * filters.limit);

  if (rows.length === 0) {
    return [];
  }

  const organizationIds = rows.map((row) => row.organization.id);
  const [emailRows, phoneRows] = await Promise.all([
    database.select(getTableColumns(organizationEmails)).from(organizationEmails).innerJoin(organizations, and(eq(organizations.id, organizationEmails.organizationId), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt), ownerWhere(membershipIds))).where(inArray(organizationEmails.organizationId, organizationIds)),
    database.select(getTableColumns(organizationPhones)).from(organizationPhones).innerJoin(organizations, and(eq(organizations.id, organizationPhones.organizationId), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt), ownerWhere(membershipIds))).where(inArray(organizationPhones.organizationId, organizationIds)),
  ]);

  return rows.map((row) => ({
    ...row.organization,
    createdBy: row.createdBy,
    emails: emailRows.filter((email) => email.organizationId === row.organization.id),
    phones: phoneRows.filter((phone) => phone.organizationId === row.organization.id),
  }));
}

export async function findOrganizationById(database: typeof db, workspaceId: string, organizationId: string, membershipIds: string[] | null) {
  const [organization] = await database
    .select({ createdBy: { email: users.email, id: users.id, name: users.name }, organization: organizations })
    .from(organizations)
    .leftJoin(workspaceMemberships, eq(organizations.createdByMembershipId, workspaceMemberships.id))
    .leftJoin(users, eq(workspaceMemberships.userId, users.id))
    .where(and(eq(organizations.id, organizationId), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt), ownerWhere(membershipIds)))
    .limit(1);

  if (!organization) {
    return null;
  }

  const [emails, phones] = await Promise.all([
    database.select(getTableColumns(organizationEmails)).from(organizationEmails).innerJoin(organizations, and(eq(organizations.id, organizationEmails.organizationId), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt), ownerWhere(membershipIds))).where(eq(organizationEmails.organizationId, organizationId)),
    database.select(getTableColumns(organizationPhones)).from(organizationPhones).innerJoin(organizations, and(eq(organizations.id, organizationPhones.organizationId), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt), ownerWhere(membershipIds))).where(eq(organizationPhones.organizationId, organizationId)),
  ]);

  return { ...organization.organization, createdBy: organization.createdBy, emails, phones };
}

export async function findOrganizationDuplicates(database: typeof db, workspaceId: string, input: { domain?: string; emails?: string[]; excludeOrganizationId?: string; name?: string; phones?: string[] }) {
  const emails = input.emails?.filter(Boolean) ?? [];
  const phones = input.phones?.filter(Boolean) ?? [];
  if (!input.domain && !input.name && emails.length === 0 && phones.length === 0) {
    return [];
  }

  const conditions: SQL[] = [];
  if (input.domain) conditions.push(eq(organizations.domain, input.domain));
  if (input.name) conditions.push(ilike(organizations.name, `%${input.name}%`));
  if (emails.length > 0) conditions.push(or(inArray(organizations.primaryEmail, emails), sql`exists (select 1 from organization_emails oe where oe.organization_id = ${organizations.id} and oe.email in (${sql.join(emails.map((email) => sql`${email}`), sql`, `)}))`)!);
  if (phones.length > 0) conditions.push(or(inArray(organizations.primaryPhone, phones), sql`exists (select 1 from organization_phones op where op.organization_id = ${organizations.id} and regexp_replace(op.phone, '[^0-9]+', '', 'g') in (${sql.join(phones.map((phone) => sql`${phone}`), sql`, `)}))`)!);

  const queryConditions: SQL[] = [eq(organizations.workspaceId, workspaceId), or(...conditions)!];
  if (input.excludeOrganizationId) queryConditions.push(sql`${organizations.id} <> ${input.excludeOrganizationId}`);

  return database
    .select()
    .from(organizations)
    .where(and(...queryConditions))
    .limit(10);
}

export async function createOrganizationRecord(database: typeof db, input: typeof organizations.$inferInsert & { emails?: OrganizationEmailInput[]; phones?: OrganizationPhoneInput[] }) {
  const { emails, phones, ...organizationInput } = input;
  const [organization] = await database.insert(organizations).values(organizationInput).returning();

  if (!organization) {
    throw new Error("organization_create_failed");
  }

  await replaceOrganizationChildren(database, organization.workspaceId, organization.id, { emails, phones });

  return organization;
}

export async function updateOrganizationRecord(database: typeof db, workspaceId: string, organizationId: string, input: Partial<typeof organizations.$inferInsert> & { emails?: OrganizationEmailInput[]; phones?: OrganizationPhoneInput[] }) {
  const { emails, phones, ...organizationInput } = input;
  const [organization] = await database.update(organizations).set({ ...organizationInput, updatedAt: new Date() }).where(and(eq(organizations.id, organizationId), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt))).returning();

  if (organization) {
    await replaceOrganizationChildren(database, workspaceId, organization.id, { emails, phones });
  }

  return organization ?? null;
}

async function replaceOrganizationChildren(database: typeof db, workspaceId: string, organizationId: string, input: { emails?: OrganizationEmailInput[]; phones?: OrganizationPhoneInput[] }) {
  const boundary = sql`exists (select 1 from organizations o where o.id = ${organizationId} and o.workspace_id = ${workspaceId} and o.archived_at is null)`;
  if (input.emails) {
    await database.delete(organizationEmails).where(and(eq(organizationEmails.organizationId, organizationId), boundary));
    if (input.emails.length > 0) await database.insert(organizationEmails).values(input.emails.map((email) => ({ ...email, organizationId })));
  }

  if (input.phones) {
    await database.delete(organizationPhones).where(and(eq(organizationPhones.organizationId, organizationId), boundary));
    if (input.phones.length > 0) await database.insert(organizationPhones).values(input.phones.map((phone) => ({ ...phone, organizationId })));
  }
}

function ownerWhere(membershipIds: string[] | null) {
  return membershipIds === null ? undefined : membershipIds.length ? inArray(organizations.ownerMembershipId, membershipIds) : sql`false`;
}

export async function archiveOrganizationRecord(database: typeof db, workspaceId: string, organizationId: string) {
  const [organization] = await database.update(organizations).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(organizations.id, organizationId), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt))).returning();

  return organization ?? null;
}
