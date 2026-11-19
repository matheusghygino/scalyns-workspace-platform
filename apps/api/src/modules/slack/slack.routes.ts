import { connectorConfigs, leads, pipelineStages, workspaceMemberships, type db } from "@scalyns/db";
import { and, asc, eq, isNull, sql } from "drizzle-orm";

import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, readRawBody, type Router } from "../../shared/http/router.js";
import { badRequest, forbidden } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { getConnectorConfig, readSlackSigningSecret } from "../connectors/connector.service.js";
import { createContact, listContacts } from "../contacts/contacts.service.js";
import { createLead } from "../pipelines/pipeline.service.js";
import { parseSlackLeadFields } from "./slack.parser.js";
import { getSlackBotToken, listSlackChannels, findSlackInstallByTeam, postSlackMessage, verifySlackSignature } from "./slack.service.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";

interface SlackEventPayload {
  challenge?: string;
  event?: {
    bot_id?: string;
    channel?: string;
    subtype?: string;
    text?: string;
    ts?: string;
    type?: string;
    user?: string;
  };
  team_id?: string;
  type?: string;
}

export function registerSlackRoutes(router: Router): void {
  router.add("GET", "/connectors/slack/configs/:id/channels", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const config = await getConnectorConfig(context.db, context.workspace!.id, context.params.id!);
    if (config.connectorKey !== "slack") throw badRequest("not_slack_connector");
    const token = await getSlackBotToken(context.db, config.id, context.env.secretsEncryptionKey);
    return { channels: await listSlackChannels({ token }) };
  });

  router.add("POST", "/connectors/slack/configs/:id/test-message", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const config = await getConnectorConfig(context.db, context.workspace!.id, context.params.id!);
    if (config.connectorKey !== "slack") throw badRequest("not_slack_connector");
    const body = await readJson(context.request) as { channelId?: string; text?: string };
    if (!body.channelId) throw badRequest("slack_channel_required");
    const token = await getSlackBotToken(context.db, config.id, context.env.secretsEncryptionKey);
    const result = await postSlackMessage({ channelId: body.channelId, text: body.text || "Scalyns CRM Slack integration test.", token });
    return { ok: true, ts: result.ts };
  });

  router.add("POST", "/connectors/slack/events", async (context) => {
    const rawBody = await readRawBody(context.request, context.env.maxJsonBodyBytes);
    const verifiedSignature = await verifySlackEventSignature(context.db, {
      rawBody,
      signature: context.request.headers["x-slack-signature"]?.toString(),
      signingSecret: context.env.slackSigningSecret,
      secretsEncryptionKey: context.env.secretsEncryptionKey,
      timestamp: context.request.headers["x-slack-request-timestamp"]?.toString(),
    });

    const payload = JSON.parse(rawBody) as SlackEventPayload;
    if (payload.type === "url_verification") {
      context.response.writeHead(200, { "content-type": "text/plain" });
      context.response.end(payload.challenge ?? "");
      return;
    }
    if (payload.type !== "event_callback" || !payload.team_id || !payload.event) {
      console.log("[slack] ignored event", { hasEvent: Boolean(payload.event), teamId: payload.team_id, type: payload.type });
      return { ok: true, ignored: true };
    }

    const event = payload.event;
    if (event.type !== "message" || event.subtype || event.bot_id || !event.text || !event.channel) {
      console.log("[slack] ignored message", {
        botId: event.bot_id,
        channel: event.channel,
        hasText: Boolean(event.text),
        subtype: event.subtype,
        type: event.type,
      });
      return { ok: true, ignored: true };
    }

    const install = await findSlackInstallByTeam(context.db, payload.team_id);
    if (!install) throw forbidden("slack_install_not_found");
    // A signature from another workspace's custom Slack app cannot authorize this installation.
    const usesEnvironmentSecret = !readSlackSigningSecret(install.config.config, context.env.secretsEncryptionKey);
    if (!verifiedSignature.connectionIds.has(install.config.id) && !(verifiedSignature.environment && usesEnvironmentSecret)) throw forbidden("slack_signature_install_mismatch");
    await assertIntegrationUse(context.db, install.config.workspaceId, install.config.id, "slack.receive");
    const inboundConfig = install.settings.crm.inboundLeads;
    if (!inboundConfig.enabled) {
      console.log("[slack] ignored disabled inbound", { channel: event.channel, teamId: payload.team_id });
      return { ok: true, ignored: true };
    }
    if (inboundConfig.channelId && inboundConfig.channelId !== event.channel) {
      console.log("[slack] ignored channel mismatch", { configuredChannel: inboundConfig.channelId, eventChannel: event.channel, teamId: payload.team_id });
      return { ok: true, ignored: true };
    }
    if (!inboundConfig.pipelineId) throw badRequest("slack_sales_pipeline_required");

    const parsed = parseSlackLeadFields(event.text, inboundConfig.fieldMappings, inboundConfig.fieldLabels);
    if (!parsed) {
      console.log("[slack] ignored unparsable lead", { channel: event.channel, labels: inboundConfig.fieldLabels, teamId: payload.team_id });
      return { ok: true, ignored: true };
    }

    const actor = await resolveSlackActor(context.db, {
      defaultOwnerMembershipId: inboundConfig.ownerMembershipId,
      workspaceId: install.config.workspaceId,
    });
    const stageId = inboundConfig.stageId ?? await resolveFirstOpenStage(context.db, install.config.workspaceId, inboundConfig.pipelineId);
    const mapped = buildSlackLeadInput(parsed.values, event.text);
    const contactId = await findOrCreateSlackContact(context.db, {
      actor,
      contact: mapped.contact,
      slack: { channel: event.channel, messageTs: event.ts, teamId: payload.team_id, user: event.user },
      workspaceId: install.config.workspaceId,
    });
    const existingLeadId = event.ts ? await findLeadBySlackMessage(context.db, install.config.workspaceId, event.ts) : null;
    if (existingLeadId) return { leadId: existingLeadId, ok: true, duplicate: true };

    const created = await createLead(context.db, {
      contactLinks: contactId ? [{ contactId, role: "primary" }] : [],
      customFields: {
        ...mapped.lead.customFields,
        slackChannelId: event.channel,
        slackMessageTs: event.ts,
        slackTeamId: payload.team_id,
        slackUserId: event.user,
        slackRawFields: parsed.fields,
      },
      description: mapped.lead.description || `Created from Slack.\n\nOriginal message:\n${event.text}`,
      pipelineId: inboundConfig.pipelineId,
      primaryContactId: contactId,
      source: mapped.lead.source || "Slack",
      stageId,
      tags: ["source:slack", ...mapped.lead.tags],
      title: mapped.lead.title || mapped.contact.fullName || "Slack lead",
      valueAmount: mapped.lead.valueAmount,
      valueCurrency: mapped.lead.valueCurrency,
    }, actor);

    await createAuditLog(context.db, {
      action: "slack.lead_created",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      metadata: { channel: event.channel, messageTs: event.ts, teamId: payload.team_id, user: event.user },
      resourceId: created.lead.id,
      resourceType: "lead",
      workspaceId: install.config.workspaceId,
    });

    if (inboundConfig.sendConfirmation && event.channel) {
      const token = await getSlackBotToken(context.db, install.config.id, context.env.secretsEncryptionKey);
      await postSlackMessage({ channelId: event.channel, text: `Lead criado no Scalyns CRM: ${created.lead.title}`, token }).catch((error) =>
        createAuditLog(context.db, {
          action: "slack.lead_created_confirmation_failed",
          actorMembershipId: actor.membershipId,
          actorUserId: actor.userId,
          metadata: { error: error instanceof Error ? error.message : "slack_confirmation_failed", leadId: created.lead.id },
          resourceId: created.lead.id,
          resourceType: "lead",
          workspaceId: install.config.workspaceId,
        }),
      );
    }

    return { leadId: created.lead.id, ok: true };
  });
}

