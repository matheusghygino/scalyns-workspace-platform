import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { assistantAccessEvents, assistantRateBuckets, communicationConversations, communicationMessages, users, workerHeartbeats, workspaceMemberships, type db } from "@scalyns/db";
import { assistantTools, assistantResultSchema, requiredAssistantScopes, type AssistantQueryResult, type AssistantToolName } from "@scalyns/api-contracts";
import { ApiError, badRequest, forbidden, notFound, unauthorized } from "../../shared/http/errors.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { accessibleAssistantScopes, boundGrant } from "../oauth/oauth.grants.js";
import { listWorkspaces } from "../workspaces/workspace.service.js";
import { countVisibleContacts, getContact, listContacts } from "../contacts/contacts.service.js";
import { getOrganization, listOrganizations } from "../organizations/organizations.service.js";
import { countVisibleLeads, getLead, getPipeline, listLeads, listPipelines, listStages, previewLeadArchiveBatch, summarizePipelineLeads } from "../pipelines/pipeline.service.js";
import { getActivity, listActivities } from "../activities/activity.service.js";
import * as erp from "../erp/erp.service.js";
import { getErpDashboardAnalytics, getErpDashboardDetails } from "../erp/erp.dashboard.repository.js";
import { erpDashboardDetailsSchema, erpDashboardQuerySchema } from "../erp/erp.dashboard.validators.js";
import { listCustomersQuerySchema, listVendorsQuerySchema, listItemsQuerySchema, listQuotesQuerySchema, listOrdersQuerySchema, listInvoicesQuerySchema, listExpensesQuerySchema } from "../erp/erp.validators.js";
import { integrationReadWhere } from "../integrations/integration.policy.js";
import { automationOptions, getAutomationDto, listAutomationRuns, listAutomations, listRecentAutomationRuns } from "../automations/automation.service.js";
import { estimateCampaignRecipients, getCampaign as getEmailCampaign, listCampaigns } from "../email/email.service.js";
import { campaignEstimateSchema } from "../email/email.validators.js";
import { estimateSmsCampaignRecipients, getSmsCampaign, listSmsCampaigns } from "../sms-marketing/sms-marketing.service.js";
import { getMarketingSequence, listMarketingSequences, previewMarketingSequence } from "../marketing-sequences/marketing-sequence.service.js";
import { smsCampaignEstimateSchema } from "../sms-marketing/sms-marketing.validators.js";
import { hasPermission } from "../../shared/rbac/permission-checks.js";
import { contactOperationalTimeline, getReconciliationCase, getReconciliationConfig, listReconciliationCases, listReconciliationChanges, listReconciliationLogs, listReconciliationReviewCases, previewReconciliationBatch, reconciliationOverview } from "../reconciliation/reconciliation.service.js";
import { getReconciliationScanRun, listReconciliationScanRuns } from "../reconciliation/reconciliation.runs.js";
import { getWorkRequest, listWorkRequests } from "../work-requests/work-request.service.js";
import { listWorkRequestsQuerySchema } from "../work-requests/work-request.validators.js";
import { resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { assistantContractResponse } from "../../shared/runtime-info.js";

export interface AssistantActor { userId: string; workspaceId: string; membershipId: string; scopes: string[]; providerGrantId?: string; grantId?: string; origin: "mcp" | "internal"; correlationId?: string; allowedApps?: Array<"crm" | "erp"> }
type Access = NonNullable<Awaited<ReturnType<typeof resolveMembershipPermissions>>>;
type Row = Record<string, unknown>;
function project(row: object, keys: readonly string[]): Row { const value = row as Row; return Object.fromEntries(keys.filter((key) => value[key] !== undefined).map((key) => [key, typeof value[key] === "string" ? (value[key] as string).slice(0, 1000) : value[key]])); }
const contactFields = ["id", "type", "fullName", "firstName", "lastName", "primaryEmail", "primaryPhone"];
const leadFields = ["id", "title", "status", "recordKind", "pipelineId", "stageId", "valueAmount", "valueCurrency", "createdAt", "updatedAt"];
const activityFields = ["id", "title", "type", "status", "priority", "dueAt", "startAt", "endAt", "timezone", "createdAt", "updatedAt", "ownerMembershipId"];
const workRequestFields = ["id", "title", "status", "priority", "dueDate", "startDate", "ownerMembershipId", "contactId", "organizationId", "relatedProjectRef", "completedAt", "createdAt", "updatedAt"];
const documentFields = ["id", "number", "description", "status", "type", "customerName", "vendorName", "currency", "subtotal", "discountTotal", "taxTotal", "total", "amount", "amountPaid", "balanceDue", "issueDate", "dueDate", "createdAt", "updatedAt"];
async function activeActivityOwnerIds(database: typeof db, workspaceId: string, ownerMembershipIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(ownerMembershipIds.filter((id) => typeof id === "string" && id))];
  if (!ids.length) return new Set();
  const rows = await database.select({ id: workspaceMemberships.id }).from(workspaceMemberships)
    .innerJoin(users, and(eq(users.id, workspaceMemberships.userId), eq(users.status, "active"), isNull(users.archivedAt)))
    .where(and(eq(workspaceMemberships.workspaceId, workspaceId), inArray(workspaceMemberships.id, ids), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)));
  return new Set(rows.map((row) => row.id));
}
function activityProjection(row: Row, activeOwnerIds: Set<string>): Row {
  const projected = project(row, activityFields);
  const ownerMembershipId = typeof row.ownerMembershipId === "string" ? row.ownerMembershipId : "";
  const owner = row.owner as Row | null;
  const ownerName = typeof owner?.name === "string" ? owner.name.trim() : "";
  if (ownerMembershipId && activeOwnerIds.has(ownerMembershipId) && typeof owner?.id === "string" && ownerName) {
    projected.owner = { userId: owner.id, name: ownerName.slice(0, 1000) };
  }
  return projected;
}
function source(app: "crm" | "erp" | "workspace", kind: string, id: string, label: string): AssistantQueryResult["sources"][number] { return { app, kind, id, label: label.slice(0, 200) }; }
function output(data: unknown, extra: Partial<AssistantQueryResult> = {}): AssistantQueryResult { return assistantResultSchema.parse(JSON.parse(JSON.stringify({ data, truncated: false, sources: [], ...extra }))); }
function reconciliationCaseProjection(row: Awaited<ReturnType<typeof listReconciliationCases>>["cases"][number] | Awaited<ReturnType<typeof getReconciliationCase>>["case"]) {
  return {
    id: row.id,
    provider: row.provider,
    caseType: row.caseType,
    entityType: row.entityType,
    entityId: row.entityId,
    contactId: row.contactId,
    leadId: row.leadId,
    activityId: row.activityId,
    workRequestId: row.workRequestId,
    status: row.status,
    severity: row.severity,
    classification: row.classification,
    confidence: row.confidence,
    title: row.title,
    summary: row.summary,
    evidence: row.evidence.slice(0, 20),
    conflicts: row.conflicts.slice(0, 20),
    proposal: row.proposal,
    automationMode: row.automationMode,
    version: row.version,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    updatedAt: row.updatedAt,
  };
}
function scanRunView(run: Awaited<ReturnType<typeof listReconciliationScanRuns>>[number]) {
  return {
    id: run.id,
    mode: run.mode,
    state: run.state,
    result: run.result,
    error: run.error,
    attempts: run.attempts,
    maxAttempts: run.maxAttempts,
    heartbeatAt: run.heartbeatAt?.toISOString() ?? null,
    requestedAt: run.requestedAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    completedAt: run.completedAt?.toISOString() ?? null,
  };
}
function scoped(access: Access, domain: string): "self" | "team" | "workspace" {
  for (const level of ["workspace", "team", "self"] as const) if (access.permissions.includes(`${domain}.read.${level}`)) return level;
  throw forbidden("permission_denied");
}
async function optionalRelation<T>(read: () => Promise<T>): Promise<T | null> { try { return await read(); } catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error; } }

