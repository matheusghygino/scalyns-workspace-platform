import { createHmac, timingSafeEqual } from "node:crypto";

import { connectorConfigs, oauthTokens, type db } from "@scalyns/db";
import { and, desc, eq } from "drizzle-orm";

import { decryptSecret } from "../../shared/crypto/secrets.js";
import { badRequest, forbidden } from "../../shared/http/errors.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";

export interface SlackConnectorConfig {
  crm: {
    inboundLeads: {
      channelId?: string;
      enabled: boolean;
      fieldMappings: Array<{ label: string; target: string }>;
      fieldLabels: {
        address: string;
        name: string;
        phone: string;
      };
      ownerMembershipId?: string;
      pipelineId?: string;
      sendConfirmation: boolean;
      stageId?: string;
    };
    leadWonNotification: {
      channelId?: string;
      enabled: boolean;
      messageTemplate?: string;
    };
  };
  defaultOwnerMembershipId?: string;
  inboundChannelId?: string;
  salesPipelineId?: string;
  salesStageId?: string;
  slackBotUserId?: string;
  slackTeamId?: string;
  slackTeamName?: string;
  wonChannelId?: string;
}

export interface SlackInstall {
  config: typeof connectorConfigs.$inferSelect;
  settings: SlackConnectorConfig;
}

export function verifySlackSignature(input: { rawBody: string; signingSecret?: string; timestamp?: string; signature?: string }) {
  if (!input.signingSecret) throw forbidden("slack_signing_secret_not_configured");
  if (!input.timestamp || !input.signature) throw forbidden("slack_signature_required");

  const timestampSeconds = Number(input.timestamp);
  if (!Number.isFinite(timestampSeconds)) throw forbidden("slack_timestamp_invalid");
  if (Math.abs(Date.now() / 1000 - timestampSeconds) > 60 * 5) throw forbidden("slack_timestamp_expired");

  const base = `v0:${input.timestamp}:${input.rawBody}`;
  const expected = `v0=${createHmac("sha256", input.signingSecret).update(base).digest("hex")}`;
  const actualBuffer = Buffer.from(input.signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) {
    throw forbidden("slack_signature_invalid");
  }
}

export async function findSlackInstallByTeam(database: typeof db, teamId: string): Promise<SlackInstall | null> {
  const configs = await database
    .select()
    .from(connectorConfigs)
    .where(and(eq(connectorConfigs.connectorKey, "slack"), eq(connectorConfigs.status, "connected"), eq(connectorConfigs.enabled, true)))
    .orderBy(desc(connectorConfigs.updatedAt));

  for (const config of configs) {
    const settings = readSlackConfig(config.config);
    if (settings.slackTeamId === teamId) return { config, settings };
  }

  return null;
}

export async function listConnectedSlackInstalls(database: typeof db, workspaceId: string): Promise<SlackInstall[]> {
  const configs = await database
    .select()
    .from(connectorConfigs)
    .where(and(eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.connectorKey, "slack"), eq(connectorConfigs.status, "connected"), eq(connectorConfigs.enabled, true)))
    .orderBy(desc(connectorConfigs.updatedAt));

  return configs.map((config) => ({ config, settings: readSlackConfig(config.config) }));
}

export async function getSlackBotToken(database: typeof db, connectorConfigId: string, secretsEncryptionKey?: string) {
  const [connection] = await database.select({ workspaceId: connectorConfigs.workspaceId }).from(connectorConfigs).where(eq(connectorConfigs.id, connectorConfigId)).limit(1);
  if (!connection) throw badRequest("slack_install_not_found");
  await assertIntegrationUse(database, connection.workspaceId, connectorConfigId, "slack.notify");
  const [token] = await database
    .select()
    .from(oauthTokens)
    .where(and(eq(oauthTokens.provider, "slack"), eq(oauthTokens.connectorConfigId, connectorConfigId)))
    .orderBy(desc(oauthTokens.createdAt))
    .limit(1);

  const accessToken = decryptSecret(token?.accessToken, secretsEncryptionKey);
  if (!accessToken) throw badRequest("slack_token_not_found");
  return accessToken;
}

