import { connectorConfigs, contactEmails, contactPhones, contacts, jobberClients, jobberCrmLinks, jobberInvoices, jobberJobs, jobberRequests, jobberVisits, leadContactLinks, leadTags, leads, pipelineStages, pipelines, type db } from "@scalyns/db";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

import { badRequest } from "../../shared/http/errors.js";
import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, sendJson, type Router } from "../../shared/http/router.js";
import { createContact } from "../contacts/contacts.service.js";
import { createLead, moveLead } from "../pipelines/pipeline.service.js";
import { connectorRegistry } from "./connector.registry.js";
import { syncConnector } from "./connector.sync.js";
import {
  createConnectorConfig, deleteConnectorConfig, getConnectorConfig, handleOAuthCallback, initiateOAuth, listConnectorConfigs, redactConnectorConfig, updateConnectorConfig,
} from "./connector.service.js";
import { createConnectorConfigSchema, oauthInitiateSchema, updateConnectorConfigSchema } from "./connector.validators.js";

export function registerConnectorRoutes(router: Router): void {
  router.add("GET", "/connectors/registry", async () => {
    return { connectors: connectorRegistry };
  });

  router.add("GET", "/connectors/configs", async (context) => {
    await requirePermission(context, "analytics.view.workspace");
    const configs = await listConnectorConfigs(context.db, context.workspace!.id);
    return { configs: configs.map(redactConnectorConfig) };
  });

  router.add("POST", "/connectors/configs", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const input = createConnectorConfigSchema.parse(await readJson(context.request));
    const config = await createConnectorConfig(context.db, input, { workspaceId: context.workspace!.id });
    return { config: redactConnectorConfig(config) };
  });

  router.add("GET", "/connectors/configs/:id", async (context) => {
    await requirePermission(context, "analytics.view.workspace");
    const config = await getConnectorConfig(context.db, context.workspace!.id, context.params.id!);
    return { config: redactConnectorConfig(config) };
  });

  router.add("PATCH", "/connectors/configs/:id", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const input = updateConnectorConfigSchema.parse(await readJson(context.request));
    const config = await updateConnectorConfig(context.db, context.params.id!, input, { workspaceId: context.workspace!.id });
    return { config: redactConnectorConfig(config) };
  });

  router.add("DELETE", "/connectors/configs/:id", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    await deleteConnectorConfig(context.db, context.params.id!, { workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/connectors/oauth/initiate", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const input = oauthInitiateSchema.parse(await readJson(context.request));
    context.logger.info(`Connector OAuth env status: googleClientId=${context.env.googleClientId ? "set" : "missing"}, googleRedirectUri=${context.env.googleRedirectUri ? "set" : "default"}, metaAppId=${context.env.metaAppId ? "set" : "missing"}`);
    try {
      return await initiateOAuth(context.db, input, { workspaceId: context.workspace!.id }, { googleClientId: context.env.googleClientId, googleRedirectUri: context.env.googleRedirectUri, jobberClientId: context.env.jobberClientId, jobberRedirectUri: context.env.jobberRedirectUri, metaAppId: context.env.metaAppId, metaRedirectUri: context.env.metaRedirectUri, slackClientId: context.env.slackClientId, slackRedirectUri: context.env.slackRedirectUri, secretsEncryptionKey: context.env.secretsEncryptionKey });
    } catch (error) {
      context.logger.error("Connector OAuth initiate failed", { connectorConfigId: input.connectorConfigId, error });
      throw error;
    }
  });

  router.add("POST", "/connectors/configs/:id/sync", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    return syncConnector(context.db, context.params.id!, { googleAdsDeveloperToken: context.env.googleAdsDeveloperToken, jobberClientId: context.env.jobberClientId, jobberClientSecret: context.env.jobberClientSecret, secretsEncryptionKey: context.env.secretsEncryptionKey, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/connectors/jobber/configs/:id/data", async (context) => {
    await requirePermission(context, "analytics.view.workspace");
    const config = await getConnectorConfig(context.db, context.workspace!.id, context.params.id!);
    if (config.connectorKey !== "jobber") throw badRequest("not_jobber_connector");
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
    await requirePermission(context, "analytics.view.workspace");
    const [config] = await context.db
      .select()
      .from(connectorConfigs)
      .where(and(eq(connectorConfigs.workspaceId, context.workspace!.id), eq(connectorConfigs.connectorKey, "jobber"), eq(connectorConfigs.status, "connected")))
      .orderBy(desc(connectorConfigs.updatedAt))
      .limit(1);
    if (!config) return { connected: false, queues: emptyJobberReconciliationQueues() };

    const [jobberClientRows, jobberJobRows, jobberVisitRows, crmContacts, crmLeads, links, stages] = await Promise.all([
      context.db.select().from(jobberClients).where(and(eq(jobberClients.workspaceId, context.workspace!.id), eq(jobberClients.connectorConfigId, config.id))).orderBy(desc(jobberClients.syncedAt)).limit(500),
      context.db.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, context.workspace!.id), eq(jobberJobs.connectorConfigId, config.id))).orderBy(desc(jobberJobs.syncedAt)).limit(500),
      context.db.select().from(jobberVisits).where(and(eq(jobberVisits.workspaceId, context.workspace!.id), eq(jobberVisits.connectorConfigId, config.id))).orderBy(desc(jobberVisits.startAt)).limit(500),
      context.db.select().from(contacts).where(and(eq(contacts.workspaceId, context.workspace!.id), isNull(contacts.archivedAt))),
      context.db.select().from(leads).where(and(eq(leads.workspaceId, context.workspace!.id), isNull(leads.archivedAt))).limit(1000),
      context.db.select().from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, context.workspace!.id), eq(jobberCrmLinks.connectorConfigId, config.id))).limit(2000),
      context.db.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, context.workspace!.id), isNull(pipelineStages.archivedAt))).limit(500),
    ]);
    const [crmContactEmails, crmContactPhones, crmLeadContactLinks, crmLeadTags] = await Promise.all([
      context.db.select().from(contactEmails),
      context.db.select().from(contactPhones),
      context.db.select().from(leadContactLinks),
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
    const contactProfiles = buildContactProfiles(contactRows, crmContactEmails, crmContactPhones);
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
        const match = linkedContact ? { confidence: 100, contact: linkedContact, strategy: "linked" } : matchCrmContact(client, contactProfiles);
        if (match?.contact && isStrongContactMatch(match)) {
          clientMatches.set(client.jobberId, match);
          if (!linkedContactId) {
            await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "contact", crmId: match.contact.id, jobberEntity: "client", jobberId: client.jobberId, linkSource: "matched", workspaceId: context.workspace!.id });
            linkedContactIds.set(client.jobberId, match.contact.id);
          }
        }
      }

    const clientsMissingCrmContact = jobberClientRows
      .map((client) => ({ client, match: clientMatches.get(client.jobberId) ?? matchCrmContact(client, contactProfiles) }))
      .filter((item) => !linkedContactIds.has(item.client.jobberId) && !item.match)
      .slice(0, 50)
      .map((item) => ({
        confidence: 0,
        jobberClient: item.client,
        reason: reconciliationReason([item.client.primaryEmail ? "email" : "", item.client.primaryPhone ? "phone" : "", item.client.name ? "name" : ""]),
      }));

    const jobMatches = new Map<string, ReturnType<typeof matchCrmLead>>();
    for (const job of jobberJobRows) {
        const linkedLeadId = linkedLeadIds.get(job.jobberId);
        const linkedLead = linkedLeadId ? leadById.get(linkedLeadId) : undefined;
        const match = linkedLead ? { confidence: 100, lead: linkedLead, strategy: "linked" } : matchCrmLead(job, crmLeads, clientById, clientMatches, contactProfiles, leadContactIds);
        if (match?.lead) {
          jobMatches.set(job.jobberId, match);
          if (!linkedLeadId && match.confidence >= 90) {
            await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "lead", crmId: match.lead.id, jobberEntity: "job", jobberId: job.jobberId, linkSource: "matched", workspaceId: context.workspace!.id });
            linkedLeadIds.set(job.jobberId, match.lead.id);
          }
        }
      }

    const jobsMissingCrmLead = jobberJobRows
      .map((job) => {
        return { job, match: jobMatches.get(job.jobberId) };
      })
      .filter((item) => !item.match)
      .slice(0, 50)
      .map((item) => ({
        confidence: 0,
        jobberJob: item.job,
        reason: reconciliationReason([item.job.jobNumber ? "job number" : "", item.job.title ? "title" : "", item.job.clientName ? "client" : ""]),
      }));

    const completedJobsWithOpenCrmLead = jobberJobRows
      .map((job) => {
        return { job, match: jobMatches.get(job.jobberId) };
      })
      .filter((item) => item.match?.lead && isCompletedJobberJob(item.job) && item.match.lead.status === "open")
      .slice(0, 50)
      .map((item) => ({ confidence: item.match!.confidence, crmLead: item.match!.lead, jobberJob: item.job, strategy: item.match!.strategy }));

    const existingCrmCardsWithJobberActivity = jobberJobRows
      .map((job) => ({ job, match: jobMatches.get(job.jobberId) }))
      .filter((item) => item.match?.lead)
      .slice(0, 50)
      .map((item) => ({ confidence: item.match!.confidence, crmLead: item.match!.lead, jobberJob: item.job, strategy: item.match!.strategy }));

    const recurringClientSignals = buildRecurringClientSignals(jobberJobRows, jobMatches, crmLeadTags, recurringTag, recurringStageId ? stageById.get(recurringStageId) : undefined);

    const serviceProgressLeads = jobberVisitRows
      .map((visit) => {
        const serviceComplete = isCompletedJobberVisit(visit);
        const targetStageId = serviceComplete ? completedStageId : scheduledStageId;
        const targetStage = targetStageId ? stageById.get(targetStageId) : undefined;
        const match = matchCrmLeadFromVisit(visit, jobById, crmLeads, leadById, linkedLeadIds, clientById, clientMatches, contactProfiles, leadContactIds);
        return { match, serviceComplete, targetStage, visit };
      })
      .filter((item) => item.targetStage && item.match?.lead && item.match.lead.status === "open" && item.match.lead.stageId !== item.targetStage.id)
      .slice(0, 50)
      .map((item) => ({ confidence: item.match!.confidence, crmLead: item.match!.lead, jobberVisit: item.visit, serviceStatus: item.serviceComplete ? "completed" : "scheduled", strategy: item.match!.strategy, targetStage: item.targetStage! }));

    return {
      connected: true,
      connector: { id: config.id, label: config.label, lastSyncAt: config.lastSyncAt, status: config.status },
      queues: {
        clientsMissingCrmContact,
        completedJobsWithOpenCrmLead,
        existingCrmCardsWithJobberActivity,
        jobsMissingCrmLead,
        recurringClientSignals,
        serviceProgressLeads,
      },
      summary: {
        clientsImported: jobberClientRows.length,
        contactsChecked: crmContacts.length,
        jobsImported: jobberJobRows.length,
        leadsChecked: crmLeads.length,
        visitsImported: jobberVisitRows.length,
      },
    };
  });

  router.add("POST", "/connectors/jobber/actions/create-contact", async (context) => {
    await requirePermission(context, "contacts.create.workspace");
    const body = await readJson(context.request) as { jobberClientId?: string };
    if (!body.jobberClientId) throw badRequest("jobber_client_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    const [client] = await context.db.select().from(jobberClients).where(and(eq(jobberClients.workspaceId, context.workspace!.id), eq(jobberClients.connectorConfigId, config.id), eq(jobberClients.jobberId, body.jobberClientId))).limit(1);
    if (!client) throw badRequest("jobber_client_not_found");
    const existing = matchCrmContact(client, await loadContactProfiles(context.db, context.workspace!.id));
    if (existing?.contact) {
      await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "contact", crmId: existing.contact.id, jobberEntity: "client", jobberId: client.jobberId, linkSource: "matched", workspaceId: context.workspace!.id });
      return { contactId: existing.contact.id, duplicate: true, ok: true };
    }
    const name = client.name?.trim() || "Jobber client";
    const created = await createContact(context.db, {
      addresses: [],
      customFields: { jobberClientId: client.jobberId, jobberSyncedAt: client.syncedAt?.toISOString(), jobberWebUri: client.jobberWebUri },
      emails: client.primaryEmail ? [{ email: client.primaryEmail, isPrimary: true, label: "jobber" }] : [],
      firstName: splitName(name).firstName,
      forced: true,
      fullName: name,
      lastName: splitName(name).lastName,
      phones: client.primaryPhone ? [{ isPrimary: true, label: "jobber", phone: client.primaryPhone }] : [],
      primaryEmail: client.primaryEmail || undefined,
      primaryPhone: client.primaryPhone || undefined,
      tags: ["source:jobber"],
      type: "person",
    }, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    const contact = "contact" in created ? created.contact : undefined;
    if (!contact) throw badRequest("jobber_contact_create_failed");
    await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "contact", crmId: contact.id, jobberEntity: "client", jobberId: client.jobberId, linkSource: "created", workspaceId: context.workspace!.id });
    return { contactId: contact.id, ok: true };
  });

  router.add("POST", "/connectors/jobber/actions/link-contact", async (context) => {
    await requirePermission(context, "contacts.update.workspace");
    const body = await readJson(context.request) as { contactId?: string; jobberClientId?: string };
    if (!body.jobberClientId || !body.contactId) throw badRequest("jobber_link_contact_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    const [client] = await context.db.select().from(jobberClients).where(and(eq(jobberClients.workspaceId, context.workspace!.id), eq(jobberClients.connectorConfigId, config.id), eq(jobberClients.jobberId, body.jobberClientId))).limit(1);
    const [contact] = await context.db.select().from(contacts).where(and(eq(contacts.workspaceId, context.workspace!.id), eq(contacts.id, body.contactId), isNull(contacts.archivedAt))).limit(1);
    if (!client || !contact) throw badRequest("jobber_link_target_not_found");
    await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "contact", crmId: contact.id, jobberEntity: "client", jobberId: client.jobberId, linkSource: "manual", workspaceId: context.workspace!.id });
    return { contactId: contact.id, ok: true };
  });

  router.add("POST", "/connectors/jobber/actions/create-lead", async (context) => {
    await requirePermission(context, "leads.create.workspace");
    const body = await readJson(context.request) as { jobberJobId?: string };
    if (!body.jobberJobId) throw badRequest("jobber_job_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    const [job] = await context.db.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, context.workspace!.id), eq(jobberJobs.connectorConfigId, config.id), eq(jobberJobs.jobberId, body.jobberJobId))).limit(1);
    if (!job) throw badRequest("jobber_job_not_found");
    const existing = await matchCrmLeadForJob(context.db, context.workspace!.id, job);
    if (existing?.lead) {
      await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "lead", crmId: existing.lead.id, jobberEntity: "job", jobberId: job.jobberId, linkSource: "matched", workspaceId: context.workspace!.id });
      return { duplicate: true, leadId: existing.lead.id, ok: true };
    }
    const target = await resolveDefaultLeadTarget(context.db, context.workspace!.id);
    const created = await createLead(context.db, {
      contactLinks: [],
      customFields: { jobberClientId: job.clientJobberId, jobberJobId: job.jobberId, jobberJobNumber: job.jobNumber, jobberSyncedAt: job.syncedAt?.toISOString(), jobberWebUri: job.jobberWebUri },
      description: `Created from Jobber job.\n\nClient: ${job.clientName ?? "-"}\nJob #: ${job.jobNumber ?? "-"}\nStatus: ${job.jobStatus ?? "-"}\nJobber ID: ${job.jobberId}`,
      pipelineId: target.pipelineId,
      source: "Jobber",
      stageId: target.stageId,
      tags: ["source:jobber"],
      title: [job.jobNumber ? `Job #${job.jobNumber}` : "", job.title || job.clientName || "Jobber job"].filter(Boolean).join(" - "),
      valueAmount: numericText(job.total),
      valueCurrency: "USD",
    }, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "lead", crmId: created.lead.id, jobberEntity: "job", jobberId: job.jobberId, linkSource: "created", workspaceId: context.workspace!.id });
    return { leadId: created.lead.id, ok: true };
  });

  router.add("POST", "/connectors/jobber/actions/link-lead", async (context) => {
    await requirePermission(context, "leads.update.workspace");
    const body = await readJson(context.request) as { jobberJobId?: string; leadId?: string };
    if (!body.jobberJobId || !body.leadId) throw badRequest("jobber_link_lead_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    const [job] = await context.db.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, context.workspace!.id), eq(jobberJobs.connectorConfigId, config.id), eq(jobberJobs.jobberId, body.jobberJobId))).limit(1);
    const [lead] = await context.db.select().from(leads).where(and(eq(leads.workspaceId, context.workspace!.id), eq(leads.id, body.leadId), isNull(leads.archivedAt))).limit(1);
    if (!job || !lead) throw badRequest("jobber_link_target_not_found");
    await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "lead", crmId: lead.id, jobberEntity: "job", jobberId: job.jobberId, linkSource: "manual", workspaceId: context.workspace!.id });
    return { leadId: lead.id, ok: true };
  });

  router.add("POST", "/connectors/jobber/actions/review-stage", async (context) => {
    await requirePermission(context, "leads.move.workspace");
    const body = await readJson(context.request) as { jobberJobId?: string; leadId?: string };
    if (!body.jobberJobId || !body.leadId) throw badRequest("jobber_review_stage_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    const [job] = await context.db.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, context.workspace!.id), eq(jobberJobs.connectorConfigId, config.id), eq(jobberJobs.jobberId, body.jobberJobId))).limit(1);
    const [lead] = await context.db.select().from(leads).where(and(eq(leads.workspaceId, context.workspace!.id), eq(leads.id, body.leadId), isNull(leads.archivedAt))).limit(1);
    if (!job || !lead) throw badRequest("jobber_link_target_not_found");
    const wonStageId = await resolveWonStage(context.db, context.workspace!.id, lead.pipelineId);
    await moveLead(context.db, lead.id, { stageId: wonStageId }, { membershipId: context.workspace!.membership.id, scope: "workspace", userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "lead", crmId: lead.id, jobberEntity: "job", jobberId: job.jobberId, linkSource: "stage_review", workspaceId: context.workspace!.id });
    return { leadId: lead.id, ok: true, stageId: wonStageId };
  });

  router.add("POST", "/connectors/jobber/actions/move-stage", async (context) => {
    await requirePermission(context, "leads.move.workspace");
    const body = await readJson(context.request) as { jobberVisitId?: string; leadId?: string; stageId?: string };
    if (!body.jobberVisitId || !body.leadId || !body.stageId) throw badRequest("jobber_move_stage_required");
    const config = await getConnectedJobberConfig(context.db, context.workspace!.id);
    if (!config) throw badRequest("jobber_not_connected");
    const [visit] = await context.db.select().from(jobberVisits).where(and(eq(jobberVisits.workspaceId, context.workspace!.id), eq(jobberVisits.connectorConfigId, config.id), eq(jobberVisits.jobberId, body.jobberVisitId))).limit(1);
    const [lead] = await context.db.select().from(leads).where(and(eq(leads.workspaceId, context.workspace!.id), eq(leads.id, body.leadId), isNull(leads.archivedAt))).limit(1);
    const [stage] = await context.db.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, context.workspace!.id), eq(pipelineStages.id, body.stageId), isNull(pipelineStages.archivedAt))).limit(1);
    if (!visit || !lead || !stage || stage.pipelineId !== lead.pipelineId) throw badRequest("jobber_move_stage_target_not_found");
    await moveLead(context.db, lead.id, { stageId: stage.id }, { membershipId: context.workspace!.membership.id, scope: "workspace", userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    await upsertJobberCrmLink(context.db, { connectorConfigId: config.id, crmEntity: "lead", crmId: lead.id, jobberEntity: "visit", jobberId: visit.jobberId, linkSource: "service_progress", workspaceId: context.workspace!.id });
    return { leadId: lead.id, ok: true, stageId: stage.id };
  });

  router.add("POST", "/connectors/jobber/actions/apply-recurring", async (context) => {
    await requirePermission(context, "leads.move.workspace");
    const body = await readJson(context.request) as { leadId?: string; stageId?: string; tag?: string };
    if (!body.leadId) throw badRequest("jobber_recurring_lead_required");
    const tag = body.tag?.trim() || "recurring";
    const [lead] = await context.db.select().from(leads).where(and(eq(leads.workspaceId, context.workspace!.id), eq(leads.id, body.leadId), isNull(leads.archivedAt))).limit(1);
    if (!lead) throw badRequest("jobber_recurring_lead_not_found");
    const [existingTag] = await context.db.select().from(leadTags).where(and(eq(leadTags.workspaceId, context.workspace!.id), eq(leadTags.leadId, lead.id), eq(leadTags.tag, tag))).limit(1);
    if (!existingTag) await context.db.insert(leadTags).values({ leadId: lead.id, tag, workspaceId: context.workspace!.id });
    let movedStageId: string | undefined;
    if (body.stageId && body.stageId !== lead.stageId) {
      const [stage] = await context.db.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, context.workspace!.id), eq(pipelineStages.id, body.stageId), isNull(pipelineStages.archivedAt))).limit(1);
      if (!stage || stage.pipelineId !== lead.pipelineId) throw badRequest("jobber_recurring_stage_not_found");
      await moveLead(context.db, lead.id, { stageId: stage.id }, { membershipId: context.workspace!.membership.id, scope: "workspace", userId: context.auth!.user.id, workspaceId: context.workspace!.id });
      movedStageId = stage.id;
    }
    return { leadId: lead.id, ok: true, stageId: movedStageId, tag };
  });

  router.add("GET", "/connectors/google/callback", async (context) => {
    const code = context.url.searchParams.get("code");
    const state = context.url.searchParams.get("state");
    if (!code || !state) { sendJson(context.response, 400, { error: "missing_params" }); return; }
    await handleOAuthCallback(context.db, "google", code, state, { googleClientId: context.env.googleClientId, googleClientSecret: context.env.googleClientSecret, googleRedirectUri: context.env.googleRedirectUri });
    context.response.writeHead(302, { location: "http://localhost:3001?connector=connected" });
    context.response.end();
  });

  router.add("GET", "/connectors/meta/callback", async (context) => {
    const code = context.url.searchParams.get("code");
    const state = context.url.searchParams.get("state");
    if (!code || !state) { sendJson(context.response, 400, { error: "missing_params" }); return; }
    await handleOAuthCallback(context.db, "meta", code, state, { metaAppId: context.env.metaAppId, metaAppSecret: context.env.metaAppSecret, metaRedirectUri: context.env.metaRedirectUri });
    context.response.writeHead(302, { location: "http://localhost:3001?connector=connected" });
    context.response.end();
  });

  router.add("GET", "/connectors/slack/callback", async (context) => {
    const code = context.url.searchParams.get("code");
    const state = context.url.searchParams.get("state");
    if (!code || !state) { sendJson(context.response, 400, { error: "missing_params" }); return; }
    const result = await handleOAuthCallback(context.db, "slack", code, state, { slackClientId: context.env.slackClientId, slackClientSecret: context.env.slackClientSecret, slackRedirectUri: context.env.slackRedirectUri, secretsEncryptionKey: context.env.secretsEncryptionKey });
    const redirectUrl = context.env.publicAppUrl ? `${context.env.publicAppUrl}?workspaceId=${encodeURIComponent(result.workspaceId)}&page=connectors&connector=connected` : "http://localhost:3001?page=connectors&connector=connected";
    context.response.writeHead(302, { location: redirectUrl });
    context.response.end();
  });

  router.add("GET", "/connectors/jobber/callback", async (context) => {
    const code = context.url.searchParams.get("code");
    const state = context.url.searchParams.get("state");
    if (!code || !state) { sendJson(context.response, 400, { error: "missing_params" }); return; }
    const result = await handleOAuthCallback(context.db, "jobber", code, state, { jobberClientId: context.env.jobberClientId, jobberClientSecret: context.env.jobberClientSecret, jobberRedirectUri: context.env.jobberRedirectUri, secretsEncryptionKey: context.env.secretsEncryptionKey });
    const redirectUrl = context.env.publicAppUrl ? `${context.env.publicAppUrl}?workspaceId=${encodeURIComponent(result.workspaceId)}&page=connectors&connector=connected` : "http://localhost:3001?page=connectors&connector=connected";
    context.response.writeHead(302, { location: redirectUrl });
    context.response.end();
  });
}

