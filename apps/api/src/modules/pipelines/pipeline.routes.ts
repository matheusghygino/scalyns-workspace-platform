import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { requireLeadPermission } from "../../shared/rbac/lead-scope.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { escapeCsv, parseCsv } from "../../shared/csv.js";
import { safeTimezone } from "../../shared/timezones.js";
import { z } from "zod";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { createManualService, leadServiceHistory, updateManualServiceStatus } from "../services/service-history.service.js";
import { leads } from "@scalyns/db";
import { and, eq } from "drizzle-orm";
import { createContact, listContacts } from "../contacts/contacts.service.js";
import { validBusinessDate } from "../acquisition/acquisition-cycle.service.js";
import {
  archiveAllPipelineLeads, archiveLead, archiveLeadNote, archiveLeadSource, archivePipeline, archivePipelineTag, archiveStage, assertLeadAction, countVisibleLeads, createLead, createLeadNote, createLeadSource, createPipeline, createPipelineTag, createStage, getLead, getPipeline, listLeadSources, listLeadTags, listLeads, listPipelines, listStages, moveLead, restoreLead,
  summarizePipelineLeads,
  updateLead, updateLeadNote, updateLeadSource, updatePipeline, updatePipelineTag, updateStage,
} from "./pipeline.service.js";
import { createLeadNoteSchema, createLeadSchema, createLeadSourceSchema, createPipelineSchema, createPipelineTagSchema, createStageSchema, listLeadsQuerySchema, listPipelinesQuerySchema, moveLeadSchema, updateLeadNoteSchema, updateLeadSchema, updateLeadSourceSchema, updatePipelineSchema, updatePipelineTagSchema, updateStageSchema } from "./pipeline.validators.js";

