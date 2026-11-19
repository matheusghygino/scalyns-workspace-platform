import { connectorConfigs, contactAddresses, contactEmails, contactPhones, contacts, jobberClients, jobberCrmLinks, jobberInvoices, jobberJobs, jobberRequests, jobberVisits, leadContactLinks, leadTags, leads, organizations, pipelineStages, type db } from "@scalyns/db";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import { badRequest } from "../../shared/http/errors.js";
import { requireAuth, requirePermission } from "../../shared/http/middleware.js";
import { readJson, sendJson, type Router } from "../../shared/http/router.js";
import { connectorRegistry } from "./connector.registry.js";
import { syncConnector } from "./connector.sync.js";
import {
  createConnectorConfig, deleteConnectorConfig, getConnectorConfig, handleOAuthCallback, initiateOAuth, listConnectorConfigs, redactConnectorConfig, updateConnectorConfig,
} from "./connector.service.js";
import { createConnectorConfigSchema, oauthInitiateSchema, updateConnectorConfigSchema } from "./connector.validators.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { enqueueIntegrationSync } from "../integrations/integration.queue.js";
import { persistentJobberSupport } from "../integrations/integration.catalog.js";
import { reconcileJobberClient, reconcileJobberJob, reconcileJobberVisit, reconcileJobberRecurrence, isCompletedJobberJob, isCompletedJobberVisit, isCancelledJobberJob, recurrenceStats, jobberVisitRevision, jobberJobRevision } from "./jobber-reconciliation.service.js";
import { bestContactCandidate, buildContactProfiles, rankContactCandidates, rankLeadCandidates, type ContactProfile } from "./jobber-matching.js";
import { phoneMatchKey, phonesMatch } from "../../shared/phone.js";
import { mergeContactGroup, mergeDuplicateLeads } from "../lifecycle/reconciliation.service.js";

type JobberReconciliationBase = {
  connector: { id: string; label: string; lastSyncAt: Date | null; status: string };
  expiresAt: number;
  queues: Record<string, unknown[]>;
  summary: { clientsImported: number; contactsChecked: number; jobsImported: number; leadsChecked: number; visitsImported: number };
  totals: Record<string, number>;
  workspaceId: string;
};

const jobberReconciliationCache = new Map<string, JobberReconciliationBase>();
const JOBBER_RECONCILIATION_CACHE_MS = 60_000;

export function invalidateJobberReconciliationCache(workspaceId?: string) {
  if (!workspaceId) {
    jobberReconciliationCache.clear();
    return;
  }
  for (const [key, value] of jobberReconciliationCache) {
    if (value.workspaceId === workspaceId) jobberReconciliationCache.delete(key);
  }
}

async function invalidateJobberOpsAfter<T>(workspaceId: string, operation: Promise<T>) {
  try {
    return await operation;
  } finally {
    invalidateJobberReconciliationCache(workspaceId);
  }
}

