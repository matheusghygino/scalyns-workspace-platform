import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { requireLeadPermission } from "../../shared/rbac/lead-scope.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { escapeCsv, parseCsv } from "../../shared/csv.js";
import { createContact, listContacts } from "../contacts/contacts.service.js";
import {
  archiveAllPipelineLeads, archiveLead, archivePipeline, archivePipelineTag, archiveStage, countVisibleLeads, createLead, createPipeline, createPipelineTag, createStage, getLead, getPipeline, listLeadTags, listLeads, listPipelines, listStages, moveLead,
  updateLead, updatePipeline, updatePipelineTag, updateStage,
} from "./pipeline.service.js";
import { createLeadSchema, createPipelineSchema, createPipelineTagSchema, createStageSchema, listLeadsQuerySchema, moveLeadSchema, updateLeadSchema, updatePipelineSchema, updatePipelineTagSchema, updateStageSchema } from "./pipeline.validators.js";

export function registerPipelineRoutes(router: Router): void {
  router.add("GET", "/pipelines", async (context) => {
    await requirePermission(context, "pipelines.read.workspace");
    return { pipelines: await listPipelines(context.db, context.workspace!.id) };
  });

  router.add("POST", "/pipelines", async (context) => {
    await requirePermission(context, "pipelines.create.workspace");
    const input = createPipelineSchema.parse(await readJson(context.request));
    return { pipeline: await createPipeline(context.db, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/pipelines/:id", async (context) => {
    await requirePermission(context, "pipelines.read.workspace");
    return { pipeline: await getPipeline(context.db, context.workspace!.id, context.params.id!) };
  });

  router.add("PATCH", "/pipelines/:id", async (context) => {
    await requirePermission(context, "pipelines.update.workspace");
    const input = updatePipelineSchema.parse(await readJson(context.request));
    return { pipeline: await updatePipeline(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/pipelines/:id/export.csv", async (context) => {
    await requirePermission(context, "pipelines.read.workspace");
    const workspaceId = context.workspace!.id;
    const pipelineId = context.params.id!;
    const pipeline = await getPipeline(context.db, workspaceId, pipelineId);
    const stages = await listStages(context.db, workspaceId, pipelineId);
    const stageNames = Object.fromEntries(stages.map((s) => [s.id, s.name]));
    const scope = await requireLeadPermission(context, "read");
    const leads = await listLeads(context.db, { filters: { page: 1, limit: 10000, pipelineId }, membershipId: context.workspace!.membership.id, scope, workspaceId });

    const header = "title,stage,status,value,currency,source,description,lost_reason,owner,contact_id,contact_name,contact_first_name,contact_last_name,contact_email,contact_phone,organization_id,organization_name,tags,custom_fields,created_at,updated_at,closed_at";
    const csvLines = leads.map((l) => {
      return [l.title, stageNames[l.stageId] ?? "", l.status, l.valueAmount, l.valueCurrency, l.source, l.description, l.lostReason, l.ownerMembershipId, l.primaryContactId, l.primaryContact?.fullName, "", "", l.primaryContact?.email, l.primaryContact?.phone, l.organizationId, l.organization?.name, (l as { tags?: string[] }).tags?.join(";") ?? "", JSON.stringify(l.customFields ?? {}), l.createdAt, l.updatedAt, l.closedAt].map(escapeCsv).join(",");
    });
    const csv = `${header}\n${csvLines.join("\n")}`;

    context.response.setHeader("content-type", "text/csv");
    context.response.setHeader("content-disposition", `attachment; filename="${pipeline.name.replace(/[^a-z0-9]/gi, "_")}.csv"`);
    context.response.writeHead(200);
    context.response.end(csv);
  });

  router.add("POST", "/pipelines/:id/import", async (context) => {
    await requirePermission(context, "leads.create.workspace");
    const workspaceId = context.workspace!.id;
    const pipelineId = context.params.id!;
    await getPipeline(context.db, workspaceId, pipelineId);
    const body = await readJson(context.request) as { csv?: string };
    const rows = parseCsv(body.csv ?? "");
    const stages = await listStages(context.db, workspaceId, pipelineId);
    const stageByName = Object.fromEntries(stages.map((stage) => [stage.name.trim().toLowerCase(), stage]));
    const fallbackStage = stages[0];
    const existingLeads = await listLeads(context.db, { filters: { limit: 10000, page: 1, pipelineId }, membershipId: context.workspace!.membership.id, scope: "workspace", workspaceId });
    const importedKeys = new Set(existingLeads.flatMap((lead) => leadImportKeys({ email: lead.primaryContact?.email, phone: lead.primaryContact?.phone, title: lead.title })).filter(Boolean));
    const result = { created: 0, failed: 0, skipped: 0, errors: [] as Array<{ message: string; row: number }> };

    for (const [index, row] of rows.entries()) {
      try {
        const statusStage = stages.find((stage) => row.status && stage.type === row.status.toLowerCase());
        const stage = stageByName[(row.stage || row.column || "").trim().toLowerCase()] ?? statusStage ?? fallbackStage;
        if (!stage) throw new Error("pipeline_has_no_stages");
        const keys = leadImportKeys({ email: row.contact_email || row.email, phone: row.contact_phone || row.phone, title: row.title || row.name || row.lead || row.contact_name || row.client });
        if (keys.some((key) => importedKeys.has(key))) {
          result.skipped += 1;
          continue;
        }
        const contactId = await resolveImportedContact(context.db, row, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId });
        const lead = await createLead(context.db, {
          contactLinks: contactId ? [{ contactId, role: "primary" }] : [],
          customFields: parseJsonObject(row.custom_fields),
          description: row.description || undefined,
          lostReason: row.lost_reason || undefined,
          organizationId: row.organization_id || undefined,
          ownerMembershipId: row.owner || row.owner_membership_id || undefined,
          pipelineId,
          primaryContactId: contactId,
          source: row.source || undefined,
          stageId: stage.id,
          tags: splitList(row.tags),
          title: row.title || row.name || row.lead || "Imported lead",
          valueAmount: row.value || row.value_amount || undefined,
          valueCurrency: row.currency || row.value_currency || "BRL",
        }, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId });
        const finalStage = stageByName[(row.stage || row.column || "").trim().toLowerCase()];
        if (finalStage && finalStage.id !== lead.lead.stageId) await moveLead(context.db, lead.lead.id, { lostReason: row.lost_reason || undefined, stageId: finalStage.id }, { membershipId: context.workspace!.membership.id, scope: "workspace", userId: context.auth!.user.id, workspaceId });
        keys.forEach((key) => importedKeys.add(key));
        result.created += 1;
      } catch (error) {
        result.failed += 1;
        result.errors.push({ message: error instanceof Error ? error.message : "import_failed", row: index + 2 });
      }
    }
    return result;
  });

  router.add("DELETE", "/pipelines/:id", async (context) => {
    await requirePermission(context, "pipelines.archive.workspace");
    await archivePipeline(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("DELETE", "/pipelines/:id/leads", async (context) => {
    await requirePermission(context, "leads.archive.workspace");
    return archiveAllPipelineLeads(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/pipelines/:id/stages", async (context) => {
    await requirePermission(context, "pipelines.read.workspace");
    return { stages: await listStages(context.db, context.workspace!.id, context.params.id!) };
  });

  router.add("POST", "/pipelines/:id/stages", async (context) => {
    await requirePermission(context, "pipelines.manage_stages.workspace");
    const input = createStageSchema.parse(await readJson(context.request));
    return { stage: await createStage(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/stages/:id", async (context) => {
    await requirePermission(context, "pipelines.manage_stages.workspace");
    const input = updateStageSchema.parse(await readJson(context.request));
    return { stage: await updateStage(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/stages/:id", async (context) => {
    await requirePermission(context, "pipelines.manage_stages.workspace");
    await archiveStage(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("GET", "/leads", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "read");
    const filters = listLeadsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    const [leads, total] = await Promise.all([
      listLeads(context.db, { filters, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }),
      countVisibleLeads(context.db, { filters: { pipelineId: filters.pipelineId, search: filters.search, stageId: filters.stageId }, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }),
    ]);
    return { leads, limit: filters.limit, page: filters.page, total };
  });

  router.add("GET", "/leads/search", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "read");
    const q = context.url.searchParams.get("q") ?? "";
    return { leads: await listLeads(context.db, { filters: { page: 1, limit: 25, search: q }, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/leads", async (context) => {
    await requirePermission(context, "leads.create.workspace");
    const input = createLeadSchema.parse(await readJson(context.request));
    return createLead(context.db, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/leads/tags", async (context) => {
    await requireWorkspace(context);
    await requireLeadPermission(context, "read");
    const search = context.url.searchParams.get("search") ?? undefined;
    return { tags: await listLeadTags(context.db, { search, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/leads/tags", async (context) => {
    await requirePermission(context, "leads.update.workspace");
    const input = createPipelineTagSchema.parse(await readJson(context.request));
    return { tag: await createPipelineTag(context.db, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/leads/tags/:id", async (context) => {
    await requirePermission(context, "leads.update.workspace");
    const input = updatePipelineTagSchema.parse(await readJson(context.request));
    return { tag: await updatePipelineTag(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/leads/tags/:id", async (context) => {
    await requirePermission(context, "leads.update.workspace");
    await archivePipelineTag(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("GET", "/leads/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "read");
    return { lead: await getLead(context.db, { leadId: context.params.id!, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/leads/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "update");
    const input = updateLeadSchema.parse(await readJson(context.request));
    return { lead: await updateLead(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/leads/:id/move", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "move");
    const input = moveLeadSchema.parse(await readJson(context.request));
    return { lead: await moveLead(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/leads/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "archive");
    await archiveLead(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

}

function splitList(value?: string) { return (value ?? "").split(/[;|]/).map((item) => item.trim()).filter(Boolean); }
function parseJsonObject(value?: string): Record<string, unknown> { if (!value?.trim()) return {}; try { const parsed = JSON.parse(value); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; } catch { return {}; } }

function leadImportKeys(input: { email?: string | null; phone?: string | null; title?: string | null }) {
  const email = input.email?.trim().toLowerCase();
  const phone = input.phone?.replace(/\D/g, "");
  const title = input.title?.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
  return [email ? `email:${email}` : "", phone ? `phone:${phone}` : "", title ? `title:${title}` : ""].filter(Boolean);
}

async function resolveImportedContact(database: Parameters<typeof createLead>[0], row: Record<string, string>, actor: { membershipId: string; userId: string; workspaceId: string }) {
  if (row.contact_id) return row.contact_id;
  const email = row.contact_email || row.email;
  const phone = row.contact_phone || row.phone;
  const fullName = row.contact_name || row.person || row.customer || row.client;
  const firstName = row.contact_first_name || splitName(fullName).firstName;
  const lastName = row.contact_last_name || splitName(fullName).lastName;
  const normalizedPhone = normalizePhoneForMatch(phone);
  const normalizedFullName = normalizeTextForMatch(fullName || [firstName, lastName].filter(Boolean).join(" "));
  if (!email && !phone && !fullName && !firstName && !lastName) return undefined;

  if (email) {
    const matches = await listContacts(database, { filters: { limit: 10, page: 1, search: email, type: "person" }, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
    const existing = matches.find((item) => item.contact.primaryEmail?.toLowerCase() === email.toLowerCase());
    if (existing) return existing.contact.id;
  }

  if (phone) {
    const matches = await listContacts(database, { filters: { limit: 25, page: 1, search: phone, type: "person" }, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
    const existing = matches.find((item) => normalizePhoneForMatch(item.contact.primaryPhone) === normalizedPhone);
    if (existing) return existing.contact.id;
  }

  if (normalizedFullName) {
    const matches = await listContacts(database, { filters: { limit: 25, page: 1, search: fullName || [firstName, lastName].filter(Boolean).join(" "), type: "person" }, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
    const existing = matches.find((item) => normalizeTextForMatch(item.contact.fullName) === normalizedFullName);
    if (existing) return existing.contact.id;
  }

  const result = await createContact(database, {
    addresses: [],
    customFields: {},
    emails: email ? [{ email, isPrimary: true, label: "work" }] : [],
    firstName: firstName || undefined,
    forced: false,
    fullName: fullName || [firstName, lastName].filter(Boolean).join(" ") || undefined,
    lastName: lastName || undefined,
    phones: phone ? [{ isPrimary: true, label: "work", phone }] : [],
    primaryEmail: email || undefined,
    primaryPhone: phone || undefined,
    tags: [],
    type: "person",
  }, actor);
  if (result.warning === "possible_duplicate") return result.duplicates?.contacts[0]?.id;
  return result.contact?.id;
}

function splitName(value?: string) {
  const parts = (value ?? "").trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

function normalizePhoneForMatch(value?: string | null) {
  return (value ?? "").replace(/\D/g, "");
}

function normalizeTextForMatch(value?: string | null) {
  return (value ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
}
