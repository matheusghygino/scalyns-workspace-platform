import { createHash } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { communicationCalls, communicationChannels, communicationConversations, communicationMessages, type db } from "@scalyns/db";
import type { AiRuleConfig, AiSource } from "@scalyns/api-contracts";
import { z } from "zod";
import { badRequest, notFound } from "../../shared/http/errors.js";
import { readQuoApiKey } from "../connectors/connector.service.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { AiProviderError } from "./openai.provider.js";

function stable(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stable(item)]));
  return value;
}
export function aiHash(value: unknown) { return createHash("sha256").update(JSON.stringify(stable(value))).digest("hex"); }
export function aiLeadHash(lead: { id: string; pipelineId: string; stageId: string; status: string; updatedAt: Date; customFields: Record<string, unknown>; description: string | null; ownerMembershipId: string | null }) {
  return aiHash({ id: lead.id, pipelineId: lead.pipelineId, stageId: lead.stageId, status: lead.status, updatedAt: lead.updatedAt, customFields: lead.customFields, description: lead.description, ownerMembershipId: lead.ownerMembershipId });
}

export async function localAiCommunication(database: typeof db, input: { workspaceId: string; conversationId: string; leadId: string; sourceConnectionId: string; config: AiRuleConfig; since: Date; until?: Date }) {
  const [conversation] = await database.select().from(communicationConversations).where(and(eq(communicationConversations.workspaceId, input.workspaceId), eq(communicationConversations.id, input.conversationId), eq(communicationConversations.provider, "quo"), isNull(communicationConversations.archivedAt))).limit(1);
  if (!conversation || conversation.connectorConfigId !== input.sourceConnectionId || conversation.leadId !== input.leadId) throw notFound("ai_conversation_not_linked");
  if (conversation.leadLinkSource !== "manual") throw badRequest("ai_conversation_binding_required");
  if (!conversation.channelId || !input.config.channelIds.includes(conversation.channelId)) throw badRequest("ai_channel_not_authorized");
  const [channel] = await database.select().from(communicationChannels).where(and(eq(communicationChannels.id, conversation.channelId), eq(communicationChannels.workspaceId, input.workspaceId), eq(communicationChannels.connectorConfigId, input.sourceConnectionId), eq(communicationChannels.provider, "quo"), isNull(communicationChannels.archivedAt))).limit(1);
  if (!channel) throw notFound("communication_channel_not_found");
  const conditions = [eq(communicationMessages.workspaceId, input.workspaceId), eq(communicationMessages.conversationId, conversation.id), eq(communicationMessages.connectorConfigId, input.sourceConnectionId), eq(communicationMessages.channelId, channel.id), eq(communicationMessages.provider, "quo")];
  const messageWindow = and(sql`coalesce(${communicationMessages.sentAt}, ${communicationMessages.receivedAt}, ${communicationMessages.createdAt}) >= ${input.since}`, input.until ? sql`coalesce(${communicationMessages.sentAt}, ${communicationMessages.receivedAt}, ${communicationMessages.createdAt}) < ${input.until}` : undefined);
  const messages = input.config.sources.includes("sms") ? await database.select().from(communicationMessages).where(and(...conditions, messageWindow)).orderBy(desc(communicationMessages.createdAt), desc(communicationMessages.id)).limit(61) : [];
  const callWindow = and(sql`coalesce(${communicationCalls.startedAt}, ${communicationCalls.createdAt}) >= ${input.since}`, input.until ? sql`coalesce(${communicationCalls.startedAt}, ${communicationCalls.createdAt}) < ${input.until}` : undefined);
  const calls = input.config.sources.includes("calls") ? await database.select().from(communicationCalls).where(and(eq(communicationCalls.workspaceId, input.workspaceId), eq(communicationCalls.conversationId, conversation.id), eq(communicationCalls.connectorConfigId, input.sourceConnectionId), eq(communicationCalls.channelId, channel.id), eq(communicationCalls.provider, "quo"), callWindow)).orderBy(desc(communicationCalls.createdAt), desc(communicationCalls.id)).limit(4) : [];
  if ([...messages, ...calls].some((item) => item.leadId && item.leadId !== input.leadId)) throw badRequest("ai_source_binding_ambiguous");
  // Read receipts, provider raw payloads and phone numbers are deliberately excluded.
  const revision = aiHash({ conversation: { id: conversation.id, leadId: conversation.leadId, channelId: channel.id }, messages: messages.map((item) => ({ id: item.id, body: item.body, direction: item.direction, status: item.status, sentAt: item.sentAt, receivedAt: item.receivedAt, createdAt: item.createdAt })), calls: calls.map((item) => ({ id: item.id, externalId: item.externalId, status: item.status, startedAt: item.startedAt, completedAt: item.completedAt, durationSeconds: item.durationSeconds })) });
  return { conversation, channel, messages, calls, revision };
}