function emptyJobberReconciliationQueues() {
  return { clientsMissingCrmContact: [], completedJobsWithOpenCrmLead: [], existingCrmCardsWithJobberActivity: [], jobsMissingCrmLead: [], recurringClientSignals: [], serviceProgressLeads: [] };
}

async function getConnectedJobberConfig(database: typeof db, workspaceId: string) {
  const [config] = await database
    .select()
    .from(connectorConfigs)
    .where(and(eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.connectorKey, "jobber"), eq(connectorConfigs.status, "connected")))
    .orderBy(desc(connectorConfigs.updatedAt))
    .limit(1);
  return config;
}

async function loadContactProfiles(database: typeof db, workspaceId: string) {
  const crmContacts = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt)));
  const [crmContactEmails, crmContactPhones] = await Promise.all([
    database.select().from(contactEmails),
    database.select().from(contactPhones),
  ]);
  return buildContactProfiles(crmContacts, crmContactEmails, crmContactPhones);
}

async function matchCrmLeadForJob(database: typeof db, workspaceId: string, job: typeof jobberJobs.$inferSelect) {
  const [crmLeads, clientRows, crmLeadContactLinks] = await Promise.all([
    database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt))).limit(1000),
    database.select().from(jobberClients).where(and(eq(jobberClients.workspaceId, workspaceId), job.clientJobberId ? eq(jobberClients.jobberId, job.clientJobberId) : undefined)).limit(1),
    database.select().from(leadContactLinks),
  ]);
  const contactProfiles = await loadContactProfiles(database, workspaceId);
  const clientById = new Map(clientRows.map((client) => [client.jobberId, client]));
  const clientMatches = new Map<string, ReturnType<typeof matchCrmContact>>();
  for (const client of clientRows) clientMatches.set(client.jobberId, matchCrmContact(client, contactProfiles));
  return matchCrmLead(job, crmLeads, clientById, clientMatches, contactProfiles, buildLeadContactIds(crmLeads, crmLeadContactLinks));
}

