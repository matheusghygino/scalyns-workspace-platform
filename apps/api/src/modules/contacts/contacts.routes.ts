import { requireContactPermission } from "../../shared/rbac/contact-scope.js";
import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { escapeCsv, parseCsv } from "../../shared/csv.js";
import { archiveAllContacts, archiveContact, countVisibleContacts, createContact, getContact, listContacts, listContactTags, searchContacts, updateContact } from "./contacts.service.js";
import { createContactSchema, listContactsQuerySchema, searchContactsQuerySchema, updateContactSchema } from "./contacts.validators.js";

export function registerContactRoutes(router: Router): void {
  router.add("GET", "/contacts", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "read");
    const filters = listContactsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    const [contacts, total] = await Promise.all([
      listContacts(context.db, { filters, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }),
      countVisibleContacts(context.db, { filters: { organizationId: filters.organizationId, owner: filters.owner, search: filters.search, tag: filters.tag, type: filters.type }, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }),
    ]);
    return { contacts, limit: filters.limit, page: filters.page, total };
  });

  router.add("GET", "/contacts/search", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "read");
    const query = searchContactsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { contacts: await searchContacts(context.db, { limit: query.limit, membershipId: context.workspace!.membership.id, q: query.q, scope, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/contacts/tags", async (context) => {
    await requireWorkspace(context);
    await requireContactPermission(context, "read");
    const search = context.url.searchParams.get("search") ?? undefined;
    return { tags: await listContactTags(context.db, { search, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/contacts/export.csv", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "read");
    const type = context.url.searchParams.get("type") === "organization" ? "organization" : context.url.searchParams.get("type") === "person" ? "person" : undefined;
    const contacts = await listContacts(context.db, { filters: { limit: 10000, page: 1, search: context.url.searchParams.get("search") ?? undefined, type }, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id });
    const header = ["type", "first_name", "last_name", "full_name", "email", "phone", "organization_id", "tags", "street", "city", "state", "country", "postal_code", "custom_fields"];
    const details = await Promise.all(contacts.map((item) => getContact(context.db, { contactId: item.contact.id, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id })));
    const lines = details.map((item) => {
      const address = item.addresses?.find((row) => row.isPrimary) ?? item.addresses?.[0];
      return [item.contact.type, item.contact.firstName, item.contact.lastName, item.contact.fullName, item.contact.primaryEmail, item.contact.primaryPhone, item.contact.organizationId, item.tags?.join(";"), address?.street, address?.city, address?.state, address?.country, address?.postalCode, JSON.stringify(item.contact.customFields ?? {})].map(escapeCsv).join(",");
    });
    const csv = `${header.join(",")}\n${lines.join("\n")}`;
    context.response.setHeader("content-type", "text/csv");
    context.response.setHeader("content-disposition", `attachment; filename="contacts.csv"`);
    context.response.writeHead(200);
    context.response.end(csv);
  });

  router.add("POST", "/contacts/import", async (context) => {
    await requirePermission(context, "contacts.create.workspace");
    const body = await readJson(context.request) as { csv?: string };
    const rows = parseCsv(body.csv ?? "");
    const result = { created: 0, failed: 0, skipped: 0, errors: [] as Array<{ message: string; row: number }> };
    for (const [index, row] of rows.entries()) {
      try {
        const customFields = parseJsonObject(row.custom_fields);
        const payload = createContactSchema.parse({
          addresses: row.street || row.city || row.state || row.country || row.postal_code ? [{ city: row.city || undefined, country: row.country || undefined, isPrimary: true, postalCode: row.postal_code || undefined, state: row.state || undefined, street: row.street || undefined }] : [],
          customFields,
          emails: row.email ? [{ email: row.email, isPrimary: true, label: "work" }] : [],
          firstName: row.first_name || undefined,
          forced: false,
          fullName: row.full_name || undefined,
          lastName: row.last_name || undefined,
          organizationId: row.organization_id || undefined,
          phones: row.phone ? [{ isPrimary: true, label: "work", phone: row.phone }] : [],
          primaryEmail: row.email || undefined,
          primaryPhone: row.phone || undefined,
          tags: splitList(row.tags),
          type: row.type === "organization" ? "organization" : "person",
        });
        const created = await createContact(context.db, payload, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
        if (created.warning === "possible_duplicate") {
          result.skipped += 1;
          continue;
        }
        result.created += 1;
      } catch (error) {
        result.failed += 1;
        result.errors.push({ message: error instanceof Error ? error.message : "import_failed", row: index + 2 });
      }
    }
    return result;
  });

  router.add("DELETE", "/contacts", async (context) => {
    await requirePermission(context, "contacts.archive.workspace");
    return archiveAllContacts(context.db, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("POST", "/contacts", async (context) => {
    await requirePermission(context, "contacts.create.workspace");
    const input = createContactSchema.parse(await readJson(context.request));
    return createContact(context.db, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/contacts/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "read");
    return { contact: await getContact(context.db, { contactId: context.params.id!, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/contacts/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "update");
    const input = updateContactSchema.parse(await readJson(context.request));
    return { contact: await updateContact(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/contacts/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "archive");
    await archiveContact(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });
}

function splitList(value?: string) { return (value ?? "").split(/[;|]/).map((item) => item.trim()).filter(Boolean); }
function parseJsonObject(value?: string): Record<string, unknown> { if (!value?.trim()) return {}; try { const parsed = JSON.parse(value); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; } catch { return {}; } }
