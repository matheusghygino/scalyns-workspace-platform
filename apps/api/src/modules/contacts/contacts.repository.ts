import { and, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { contactAddresses, contactEmails, contactPhones, contactTags, contacts, organizations, users, workspaceMemberships, type db } from "@scalyns/db";
import { phoneMatchKeySql } from "../../shared/phone.js";

export interface ContactVisibility {
  membershipIds: string[] | null;
  workspaceId: string;
}

export interface ContactListFilters {
  limit: number;
  organizationId?: string;
  owner?: string;
  page: number;
  search?: string;
  tag?: string;
  type?: "person" | "organization";
  searchRelations?: boolean;
}

export async function findContacts(database: typeof db, visibility: ContactVisibility, filters: ContactListFilters) {
  const conditions = contactConditions(visibility, filters);

  const rows = await database
    .select({ contact: contacts, createdBy: { email: users.email, id: users.id, name: users.name }, organization: organizations })
    .from(contacts)
    .leftJoin(organizations, and(eq(contacts.organizationId, organizations.id), eq(organizations.workspaceId, visibility.workspaceId), isNull(organizations.archivedAt)))
    .leftJoin(workspaceMemberships, eq(contacts.createdByMembershipId, workspaceMemberships.id))
    .leftJoin(users, eq(workspaceMemberships.userId, users.id))
    .where(and(...conditions))
    .orderBy(desc(contacts.updatedAt))
    .limit(filters.limit)
    .offset((filters.page - 1) * filters.limit);

  if (rows.length === 0) {
    return rows;
  }

  const contactIds = rows.map((row) => row.contact.id);
  const [tagRows, addressRows] = await Promise.all([
    database.select().from(contactTags).where(and(eq(contactTags.workspaceId, visibility.workspaceId), inArray(contactTags.contactId, contactIds))),
    database.select().from(contactAddresses).where(inArray(contactAddresses.contactId, contactIds)),
  ]);

  return rows.map((row) => ({
    ...row,
    primaryAddress: addressRows.find((address) => address.contactId === row.contact.id && address.isPrimary) ?? addressRows.find((address) => address.contactId === row.contact.id) ?? null,
    tags: tagRows.filter((tag) => tag.contactId === row.contact.id).map((tag) => tag.tag),
  }));
}

export async function countContacts(database: typeof db, visibility: ContactVisibility, filters: Omit<ContactListFilters, "limit" | "page">) {
  const [row] = await database.select({ count: count() }).from(contacts).leftJoin(organizations, and(eq(contacts.organizationId, organizations.id), eq(organizations.workspaceId, visibility.workspaceId), isNull(organizations.archivedAt))).where(and(...contactConditions(visibility, { ...filters, limit: 1, page: 1 })));
  return row?.count ?? 0;
}

export async function findContactById(database: typeof db, visibility: ContactVisibility, contactId: string) {
  const [row] = await database
    .select({ contact: contacts, createdBy: { email: users.email, id: users.id, name: users.name }, organization: organizations })
    .from(contacts)
    .leftJoin(organizations, and(eq(contacts.organizationId, organizations.id), eq(organizations.workspaceId, visibility.workspaceId), isNull(organizations.archivedAt)))
    .leftJoin(workspaceMemberships, eq(contacts.createdByMembershipId, workspaceMemberships.id))
    .leftJoin(users, eq(workspaceMemberships.userId, users.id))
    .where(and(eq(contacts.id, contactId), ...contactConditions(visibility, { page: 1, limit: 1 })))
    .limit(1);

  if (!row) {
    return null;
  }

  const [emails, phones, addresses, tags] = await Promise.all([
    database.select().from(contactEmails).where(eq(contactEmails.contactId, contactId)),
    database.select().from(contactPhones).where(eq(contactPhones.contactId, contactId)),
    database.select().from(contactAddresses).where(eq(contactAddresses.contactId, contactId)),
    database.select().from(contactTags).where(and(eq(contactTags.contactId, contactId), eq(contactTags.workspaceId, visibility.workspaceId))),
  ]);

  return { ...row, emails, phones, addresses, tags: tags.map((tag) => tag.tag) };
}

export async function findContactTags(database: typeof db, workspaceId: string, search?: string) {
  const conditions: SQL[] = [eq(contactTags.workspaceId, workspaceId)];

  if (search) {
    conditions.push(ilike(contactTags.tag, `%${search}%`));
  }

  return database.selectDistinct({ tag: contactTags.tag }).from(contactTags).where(and(...conditions)).orderBy(contactTags.tag).limit(50);
}

export async function findContactDuplicates(database: typeof db, workspaceId: string, input: { city?: string; emails?: string[]; excludeContactId?: string; fullName?: string; organizationId?: string; phones?: string[] }) {
  const duplicateConditions: SQL[] = [];
  const emails = input.emails?.filter(Boolean) ?? [];
  const phones = input.phones?.filter(Boolean) ?? [];

  if (emails.length > 0) {
    duplicateConditions.push(or(inArray(contacts.primaryEmail, emails), sql`exists (select 1 from contact_emails ce where ce.contact_id = ${contacts.id} and ce.email in (${sql.join(emails.map((email) => sql`${email}`), sql`, `)}))`)!);
  }

  if (phones.length > 0) {
    const keys = sql.join(phones.map((phone) => sql`${phone}`), sql`, `);
    duplicateConditions.push(or(
      sql`${phoneMatchKeySql(contacts.primaryPhone)} in (${keys})`,
      sql`exists (select 1 from contact_phones cp where cp.contact_id = ${contacts.id} and ${phoneMatchKeySql(sql`cp.phone`)} in (${keys}))`,
    )!);
  }

  if (input.fullName && input.organizationId) {
    duplicateConditions.push(and(eq(contacts.fullName, input.fullName), eq(contacts.organizationId, input.organizationId))!);
  }

  if (input.fullName && input.city) {
    duplicateConditions.push(and(eq(contacts.fullName, input.fullName), sql`exists (select 1 from contact_addresses ca where ca.contact_id = ${contacts.id} and lower(ca.city) = ${input.city})`)!);
  }

  if (duplicateConditions.length === 0) {
    return { contacts: [], organizations: [] };
  }

  const contactConditions: SQL[] = [eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt), or(...duplicateConditions)!];
  if (input.excludeContactId) {
    contactConditions.push(sql`${contacts.id} <> ${input.excludeContactId}`);
  }

  const [contactDuplicates, organizationDuplicates] = await Promise.all([
    database
    .select()
    .from(contacts)
      .where(and(...contactConditions))
      .limit(10),
    database
      .select()
      .from(organizations)
      .where(and(eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt), emails.length > 0 || phones.length > 0 ? or(emails.length > 0 ? inArray(organizations.primaryEmail, emails) : undefined, emails.length > 0 ? sql`exists (select 1 from organization_emails oe where oe.organization_id = ${organizations.id} and oe.email in (${sql.join(emails.map((email) => sql`${email}`), sql`, `)}))` : undefined, phones.length > 0 ? inArray(organizations.primaryPhone, phones) : undefined, phones.length > 0 ? sql`exists (select 1 from organization_phones op where op.organization_id = ${organizations.id} and regexp_replace(op.phone, '[^0-9]+', '', 'g') in (${sql.join(phones.map((phone) => sql`${phone}`), sql`, `)}))` : undefined) : undefined))
      .limit(10),
  ]);

  return { contacts: contactDuplicates, organizations: organizationDuplicates };
}