async function resolveDefaultLeadTarget(database: typeof db, workspaceId: string) {
  const [pipeline] = await database.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt))).orderBy(desc(pipelines.isDefault), asc(pipelines.createdAt)).limit(1);
  if (!pipeline) throw badRequest("jobber_pipeline_required");
  const [stage] = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipeline.id), eq(pipelineStages.type, "open"), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order)).limit(1);
  if (!stage) throw badRequest("jobber_open_stage_required");
  return { pipelineId: pipeline.id, stageId: stage.id };
}

async function resolveWonStage(database: typeof db, workspaceId: string, pipelineId: string) {
  const [stage] = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipelineId), eq(pipelineStages.type, "won"), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order)).limit(1);
  if (!stage) throw badRequest("jobber_won_stage_required");
  return stage.id;
}

async function upsertJobberCrmLink(database: typeof db, input: { connectorConfigId: string; crmEntity: string; crmId: string; jobberEntity: string; jobberId: string; linkSource: string; workspaceId: string }) {
  await database.insert(jobberCrmLinks).values(input).onConflictDoUpdate({
    target: [jobberCrmLinks.connectorConfigId, jobberCrmLinks.jobberEntity, jobberCrmLinks.jobberId, jobberCrmLinks.crmEntity],
    set: { crmId: input.crmId, linkSource: input.linkSource, updatedAt: new Date() },
  });
}