export async function postSlackMessage(input: { channelId: string; text: string; token: string }) {
  const response = await fetch("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: {
      authorization: `Bearer ${input.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ channel: input.channelId, text: input.text }),
  });
  const payload = await response.json() as { error?: string; ok?: boolean; ts?: string };
  if (!payload.ok) throw new Error(payload.error ?? "slack_post_failed");
  return payload;
}

export async function listSlackChannels(input: { token: string }) {
  const channels: Array<{ id: string; isPrivate: boolean; name: string }> = [];
  let cursor = "";

  do {
    const url = new URL("https://slack.com/api/conversations.list");
    url.searchParams.set("exclude_archived", "true");
    url.searchParams.set("limit", "200");
    url.searchParams.set("types", "public_channel,private_channel");
    if (cursor) url.searchParams.set("cursor", cursor);

    const response = await fetch(url, { headers: { authorization: `Bearer ${input.token}` } });
    const payload = await response.json() as { channels?: Array<{ id?: string; is_private?: boolean; name?: string }>; error?: string; ok?: boolean; response_metadata?: { next_cursor?: string } };
    if (!payload.ok) throw new Error(payload.error ?? "slack_channels_failed");

    for (const channel of payload.channels ?? []) {
      if (channel.id && channel.name) channels.push({ id: channel.id, isPrivate: Boolean(channel.is_private), name: channel.name });
    }
    cursor = payload.response_metadata?.next_cursor ?? "";
  } while (cursor);

  return channels.sort((a, b) => a.name.localeCompare(b.name));
}

function readSlackConfig(value: Record<string, unknown>): SlackConnectorConfig {
  const crm = objectValue(value.crm);
  const inboundLeads = objectValue(crm.inboundLeads);
  const leadWonNotification = objectValue(crm.leadWonNotification);
  const legacyInboundChannelId = stringValue(value.inboundChannelId);
  const legacySalesPipelineId = stringValue(value.salesPipelineId);
  const legacySalesStageId = stringValue(value.salesStageId);
  const legacyOwnerMembershipId = stringValue(value.defaultOwnerMembershipId);
  const legacyWonChannelId = stringValue(value.wonChannelId);

  return {
    crm: {
      inboundLeads: {
        channelId: stringValue(inboundLeads.channelId) ?? legacyInboundChannelId,
        enabled: booleanValue(inboundLeads.enabled) ?? Boolean(legacySalesPipelineId),
        fieldLabels: {
          address: stringValue(objectValue(inboundLeads.fieldLabels).address) ?? "endereco",
          name: stringValue(objectValue(inboundLeads.fieldLabels).name) ?? "nome",
          phone: stringValue(objectValue(inboundLeads.fieldLabels).phone) ?? "numero",
        },
        fieldMappings: arrayValue(inboundLeads.fieldMappings).map((item) => ({
          label: stringValue(objectValue(item).label) ?? "",
          target: stringValue(objectValue(item).target) ?? "",
        })).filter((item) => item.label && item.target),
        ownerMembershipId: stringValue(inboundLeads.ownerMembershipId) ?? legacyOwnerMembershipId,
        pipelineId: stringValue(inboundLeads.pipelineId) ?? legacySalesPipelineId,
        sendConfirmation: booleanValue(inboundLeads.sendConfirmation) ?? false,
        stageId: stringValue(inboundLeads.stageId) ?? legacySalesStageId,
      },
      leadWonNotification: {
        channelId: stringValue(leadWonNotification.channelId) ?? legacyWonChannelId,
        enabled: booleanValue(leadWonNotification.enabled) ?? Boolean(legacyWonChannelId),
        messageTemplate: stringValue(leadWonNotification.messageTemplate),
      },
    },
    defaultOwnerMembershipId: stringValue(value.defaultOwnerMembershipId),
    inboundChannelId: stringValue(value.inboundChannelId),
    salesPipelineId: stringValue(value.salesPipelineId),
    salesStageId: stringValue(value.salesStageId),
    slackBotUserId: stringValue(value.slackBotUserId),
    slackTeamId: stringValue(value.slackTeamId),
    slackTeamName: stringValue(value.slackTeamName),
    wonChannelId: stringValue(value.wonChannelId),
  };
}

function booleanValue(value: unknown) {
  return typeof value === "boolean" ? value : undefined;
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