type ContactEmailInput = Omit<typeof contactEmails.$inferInsert, "contactId">;
type ContactPhoneInput = Omit<typeof contactPhones.$inferInsert, "contactId">;
type ContactAddressInput = Omit<typeof contactAddresses.$inferInsert, "contactId">;

export async function createContactRecord(database: typeof db, input: typeof contacts.$inferInsert & { addresses?: ContactAddressInput[]; emails?: ContactEmailInput[]; phones?: ContactPhoneInput[]; tags?: string[] }) {
  const { addresses, emails, phones, tags, ...contactInput } = input;
  const [contact] = await database.insert(contacts).values(contactInput).returning();

  if (!contact) {
    throw new Error("contact_create_failed");
  }

  await replaceContactChildren(database, contact.id, contact.workspaceId, { addresses, emails, phones, tags });

  return contact;
}

export async function updateContactRecord(database: typeof db, workspaceId: string, contactId: string, input: Partial<typeof contacts.$inferInsert> & { addresses?: ContactAddressInput[]; emails?: ContactEmailInput[]; phones?: ContactPhoneInput[]; tags?: string[] }) {
  const { addresses, emails, phones, tags, ...contactInput } = input;
  const [contact] = await database.update(contacts).set({ ...contactInput, updatedAt: new Date() }).where(and(eq(contacts.id, contactId), eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))).returning();

  if (!contact) {
    return null;
  }

  await replaceContactChildren(database, contact.id, contact.workspaceId, { addresses, emails, phones, tags });

  return contact;
}