function splitName(value?: string | null) {
  const parts = (value ?? "").trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] || undefined, lastName: parts.slice(1).join(" ") || undefined };
}

interface ContactProfile {
  contact: typeof contacts.$inferSelect;
  emails: string[];
  phones: string[];
}

function buildContactProfiles(crmContacts: Array<typeof contacts.$inferSelect>, crmContactEmails: Array<typeof contactEmails.$inferSelect>, crmContactPhones: Array<typeof contactPhones.$inferSelect>) {
  const contactIds = new Set(crmContacts.map((contact) => contact.id));
  return crmContacts.map((contact) => ({
    contact,
    emails: [contact.primaryEmail, ...crmContactEmails.filter((email) => email.contactId === contact.id && contactIds.has(email.contactId)).map((email) => email.email)].map(normalizeEmail).filter(Boolean),
    phones: [contact.primaryPhone, ...crmContactPhones.filter((phone) => phone.contactId === contact.id && contactIds.has(phone.contactId)).map((phone) => phone.phone)].map(normalizePhone).filter(Boolean),
  }));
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
  const name = normalizeText(jobberClient.name);
  for (const profile of contactProfiles) {
    if (emails.some((email) => profile.emails.includes(email))) return { confidence: 98, contact: profile.contact, strategy: "email" };
    if (phones.some((phone) => profile.phones.some((candidate) => phoneMatch(candidate, phone)))) return { confidence: 94, contact: profile.contact, strategy: "phone" };
  }
  for (const profile of contactProfiles) {
    if (name && normalizeText(profile.contact.fullName) === name) return { confidence: 70, contact: profile.contact, strategy: "name" };
  }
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
  return match.strategy === "linked" || match.strategy === "email" || match.strategy === "phone";
}