export function registerConnectorRoutes(router: Router): void {
  router.add("GET", "/connectors/registry", async (context) => {
    return { connectors: connectorRegistry, integrationHubEnabled: context.env.integrationHubEnabled };
  });

  router.add("GET", "/connectors/configs", async (context) => {
    await requirePermission(context, "integrations.read.workspace");
    const configs = await listConnectorConfigs(context.db, context.workspace!.id);
    return { configs: configs.map(redactConnectorConfig) };
  });

  router.add("POST", "/connectors/configs", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    const input = createConnectorConfigSchema.parse(await readJson(context.request));
    const config = await createConnectorConfig(context.db, input, { workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }, { secretsEncryptionKey: context.env.secretsEncryptionKey });
    return { config: redactConnectorConfig(config) };
  });

  router.add("GET", "/connectors/configs/:id", async (context) => {
    await requirePermission(context, "integrations.read.workspace");
    const config = await getConnectorConfig(context.db, context.workspace!.id, context.params.id!);
    return { config: redactConnectorConfig(config) };
  });

  router.add("PATCH", "/connectors/configs/:id", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    const input = updateConnectorConfigSchema.parse(await readJson(context.request));
    const config = await updateConnectorConfig(context.db, context.params.id!, input, { workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, secretsEncryptionKey: context.env.secretsEncryptionKey });
    invalidateJobberReconciliationCache(context.workspace!.id);
    return { config: redactConnectorConfig(config) };
  });

  router.add("DELETE", "/connectors/configs/:id", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    await deleteConnectorConfig(context.db, context.params.id!, { workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, userId: context.auth!.user.id });
    invalidateJobberReconciliationCache(context.workspace!.id);
    return { ok: true };
  });

  router.add("POST", "/connectors/oauth/initiate", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    const input = oauthInitiateSchema.parse(await readJson(context.request));
    context.logger.info(`Connector OAuth env status: googleClientId=${context.env.googleClientId ? "set" : "missing"}, googleRedirectUri=${context.env.googleRedirectUri ? "set" : "default"}, metaAppId=${context.env.metaAppId ? "set" : "missing"}`);
    try {
      return await initiateOAuth(context.db, input, { workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, sessionId: context.auth!.sessionId }, context.env);
    } catch (error) {
      context.logger.error("Connector OAuth initiate failed", { connectorConfigId: input.connectorConfigId, error });
      throw error;
    }
  });

  router.add("POST", "/connectors/configs/:id/sync", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const config = await getConnectorConfig(context.db, context.workspace!.id, context.params.id!);
    if (context.env.integrationRuntimeEnabled && config.connectorKey === "jobber" && persistentJobberSupport(config.config).available) {
      const input = z.object({ requestId: z.string().uuid().optional() }).strict().parse(await readJson(context.request));
      const result = await enqueueIntegrationSync(context.db, config.id, { workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }, { ...input, trigger: "manual" });
      invalidateJobberReconciliationCache(context.workspace!.id);
      return { queued: true, jobId: result.job.id, state: result.job.state, coalesced: result.coalesced };
    }
    const result = await syncConnector(context.db, context.params.id!, { googleClientId: context.env.googleClientId, googleClientSecret: context.env.googleClientSecret, googleAdsDeveloperToken: context.env.googleAdsDeveloperToken, jobberClientId: context.env.jobberClientId, jobberClientSecret: context.env.jobberClientSecret, secretsEncryptionKey: context.env.secretsEncryptionKey, workspaceId: context.workspace!.id });
    invalidateJobberReconciliationCache(context.workspace!.id);
    return result;
  });

  router.add("GET", "/connectors/jobber/configs/:id/data", async (context) => {
    await requirePermission(context, "analytics.view.workspace");
    const config = await getConnectorConfig(context.db, context.workspace!.id, context.params.id!);
    if (config.connectorKey !== "jobber") throw badRequest("not_jobber_connector");
    await assertIntegrationUse(context.db, context.workspace!.id, config.id, "jobber.read", { historical: true });
    const entity = context.url.searchParams.get("entity") ?? "clients";
    const limit = Math.min(Math.max(Number(context.url.searchParams.get("limit") ?? 50), 1), 100);
    if (entity === "clients") return { rows: await context.db.select().from(jobberClients).where(and(eq(jobberClients.workspaceId, context.workspace!.id), eq(jobberClients.connectorConfigId, config.id))).orderBy(desc(jobberClients.syncedAt)).limit(limit) };
    if (entity === "requests") return { rows: await context.db.select().from(jobberRequests).where(and(eq(jobberRequests.workspaceId, context.workspace!.id), eq(jobberRequests.connectorConfigId, config.id))).orderBy(desc(jobberRequests.syncedAt)).limit(limit) };
    if (entity === "jobs") return { rows: await context.db.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, context.workspace!.id), eq(jobberJobs.connectorConfigId, config.id))).orderBy(desc(jobberJobs.syncedAt)).limit(limit) };
    if (entity === "visits") return { rows: await context.db.select().from(jobberVisits).where(and(eq(jobberVisits.workspaceId, context.workspace!.id), eq(jobberVisits.connectorConfigId, config.id))).orderBy(desc(jobberVisits.syncedAt)).limit(limit) };
    if (entity === "invoices") return { rows: await context.db.select().from(jobberInvoices).where(and(eq(jobberInvoices.workspaceId, context.workspace!.id), eq(jobberInvoices.connectorConfigId, config.id))).orderBy(desc(jobberInvoices.syncedAt)).limit(limit) };
    throw badRequest("jobber_entity_not_supported");
  });

  router.add("GET", "/connectors/jobber/reconciliation", async (context) => {
    context.response.setHeader("cache-control", "private, no-store");
    await requirePermission(context, "analytics.view.workspace");
    const paging = z.object({ queue: z.enum(["contacts", "leads", "stages", "closings", "recurring", "linked", "history"]).default("contacts"), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(500).default(100), q: z.string().max(255).default(""), sort: z.enum(["recent", "name"]).default("recent") }).parse(Object.fromEntries(context.url.searchParams));
    const [config] = await context.db
      .select()
      .from(connectorConfigs)
      .where(and(eq(connectorConfigs.workspaceId, context.workspace!.id), eq(connectorConfigs.connectorKey, "jobber"), eq(connectorConfigs.status, "connected")))
      .orderBy(desc(connectorConfigs.updatedAt))
      .limit(1);
    if (!config) return { connected: false, queues: emptyJobberReconciliationQueues() };
    await assertIntegrationUse(context.db, context.workspace!.id, config.id, "jobber.read", { historical: true });

    const fresh = context.url.searchParams.get("fresh") === "1";
    const cacheEnabled = context.env.nodeEnv !== "test";
    const cached = !cacheEnabled || fresh ? undefined : jobberReconciliationCache.get(config.id);
    const sameSync = (cached?.connector.lastSyncAt?.getTime() ?? 0) === (config.lastSyncAt?.getTime() ?? 0);
    const base = cached && cached.workspaceId === context.workspace!.id && sameSync && cached.expiresAt > Date.now()
      ? cached
      : await (async () => {
    const [jobberClientRows, jobberJobRows, jobberVisitRows, crmContacts, crmLeads, links, stages] = await Promise.all([
      context.db.select().from(jobberClients).where(and(eq(jobberClients.workspaceId, context.workspace!.id), eq(jobberClients.connectorConfigId, config.id))).orderBy(desc(jobberClients.syncedAt)),
      context.db.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, context.workspace!.id), eq(jobberJobs.connectorConfigId, config.id))).orderBy(desc(jobberJobs.syncedAt)),
      context.db.select().from(jobberVisits).where(and(eq(jobberVisits.workspaceId, context.workspace!.id), eq(jobberVisits.connectorConfigId, config.id))).orderBy(desc(jobberVisits.startAt)),
      context.db.select().from(contacts).where(and(eq(contacts.workspaceId, context.workspace!.id), isNull(contacts.archivedAt))),
      context.db.select().from(leads).where(and(eq(leads.workspaceId, context.workspace!.id), isNull(leads.archivedAt))),
      context.db.select().from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, context.workspace!.id), eq(jobberCrmLinks.connectorConfigId, config.id))),
      context.db.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, context.workspace!.id), isNull(pipelineStages.archivedAt))).limit(500),
    ]);
    const [crmContactEmails, crmContactPhones, crmContactAddresses, crmOrganizations, crmLeadContactLinks, crmLeadTags] = await Promise.all([
      context.db.select({ row: contactEmails }).from(contactEmails).innerJoin(contacts, and(eq(contacts.id, contactEmails.contactId), eq(contacts.workspaceId, context.workspace!.id))).then((rows) => rows.map((item) => item.row)),
      context.db.select({ row: contactPhones }).from(contactPhones).innerJoin(contacts, and(eq(contacts.id, contactPhones.contactId), eq(contacts.workspaceId, context.workspace!.id))).then((rows) => rows.map((item) => item.row)),
      context.db.select({ row: contactAddresses }).from(contactAddresses).innerJoin(contacts, and(eq(contacts.id, contactAddresses.contactId), eq(contacts.workspaceId, context.workspace!.id))).then((rows) => rows.map((item) => item.row)),
      context.db.select().from(organizations).where(and(eq(organizations.workspaceId, context.workspace!.id), isNull(organizations.archivedAt))),
      context.db.select({ row: leadContactLinks }).from(leadContactLinks).innerJoin(leads, and(eq(leads.id, leadContactLinks.leadId), eq(leads.workspaceId, context.workspace!.id))).then((rows) => rows.map((item) => item.row)),
      context.db.select().from(leadTags).where(eq(leadTags.workspaceId, context.workspace!.id)),
    ]);
    const linkedContactIds = new Map(links.filter((link) => link.jobberEntity === "client" && link.crmEntity === "contact").map((link) => [link.jobberId, link.crmId]));
    const linkedLeadIds = new Map(links.filter((link) => link.jobberEntity === "job" && link.crmEntity === "lead").map((link) => [link.jobberId, link.crmId]));
    const linkedContactCrmIds = [...new Set(links.filter((link) => link.jobberEntity === "client" && link.crmEntity === "contact").map((link) => link.crmId))];
    const linkedContacts = linkedContactCrmIds.length
      ? await context.db.select().from(contacts).where(and(eq(contacts.workspaceId, context.workspace!.id), inArray(contacts.id, linkedContactCrmIds), isNull(contacts.archivedAt)))
      : [];
    const contactRows = [...crmContacts, ...linkedContacts.filter((linkedContact) => !crmContacts.some((contact) => contact.id === linkedContact.id))];
    const contactById = new Map(contactRows.map((contact) => [contact.id, contact]));
    const leadById = new Map(crmLeads.map((lead) => [lead.id, lead]));
    const jobById = new Map(jobberJobRows.map((job) => [job.jobberId, job]));
    const clientById = new Map(jobberClientRows.map((client) => [client.jobberId, client]));
    const contactProfiles = buildContactProfiles(contactRows, crmContactEmails, crmContactPhones, crmContactAddresses, crmOrganizations);
    const contactCandidates = new Map(jobberClientRows.map((client) => [client.jobberId, rankContactCandidates(client, contactProfiles)]));
    const leadContactIds = buildLeadContactIds(crmLeads, crmLeadContactLinks);
    const stageById = new Map(stages.map((stage) => [stage.id, stage]));
    const jobberOps = objectValue(config.config.jobberOps);
    const scheduledStageId = stringValue(jobberOps.scheduledStageId);
    const completedStageId = stringValue(jobberOps.completedStageId);
    const recurringStageId = stringValue(jobberOps.recurringStageId);
    const recurringTag = stringValue(jobberOps.recurringTag) ?? "recurring";

    const clientMatches = new Map<string, ReturnType<typeof matchCrmContact>>();
    for (const client of jobberClientRows) {
        const linkedContactId = linkedContactIds.get(client.jobberId);
        const linkedContact = linkedContactId ? contactById.get(linkedContactId) : undefined;
        const best = linkedContact ? undefined : bestContactCandidate((contactCandidates.get(client.jobberId) ?? []).filter((candidate) => !linkedContactCrmIds.includes(candidate.contactId)));
        const bestContact = best ? contactById.get(best.contactId) : undefined;
        const match = linkedContact ? { confidence: 100, contact: linkedContact, strategy: "linked" } : bestContact ? { confidence: best!.score, contact: bestContact, strategy: best!.strategy === "external id" ? "external id" as const : best!.strategy } : matchCrmContact(client, contactProfiles);
        if (match?.contact && isStrongContactMatch(match)) {
          clientMatches.set(client.jobberId, match);
        }
      }

    const clientsMissingCrmContact = jobberClientRows
      .map((client) => ({ client, match: clientMatches.get(client.jobberId) ?? matchCrmContact(client, contactProfiles) }))
      .filter((item) => !contactById.has(linkedContactIds.get(item.client.jobberId) ?? "") && (!item.match || !isStrongContactMatch(item.match)))
      .map((item) => ({
        candidates: (contactCandidates.get(item.client.jobberId) ?? []).filter((candidate) => !linkedContactCrmIds.includes(candidate.contactId)).slice(0, 8),
        confidence: item.match?.confidence ?? 0,
        jobberClient: item.client,
        reason: reconciliationReason([item.client.primaryPhone ? "phone" : "", item.client.primaryEmail ? "email" : ""]),
      }));

    const jobMatches = new Map<string, ReturnType<typeof matchCrmLead>>();
    for (const job of jobberJobRows) {
        const linkedLeadId = linkedLeadIds.get(job.jobberId);
        const linkedLead = linkedLeadId ? leadById.get(linkedLeadId) : undefined;
        const match = linkedLead ? { confidence: 100, lead: linkedLead, strategy: "linked" } : matchCrmLead(job, crmLeads, clientById, clientMatches, contactProfiles, leadContactIds);
        if (match?.lead) {
          jobMatches.set(job.jobberId, match);
        }
      }

    const jobsMissingCrmLead = jobberJobRows
      .map((job) => {
        return { job, match: jobMatches.get(job.jobberId) };
      })
      .filter((item) => !item.match && !isCancelledJobberJob(item.job))
      .map((item) => ({
        candidates: rankLeadCandidates(item.job, crmLeads, item.job.clientJobberId ? clientById.get(item.job.clientJobberId) : undefined, item.job.clientJobberId ? contactCandidates.get(item.job.clientJobberId) ?? [] : [], crmLeadContactLinks).slice(0, 8).map((candidate) => {
          const lead = crmLeads.find((row) => row.id === candidate.leadId);
          const contact = lead?.primaryContactId ? contactById.get(lead.primaryContactId) : undefined;
          return { ...candidate, contactName: contact?.fullName ?? candidate.contactName, email: contact?.primaryEmail ?? candidate.email, phone: contact?.primaryPhone ?? candidate.phone };
        }),
        confidence: 0,
        jobberJob: item.job,
        reason: reconciliationReason([item.job.jobNumber ? "job number" : "", item.job.title ? "title" : "", item.job.clientName ? "client" : ""]),
      }));

    const matchedJobs = jobberJobRows
      .map((job) => ({ job, match: jobMatches.get(job.jobberId) }))
      .filter((item) => item.match?.lead)
      .map((item) => {
        const link = links.find((link) => link.jobberEntity === "job" && link.jobberId === item.job.jobberId && link.crmEntity === "lead" && link.crmId === item.match!.lead.id);
        const visitRevisions = jobberVisitRows.filter((visit) => visit.jobJobberId === item.job.jobberId).map(jobberVisitRevision).sort();
        // A CRM/lifecycle movement is not new Jobber evidence. Only source changes reopen work.
        const reconciled = Boolean(link && link.metadata.jobberRevision === jobberJobRevision(item.job) && JSON.stringify(link.metadata.jobberVisitRevisions) === JSON.stringify(visitRevisions));
        return { confidence: item.match!.confidence, crmLead: item.match!.lead, jobberJob: item.job, strategy: item.match!.strategy, reconciled, actionable: !isCancelledJobberJob(item.job) };
      });
    const existingCrmCardsWithJobberActivity = matchedJobs.filter((item) => !item.reconciled && item.actionable);
    // Completed services stay here until a human confirms Done, even after the automatic review-stage reconcile.
    const completedJobsWithOpenCrmLead = matchedJobs.filter((item) => item.actionable && isCompletedJobberJob(item.jobberJob) && item.crmLead.status === "open");
    const reconciledCrmRecords = [
      ...jobberClientRows.flatMap((client) => {
        const contact = contactById.get(linkedContactIds.get(client.jobberId) ?? "");
        return contact ? [{ kind: "contact", jobberClient: client, crmContact: contact }] : [];
      }),
      ...matchedJobs.filter((item) => item.reconciled).map((item) => ({ kind: "lead", ...item })),
    ];

    const recurringClientSignals = buildRecurringClientSignals(jobberJobRows, jobMatches, crmLeadTags, recurringTag, recurringStageId ? stageById.get(recurringStageId) : undefined);

    const serviceProgressLeads = jobberVisitRows
      .map((visit) => {
        const serviceComplete = isCompletedJobberVisit(visit);
        const match = matchCrmLeadFromVisit(visit, jobById, crmLeads, leadById, linkedLeadIds, clientById, clientMatches, contactProfiles, leadContactIds);
        const targetStageId = match?.lead.customFields.jobberRecurring && recurringStageId ? recurringStageId : serviceComplete ? completedStageId : scheduledStageId;
        const targetStage = targetStageId ? stageById.get(targetStageId) : undefined;
        const resolved = links.some((link) => link.jobberEntity === "visit" && link.jobberId === visit.jobberId && link.crmEntity === "lead" && link.crmId === match?.lead.id && link.metadata.visitRevision === jobberVisitRevision(visit)) || matchedJobs.some((item) => item.jobberJob.jobberId === visit.jobJobberId && item.reconciled);
        return { match, serviceComplete, targetStage, visit, resolved };
      })
      .filter((item) => !item.resolved && item.targetStage && item.match?.lead && item.match.lead.status === "open" && item.targetStage.pipelineId === item.match.lead.pipelineId && item.targetStage.order > (stageById.get(item.match.lead.stageId)?.order ?? -1))
      .map((item) => ({ confidence: item.match!.confidence, crmLead: item.match!.lead, jobberVisit: item.visit, serviceStatus: item.serviceComplete ? "completed" : "scheduled", strategy: item.match!.strategy, targetStage: item.targetStage! }));

    const queues: Record<string, unknown[]> = { clientsMissingCrmContact, completedJobsWithOpenCrmLead, existingCrmCardsWithJobberActivity, jobsMissingCrmLead, recurringClientSignals, serviceProgressLeads, reconciledCrmRecords };
    const queueKeys = { contacts: "clientsMissingCrmContact", leads: "jobsMissingCrmLead", stages: "serviceProgressLeads", closings: "completedJobsWithOpenCrmLead", recurring: "recurringClientSignals", linked: "existingCrmCardsWithJobberActivity", history: "reconciledCrmRecords" };
    const result: JobberReconciliationBase = {
      connector: { id: config.id, label: config.label, lastSyncAt: config.lastSyncAt, status: config.status },
      expiresAt: Date.now() + JOBBER_RECONCILIATION_CACHE_MS,
      queues,
      summary: {
        clientsImported: jobberClientRows.length,
        contactsChecked: crmContacts.length,
        jobsImported: jobberJobRows.length,
        leadsChecked: crmLeads.length,
        visitsImported: jobberVisitRows.length,
      },
      totals: Object.fromEntries(Object.entries(queueKeys).map(([key, field]) => [key, queues[field]!.length])),
      workspaceId: context.workspace!.id,
    };
    if (cacheEnabled) jobberReconciliationCache.set(config.id, result);
    return result;
    })();

    const { connector, queues, summary, totals } = base;
    const queueKeys = { contacts: "clientsMissingCrmContact", leads: "jobsMissingCrmLead", stages: "serviceProgressLeads", closings: "completedJobsWithOpenCrmLead", recurring: "recurringClientSignals", linked: "existingCrmCardsWithJobberActivity", history: "reconciledCrmRecords" };
    const selectedKey = queueKeys[paging.queue];
    const needle = normalizeText(paging.q);
    const filtered = queues[selectedKey]!.filter((item) => !needle || normalizeText(JSON.stringify(item)).includes(needle));
    const facts = (item: unknown) => { const row = objectValue(item); const record = objectValue(row.jobberClient ?? row.jobberJob ?? row.jobberVisit ?? row.crmLead); return { name: String(record.name ?? record.clientName ?? record.title ?? ""), at: Date.parse(String(record.completedAt ?? record.startAt ?? record.jobberCreatedAt ?? row.lastJobAt ?? "")) || 0 }; };
    filtered.sort((a, b) => paging.sort === "name" ? facts(a).name.localeCompare(facts(b).name) : facts(b).at - facts(a).at);
    const page = Math.min(paging.page, Math.max(1, Math.ceil(filtered.length / paging.limit)));
    const pagedQueues = Object.fromEntries(Object.entries(queues).map(([key, rows]) => [key, key === selectedKey ? filtered.slice((page - 1) * paging.limit, page * paging.limit) : rows.slice(0, paging.limit)]));
    return {
      connected: true,
      connector,
      queues: pagedQueues,
      pagination: { queue: paging.queue, page, limit: paging.limit, total: filtered.length, totals },
      summary,
    };
  });

  router.add("POST", "/connectors/jobber/actions/batch", async (context) => {
    const input = z.object({ action: z.enum(["apply-recurring", "create-contact", "create-lead", "link-contact", "link-lead", "move-stage", "review-stage"]), items: z.array(z.object({ crmId: z.string().uuid().optional(), jobberId: z.string().trim().min(1).optional(), key: z.string().trim().min(1).max(200), linkedCrmId: z.string().uuid().optional(), stageId: z.string().uuid().optional(), tag: z.string().max(80).optional() }).strict()).min(1).max(50) }).strict().parse(await readJson(context.request));
    const action = input.action;
    const permission = action === "create-contact" ? "contacts.create.workspace" : action === "link-contact" ? "contacts.update.workspace" : action === "create-lead" ? "leads.create.workspace" : action === "link-lead" ? "leads.update.workspace" : "leads.move.workspace";
    await requirePermission(context, permission);
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    const actor = { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id };
    const results: Array<Record<string, unknown>> = [];
    for (const item of input.items) {
      try {
        let result: Record<string, unknown>;
        if (action === "create-contact") { if (!item.jobberId) throw badRequest("jobber_client_required"); result = await reconcileJobberClient(context.db, config.id, item.jobberId, actor); }
        else if (action === "link-contact") { if (!item.jobberId || !item.linkedCrmId) throw badRequest("jobber_link_contact_required"); result = await reconcileJobberClient(context.db, config.id, item.jobberId, actor, item.linkedCrmId); }
        else if (action === "create-lead") { if (!item.jobberId) throw badRequest("jobber_job_required"); result = await reconcileJobberJob(context.db, config.id, item.jobberId, actor); }
        else if (action === "link-lead") { if (!item.jobberId || !item.linkedCrmId) throw badRequest("jobber_link_lead_required"); result = await reconcileJobberJob(context.db, config.id, item.jobberId, actor, { leadId: item.linkedCrmId, source: "manual_link" }); }
        else if (action === "review-stage") { if (!item.jobberId || !item.crmId) throw badRequest("jobber_review_stage_required"); result = await reconcileJobberJob(context.db, config.id, item.jobberId, actor, { leadId: item.crmId, source: "stage_review", requireCompleted: true }); }
        else if (action === "move-stage") { if (!item.jobberId || !item.crmId || !item.stageId) throw badRequest("jobber_move_stage_required"); result = await reconcileJobberVisit(context.db, config.id, item.jobberId, item.crmId, actor); }
        else { if (!item.crmId) throw badRequest("jobber_recurring_lead_required"); result = await reconcileJobberRecurrence(context.db, config.id, item.crmId, actor); }
        results.push({ key: item.key, ok: true, ...result });
      } catch (error) {
        results.push({ error: error instanceof Error ? error.message : "jobber_action_failed", key: item.key, ok: false });
      }
    }
    invalidateJobberReconciliationCache(context.workspace!.id);
    return { results };
  });

  router.add("POST", "/connectors/jobber/actions/create-contact", async (context) => {
    await requirePermission(context, "contacts.create.workspace");
    const body = z.object({ jobberClientId: z.string().trim().min(1) }).strict().parse(await readJson(context.request));
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    return invalidateJobberOpsAfter(context.workspace!.id, reconcileJobberClient(context.db, config.id, body.jobberClientId, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }));
  });

  router.add("POST", "/connectors/jobber/actions/link-contact", async (context) => {
    await requirePermission(context, "contacts.update.workspace");
    const body = await readJson(context.request) as { contactId?: string; jobberClientId?: string };
    if (!body.jobberClientId || !body.contactId) throw badRequest("jobber_link_contact_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    return invalidateJobberOpsAfter(context.workspace!.id, reconcileJobberClient(context.db, config.id, body.jobberClientId, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }, body.contactId));
  });

  router.add("POST", "/connectors/jobber/actions/merge-contact-group", async (context) => {
    await requirePermission(context, "contacts.update.workspace");
    await requirePermission(context, "leads.update.workspace");
    const body = z.object({ contactIds: z.array(z.string().uuid()).min(2).max(100), jobberClientId: z.string().trim().min(1) }).strict().parse(await readJson(context.request));
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    const actor = { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id };
    const contactsMerged = await mergeContactGroup(context.db, context.workspace!.id, body.contactIds, actor);
    if (!contactsMerged.survivorId) throw badRequest("jobber_contact_group_unavailable");
    const linked = await reconcileJobberClient(context.db, config.id, body.jobberClientId, actor, contactsMerged.survivorId);
    const leadsMerged = await mergeDuplicateLeads(context.db, context.workspace!.id, actor);
    invalidateJobberReconciliationCache(context.workspace!.id);
    return { contactsMerged, leadsMerged, linked };
  });

  router.add("POST", "/connectors/jobber/actions/create-lead", async (context) => {
    await requirePermission(context, "leads.create.workspace");
    const body = z.object({ jobberJobId: z.string().trim().min(1) }).strict().parse(await readJson(context.request));
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    return invalidateJobberOpsAfter(context.workspace!.id, reconcileJobberJob(context.db, config.id, body.jobberJobId, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }));
  });

  router.add("POST", "/connectors/jobber/actions/link-lead", async (context) => {
    await requirePermission(context, "leads.update.workspace");
    const body = await readJson(context.request) as { jobberJobId?: string; leadId?: string };
    if (!body.jobberJobId || !body.leadId) throw badRequest("jobber_link_lead_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    return invalidateJobberOpsAfter(context.workspace!.id, reconcileJobberJob(context.db, config.id, body.jobberJobId, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }, { leadId: body.leadId, source: "manual_link" }));
  });

  router.add("POST", "/connectors/jobber/actions/review-stage", async (context) => {
    await requirePermission(context, "leads.move.workspace");
    const body = await readJson(context.request) as { jobberJobId?: string; leadId?: string };
    if (!body.jobberJobId || !body.leadId) throw badRequest("jobber_review_stage_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    return invalidateJobberOpsAfter(context.workspace!.id, reconcileJobberJob(context.db, config.id, body.jobberJobId, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }, { leadId: body.leadId, source: "stage_review", requireCompleted: true }));
  });

  router.add("POST", "/connectors/jobber/actions/move-stage", async (context) => {
    await requirePermission(context, "leads.move.workspace");
    const body = await readJson(context.request) as { jobberVisitId?: string; leadId?: string; stageId?: string };
    if (!body.jobberVisitId || !body.leadId || !body.stageId) throw badRequest("jobber_move_stage_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    return invalidateJobberOpsAfter(context.workspace!.id, reconcileJobberVisit(context.db, config.id, body.jobberVisitId, body.leadId, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }));
  });

  router.add("POST", "/connectors/jobber/actions/apply-recurring", async (context) => {
    await requirePermission(context, "leads.move.workspace");
    const body = await readJson(context.request) as { leadId?: string; stageId?: string; tag?: string };
    if (!body.leadId) throw badRequest("jobber_recurring_lead_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    return invalidateJobberOpsAfter(context.workspace!.id, reconcileJobberRecurrence(context.db, config.id, body.leadId, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }));
  });

  for (const provider of ["google", "meta", "slack", "jobber"]) router.add("GET", `/connectors/${provider}/callback`, async (context) => {
    await requireAuth(context);
    const code = context.url.searchParams.get("code");
    const state = context.url.searchParams.get("state");
    if (!code || !state) { sendJson(context.response, 400, { error: "missing_params" }); return; }
    const result = await handleOAuthCallback(context.db, provider, code, state, context.env, { sessionId: context.auth!.sessionId, userId: context.auth!.user.id });
    const base = result.returnApp === "workspace" ? context.env.workspacePublicUrl ?? context.env.publicAppUrl
      : result.returnApp === "erp" ? context.env.erpPublicUrl ?? context.env.publicAppUrl
        : context.env.crmPublicUrl ?? context.env.publicAppUrl;
    const fallback = result.returnApp === "workspace" ? "http://localhost:3000" : result.returnApp === "erp" ? "http://localhost:3002" : "http://localhost:3001";
    const redirectUrl = new URL(base ?? fallback);
    redirectUrl.searchParams.set("workspaceId", result.workspaceId);
    redirectUrl.searchParams.set("page", result.returnApp === "workspace" || result.returnApp === "erp" ? "integrations" : "connectors");
    if (result.returnApp !== "workspace") redirectUrl.searchParams.set("hub", "1");
    redirectUrl.searchParams.set("connector", "connected");
    context.response.writeHead(302, { location: redirectUrl.href });
    context.response.end();
  });
}

function emptyJobberReconciliationQueues() {
  return { clientsMissingCrmContact: [], completedJobsWithOpenCrmLead: [], existingCrmCardsWithJobberActivity: [], jobsMissingCrmLead: [], recurringClientSignals: [], serviceProgressLeads: [], reconciledCrmRecords: [] };
}

async function getConnectedJobberConfig(database: typeof db, workspaceId: string) {
  const [config] = await database
    .select()
    .from(connectorConfigs)
    .where(and(eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.connectorKey, "jobber"), eq(connectorConfigs.status, "connected")))
    .orderBy(desc(connectorConfigs.updatedAt))
    .limit(1);
  if (config) await assertIntegrationUse(database, workspaceId, config.id, "jobber.project");
  return config;
}

function buildLeadContactIds(crmLeads: Array<typeof leads.$inferSelect>, crmLeadContactLinks: Array<typeof leadContactLinks.$inferSelect>) {
  const leadIds = new Set(crmLeads.map((lead) => lead.id));
  const byLeadId = new Map<string, Set<string>>();
  for (const lead of crmLeads) {
    byLeadId.set(lead.id, new Set([lead.primaryContactId].filter(Boolean) as string[]));
  }
  for (const link of crmLeadContactLinks) {
    if (!leadIds.has(link.leadId)) continue;
    const ids = byLeadId.get(link.leadId) ?? new Set<string>();
    ids.add(link.contactId);
    byLeadId.set(link.leadId, ids);
  }
  return byLeadId;
}

function matchCrmContact(jobberClient: typeof jobberClients.$inferSelect, contactProfiles: ContactProfile[]) {
  const emails = jobberClientEmails(jobberClient);
  const phones = jobberClientPhones(jobberClient);
  const exact = contactProfiles.filter((profile) => profile.contact.customFields.jobberClientId === jobberClient.jobberId && (!profile.contact.customFields.jobberConnectionId || profile.contact.customFields.jobberConnectionId === jobberClient.connectorConfigId));
  if (exact.length === 1) return { confidence: 100, contact: exact[0]!.contact, strategy: "external id" };
  if (exact.length > 1) return undefined;
  const phoneMatches = contactProfiles.filter((profile) => phones.some((phone) => profile.phones.some((candidate) => phonesMatch(candidate, phone))));
  if (phoneMatches.length === 1) return { confidence: 99, contact: phoneMatches[0]!.contact, strategy: "phone" };
  if (phoneMatches.length > 1) return undefined;
  const emailMatches = contactProfiles.filter((profile) => emails.some((email) => profile.emails.includes(email)));
  if (emailMatches.length === 1) return { confidence: 98, contact: emailMatches[0]!.contact, strategy: "email" };
  return undefined;
}

function jobberClientEmails(jobberClient: typeof jobberClients.$inferSelect) {
  const payload = objectValue(jobberClient.rawPayload);
  const emails = [jobberClient.primaryEmail, ...arrayValue(payload.defaultEmails), ...arrayValue(payload.emails).map((item) => typeof item === "string" ? item : stringValue(objectValue(item).address) ?? stringValue(objectValue(item).email))];
  return [...new Set(emails.map((email) => normalizeEmail(stringValue(email))).filter(Boolean))];
}

function jobberClientPhones(jobberClient: typeof jobberClients.$inferSelect) {
  const payload = objectValue(jobberClient.rawPayload);
  const phones = [jobberClient.primaryPhone, ...arrayValue(payload.phones).map((item) => typeof item === "string" ? item : stringValue(objectValue(item).number) ?? stringValue(objectValue(item).phone))];
  return [...new Set(phones.map((phone) => normalizePhone(stringValue(phone))).filter(Boolean))];
}

function isStrongContactMatch(match: NonNullable<ReturnType<typeof matchCrmContact>>) {
  return ["linked", "external id", "phone", "email"].includes(match.strategy);
}

function matchCrmLead(
  jobberJob: typeof jobberJobs.$inferSelect,
  crmLeads: Array<typeof leads.$inferSelect>,
  clientById: Map<string, typeof jobberClients.$inferSelect>,
  clientMatches: Map<string, ReturnType<typeof matchCrmContact>>,
  contactProfiles: ContactProfile[],
  leadContactIds: Map<string, Set<string>>,
) {
  const exact = crmLeads.filter((lead) => (!lead.customFields.jobberConnectionId || lead.customFields.jobberConnectionId === jobberJob.connectorConfigId) && (lead.customFields.jobberJobId === jobberJob.jobberId || Array.isArray(lead.customFields.jobberJobIds) && lead.customFields.jobberJobIds.includes(jobberJob.jobberId)));
  if (exact.length === 1) return { confidence: 100, lead: exact[0]!, strategy: "external id" };
  if (exact.length > 1) return undefined;
  const client = jobberJob.clientJobberId ? clientById.get(jobberJob.clientJobberId) : undefined;
  const clientMatch = client ? clientMatches.get(client.jobberId) ?? matchCrmContact(client, contactProfiles) : undefined;
  const candidates = crmLeads.filter((lead) => jobberJob.clientJobberId && lead.customFields.jobberClientId === jobberJob.clientJobberId || clientMatch && isStrongContactMatch(clientMatch) && leadContactIds.get(lead.id)?.has(clientMatch.contact.id));
  const open = candidates.filter((lead) => lead.status === "open");
  if (open.length === 1) return { confidence: 96, lead: open[0]!, strategy: "customer" };
  if (open.length > 1) return undefined;
  const won = candidates.filter((lead) => lead.status === "won");
  if (won.length === 1) return { confidence: 96, lead: won[0]!, strategy: "customer" };
  return undefined;
}

function matchCrmLeadFromVisit(
  visit: typeof jobberVisits.$inferSelect,
  jobById: Map<string, typeof jobberJobs.$inferSelect>,
  crmLeads: Array<typeof leads.$inferSelect>,
  leadById: Map<string, typeof leads.$inferSelect>,
  linkedLeadIds: Map<string, string>,
  clientById: Map<string, typeof jobberClients.$inferSelect>,
  clientMatches: Map<string, ReturnType<typeof matchCrmContact>>,
  contactProfiles: ContactProfile[],
  leadContactIds: Map<string, Set<string>>,
) {
  const linkedLeadId = visit.jobJobberId ? linkedLeadIds.get(visit.jobJobberId) : undefined;
  const linkedLead = linkedLeadId ? leadById.get(linkedLeadId) : undefined;
  if (linkedLead) return { confidence: 100, lead: linkedLead, strategy: "linked job" };
  const job = visit.jobJobberId ? jobById.get(visit.jobJobberId) : undefined;
  if (job) return matchCrmLead(job, crmLeads, clientById, clientMatches, contactProfiles, leadContactIds);
  const client = visit.clientJobberId ? clientById.get(visit.clientJobberId) : undefined;
  const clientMatch = client ? clientMatches.get(client.jobberId) ?? matchCrmContact(client, contactProfiles) : undefined;
  const candidates = clientMatch && isStrongContactMatch(clientMatch) ? crmLeads.filter((lead) => leadContactIds.get(lead.id)?.has(clientMatch.contact.id) && lead.status === "open") : [];
  if (candidates.length === 1) return { confidence: 94, lead: candidates[0]!, strategy: "visit customer" };
  return undefined;
}

function buildRecurringClientSignals(
  jobberJobRows: Array<typeof jobberJobs.$inferSelect>,
  jobMatches: Map<string, ReturnType<typeof matchCrmLead>>,
  crmLeadTags: Array<typeof leadTags.$inferSelect>,
  recurringTag: string,
  recurringStage?: typeof pipelineStages.$inferSelect,
) {
  const jobsByLeadId = new Map<string, Array<typeof jobberJobs.$inferSelect>>();
  const leadById = new Map<string, typeof leads.$inferSelect>();
  for (const job of jobberJobRows) {
    const lead = jobMatches.get(job.jobberId)?.lead;
    if (!lead) continue;
    leadById.set(lead.id, lead);
    jobsByLeadId.set(lead.id, [...(jobsByLeadId.get(lead.id) ?? []), job]);
  }
  const signals = [];
  for (const [leadId, jobs] of jobsByLeadId.entries()) {
    const stats = recurrenceStats(jobs);
    if (!stats.recurring) continue;
    const lead = leadById.get(leadId)!;
    const targetStage = lead.status === "open" && recurringStage?.pipelineId === lead.pipelineId && !jobs.every(isCompletedJobberJob) ? recurringStage : undefined;
    const alreadyTagged = crmLeadTags.some((tag) => tag.leadId === leadId && tag.tag.toLowerCase() === recurringTag.toLowerCase());
    // Applying recurrence records the classification even when a later CRM stage is preserved.
    if (alreadyTagged && lead.customFields.jobberRecurring === true) continue;
    signals.push({ avgDays: stats.jobberAverageIntervalDays, crmLead: lead, jobCount: jobs.length, lastJobAt: stats.jobberLastServiceAt, recurringTag, targetStage });
  }
  return signals.sort((a, b) => b.jobCount - a.jobCount || (a.avgDays ?? 0) - (b.avgDays ?? 0));
}

function reconciliationReason(parts: string[]) {
  const values = parts.filter(Boolean);
  return values.length ? `No CRM match by ${values.join(", ")}.` : "No usable matching fields imported from Jobber.";
}

function normalizeEmail(value?: string | null) {
  return (value ?? "").trim().toLowerCase();
}

function normalizePhone(value?: string | null) {
  return phoneMatchKey(value) ?? "";
}

function normalizeText(value?: string | null) {
  return (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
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
