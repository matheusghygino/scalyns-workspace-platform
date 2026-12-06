import { connectorConfigs, pipelineStages, workspaceMemberships, type db } from "@scalyns/db";
import { and, asc, eq, isNull } from "drizzle-orm";

import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, readRawBody, type Router } from "../../shared/http/router.js";
import { badRequest, forbidden } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { getConnectorConfig, readSlackSigningSecret } from "../connectors/connector.service.js";
import { parseSlackLeadFields } from "./slack.parser.js";
import { getSlackBotToken, listSlackChannels, findSlackInstallByTeam, postSlackMessage, verifySlackSignature } from "./slack.service.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { recordReconciliationEvent } from "../reconciliation/reconciliation.events.js";
import { ensureReconciliationConfig } from "../reconciliation/reconciliation.service.js";

interface SlackEventPayload {
  challenge?: string;
  event_id?: string;
  event_time?: number;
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
    await ensureReconciliationConfig(context.db, install.config.workspaceId);
    const externalEventId = payload.event_id ?? `slack:${payload.team_id}:${event.channel}:${event.ts ?? event.text}`;
    const occurredAt = payload.event_time ? new Date(payload.event_time * 1000) : new Date();
    const receipt = await recordReconciliationEvent(context.db, {
      workspaceId: install.config.workspaceId,
      connectorConfigId: install.config.id,
      provider: "slack",
      externalEventId,
      eventType: "slack.inbound_message",
      entityType: "communication",
      externalEntityId: event.ts ?? externalEventId,
      sourceVersion: event.ts ?? null,
      occurredAt,
      payload: {
        teamId: payload.team_id,
        channelId: event.channel,
        messageTs: event.ts,
        userId: event.user,
        text: event.text,
        rawFields: parsed.fields,
        contact: mapped.contact,
        lead: mapped.lead,
        pipelineId: inboundConfig.pipelineId,
        stageId,
        ownerMembershipId: actor.membershipId,
        sendConfirmation: inboundConfig.sendConfirmation,
      },
    });
    await createAuditLog(context.db, {
      action: receipt.duplicate ? "slack.event_duplicate" : "slack.event_queued",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      metadata: { channel: event.channel, messageTs: event.ts, teamId: payload.team_id, user: event.user, eventId: externalEventId, duplicate: receipt.duplicate },
      resourceId: receipt.event.id,
      resourceType: "reconciliation_event",
      workspaceId: install.config.workspaceId,
    });
    return { ok: true, queued: true, duplicate: receipt.duplicate, eventId: receipt.event.id };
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

function splitSlackList(value: string) {
  return value.split(/[;,|]/).map((item) => item.trim()).filter(Boolean);
}

function normalizeEmail(value: string) {
  const email = normalizeSlackText(value).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase();
  return email;
}

function normalizeSlackText(value: string) {
  return value.trim().replace(/<mailto:([^|>]+)\|([^>]+)>/gi, "$2").replace(/<tel:([^|>]+)\|([^>]+)>/gi, "$2").replace(/<[^|>]+\|([^>]+)>/g, "$1").trim();
}