function matchCrmLead(
  jobberJob: typeof jobberJobs.$inferSelect,
  crmLeads: Array<typeof leads.$inferSelect>,
  clientById: Map<string, typeof jobberClients.$inferSelect>,
  clientMatches: Map<string, ReturnType<typeof matchCrmContact>>,
  contactProfiles: ContactProfile[],
  leadContactIds: Map<string, Set<string>>,
) {
  const client = jobberJob.clientJobberId ? clientById.get(jobberJob.clientJobberId) : undefined;
  const clientMatch = client ? clientMatches.get(client.jobberId) ?? matchCrmContact(client, contactProfiles) : undefined;
  if (clientMatch?.contact && isStrongContactMatch(clientMatch)) {
    for (const lead of crmLeads) {
      if (leadContactIds.get(lead.id)?.has(clientMatch.contact.id)) return { confidence: 96, lead, strategy: `contact ${clientMatch.strategy}` };
    }
  }
  const candidates = [jobberJob.jobNumber, jobberJob.title, jobberJob.clientName].map(normalizeText).filter(Boolean);
  if (candidates.length === 0) return undefined;
  for (const lead of crmLeads) {
    const title = normalizeText(lead.title);
    const description = normalizeText(lead.description);
    const haystack = `${title} ${description}`.trim();
    if (jobberJob.jobNumber && haystack.includes(normalizeText(jobberJob.jobNumber))) return { confidence: 92, lead, strategy: "job number" };
    if (jobberJob.title && title === normalizeText(jobberJob.title)) return { confidence: 82, lead, strategy: "title" };
    if (candidates.some((candidate) => candidate.length >= 4 && haystack.includes(candidate))) return { confidence: 62, lead, strategy: "text" };
  }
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
  if (clientMatch?.contact && isStrongContactMatch(clientMatch)) {
    for (const lead of crmLeads) {
      if (leadContactIds.get(lead.id)?.has(clientMatch.contact.id)) return { confidence: 94, lead, strategy: `visit contact ${clientMatch.strategy}` };
    }
  }
  const candidates = [visit.jobNumber, visit.title, visit.clientName].map(normalizeText).filter(Boolean);
  for (const lead of crmLeads) {
    const haystack = `${normalizeText(lead.title)} ${normalizeText(lead.description)}`.trim();
    if (visit.jobNumber && haystack.includes(normalizeText(visit.jobNumber))) return { confidence: 90, lead, strategy: "visit job number" };
    if (visit.title && normalizeText(visit.title) === normalizeText(lead.title)) return { confidence: 80, lead, strategy: "visit title" };
    if (candidates.some((candidate) => candidate.length >= 4 && haystack.includes(candidate))) return { confidence: 60, lead, strategy: "visit text" };
  }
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
    const dates = jobs.map(jobActivityDate).filter((date): date is Date => Boolean(date)).sort((a, b) => a.getTime() - b.getTime());
    if (dates.length < 2) continue;
    const recentCutoff = Date.now() - 180 * 24 * 60 * 60 * 1000;
    const recentDates = dates.filter((date) => date.getTime() >= recentCutoff);
    if (recentDates.length < 2) continue;
    const avgDays = averageGapDays(recentDates);
    if (avgDays > 70) continue;
    const lead = leadById.get(leadId)!;
    const alreadyTagged = crmLeadTags.some((tag) => tag.leadId === leadId && tag.tag.toLowerCase() === recurringTag.toLowerCase());
    const alreadyInStage = recurringStage ? lead.stageId === recurringStage.id : false;
    if (alreadyTagged && (!recurringStage || alreadyInStage)) continue;
    signals.push({ avgDays, crmLead: lead, jobCount: recentDates.length, lastJobAt: recentDates[recentDates.length - 1]!.toISOString(), recurringTag, targetStage: recurringStage });
  }
  return signals.sort((a, b) => b.jobCount - a.jobCount || a.avgDays - b.avgDays).slice(0, 50);
}