export async function archiveContactRecord(database: typeof db, workspaceId: string, contactId: string) {
  const [contact] = await database.update(contacts).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(contacts.id, contactId), eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))).returning();

  return contact ?? null;
}

export async function archiveWorkspaceContacts(database: typeof db, workspaceId: string) {
  const rows = await database.update(contacts).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))).returning({ id: contacts.id });
  return rows.length;
}

async function replaceContactChildren(database: typeof db, contactId: string, workspaceId: string, input: { addresses?: ContactAddressInput[]; emails?: ContactEmailInput[]; phones?: ContactPhoneInput[]; tags?: string[] }) {
  if (input.emails) {
    await database.delete(contactEmails).where(eq(contactEmails.contactId, contactId));
    if (input.emails.length > 0) {
      await database.insert(contactEmails).values(input.emails.map((email) => ({ ...email, contactId })));
    }
  }

  if (input.phones) {
    await database.delete(contactPhones).where(eq(contactPhones.contactId, contactId));
    if (input.phones.length > 0) {
      await database.insert(contactPhones).values(input.phones.map((phone) => ({ ...phone, contactId })));
    }
  }

  if (input.addresses) {
    await database.delete(contactAddresses).where(eq(contactAddresses.contactId, contactId));
    if (input.addresses.length > 0) {
      await database.insert(contactAddresses).values(input.addresses.map((address) => ({ ...address, contactId })));
    }
  }

  if (input.tags) {
    await database.delete(contactTags).where(eq(contactTags.contactId, contactId));
    if (input.tags.length > 0) {
      await database.insert(contactTags).values(input.tags.map((tag) => ({ contactId, workspaceId, tag })));
    }
  }
}

function contactConditions(visibility: ContactVisibility, filters: ContactListFilters) {
  const conditions: SQL[] = [eq(contacts.workspaceId, visibility.workspaceId), isNull(contacts.archivedAt)];

  if (visibility.membershipIds) {
    conditions.push(inArray(contacts.ownerMembershipId, visibility.membershipIds));
  }

  if (filters.type) {
    conditions.push(eq(contacts.type, filters.type));
  }

  if (filters.owner) {
    conditions.push(eq(contacts.ownerMembershipId, filters.owner));
  }

  if (filters.organizationId) {
    conditions.push(eq(contacts.organizationId, filters.organizationId));
  }

  if (filters.tag) {
    conditions.push(sql`exists (select 1 from contact_tags where contact_tags.contact_id = ${contacts.id} and contact_tags.tag = ${filters.tag})`);
  }

  if (filters.search) {
    conditions.push(or(ilike(contacts.fullName, `%${filters.search}%`), ilike(contacts.primaryEmail, `%${filters.search}%`), ilike(contacts.primaryPhone, `%${filters.search}%`), filters.searchRelations === false ? undefined : ilike(organizations.name, `%${filters.search}%`))!);
  }

  return conditions;
}