export function registerPipelineRoutes(router: Router): void {
  router.add("GET", "/pipelines", async (context) => {
    await requireWorkspace(context);
    const filters = listPipelinesQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { pipelines: await listPipelines(context.db, context.workspace!.id, context.workspace!.membership.id, filters) };
  });

  router.add("POST", "/pipelines", async (context) => {
    await requireWorkspace(context);
    const input = createPipelineSchema.parse(await readJson(context.request));
    return { pipeline: await createPipeline(context.db, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/pipelines/:id", async (context) => {
    await requireWorkspace(context);
    return { pipeline: await getPipeline(context.db, context.workspace!.id, context.params.id!, context.workspace!.membership.id) };
  });

  router.add("PATCH", "/pipelines/:id", async (context) => {
    await requireWorkspace(context);
    const input = updatePipelineSchema.parse(await readJson(context.request));
    return { pipeline: await updatePipeline(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/pipelines/:id/export.csv", async (context) => {
    await requireWorkspace(context);
    const workspaceId = context.workspace!.id;
    const pipelineId = context.params.id!;
    const pipeline = await getPipeline(context.db, workspaceId, pipelineId, context.workspace!.membership.id);
    const stages = await listStages(context.db, workspaceId, pipelineId, context.workspace!.membership.id);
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
    await requireWorkspace(context);
    await requireLeadPermission(context, "create");
    const workspaceId = context.workspace!.id;
    const pipelineId = context.params.id!;
    await getPipeline(context.db, workspaceId, pipelineId, context.workspace!.membership.id);
    const body = await readJson(context.request) as { csv?: string };
    const rows = parseCsv(body.csv ?? "");
    const stages = await listStages(context.db, workspaceId, pipelineId, context.workspace!.membership.id);
    const stageByName = Object.fromEntries(stages.map((stage) => [stage.name.trim().toLowerCase(), stage]));
    const fallbackStage = stages[0];
    const existingLeads = await listLeads(context.db, { filters: { limit: 10000, page: 1, pipelineId }, membershipId: context.workspace!.membership.id, scope: "workspace", workspaceId });
    const importedKeys = new Set(existingLeads.flatMap((lead) => leadImportKeys({ email: lead.primaryContact?.email, phone: lead.primaryContact?.phone, title: lead.title })).filter(Boolean));
    const importedSignatures = new Set(existingLeads.map((lead) => leadImportSignature({ email: lead.primaryContact?.email, phone: lead.primaryContact?.phone, title: lead.title })).filter(Boolean));
    const result = { created: 0, failed: 0, skipped: 0, errors: [] as Array<{ message: string; row: number }> };

    for (const [index, row] of rows.entries()) {
      try {
        const statusStage = stages.find((stage) => row.status && stage.type === row.status.toLowerCase());
        const stage = stageByName[(row.stage || row.column || "").trim().toLowerCase()] ?? statusStage ?? fallbackStage;
        if (!stage) throw new Error("pipeline_has_no_stages");
        const title = row.title || row.lead || row.job || row.project || row.name || row.contact_name || row.customer || row.client || "Imported lead";
        const keys = leadImportKeys({ email: row.contact_email || row.email, phone: row.contact_phone || row.phone, title });
        const signature = leadImportSignature({ email: row.contact_email || row.email, phone: row.contact_phone || row.phone, title });
        if ((signature && importedSignatures.has(signature)) || keys.some((key) => importedKeys.has(key))) {
          result.skipped += 1;
          continue;
        }
        const importedDate = (key: string) => {
          if (!row[key]?.trim()) return undefined;
          const value = validBusinessDate(row[key]);
          if (!value) throw new Error(`invalid_import_${key}`);
          return value;
        };
        const originalCreatedAt = importedDate("created_at"), acquiredAt = importedDate("acquired_at") ?? originalCreatedAt;
        const originalClosedAt = importedDate("closed_at");
        const originalUpdatedAt = importedDate("updated_at");
        const contactId = await resolveImportedContact(context.db, row, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId });
        const lead = await createLead(context.db, {
          contactLinks: contactId ? [{ contactId, role: "primary" }] : [],
          customFields: { ...parseJsonObject(row.custom_fields), imported: true, originalCreatedAt: originalCreatedAt?.toISOString(), originalUpdatedAt: originalUpdatedAt?.toISOString() },
          description: row.description || undefined,
          lostReason: row.lost_reason || undefined,
          organizationId: row.organization_id || undefined,
          ownerMembershipId: row.owner || row.owner_membership_id || undefined,
          pipelineId,
          primaryContactId: contactId,
          source: row.source || undefined,
          stageId: stage.id,
          tags: splitList(row.tags),
          title,
          valueAmount: row.value || row.value_amount || undefined,
          valueCurrency: row.currency || row.value_currency || "BRL",
        }, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId }, {
          auditMetadata: { import: true }, emitAutomationEvents: false, createdAt: originalCreatedAt, closedAt: originalClosedAt,
          acquiredAt: acquiredAt ?? null, acquisitionDateSource: acquiredAt ? "historical_import" : "historical_import_unknown",
          ...(row.record_kind === "customer" || row.record_kind === "opportunity" ? { recordKind: row.record_kind } : {}),
        });
        const finalStage = stageByName[(row.stage || row.column || "").trim().toLowerCase()];
        if (finalStage && finalStage.id !== lead.lead.stageId) await moveLead(context.db, lead.lead.id, { lostReason: row.lost_reason || undefined, stageId: finalStage.id }, { membershipId: context.workspace!.membership.id, scope: "workspace", userId: context.auth!.user.id, workspaceId }, { emitAutomationEvents: false });
        keys.forEach((key) => importedKeys.add(key));
        if (signature) importedSignatures.add(signature);
        result.created += 1;
      } catch (error) {
        result.failed += 1;
        result.errors.push({ message: error instanceof Error ? error.message : "import_failed", row: index + 2 });
      }
    }
    return result;
  });

  router.add("DELETE", "/pipelines/:id", async (context) => {
    await requireWorkspace(context);
    await archivePipeline(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("DELETE", "/pipelines/:id/leads", async (context) => {
    await requireWorkspace(context);
    await requireLeadPermission(context, "archive");
    return archiveAllPipelineLeads(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/pipelines/:id/stages", async (context) => {
    await requireWorkspace(context);
    return { stages: await listStages(context.db, context.workspace!.id, context.params.id!, context.workspace!.membership.id) };
  });

  router.add("GET", "/pipelines/:id/summary", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "read");
    const filters = listLeadsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return summarizePipelineLeads(context.db, {
      filters: { ownerMembershipId: filters.ownerMembershipId, search: filters.search },
      membershipId: context.workspace!.membership.id,
      pipelineId: context.params.id!,
      scope,
      timezone: safeTimezone(context.url.searchParams.get("timezone")),
      workspaceId: context.workspace!.id,
    });
  });

  router.add("POST", "/pipelines/:id/stages", async (context) => {
    await requireWorkspace(context);
    const input = createStageSchema.parse(await readJson(context.request));
    return { stage: await createStage(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/stages/:id", async (context) => {
    await requireWorkspace(context);
    const input = updateStageSchema.parse(await readJson(context.request));
    return { stage: await updateStage(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/stages/:id", async (context) => {
    await requireWorkspace(context);
    await archiveStage(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("GET", "/leads", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "read");
    const filters = listLeadsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    const [leads, total] = await Promise.all([
      listLeads(context.db, { filters, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }),
      countVisibleLeads(context.db, { filters, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }),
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
    await requireWorkspace(context);
    await requireLeadPermission(context, "create");
    const input = createLeadSchema.parse(await readJson(context.request));
    return createLead(context.db, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/leads/sources", async (context) => {
    await requireWorkspace(context);
    await requireLeadPermission(context, "read");
    return { sources: await listLeadSources(context.db, context.workspace!.id) };
  });

  router.add("POST", "/leads/sources", async (context) => {
    await requirePermission(context, "leads.update.workspace");
    const input = createLeadSourceSchema.parse(await readJson(context.request));
    return { source: await createLeadSource(context.db, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/leads/sources/:id", async (context) => {
    await requirePermission(context, "leads.update.workspace");
    const input = updateLeadSourceSchema.parse(await readJson(context.request));
    return { source: await updateLeadSource(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/leads/sources/:id", async (context) => {
    await requirePermission(context, "leads.update.workspace");
    await archiveLeadSource(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { ok: true };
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

  router.add("GET", "/leads/:id/services", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "read");
    const lead = await getLead(context.db, { leadId: context.params.id!, membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id });
    const services = await leadServiceHistory(context.db, context.workspace!.id, lead);
    for (const connectionId of new Set(services.map((row) => row.connectorConfigId).filter((value): value is string => Boolean(value)))) await assertIntegrationUse(context.db, context.workspace!.id, connectionId, "jobber.read", { historical: true });
    const canManage = await assertLeadAction(context.db, { workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id }, lead.id, "update").then(() => true).catch(() => false);
    return { services, canManage };
  });

  router.add("POST", "/leads/:id/services", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "update");
    const input = z.object({ requestId: z.string().uuid().optional(), title: z.string().trim().min(1).max(255), scheduledAt: z.string().datetime({ offset: true }), completedAt: z.string().datetime({ offset: true }).nullable().optional(), status: z.enum(["scheduled", "completed", "cancelled"]), valueAmount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).optional(), valueCurrency: z.string().regex(/^[A-Z]{3}$/).optional() }).strict().refine((value) => value.status !== "completed" || Date.parse(value.completedAt ?? value.scheduledAt) <= Date.now(), "completed_service_cannot_be_in_future").parse(await readJson(context.request));
    const actor = { workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, userId: context.auth!.user.id };
    return context.db.transaction(async (tx) => {
      const database = tx as unknown as typeof context.db;
      await database.select({ id: leads.id }).from(leads).where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, context.params.id!))).for("update");
      const lead = await getLead(database, { leadId: context.params.id!, ...actor, scope });
      await assertLeadAction(database, actor, lead.id, "update");
      const serviceId = await createManualService(database, { ...input, leadId: lead.id, contactId: lead.primaryContactId }, actor);
      return { ok: true, serviceId };
    });
  });

  router.add("POST", "/leads/:id/services/:serviceId/status", async (context) => {
    await requireWorkspace(context); await requireLeadPermission(context, "update");
    const { status } = z.object({ status: z.enum(["completed", "cancelled"]) }).strict().parse(await readJson(context.request));
    const actor = { workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, userId: context.auth!.user.id };
    await context.db.transaction(async (tx) => {
      const database = tx as unknown as typeof context.db;
      await assertLeadAction(database, actor, context.params.id!, "update");
      await updateManualServiceStatus(database, actor.workspaceId, context.params.id!, z.string().uuid().parse(context.params.serviceId), status, actor);
    });
    return { ok: true };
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

  router.add("POST", "/leads/:id/restore", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "archive");
    const lead = await restoreLead(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { lead };
  });

  router.add("POST", "/leads/:id/notes", async (context) => {
    await requireWorkspace(context);
    const scope = await requireLeadPermission(context, "update");
    const input = createLeadNoteSchema.parse(await readJson(context.request));
    return { note: await createLeadNote(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/lead-notes/:id", async (context) => {
    await requireWorkspace(context);
    await requireLeadPermission(context, "update");
    const input = updateLeadNoteSchema.parse(await readJson(context.request));
    return { note: await updateLeadNote(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/lead-notes/:id", async (context) => {
    await requireWorkspace(context);
    await requireLeadPermission(context, "update");
    await archiveLeadNote(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

}

function splitList(value?: string) { return (value ?? "").split(/[;|]/).map((item) => item.trim()).filter(Boolean); }
function parseJsonObject(value?: string): Record<string, unknown> { if (!value?.trim()) return {}; try { const parsed = JSON.parse(value); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; } catch { return {}; } }

function leadImportKeys(input: { email?: string | null; phone?: string | null; title?: string | null }) {
  const email = firstEmail(input.email);
  const phone = input.phone?.replace(/\D/g, "");
  const title = input.title?.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
  return [email ? `email:${email}` : "", phone ? `phone:${phone}` : "", title ? `title:${title}` : ""].filter(Boolean);
}

function leadImportSignature(input: { email?: string | null; phone?: string | null; title?: string | null }) {
  const email = firstEmail(input.email);
  const phone = normalizePhoneForMatch(input.phone);
  const title = normalizeTextForMatch(input.title);
  if (email || phone) return [email, phone, title].filter(Boolean).join("|");
  return title ? `title:${title}` : "";
}

async function resolveImportedContact(database: Parameters<typeof createLead>[0], row: Record<string, string>, actor: { membershipId: string; userId: string; workspaceId: string }) {
  if (row.contact_id) return row.contact_id;
  const email = firstEmail(row.contact_email || row.email);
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
    addresses: importedAddress(row),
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

function importedAddress(row: Record<string, string>) {
  const street = row.contact_address || row.address || row.street || row.street_address || row.service_address;
  const city = row.contact_city || row.city;
  const state = row.contact_state || row.state || row.province;
  const postalCode = row.contact_zip || row.zip || row.zip_code || row.postal_code || row.postcode;
  const country = row.contact_country || row.country;
  if (!street && !city && !state && !postalCode && !country) return [];
  return [{ city: city || undefined, country: country || undefined, isPrimary: true, label: "Imported", postalCode: postalCode || undefined, state: state || undefined, street: street || undefined }];
}

function splitName(value?: string) {
  const parts = (value ?? "").trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

function normalizePhoneForMatch(value?: string | null) {
  return (value ?? "").replace(/\D/g, "");
}

function firstEmail(value?: string | null) {
  return (value ?? "").split(/[;,|\s]+/).map((item) => item.trim().toLowerCase()).find((item) => item.includes("@")) ?? "";
}

function normalizeTextForMatch(value?: string | null) {
  return (value ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
}