async function verifySlackEventSignature(database: typeof db, input: { rawBody: string; secretsEncryptionKey?: string; signingSecret?: string; signature?: string; timestamp?: string }) {
  const sources: Array<{ connectionId: string | null; secret: string }> = [];
  if (input.signingSecret) sources.push({ connectionId: null, secret: input.signingSecret });
  const configs = await database.select().from(connectorConfigs).where(eq(connectorConfigs.connectorKey, "slack"));
  for (const config of configs) {
    try {
      const secret = readSlackSigningSecret(config.config, input.secretsEncryptionKey);
      if (secret) sources.push({ connectionId: config.id, secret });
    } catch { /* A broken credential in another installation cannot authorize or break this one. */ }
  }
  const verified = { connectionIds: new Set<string>(), environment: false };
  let lastError: unknown;
  for (const source of sources) {
    try {
      verifySlackSignature({ rawBody: input.rawBody, signature: input.signature, signingSecret: source.secret, timestamp: input.timestamp });
      if (source.connectionId) verified.connectionIds.add(source.connectionId);
      else verified.environment = true;
    } catch (error) {
      lastError = error;
    }
  }
  if (verified.environment || verified.connectionIds.size) return verified;
  if (lastError) throw lastError;
  verifySlackSignature({ rawBody: input.rawBody, signature: input.signature, signingSecret: undefined, timestamp: input.timestamp });
  throw forbidden("slack_signature_required");
}