export async function assistantRateLimit(database: typeof db, key: string, maximum: number) {
  const [bucket] = await database.insert(assistantRateBuckets).values({ key, windowAt: new Date(), count: 1 }).onConflictDoUpdate({ target: assistantRateBuckets.key, set: {
    count: sql`case when ${assistantRateBuckets.windowAt} <= now() - interval '60 seconds' then 1 else ${assistantRateBuckets.count} + 1 end`,
    windowAt: sql`case when ${assistantRateBuckets.windowAt} <= now() - interval '60 seconds' then now() else ${assistantRateBuckets.windowAt} end`,
  } }).returning({ count: assistantRateBuckets.count });
  if (bucket!.count > maximum) throw new ApiError(429, "rate_limited", "rate_limited");
}
export async function resolveAssistantActor(database: typeof db, actor: AssistantActor) {
  if (actor.origin === "mcp") {
    if (!actor.providerGrantId) throw unauthorized("invalid_token");
    const { grant } = await boundGrant(database, actor.providerGrantId);
    if (grant.workspaceId !== actor.workspaceId || grant.userId !== actor.userId || grant.membershipId !== actor.membershipId || actor.scopes.some((scope) => !grant.scopes.includes(scope))) throw unauthorized("invalid_token");
  }
  const access = await resolveMembershipPermissions(database, actor.membershipId);
  if (!access || access.membership.workspaceId !== actor.workspaceId || access.membership.userId !== actor.userId) throw unauthorized("workspace_access_denied");
  return access;
}