function jobActivityDate(job: typeof jobberJobs.$inferSelect) {
  return job.completedAt ?? job.startAt ?? job.jobberUpdatedAt ?? job.jobberCreatedAt ?? undefined;
}

function averageGapDays(dates: Date[]) {
  if (dates.length < 2) return Number.POSITIVE_INFINITY;
  let total = 0;
  for (let index = 1; index < dates.length; index += 1) total += dates[index]!.getTime() - dates[index - 1]!.getTime();
  return Math.round(total / (dates.length - 1) / (24 * 60 * 60 * 1000));
}

function isCompletedJobberJob(jobberJob: typeof jobberJobs.$inferSelect) {
  const status = normalizeText(jobberJob.jobStatus);
  return Boolean(jobberJob.completedAt) || status.includes("complete") || status.includes("closed") || status.includes("done");
}

function isCompletedJobberVisit(visit: typeof jobberVisits.$inferSelect) {
  const status = normalizeText(visit.visitStatus);
  return Boolean(visit.completedAt) || normalizeText(visit.isComplete) === "true" || status.includes("complete") || status.includes("done");
}

function reconciliationReason(parts: string[]) {
  const values = parts.filter(Boolean);
  return values.length ? `No CRM match by ${values.join(", ")}.` : "No usable matching fields imported from Jobber.";
}

function normalizeEmail(value?: string | null) {
  return (value ?? "").trim().toLowerCase();
}

function normalizePhone(value?: string | null) {
  return (value ?? "").replace(/\D/g, "");
}

function phoneMatch(left: string, right: string) {
  if (!left || !right) return false;
  const leftKeys = phoneMatchKeys(left);
  const rightKeys = phoneMatchKeys(right);
  return leftKeys.some((key) => rightKeys.includes(key));
}

function phoneMatchKeys(value: string) {
  const digits = normalizePhone(value);
  const keys = new Set<string>();
  if (digits.length === 10) keys.add(digits);
  if (digits.length === 11) keys.add(digits);
  if (digits.startsWith("55") && digits.length >= 12) keys.add(digits.slice(2));
  if (digits.startsWith("1") && digits.length === 11) keys.add(digits.slice(1));
  if (digits.length >= 12) keys.add(digits);
  return [...keys].filter((key) => key.length >= 10);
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

function numericText(value?: string | null) {
  if (!value) return undefined;
  const normalized = value.replace(/[^0-9.-]/g, "");
  return normalized && Number.isFinite(Number(normalized)) ? normalized : undefined;
}