async function findLeadBySlackMessage(database: typeof db, workspaceId: string, messageTs: string) {
  const [existing] = await database
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt), sql`${leads.customFields}->>'slackMessageTs' = ${messageTs}`))
    .limit(1);
  return existing?.id ?? null;
}

async function resolveSlackActor(database: typeof db, input: { defaultOwnerMembershipId?: string; workspaceId: string }) {
  if (input.defaultOwnerMembershipId) {
    const [membership] = await database
      .select()
      .from(workspaceMemberships)
      .where(and(eq(workspaceMemberships.id, input.defaultOwnerMembershipId), eq(workspaceMemberships.workspaceId, input.workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)))
      .limit(1);
    if (membership) return { membershipId: membership.id, userId: membership.userId, workspaceId: input.workspaceId };
  }

  const [fallback] = await database
    .select()
    .from(workspaceMemberships)
    .where(and(eq(workspaceMemberships.workspaceId, input.workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)))
    .orderBy(asc(workspaceMemberships.createdAt))
    .limit(1);
  if (!fallback) throw forbidden("slack_default_owner_not_found");
  return { membershipId: fallback.id, userId: fallback.userId, workspaceId: input.workspaceId };
}

async function resolveFirstOpenStage(database: typeof db, workspaceId: string, pipelineId: string) {
  const [stage] = await database
    .select()
    .from(pipelineStages)
    .where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipelineId), eq(pipelineStages.type, "open"), isNull(pipelineStages.archivedAt)))
    .orderBy(asc(pipelineStages.order))
    .limit(1);
  if (!stage) throw badRequest("slack_sales_stage_not_found");
  return stage.id;
}

async function findOrCreateSlackContact(
  database: typeof db,
  input: {
    actor: { membershipId: string; userId: string; workspaceId: string };
    contact: SlackContactInput;
    slack: { channel?: string; messageTs?: string; teamId?: string; user?: string };
    workspaceId: string;
  },
) {
  const contact = input.contact;
  const hasAddress = Boolean(contact.address.street || contact.address.city || contact.address.state || contact.address.country || contact.address.postalCode);
  if (!contact.fullName || (!contact.email && !contact.phone && !hasAddress)) return undefined;

  const existingId = await findExistingSlackContact(database, input.actor, contact);
  if (existingId) return existingId;

  const created = await createContact(database, {
    addresses: hasAddress ? [{ ...contact.address, isPrimary: true, label: "slack" }] : [],
    customFields: {
      ...contact.customFields,
      slackChannelId: input.slack.channel,
      slackMessageTs: input.slack.messageTs,
      slackTeamId: input.slack.teamId,
      slackUserId: input.slack.user,
    },
    emails: contact.email ? [{ email: contact.email, isPrimary: true, label: "slack" }] : [],
    firstName: splitName(contact.fullName).firstName,
    forced: true,
    fullName: contact.fullName,
    lastName: splitName(contact.fullName).lastName,
    phones: contact.phone ? [{ isPrimary: true, label: "slack", phone: contact.phone }] : [],
    primaryEmail: contact.email || undefined,
    primaryPhone: contact.phone || undefined,
    tags: ["source:slack"],
    type: "person",
  }, input.actor);
  const createdContact = "contact" in created ? created.contact : undefined;
  if (!createdContact) throw badRequest("slack_contact_create_failed");
  return createdContact.id;
}