/** Revalidate saved citations before displaying/replaying a conversation after resource ACL changes. */
export async function assertAssistantSourceAccess(database: typeof db, actor: AssistantActor, reference: AssistantQueryResult["sources"][number]) {
  const access = await resolveAssistantActor(database, actor);
  const available = await accessibleAssistantScopes(database, access);
  if (reference.app === "workspace") {
    if (!actor.scopes.includes("workspace.memberships.read")) throw forbidden("history_access_changed");
    return;
  }
  if (actor.allowedApps && !actor.allowedApps.includes(reference.app)) throw forbidden("history_access_changed");
  if (reference.kind === "organization" && reference.app === "crm") {
    if (!actor.scopes.includes("crm.contacts.read") || !available.includes("crm.contacts.read")) throw forbidden("history_access_changed");
    await getOrganization(database, actor.workspaceId, reference.id, { membershipId: actor.membershipId, scope: scoped(access, "contacts") });
    return;
  }
  if (reference.kind === "quo_conversation" && reference.app === "crm") {
    const name = "crm_get_quo_conversation_evidence" as const;
    const needed = requiredAssistantScopes(name, { conversationId: reference.id });
    if (needed.some((scope) => !actor.scopes.includes(scope) || !available.includes(scope))) throw forbidden("history_access_changed");
    await invoke(database, actor, access, name, { conversationId: reference.id });
    return;
  }
  const mapping: Record<string, AssistantToolName> = { contact: "crm_get_contact", lead: "crm_get_lead", activity: "crm_get_activity", pipeline: "crm_get_pipeline_summary", quote: "erp_get_document", order: "erp_get_document", invoice: "erp_get_document", expense: "erp_get_document" };
  const name = mapping[reference.kind]; if (!name || assistantTools[name].app !== reference.app) throw forbidden("history_access_changed");
  const args = reference.app === "erp" ? { kind: reference.kind, id: reference.id } : reference.kind === "pipeline" ? { id: reference.id, timezone: "UTC" } : { id: reference.id };
  const needed = requiredAssistantScopes(name, args);
  if (needed.some((scope) => !actor.scopes.includes(scope) || !available.includes(scope))) throw forbidden("history_access_changed");
  if (reference.kind === "pipeline") { await getPipeline(database, actor.workspaceId, reference.id, actor.membershipId); return; }
  await invoke(database, actor, access, name, args);
}
export async function executeAssistantQuery(database: typeof db, actor: AssistantActor, name: AssistantToolName, rawInput: unknown, signal?: AbortSignal): Promise<AssistantQueryResult> {
  const start = Date.now(); const correlationId = actor.correlationId ?? randomUUID();
  let result: AssistantQueryResult | undefined; let outcome = "error"; let decision = "deny";
  try {
    signal?.throwIfAborted();
    const access = await resolveAssistantActor(database, actor);
    const parsed = assistantTools[name].input.safeParse(rawInput);
    if (!parsed.success) throw badRequest("invalid_tool_input");
    const required = requiredAssistantScopes(name, parsed.data);
    const available = await accessibleAssistantScopes(database, access);
    const app = assistantTools[name].app;
    if (required.some((scope) => !actor.scopes.includes(scope) || !available.includes(scope)) || (app && actor.allowedApps && !actor.allowedApps.includes(app))) throw forbidden("permission_denied");
    await assistantRateLimit(database, `query:${actor.userId}:${actor.workspaceId}`, 90);
    await assistantRateLimit(database, `query:${actor.userId}:${actor.workspaceId}:${name}`, 30);
    decision = "allow";
    result = await database.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '8000'`);
      return invoke(tx as unknown as typeof db, actor, access, name, parsed.data);
    }, { accessMode: "read only", isolationLevel: "repeatable read" });
    signal?.throwIfAborted();
    // Budget is measured on encoded JSON, including a conservative allowance for MCP's text copy.
    if (Buffer.byteLength(JSON.stringify(result), "utf8") > 30_000) throw new ApiError(413, "result_too_large", "narrow_query_or_page");
    outcome = "ok";
    return result;
  } catch (error) {
    outcome = error instanceof ApiError ? error.code : signal?.aborted ? "canceled" : "unavailable";
    if (error instanceof ApiError) throw error;
    if (signal?.aborted) throw new ApiError(408, "request_canceled", "request_canceled");
    throw new ApiError(503, "query_unavailable", "query_unavailable");
  } finally {
    await database.insert(assistantAccessEvents).values({ userId: actor.userId, workspaceId: actor.workspaceId, membershipId: actor.membershipId, grantId: actor.grantId, tool: name, correlationId, decision, outcome, recordCount: result ? Array.isArray(result.data) ? result.data.length : 1 : 0, elapsedMs: Math.min(2147483647, Date.now() - start) });
  }
}

async function invoke(database: typeof db, actor: AssistantActor, access: Access, name: AssistantToolName, input: unknown): Promise<AssistantQueryResult> {
  // Narrow parsing is deliberately repeated per branch to preserve exact domain contract types.
  const crmActor = { workspaceId: actor.workspaceId, membershipId: actor.membershipId };
  async function contact(id: string): Promise<Row> {
    const scope = scoped(access, "contacts");
    const row = await getContact(database, { ...crmActor, scope, contactId: id });
    const organization = row.contact.organizationId ? await optionalRelation(() => getOrganization(database, actor.workspaceId, row.contact.organizationId!, { membershipId: actor.membershipId, scope })) : null;
    return { ...project(row.contact, contactFields), organization: organization ? project(organization, ["id", "name", "domain"]) : null };
  }
  switch (name) {
    case "workspace_list_accessible": {
      const rows = await listWorkspaces(database, actor.userId);
      return output(rows.slice(0, 50).map((row) => ({ id: row.workspace.id, name: row.workspace.name.slice(0, 200), granted: row.workspace.id === actor.workspaceId })), { truncated: rows.length > 50 });
    }
    case "workspace_get_runtime_diagnostics": {
      if (!hasPermission(access.permissions, "workspace.read.workspace")) throw forbidden("permission_denied");
      const heartbeats = await database.select().from(workerHeartbeats).orderBy(desc(workerHeartbeats.lastSeenAt)).limit(20);
      const now = Date.now();
      const contract = assistantContractResponse();
      return output({
        workspaceId: actor.workspaceId,
        api: { version: contract.version, commit: contract.commit, buildTime: contract.buildTime },
        contract: { version: contract.contractVersion, catalogHash: contract.catalogHash, catalog: contract.catalog },
        workers: heartbeats.map((row) => ({
          workerName: row.workerName,
          version: row.version,
          build: row.build,
          status: row.status,
          lastSeenAt: row.lastSeenAt.toISOString(),
          stale: now - row.lastSeenAt.getTime() > 120_000,
        })),
      });
    }
    case "crm_search_contacts": {
      const p = assistantTools[name].input.parse(input); const scope = scoped(access, "contacts");
      const filters = { search: p.term, type: p.type, limit: p.limit, page: p.page, searchRelations: false };
      const rows = await listContacts(database, { ...crmActor, scope, filters }); const total = await countVisibleContacts(database, { ...crmActor, scope, filters });
      return output(rows.map((row) => project(row.contact, ["id", "type", "fullName", "firstName", "lastName"])), { page: p.page, limit: p.limit, total, hasMore: p.page * p.limit < total, sources: rows.map((row) => source("crm", "contact", row.contact.id, row.contact.fullName ?? "Contact")) });
    }
    case "crm_list_organizations": {
      const p = assistantTools[name].input.parse(input); const scope = scoped(access, "contacts");
      const result = await listOrganizations(database, actor.workspaceId, { limit: p.limit + 1, page: p.page, search: p.search }, { membershipId: actor.membershipId, scope });
      const rows = result.slice(0, p.limit);
      return output(rows.map((row) => project(row, ["id", "name", "domain", "sector"])), { page: p.page, limit: p.limit, hasMore: result.length > p.limit, sources: rows.map((row) => source("crm", "organization", String(row.id), String(row.name))) });
    }
    case "crm_get_contact": {
      const p = assistantTools[name].input.parse(input); const row = await contact(p.id);
      const org = row.organization as Row | null;
      return output(row, { sources: [source("crm", "contact", p.id, String(row.fullName ?? "Contact")), ...(org ? [source("crm", "organization", String(org.id), String(org.name))] : [])] });
    }
    case "crm_list_pipelines": {
      const p = assistantTools[name].input.parse(input);
      const all = await listPipelines(database, actor.workspaceId, actor.membershipId, { visibility: p.visibility, limit: p.limit + 1, offset: (p.page - 1) * p.limit });
      const rows = all.slice(0, p.limit);
      const values = await Promise.all(rows.map(async (row) => { const stages = await listStages(database, actor.workspaceId, row.id, actor.membershipId); return { ...project(row, ["id", "name", "visibility"]), stages: stages.slice(0, 50).map((stage) => project(stage, ["id", "name", "order", "type", "probability"])), stagesTruncated: stages.length > 50 }; }));
      return output(values, { page: p.page, limit: p.limit, hasMore: all.length > p.limit, sources: rows.map((row) => source("crm", "pipeline", row.id, row.name)) });
    }
    case "crm_list_leads": {
      const p = assistantTools[name].input.parse(input); const scope = scoped(access, "leads"); const filters = { ...p, searchRelations: false };
      const rows = await listLeads(database, { ...crmActor, scope, filters }); const total = await countVisibleLeads(database, { ...crmActor, scope, filters });
      return output(rows.map((row) => project(row, leadFields)), { page: p.page, limit: p.limit, total, hasMore: p.page * p.limit < total, sources: rows.map((row) => source("crm", "lead", row.id, row.title)) });
    }
    case "crm_get_lead": {
      const p = assistantTools[name].input.parse(input); const row = await getLead(database, { ...crmActor, scope: scoped(access, "leads"), leadId: p.id }, { includeHistory: false });
      let relatedContact: unknown = null; let relatedOrganization: unknown = null;
      if (actor.scopes.includes("crm.contacts.read") && access.permissions.some((key) => /^contacts\.read\./.test(key))) {
        if (row.primaryContactId) relatedContact = await optionalRelation(() => contact(row.primaryContactId!));
        if (row.organizationId) { const org = await optionalRelation(() => getOrganization(database, actor.workspaceId, row.organizationId!, { membershipId: actor.membershipId, scope: scoped(access, "contacts") })); relatedOrganization = org ? project(org, ["id", "name", "domain"]) : null; }
      }
      const refs = [source("crm", "lead", row.id, row.title)];
      if (relatedContact) { const contact = relatedContact as Row; refs.push(source("crm", "contact", String(contact.id), String(contact.fullName ?? "Contact"))); const org = contact.organization as Row | null; if (org) refs.push(source("crm", "organization", String(org.id), String(org.name))); }
      if (relatedOrganization) { const org = relatedOrganization as Row; refs.push(source("crm", "organization", String(org.id), String(org.name))); }
      return output({ ...project(row, leadFields), contact: relatedContact, organization: relatedOrganization }, { sources: refs });
    }
    case "crm_preview_lead_archive_batch": {
      const p = assistantTools[name].input.parse(input);
      return output(await previewLeadArchiveBatch(database, actor.workspaceId, actor.membershipId, p.items));
    }
    case "crm_get_pipeline_summary": {
      const p = assistantTools[name].input.parse(input); await getPipeline(database, actor.workspaceId, p.id, actor.membershipId);
      return output(await summarizePipelineLeads(database, { ...crmActor, pipelineId: p.id, scope: scoped(access, "leads"), filters: { ownerMembershipId: p.ownerMembershipId, search: p.search, searchRelations: false }, timezone: p.timezone }), { sources: [source("crm", "pipeline", p.id, "Pipeline summary")] });
    }
      case "crm_list_activities": {
        const p = assistantTools[name].input.parse(input); const rows = await listActivities(database, { ...crmActor, scope: scoped(access, "activities"), filters: { ...p, offset: (p.page - 1) * p.limit } });
        const activeOwnerIds = await activeActivityOwnerIds(database, actor.workspaceId, rows.activities.map((row) => row.ownerMembershipId));
        return output(rows.activities.map((row) => activityProjection(row, activeOwnerIds)), { page: p.page, limit: p.limit, total: rows.pagination.total, hasMore: rows.pagination.hasMore, sources: rows.activities.map((row) => source("crm", "activity", row.id, row.title)) });
      }
      case "crm_get_activity": {
        const p = assistantTools[name].input.parse(input); const row = await getActivity(database, { ...crmActor, scope: scoped(access, "activities"), activityId: p.id });
        if (row.archivedAt || row.status === "archived") throw notFound("activity_not_found");
        const activeOwnerIds = await activeActivityOwnerIds(database, actor.workspaceId, [row.ownerMembershipId]);
        return output(activityProjection(row, activeOwnerIds), { sources: [source("crm", "activity", row.id, row.title)] });
      }
    case "crm_get_quo_conversation_evidence": {
      const p = assistantTools[name].input.parse(input);
      const [conversation] = await database.select().from(communicationConversations).where(and(
        eq(communicationConversations.id, p.conversationId),
        eq(communicationConversations.workspaceId, actor.workspaceId),
        eq(communicationConversations.provider, "quo"),
        isNull(communicationConversations.archivedAt),
        integrationReadWhere(actor.workspaceId, "communications.read", communicationConversations.connectorConfigId),
      )).limit(1);
      if (!conversation) throw notFound("communication_conversation_not_found");
      let contactId: string | null = null;
      let leadId: string | null = null;
      if (conversation.contactId && actor.scopes.includes("crm.contacts.read")) {
        const visible = await optionalRelation(() => getContact(database, { ...crmActor, scope: scoped(access, "contacts"), contactId: conversation.contactId! }));
        contactId = visible ? conversation.contactId : null;
      }
      if (conversation.leadId && actor.scopes.includes("crm.leads.read")) {
        const visible = await optionalRelation(() => getLead(database, { ...crmActor, scope: scoped(access, "leads"), leadId: conversation.leadId! }, { includeHistory: false }));
        leadId = visible ? conversation.leadId : null;
      }
      if (!contactId && !leadId) throw notFound("communication_conversation_not_found");
      const rows = await database.select().from(communicationMessages).where(and(
        eq(communicationMessages.workspaceId, actor.workspaceId),
        eq(communicationMessages.conversationId, conversation.id),
        eq(communicationMessages.provider, "quo"),
        integrationReadWhere(actor.workspaceId, "communications.read", communicationMessages.connectorConfigId),
      )).orderBy(desc(sql`coalesce(${communicationMessages.sentAt}, ${communicationMessages.receivedAt}, ${communicationMessages.createdAt})`), desc(communicationMessages.id)).limit(p.limit + 1);
      const truncated = rows.length > p.limit;
      const messages = rows.slice(0, p.limit).reverse().map((row) => ({ id: row.id, direction: row.direction, status: row.status, occurredAt: (row.sentAt ?? row.receivedAt ?? row.createdAt).toISOString(), body: row.body?.slice(0, 4000) ?? null }));
      return output({ conversationId: conversation.id, contactId, leadId, messages }, { truncated, sources: [source("crm", "quo_conversation", conversation.id, "Quo conversation evidence")] });
    }
    case "crm_list_automations": {
      if (!hasPermission(access.permissions, "automations.manage.workspace")) throw forbidden("permission_denied");
      const rows = await listAutomations(database, { membershipId: actor.membershipId, workspaceId: actor.workspaceId });
      return output(rows.slice(0, 100).map((row) => ({ id: row.id, name: row.name, status: row.status, triggerType: row.triggerType, updatedAt: row.updatedAt, stats: row.stats })), { truncated: rows.length > 100 });
    }
    case "crm_get_automation_options": {
      if (!hasPermission(access.permissions, "automations.manage.workspace")) throw forbidden("permission_denied");
      return output(await automationOptions(database, { membershipId: actor.membershipId, workspaceId: actor.workspaceId }));
    }
    case "crm_get_automation": {
      if (!hasPermission(access.permissions, "automations.manage.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const flow = await getAutomationDto(database, p.id, { membershipId: actor.membershipId, workspaceId: actor.workspaceId });
      return output(project(flow, ["id", "name", "description", "status", "triggerType", "definition", "version", "activatedAt", "updatedAt"]), { sources: [source("crm", "automation", flow.id, flow.name)] });
    }
    case "crm_list_automation_runs": {
      if (!hasPermission(access.permissions, "automations.manage.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const rows = p.automationId
        ? (await listAutomationRuns(database, p.automationId, { membershipId: actor.membershipId, workspaceId: actor.workspaceId })).slice(0, p.limit)
        : await listRecentAutomationRuns(database, actor.workspaceId, p.limit);
      return output(rows.map((row) => ({ id: row.id, automationId: row.automationId, automationName: "automationName" in row ? row.automationName : null, eventType: row.eventType, resourceType: row.resourceType, resourceId: row.resourceId, status: row.status, flowVersion: row.flowVersion, attempts: row.attempts, maxAttempts: row.maxAttempts, hasError: Boolean(row.error), createdAt: row.createdAt, startedAt: row.startedAt, completedAt: row.completedAt })));
    }
    case "crm_list_email_campaigns": {
      if (!hasPermission(access.permissions, "email.campaigns.manage.workspace")) throw forbidden("permission_denied");
      const rows = await listCampaigns(database, { workspaceId: actor.workspaceId });
      return output(rows.slice(0, 100).map((row) => project(row, ["id", "name", "subject", "status", "scheduledAt", "createdAt", "stats"])), { truncated: rows.length > 100 });
    }
    case "crm_get_email_campaign": {
      if (!hasPermission(access.permissions, "email.campaigns.manage.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const { campaign, recipients } = await getEmailCampaign(database, p.id, { workspaceId: actor.workspaceId });
      return output({
        ...project(campaign, ["id", "name", "subject", "status", "emailAccountId", "templateId", "scheduledAt", "createdAt", "updatedAt"]),
        recipients: recipients.slice(0, 50).map((row) => project(row, ["id", "email", "name", "status", "sentAt", "openedAt", "clickedAt"])),
        recipientsTruncated: recipients.length > 50,
      }, { truncated: recipients.length > 50, sources: [source("crm", "email_campaign", campaign.id, campaign.name)] });
    }
    case "crm_estimate_email_campaign": {
      if (!hasPermission(access.permissions, "email.campaigns.manage.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      return output(await estimateCampaignRecipients(database, campaignEstimateSchema.parse({ segmentConfig: p.segmentConfig }), { workspaceId: actor.workspaceId }));
    }
    case "crm_list_sms_campaigns": {
      if (!hasPermission(access.permissions, "sms.campaigns.manage.workspace")) throw forbidden("permission_denied");
      const rows = await listSmsCampaigns(database, { workspaceId: actor.workspaceId });
      return output(rows.slice(0, 100).map((row) => project(row, ["id", "name", "body", "status", "channelId", "scheduledAt", "createdAt", "stats"])), { truncated: rows.length > 100 });
    }
    case "crm_get_sms_campaign": {
      if (!hasPermission(access.permissions, "sms.campaigns.manage.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const { campaign, recipients } = await getSmsCampaign(database, p.id, { workspaceId: actor.workspaceId });
      return output({
        ...project(campaign, ["id", "name", "body", "status", "channelId", "templateId", "scheduledAt", "createdAt", "updatedAt"]),
        recipients: recipients.slice(0, 50).map((row) => project(row, ["id", "phone", "name", "status", "sentAt", "deliveredAt", "repliedAt"])),
        recipientsTruncated: recipients.length > 50,
      }, { truncated: recipients.length > 50, sources: [source("crm", "sms_campaign", campaign.id, campaign.name)] });
    }
    case "crm_estimate_sms_campaign": {
      if (!hasPermission(access.permissions, "sms.campaigns.manage.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      return output(await estimateSmsCampaignRecipients(database, smsCampaignEstimateSchema.parse({ segmentConfig: p.segmentConfig }), { workspaceId: actor.workspaceId }));
    }
    case "crm_get_reconciliation_overview": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      return output(await reconciliationOverview(database, actor.workspaceId));
    }
    case "crm_get_reconciliation_config": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      return output(await getReconciliationConfig(database, actor.workspaceId));
    }
    case "crm_list_reconciliation_cases": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const result = await listReconciliationCases(database, actor.workspaceId, { ...p, offset: (p.page - 1) * p.limit });
      return output(result.cases.map(reconciliationCaseProjection), { page: p.page, limit: p.limit, total: result.total, hasMore: p.page * p.limit < result.total, sources: result.cases.map((row) => source("crm", "reconciliation_case", row.id, row.title)) });
    }
    case "crm_get_reconciliation_case": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const result = await getReconciliationCase(database, actor.workspaceId, p.id);
      return output({ case: reconciliationCaseProjection(result.case), events: result.events.slice(-50), effects: result.effects }, { sources: [source("crm", "reconciliation_case", result.case.id, result.case.title)] });
    }
    case "crm_list_reconciliation_duplicates": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const [contacts, leads] = await Promise.all([
        listReconciliationCases(database, actor.workspaceId, { caseType: "possible_duplicate_contacts", limit: p.limit, offset: (p.page - 1) * p.limit }),
        listReconciliationCases(database, actor.workspaceId, { caseType: "possible_duplicate_opportunities", limit: p.limit, offset: 0 }),
      ]);
      const rows = [...contacts.cases, ...leads.cases].slice(0, p.limit);
      return output(rows.map(reconciliationCaseProjection), { page: p.page, limit: p.limit, total: contacts.total + leads.total, hasMore: contacts.total + leads.total > p.page * p.limit, sources: rows.map((row) => source("crm", "reconciliation_case", row.id, row.title)) });
    }
    case "crm_list_reconciliation_logs": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const result = await listReconciliationLogs(database, actor.workspaceId, { ...p, offset: (p.page - 1) * p.limit });
      return output(result.logs, { page: p.page, limit: p.limit, total: result.total, hasMore: p.page * p.limit < result.total });
    }
    case "crm_get_contact_operational_timeline": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      await getContact(database, { ...crmActor, scope: scoped(access, "contacts"), contactId: p.contactId });
      const result = await contactOperationalTimeline(database, actor.workspaceId, p.contactId, p.limit);
      return output({ contact: result.contact, items: result.items.slice(0, p.limit) }, { truncated: result.items.length > p.limit, sources: [source("crm", "contact", result.contact.id, result.contact.fullName ?? "Contact")] });
    }
    case "crm_get_reconciliation_scan": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      if (p.runId) {
        const run = await getReconciliationScanRun(database, actor.workspaceId, p.runId);
        return output(scanRunView(run), { sources: [source("crm", "reconciliation_scan", run.id, "Reconciliation scan")] });
      }
      const runs = await listReconciliationScanRuns(database, actor.workspaceId, { limit: 1 });
      if (!runs[0]) return output(null);
      return output(scanRunView(runs[0]), { sources: [source("crm", "reconciliation_scan", runs[0].id, "Reconciliation scan")] });
    }
    case "crm_list_reconciliation_scan_runs": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const runs = await listReconciliationScanRuns(database, actor.workspaceId, { limit: p.limit, offset: (p.page - 1) * p.limit });
      return output(runs.map(scanRunView), { page: p.page, limit: p.limit, hasMore: runs.length === p.limit, sources: runs.map((run) => source("crm", "reconciliation_scan", run.id, "Reconciliation scan")) });
    }
    case "crm_list_reconciliation_changes": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const rows = await listReconciliationChanges(database, actor.workspaceId, { ...p, offset: (p.page - 1) * p.limit });
      return output(rows, { page: p.page, limit: p.limit, hasMore: rows.length === p.limit });
    }
    case "crm_list_reconciliation_review": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const result = await listReconciliationReviewCases(database, actor.workspaceId, { limit: p.limit, offset: (p.page - 1) * p.limit });
      return output(result.cases.map(reconciliationCaseProjection), { page: p.page, limit: p.limit, total: result.total, hasMore: p.page * p.limit < result.total, sources: result.cases.map((row) => source("crm", "reconciliation_case", row.id, row.title)) });
    }
    case "crm_preview_reconciliation_batch": {
      if (!hasPermission(access.permissions, "reconciliation.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const rows = await previewReconciliationBatch(database, actor.workspaceId, p.caseIds);
      return output(rows.map((row) => ({ ...reconciliationCaseProjection(row), canApply: row.canApply, requiresReview: row.requiresReview })), { sources: rows.map((row) => source("crm", "reconciliation_case", row.id, row.title)) });
    }
    case "crm_list_work_requests": {
      const p = assistantTools[name].input.parse(input);
      const resourceAccess = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
      const filters = listWorkRequestsQuerySchema.parse({ ...p, offset: (p.page - 1) * p.limit });
      const result = await listWorkRequests(database, { access: resourceAccess, filters });
      return output(result.workRequests.map((row) => project(row, workRequestFields)), { page: p.page, limit: p.limit, total: result.total, hasMore: p.page * p.limit < result.total, sources: result.workRequests.map((row) => source("crm", "work_request", row.id, row.title)) });
    }
    case "crm_get_work_request": {
      const p = assistantTools[name].input.parse(input);
      const resourceAccess = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
      const row = await getWorkRequest(database, { access: resourceAccess, workRequestId: p.id });
      return output(project(row, workRequestFields), { sources: [source("crm", "work_request", row.id, row.title)] });
    }
    case "crm_list_marketing_sequences": {
      if (!hasPermission(access.permissions, "email.sequences.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const rows = await listMarketingSequences(database, actor.workspaceId, { limit: p.limit, status: p.status });
      return output(rows.map((row) => project(row, ["id", "name", "status", "timezone", "entryWaitDays", "initialDailyLimit", "dailyLimit", "operationStartedAt", "updatedAt"])), { sources: rows.map((row) => source("crm", "marketing_sequence", row.id, row.name)) });
    }
    case "crm_get_marketing_sequence": {
      if (!hasPermission(access.permissions, "email.sequences.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const row = await getMarketingSequence(database, actor.workspaceId, p.sequenceId);
      return output({ ...project(row, ["id", "name", "description", "status", "timezone", "sendHour", "sendMinute", "eligibilityPipelineId", "eligibilityStageId", "entryWaitDays", "rampUpDays", "initialDailyLimit", "dailyLimit", "operationStartedAt", "landingUrl", "version"]), steps: row.steps.map((step) => project(step, ["id", "stepNo", "dayOffset", "templateId", "utmCampaign", "utmContent", "enabled"])), metrics: row.metrics, enrollments: row.enrollments.slice(0, 25).map((enrollment) => project(enrollment, ["id", "leadId", "contactId", "enteredAt", "eligibleAt", "state", "exitReason"])) }, { sources: [source("crm", "marketing_sequence", row.id, row.name)] });
    }
    case "crm_get_marketing_sequence_metrics": {
      if (!hasPermission(access.permissions, "email.sequences.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const row = await getMarketingSequence(database, actor.workspaceId, p.sequenceId);
      return output({ metrics: row.metrics, sequenceId: row.id }, { sources: [source("crm", "marketing_sequence", row.id, row.name)] });
    }
    case "crm_preview_marketing_sequence_enrollment": {
      if (!hasPermission(access.permissions, "email.sequences.read.workspace")) throw forbidden("permission_denied");
      const p = assistantTools[name].input.parse(input);
      const preview = await previewMarketingSequence(database, p.sequenceId, actor.workspaceId, p.limit);
      return output(preview, { sources: [source("crm", "marketing_sequence", p.sequenceId, "Marketing sequence eligibility")] });
    }
    case "erp_get_financial_summary": {
      const p = assistantTools[name].input.parse(input); const row = await getErpDashboardAnalytics(database, actor.workspaceId, erpDashboardQuerySchema.parse(p));
      return output(project(row, ["currency", "asOf", "period", "previousPeriod", "grain", "current", "previous", "snapshot", "trend", "generatedAt"]));
    }
    case "erp_list_financial_records": {
      const p = assistantTools[name].input.parse(input); const row = await getErpDashboardDetails(database, actor.workspaceId, erpDashboardDetailsSchema.parse({ ...p, overdue: p.overdueOnly ? "true" : "false" }));
      return output(row.rows, { page: p.page, limit: p.limit, total: row.total, hasMore: p.page * p.limit < row.total });
    }
    case "erp_list_inventory": {
      const p = assistantTools[name].input.parse(input); const row = await getErpDashboardDetails(database, actor.workspaceId, erpDashboardDetailsSchema.parse({ ...p, kind: "inventory" }));
      return output(row.rows, { page: p.page, limit: p.limit, total: row.total, hasMore: p.page * p.limit < row.total });
    }
    case "erp_search_customers": {
      const p = assistantTools[name].input.parse(input); const row = await erp.listCustomers(database, listCustomersQuerySchema.parse(p), actor);
      return output(row.customers.map((item) => project(item, ["id", "displayName", "customerType", "status"])), { page: p.page, limit: p.limit, total: row.total, hasMore: p.page * p.limit < row.total });
    }
    case "erp_search_vendors": {
      const p = assistantTools[name].input.parse(input); const row = await erp.listVendors(database, listVendorsQuerySchema.parse(p), actor);
      return output(row.vendors.map((item) => project(item, ["id", "displayName", "vendorType", "status"])), { page: p.page, limit: p.limit, total: row.total, hasMore: p.page * p.limit < row.total });
    }
    case "erp_search_items": {
      const p = assistantTools[name].input.parse(input); const row = await erp.listItems(database, listItemsQuerySchema.parse(p), actor);
      return output(row.items.map((item) => project(item, ["id", "name", "sku", "itemType", "unit", "salesPrice", "currency", "trackInventory", "status"])), { page: p.page, limit: p.limit, total: row.total, hasMore: p.page * p.limit < row.total });
    }
    case "erp_list_documents": {
      const p = assistantTools[name].input.parse(input);
      if ((p.kind === "expense" && p.customerId) || (p.kind !== "expense" && p.vendorId)) throw badRequest("incompatible_document_filter");
      const result = p.kind === "quote" ? await erp.listQuotes(database, listQuotesQuerySchema.parse(p), actor)
        : p.kind === "order" ? await erp.listOrders(database, listOrdersQuerySchema.parse(p), actor)
        : p.kind === "invoice" ? await erp.listInvoices(database, listInvoicesQuerySchema.parse(p), actor)
        : await erp.listExpenses(database, listExpensesQuerySchema.parse(p), actor);
      const rows = "quotes" in result ? result.quotes : "orders" in result ? result.orders : "invoices" in result ? result.invoices : result.expenses;
      return output(rows.map((row) => project(row, documentFields)), { page: p.page, limit: p.limit, total: result.total, hasMore: p.page * p.limit < result.total, sources: rows.map((row) => source("erp", p.kind, row.id, String((row as unknown as Row).number ?? (row as unknown as Row).description ?? p.kind))) });
    }
    case "erp_get_document": {
      const p = assistantTools[name].input.parse(input);
      const row = p.kind === "quote" ? await erp.getQuote(database, p.id, actor) : p.kind === "order" ? await erp.getOrder(database, p.id, actor) : p.kind === "invoice" ? await erp.getInvoice(database, p.id, actor) : await erp.getExpense(database, p.id, actor);
      if (row.archivedAt) throw notFound("document_not_found");
      const lines = "lines" in row ? row.lines : [];
      return output({ ...project(row, documentFields), lines: lines.slice(0, 50).map((line) => project(line, ["id", "name", "lineType", "quantity", "unitPrice", "discountAmount", "discountPercent", "subtotal", "total"])) }, { truncated: lines.length > 50, sources: [source("erp", p.kind, row.id, String((row as unknown as Row).number ?? (row as unknown as Row).description ?? p.kind))] });
    }
  }
}