const status = z.enum(["absent", "in-progress", "completed", "failed"]);
export const transcriptSchema = z.object({ data: z.object({ callId: z.string(), status, dialogue: z.array(z.object({ content: z.string(), start: z.number().finite().nonnegative(), end: z.number().finite().nonnegative(), userId: z.string().nullable(), identifier: z.string().nullable() })).max(4000).nullable() }) });
export const summarySchema = z.object({ data: z.object({ callId: z.string(), status, summary: z.array(z.string()).max(200).nullable() }) });

export async function quoContent(key: string, path: string, beforeNetwork: () => Promise<void>): Promise<unknown> {
  await beforeNetwork();
  let response: Response;
  try { response = await fetch(`https://api.quo.com${path}`, { headers: { authorization: key }, signal: AbortSignal.timeout(20_000), redirect: "error" }); }
  catch { throw new AiProviderError("ai_source_unavailable", true); }
  if (response.status === 403 || response.status === 401) return "access_denied";
  if (response.status === 404) return "absent";
  if (!response.ok) throw new AiProviderError(response.status === 429 ? "ai_source_rate_limited" : "ai_source_unavailable", response.status === 429 || response.status >= 500, false, Math.min(86_400_000, Math.max(0, Number(response.headers.get("retry-after")) || 0) * 1000));
  try { const text = await response.text(); if (text.length > 1_000_000) return "too_large"; return JSON.parse(text) as unknown; }
  catch { return "invalid"; }
}

export async function gatherAiSources(database: typeof db, local: Awaited<ReturnType<typeof localAiCommunication>>, input: { workspaceId: string; sourceConnectionId: string; config: AiRuleConfig; secretsEncryptionKey?: string; beforeNetwork: () => Promise<void> }) {
  const sources: AiSource[] = []; const warnings: string[] = [];
  if (local.messages.length > 60 || local.calls.length > 3) warnings.push("ai_context_truncated");
  for (const message of local.messages.slice(0, 60)) {
    if (!message.body?.trim() || ["failed", "undelivered"].includes(message.status)) continue;
    sources.push({ id: `sms:${message.id}`, resourceId: message.id, kind: "sms", text: message.body, speaker: message.direction === "outbound" ? "internal" : message.direction === "inbound" ? "external" : "unknown", occurredAt: (message.sentAt ?? message.receivedAt ?? message.createdAt).toISOString() });
  }
  if (local.calls.length) {
    const connection = await assertIntegrationUse(database, input.workspaceId, input.sourceConnectionId, "communications.analyze");
    const key = readQuoApiKey(connection.config, input.secretsEncryptionKey);
    if (!key) throw badRequest("quo_api_key_required");
    for (const call of local.calls.slice(0, 3)) {
      if (!call.completedAt || !/^AC[\w-]+$/.test(call.externalId)) { warnings.push("quo_call_content_unavailable"); continue; }
      for (const kind of input.config.callContent === "both" ? ["transcript", "summary"] as const : [input.config.callContent]) {
        const payload = await quoContent(key, `/v1/${kind === "transcript" ? "call-transcripts" : "call-summaries"}/${encodeURIComponent(call.externalId)}`, input.beforeNetwork);
        if (typeof payload === "string") { warnings.push(`quo_${kind}_${payload}`); continue; }
        const parsed = kind === "transcript" ? transcriptSchema.safeParse(payload) : summarySchema.safeParse(payload);
        if (!parsed.success || parsed.data.data.callId !== call.externalId) { warnings.push(`quo_${kind}_invalid`); continue; }
        const data = parsed.data.data;
        if (data.status !== "completed") { warnings.push(`quo_${kind}_${data.status.replaceAll("-", "_")}`); continue; }
        if ("dialogue" in data) {
          if (!data.dialogue?.length) warnings.push("quo_transcript_absent");
          for (const [index, segment] of (data.dialogue ?? []).entries()) {
            if (!segment.content.trim() || segment.end < segment.start) continue;
            sources.push({ id: `call:${call.id}:transcript:${index}`, resourceId: call.id, kind: "transcript", text: segment.content, speaker: segment.userId ? "internal" : segment.identifier ? "external" : "unknown", occurredAt: (call.startedAt ?? call.createdAt).toISOString(), startSeconds: segment.start, endSeconds: segment.end });
          }
        } else {
          if (!data.summary?.length) warnings.push("quo_summary_absent");
          for (const [index, text] of (data.summary ?? []).entries()) if (text.trim()) sources.push({ id: `call:${call.id}:summary:${index}`, resourceId: call.id, kind: "summary", text, speaker: "unknown", occurredAt: (call.startedAt ?? call.createdAt).toISOString() });
        }
      }
    }
  }
  // Bounded recent excerpt, disclosed in the result. No raw payload, audio, email or unrelated CRM records.
  let remaining = 24_000;
  const bounded: AiSource[] = [];
  for (const source of sources.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || (a.startSeconds ?? 0) - (b.startSeconds ?? 0))) {
    if (remaining <= 0 || bounded.length >= 100) { warnings.push("ai_context_truncated"); break; }
    const length = Math.min(source.text.length, 4000, remaining);
    if (length < source.text.length) warnings.push("ai_context_truncated");
    bounded.push({ ...source, text: source.text.slice(0, length) }); remaining -= length;
  }
  return { sources: bounded, warnings: [...new Set(warnings)] };
}