interface SlackContactInput {
  address: { city?: string; country?: string; postalCode?: string; state?: string; street?: string };
  customFields: Record<string, unknown>;
  email?: string;
  fullName?: string;
  phone?: string;
}

function buildSlackLeadInput(values: Record<string, string>, originalText: string) {
  const lead = { customFields: {} as Record<string, unknown>, description: "", source: "", tags: [] as string[], title: "", valueAmount: "", valueCurrency: "" };
  const contact: SlackContactInput = { address: {}, customFields: {} };

  for (const [target, value] of Object.entries(values)) {
    if (!value.trim()) continue;
    if (target === "lead.title") lead.title = value;
    else if (target === "lead.description") lead.description = value;
    else if (target === "lead.source") lead.source = value;
    else if (target === "lead.valueAmount") lead.valueAmount = value;
    else if (target === "lead.valueCurrency") lead.valueCurrency = value;
    else if (target === "lead.tags") lead.tags = splitSlackList(value);
    else if (target.startsWith("lead.customFields.")) lead.customFields[target.slice("lead.customFields.".length)] = value;
    else if (target === "contact.fullName") contact.fullName = value;
    else if (target === "contact.email") contact.email = normalizeEmail(value);
    else if (target === "contact.phone") contact.phone = normalizeSlackText(value);
    else if (target === "contact.address.street") contact.address.street = value;
    else if (target === "contact.address.city") contact.address.city = value;
    else if (target === "contact.address.state") contact.address.state = value;
    else if (target === "contact.address.country") contact.address.country = value;
    else if (target === "contact.address.postalCode") contact.address.postalCode = value;
    else if (target.startsWith("contact.customFields.")) contact.customFields[target.slice("contact.customFields.".length)] = value;
  }

  if (!lead.title && contact.fullName) lead.title = contact.fullName;
  if (!lead.description) lead.description = `Created from Slack.\n\nOriginal message:\n${originalText}`;
  return { contact, lead };
}

async function findExistingSlackContact(database: typeof db, actor: { membershipId: string; workspaceId: string }, contact: SlackContactInput) {
  const searches = [contact.email, contact.phone, contact.fullName].filter((value): value is string => Boolean(value));
  for (const search of searches) {
    const matches = await listContacts(database, { filters: { limit: 25, page: 1, search, type: "person" }, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId });
    const existing = matches.find((item) => {
      if (contact.email && item.contact.primaryEmail?.toLowerCase() === contact.email.toLowerCase()) return true;
      if (contact.phone && normalizePhone(item.contact.primaryPhone) === normalizePhone(contact.phone)) return true;
      if (contact.fullName && normalizeText(item.contact.fullName) === normalizeText(contact.fullName)) return true;
      return false;
    });
    if (existing) return existing.contact.id;
  }
  return undefined;
}

function splitSlackList(value: string) {
  return value.split(/[;,|]/).map((item) => item.trim()).filter(Boolean);
}

function splitName(value?: string) {
  const parts = (value ?? "").trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] || undefined, lastName: parts.slice(1).join(" ") || undefined };
}

function normalizeEmail(value: string) {
  const email = normalizeSlackText(value).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase();
  return email;
}

function normalizeSlackText(value: string) {
  return value.trim().replace(/<mailto:([^|>]+)\|([^>]+)>/gi, "$2").replace(/<tel:([^|>]+)\|([^>]+)>/gi, "$2").replace(/<[^|>]+\|([^>]+)>/g, "$1").trim();
}

function normalizePhone(value?: string | null) {
  return (value ?? "").replace(/\D/g, "");
}

function normalizeText(value?: string | null) {
  return (value ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
}
