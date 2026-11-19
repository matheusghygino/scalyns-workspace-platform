import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { communicationCalls, communicationChannels, communicationConversationParticipants, communicationConversations, communicationEvents, communicationIdentities, communicationMessages, connectorConfigs, contactEmails, contactPhones, contacts, leadContactLinks, leads, organizationPhones, organizations, pipelineStages, pipelines, pool, type db } from "@scalyns/db";

import { encryptSecret } from "../../shared/crypto/secrets.js";
import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { getConnectorConfig, readQuoApiKey } from "../connectors/connector.service.js";
import type { ListConversationsInput, SendSmsInput, SyncCommunicationsInput } from "./communication.validators.js";
import { requireExternalDelivery } from "../demo/demo.delivery.js";
import { assertIntegrationUse, integrationReadWhere } from "../integrations/integration.policy.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { emitAutomationEvent } from "../automations/automation.events.js";
import { assertLeadAction } from "../pipelines/pipeline.service.js";
import { isPhoneFallbackName, quoIdentityFromContact, type QuoContact } from "./quo-contact.js";
import { contactFallbackName, isTechnicalContactName } from "../../shared/contact-name.js";
import type { IntegrationExecution } from "../integrations/integration.execution.js";
import { randomUUID } from "node:crypto";
import type { QuoDiagnostic, QuoSyncWarning, QuoSyncFreshness } from "@scalyns/api-contracts";
import { ApiError } from "../../shared/http/errors.js";
import { isQuoE164, isQuoGlobalFailure, quoFailure, quoRequest, QuoRequestError, type QuoRequestContext } from "./quo-client.js";
import { isInvalidQuoContactCursorError, readQuoContactCursor } from "./quo-contact-cursor.js";
import { syncQuoTimeline } from "./quo-timeline.js";
import { safeQuoFreshness } from "./quo-sync-state.js";
import { inboxCursorScope, readInboxCursor, writeInboxCursor } from "./communication.pagination.js";
import { reconcileCustomerLifecycle, resolveLifecycleActor } from "../lifecycle/lifecycle.service.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };
type QuoAutomationConfig = { createContact: boolean; createLeadForNewContact: boolean; pipelineId?: string; stageId?: string };
type QuoSyncCounts = { calls: number; channels: number; conversations: number; crmContacts: number; crmLeads: number; identities: number; messages: number; participants: number; conversationPages: number; messagePages: number; callPages: number };
export type QuoSyncSummary = QuoSyncCounts & { diagnostics: QuoDiagnostic[]; warnings: QuoSyncWarning[]; contactsHasMore: boolean; hasMore: boolean; incomplete: boolean; freshness: QuoSyncFreshness };

export class QuoSyncError extends ApiError {
  constructor(public readonly summary: QuoSyncSummary, public readonly failure: QuoRequestError, public readonly retryable: boolean, public readonly retryAfterMs: number) {
    super(failure.status, failure.code, failure.message, { diagnostics: summary.diagnostics, summary });
  }
}

export interface QuoPhoneNumber { id: string; name?: string; number?: string; formattedNumber?: string | null; restrictions?: Record<string, unknown> }
export interface QuoConversation { id: string; createdAt?: string | null; lastActivityAt?: string | null; lastActivityId?: string | null; name?: string | null; participants?: unknown[]; phoneNumberId: string; title?: string | null; updatedAt?: string | null }
export interface QuoMessage { id: string; conversationId?: string | null; createdAt?: string; direction: "incoming" | "outgoing"; from?: string | Record<string, unknown>; phoneNumberId?: string | null; status: string; text?: string; to?: Array<string | Record<string, unknown>>; updatedAt?: string; userId?: string | null }
export interface QuoCall { answeredAt?: string | null; completedAt?: string | null; conversationId?: string | null; createdAt?: string; direction: "incoming" | "outgoing"; duration?: number; id: string; participants?: unknown[]; phoneNumberId: string; status: string; updatedAt?: string | null; userId?: string | null }
type ProviderParticipant = { conversationId: string; address: string | null; displayName: string | null; externalId?: string | null };

export async function listCommunicationChannels(database: typeof db, actor: { workspaceId: string }) {
  const rows = await database.select().from(communicationChannels).where(and(eq(communicationChannels.workspaceId, actor.workspaceId), isNull(communicationChannels.archivedAt), integrationReadWhere(actor.workspaceId, "communications.read", communicationChannels.connectorConfigId))).orderBy(desc(communicationChannels.createdAt));
  const ids = [...new Set(rows.flatMap((row) => row.connectorConfigId ? [row.connectorConfigId] : []))];
  const connections = ids.length ? await database.select().from(connectorConfigs).where(and(eq(connectorConfigs.workspaceId, actor.workspaceId), inArray(connectorConfigs.id, ids))) : [];
  return rows.map((row) => {
    const connection = connections.find((item) => item.id === row.connectorConfigId);
    const summary = objectValue(objectValue(connection?.config.quo).lastSyncSummary);
    return { ...toChannelDto(row), connectorConfigId: row.connectorConfigId, lastExecutedAt: connection?.lastSyncAt ?? null, freshness: safeQuoFreshness(summary.freshness) };
  });
}

export async function listCommunicationConversations(database: typeof db, input: ListConversationsInput, actor: { workspaceId: string }) {
  const conditions = [eq(communicationConversations.workspaceId, actor.workspaceId), isNull(communicationConversations.archivedAt), integrationReadWhere(actor.workspaceId, "communications.read", communicationConversations.connectorConfigId)];
  if (input.provider) conditions.push(eq(communicationConversations.provider, input.provider));
  if (input.channelId) conditions.push(eq(communicationConversations.channelId, input.channelId));
  if (input.status && input.status !== "all") conditions.push(eq(communicationConversations.status, input.status));
  if (input.channel) conditions.push(input.channel === "sms" ? and(eq(communicationConversations.provider, "quo"), eq(communicationChannels.type, "phone"))! : eq(communicationChannels.type, input.channel));
  if (input.unread || input.unresponded) conditions.push(sql`${communicationConversations.unreadCount} > 0`);
  const messageTime = sql`(select coalesce(m.sent_at,m.received_at,m.created_at) from communication_messages m where m.conversation_id=${communicationConversations.id} and m.workspace_id=${actor.workspaceId} order by coalesce(m.sent_at,m.received_at,m.created_at) desc,m.id limit 1)`;
  const callTime = sql`(select coalesce(c.started_at,c.created_at) from communication_calls c where c.conversation_id=${communicationConversations.id} and c.workspace_id=${actor.workspaceId} order by coalesce(c.started_at,c.created_at) desc,c.id limit 1)`;
  if (input.unresponded) conditions.push(sql`(case when coalesce(${messageTime},'-infinity'::timestamptz)>=coalesce(${callTime},'-infinity'::timestamptz) then (select m.direction from communication_messages m where m.conversation_id=${communicationConversations.id} and m.workspace_id=${actor.workspaceId} order by coalesce(m.sent_at,m.received_at,m.created_at) desc,m.id limit 1) else (select c.direction from communication_calls c where c.conversation_id=${communicationConversations.id} and c.workspace_id=${actor.workspaceId} order by coalesce(c.started_at,c.created_at) desc,c.id limit 1) end) is distinct from 'outbound'`);
  if (input.q?.trim()) {
    const pattern = `%${input.q.trim().replace(/[\\%_]/g, "\\$&")}%`;
    const namedIdentities = await database.select().from(communicationIdentities).where(and(eq(communicationIdentities.workspaceId, actor.workspaceId), isNull(communicationIdentities.archivedAt), integrationReadWhere(actor.workspaceId, "communications.read", communicationIdentities.connectorConfigId), sql`(${communicationIdentities.displayName} ilike ${pattern} or concat_ws(' ',${communicationIdentities.firstName},${communicationIdentities.lastName}) ilike ${pattern} or concat_ws(' ',${communicationIdentities.rawPayload}->'defaultFields'->>'firstName',${communicationIdentities.rawPayload}->'defaultFields'->>'lastName') ilike ${pattern})`));
    const identityPhones = namedIdentities.flatMap((row) => [...quoIdentityFromContact(row.rawPayload as QuoContact).phones, row.phone].filter((phone): phone is string => Boolean(phone)).map((phone) => ({ connection: row.connectorConfigId, phone: phoneDigits(phone) })));
    conditions.push(sql`(${communicationConversations.title} ilike ${pattern} or ${contacts.fullName} ilike ${pattern} or concat_ws(' ',${contacts.firstName},${contacts.lastName}) ilike ${pattern} or ${contacts.primaryPhone} ilike ${pattern} or ${organizations.name} ilike ${pattern}
      or exists(select 1 from communication_conversation_participants p where p.conversation_id=${communicationConversations.id} and p.workspace_id=${actor.workspaceId} and (p.display_name ilike ${pattern} or p.address ilike ${pattern}))
      or exists(select 1 from jsonb_array_elements(${communicationConversations.participants}) p where p->>'name' ilike ${pattern} or p->>'phone' ilike ${pattern})
      or exists(select 1 from jsonb_to_recordset(${JSON.stringify(identityPhones)}::jsonb) as i(connection uuid,phone text), jsonb_array_elements(${communicationConversations.participants}) p where i.connection=${communicationConversations.connectorConfigId} and i.phone<>'' and (regexp_replace(p->>'phone','[^0-9]','','g')=i.phone or (length(i.phone)>=10 and right(regexp_replace(p->>'phone','[^0-9]','','g'),10)=right(i.phone,10))))
      or (select m.body from communication_messages m where m.conversation_id=${communicationConversations.id} and m.workspace_id=${actor.workspaceId} order by coalesce(m.sent_at,m.received_at,m.created_at) desc,m.id limit 1) ilike ${pattern})`);
  }
  const joined = () => database.select({ channel: communicationChannels, contact: contacts, conversation: communicationConversations, organization: organizations }).from(communicationConversations).leftJoin(communicationChannels, eq(communicationConversations.channelId, communicationChannels.id)).leftJoin(contacts, and(eq(communicationConversations.contactId, contacts.id), eq(contacts.workspaceId, actor.workspaceId))).leftJoin(organizations, and(eq(communicationConversations.organizationId, organizations.id), eq(organizations.workspaceId, actor.workspaceId)));
  const scope = inboxCursorScope(actor.workspaceId, input); const cursor = readInboxCursor(input.cursor, scope);
  const cursorWhere = !cursor ? undefined : cursor.activityAt ? sql`(${communicationConversations.lastActivityAt}<${cursor.activityAt}::timestamptz or (${communicationConversations.lastActivityAt}=${cursor.activityAt}::timestamptz and ${communicationConversations.id}>${cursor.id}::uuid) or ${communicationConversations.lastActivityAt} is null)` : sql`${communicationConversations.lastActivityAt} is null and ${communicationConversations.id}>${cursor.id}::uuid`;
  const [count] = await database.select({ total: sql<number>`count(*)::int` }).from(communicationConversations).leftJoin(communicationChannels, eq(communicationConversations.channelId, communicationChannels.id)).leftJoin(contacts, and(eq(communicationConversations.contactId, contacts.id), eq(contacts.workspaceId, actor.workspaceId))).leftJoin(organizations, and(eq(communicationConversations.organizationId, organizations.id), eq(organizations.workspaceId, actor.workspaceId))).where(and(...conditions));
  const pageRows = await joined().where(and(...conditions, cursorWhere)).orderBy(sql`${communicationConversations.lastActivityAt} desc nulls last`, communicationConversations.id).limit(input.limit + 1);
  const hasMore = pageRows.length > input.limit; const rows = pageRows.slice(0, input.limit);
  const conversationIds = rows.map((row) => row.conversation.id);
  const [messages, calls] = await Promise.all([
    conversationIds.length ? database.select().from(communicationMessages).where(and(eq(communicationMessages.workspaceId, actor.workspaceId), inArray(communicationMessages.conversationId, conversationIds))).orderBy(sql`coalesce(${communicationMessages.sentAt},${communicationMessages.receivedAt},${communicationMessages.createdAt}) desc`, communicationMessages.id) : [],
    conversationIds.length ? database.select().from(communicationCalls).where(and(eq(communicationCalls.workspaceId, actor.workspaceId), inArray(communicationCalls.conversationId, conversationIds))).orderBy(sql`coalesce(${communicationCalls.startedAt},${communicationCalls.createdAt}) desc`, communicationCalls.id) : [],
  ]);
  const participants = conversationIds.length ? await database.select().from(communicationConversationParticipants).where(and(eq(communicationConversationParticipants.workspaceId, actor.workspaceId), or(...conversationIds.map((id) => eq(communicationConversationParticipants.conversationId, id))))) : [];
  const latestMessageByConversation = new Map<string | null, typeof communicationMessages.$inferSelect>();
  const latestCallByConversation = new Map<string | null, typeof communicationCalls.$inferSelect>();
  const participantsByConversation = groupParticipantsByConversation(await resolveInboxParticipantNames(database, actor.workspaceId, rows.map((row) => row.conversation), participants));
  for (const message of messages) if (!latestMessageByConversation.has(message.conversationId)) latestMessageByConversation.set(message.conversationId, message);
  for (const call of calls) if (!latestCallByConversation.has(call.conversationId)) latestCallByConversation.set(call.conversationId, call);
  const last = rows.at(-1)?.conversation;
  return { conversations: rows.map((row) => toConversationDto(row, latestMessageByConversation.get(row.conversation.id), latestCallByConversation.get(row.conversation.id), participantsByConversation.get(row.conversation.id))), pagination: { total: Number(count?.total ?? 0), limit: input.limit, hasMore, nextCursor: hasMore && last ? writeInboxCursor(last.id, last.lastActivityAt, scope) : null } };
}

export async function getCommunicationConversation(database: typeof db, id: string, actor: { workspaceId: string }) {
  const [conversation] = await database.select().from(communicationConversations).where(and(eq(communicationConversations.id, id), eq(communicationConversations.workspaceId, actor.workspaceId), integrationReadWhere(actor.workspaceId, "communications.read", communicationConversations.connectorConfigId))).limit(1);
  if (!conversation) throw notFound("communication_conversation_not_found");
  await database.update(communicationMessages).set({ readAt: new Date(), updatedAt: new Date() }).where(and(eq(communicationMessages.workspaceId, actor.workspaceId), eq(communicationMessages.conversationId, id), eq(communicationMessages.direction, "inbound"), isNull(communicationMessages.readAt)));
  const [updatedConversation] = await database.update(communicationConversations).set({ readAt: new Date(), unreadCount: 0, updatedAt: new Date() }).where(eq(communicationConversations.id, id)).returning();
  const currentConversation = updatedConversation ?? conversation;
  const [[channel], [contact], [organization], messages, calls, participants] = await Promise.all([
    currentConversation.channelId ? database.select().from(communicationChannels).where(and(eq(communicationChannels.id, currentConversation.channelId), eq(communicationChannels.workspaceId, actor.workspaceId))).limit(1) : [],
    currentConversation.contactId ? database.select().from(contacts).where(and(eq(contacts.id, currentConversation.contactId), eq(contacts.workspaceId, actor.workspaceId), isNull(contacts.archivedAt))).limit(1) : [],
    currentConversation.organizationId ? database.select().from(organizations).where(and(eq(organizations.id, currentConversation.organizationId), eq(organizations.workspaceId, actor.workspaceId), isNull(organizations.archivedAt))).limit(1) : [],
    database.select().from(communicationMessages).where(and(eq(communicationMessages.workspaceId, actor.workspaceId), eq(communicationMessages.conversationId, id))).orderBy(sql`coalesce(${communicationMessages.sentAt},${communicationMessages.receivedAt},${communicationMessages.createdAt}) asc`, communicationMessages.id),
    database.select().from(communicationCalls).where(and(eq(communicationCalls.workspaceId, actor.workspaceId), eq(communicationCalls.conversationId, id))).orderBy(sql`coalesce(${communicationCalls.startedAt},${communicationCalls.createdAt}) asc`, communicationCalls.id),
    database.select().from(communicationConversationParticipants).where(and(eq(communicationConversationParticipants.workspaceId, actor.workspaceId), eq(communicationConversationParticipants.conversationId, id))),
  ]);
  const interactions = [...messages.map(toMessageInteractionDto), ...calls.map(toCallInteractionDto)].sort((a, b) => new Date(a.occurredAt ?? 0).getTime() - new Date(b.occurredAt ?? 0).getTime());
  const resolvedParticipants = await resolveInboxParticipantNames(database, actor.workspaceId, [currentConversation], participants);
  return { conversation: toConversationDto({ channel: channel ?? null, contact: contact ?? null, conversation: currentConversation, organization: organization ?? null }, messages.at(-1), calls.at(-1), resolvedParticipants), interactions };
}

function toChannelDto(channel: typeof communicationChannels.$inferSelect) {
  return { address: channel.address, capabilities: channel.capabilities, channel: mapChannelType(channel.type, channel.provider), id: channel.id, label: channel.label, provider: channel.provider, status: channel.status };
}

function toConversationDto(row: { channel: typeof communicationChannels.$inferSelect | null; contact: typeof contacts.$inferSelect | null; conversation: typeof communicationConversations.$inferSelect; organization: typeof organizations.$inferSelect | null }, latestMessage?: typeof communicationMessages.$inferSelect, latestCall?: typeof communicationCalls.$inferSelect, providerParticipants: ProviderParticipant[] = []) {
  providerParticipants = providerParticipants.filter((participant) => !phonesOverlap([participant.address], [row.channel?.address]));
  const messageAt = latestMessage ? (latestMessage.sentAt ?? latestMessage.receivedAt ?? latestMessage.createdAt).getTime() : -Infinity;
  const callAt = latestCall ? (latestCall.startedAt ?? latestCall.createdAt).getTime() : -Infinity;
  const latestIsCall = callAt > messageAt;
  const lastOutbound = latestIsCall ? latestCall?.direction === "outbound" : latestMessage?.direction === "outbound";
  const identity = providerParticipantLabel(providerParticipants) || participantLabel(row.conversation.participants);
  const customTitle = row.conversation.title?.trim();
  const meaningfulTitle = customTitle && customTitle !== "Quo conversation" && !customTitle.split(",").every((part) => isPhoneLabel(part));
  const explicitTitle = stringValue(row.conversation.rawPayload.name) ?? stringValue(row.conversation.rawPayload.title);
  const namedParticipants = providerParticipants.some((participant) => participant.displayName && !isPhoneLabel(participant.displayName));
  const providerTitle = meaningfulTitle && explicitTitle === customTitle ? customTitle : namedParticipants ? providerParticipantLabel(providerParticipants) : meaningfulTitle ? customTitle : identity;
  return {
    channel: mapChannelType(row.channel?.type, row.conversation.provider),
    channelAddress: row.channel?.address ?? null,
    channelId: row.conversation.channelId,
    contact: row.contact ? { email: row.contact.primaryEmail, id: row.contact.id, name: contactName(row.contact), phone: row.contact.primaryPhone, type: row.contact.type } : null,
    id: row.conversation.id,
    leadId: row.conversation.leadId,
    identity,
    lastActivityAt: row.conversation.lastActivityAt,
    lastMessagePreview: latestIsCall && latestCall ? `${latestCall.direction === "inbound" ? "Incoming" : "Outgoing"} call` : latestMessage?.body ?? null,
    organization: row.organization ? { id: row.organization.id, name: row.organization.name } : null,
    participants: providerParticipants.length ? providerParticipants.map((participant) => ({ name: participant.displayName ?? undefined, phone: participant.address ?? undefined })) : row.conversation.participants,
    provider: row.conversation.provider,
    status: row.conversation.status,
    title: row.contact && !isPhoneFallbackName(contactName(row.contact), row.contact.primaryPhone) ? contactName(row.contact) : row.organization?.name ?? providerTitle,
    unreadCount: row.conversation.unreadCount,
    unresponded: Boolean(row.conversation.unreadCount > 0 && !lastOutbound),
  };
}

function providerParticipantLabel(participants: ProviderParticipant[]) {
  return participants.map((participant) => participant.displayName || participant.address).filter(Boolean).join(", ");
}

function groupParticipantsByConversation(participants: ProviderParticipant[]) {
  const grouped = new Map<string, ProviderParticipant[]>();
  for (const participant of participants) grouped.set(participant.conversationId, [...grouped.get(participant.conversationId) ?? [], participant]);
  return grouped;
}

function isPhoneLabel(value: string): boolean {
  return /^(?:(?:cliente|customer)\s+)?\+?[\d\s().-]+$/i.test(value.trim());
}

function storedQuoName(identity: typeof communicationIdentities.$inferSelect): string | undefined {
  const parsed = quoIdentityFromContact(identity.rawPayload as QuoContact);
  return parsed.name ?? ([identity.firstName, identity.lastName].filter(Boolean).join(" ") || undefined)
    ?? (identity.displayName && !isPhoneLabel(identity.displayName) ? identity.displayName : undefined);
}

/** Reads use already imported contacts too: a later call failure cannot hide a known name. */
async function resolveInboxParticipantNames(database: typeof db, workspaceId: string, conversations: Array<typeof communicationConversations.$inferSelect>, participants: ProviderParticipant[]): Promise<ProviderParticipant[]> {
  const configIds = [...new Set(conversations.filter((row) => row.provider === "quo").flatMap((row) => row.connectorConfigId ? [row.connectorConfigId] : []))];
  const identities = configIds.length ? await database.select().from(communicationIdentities).where(and(eq(communicationIdentities.workspaceId, workspaceId), eq(communicationIdentities.provider, "quo"), inArray(communicationIdentities.connectorConfigId, configIds), isNull(communicationIdentities.archivedAt))).orderBy(desc(communicationIdentities.updatedAt)) : [];
  return conversations.flatMap((conversation) => {
    const saved = participants.filter((row) => row.conversationId === conversation.id);
    const fallback: ProviderParticipant[] = quoParticipants(conversation.participants).map((row) => ({ conversationId: conversation.id, address: row.phone ?? row.externalId ?? null, displayName: row.name ?? null, externalId: row.externalId }));
    const candidates = identities.filter((row) => row.connectorConfigId === conversation.connectorConfigId);
    return [...saved, ...fallback.filter((row) => !saved.some((existing) => existing.address === row.address))].map((participant) => {
      const matches = candidates.filter((row) => participant.externalId === row.externalId || phonesOverlap([row.phone, ...quoIdentityFromContact(row.rawPayload as QuoContact).phones], [participant.address]));
      const named = matches.find((row) => storedQuoName(row));
      return named ? { ...participant, displayName: storedQuoName(named)! } : participant;
    });
  });
}

function toMessageInteractionDto(message: typeof communicationMessages.$inferSelect) {
  return { body: message.body, channelId: message.channelId, direction: message.direction, fromAddress: message.fromAddress, id: message.id, occurredAt: message.sentAt ?? message.receivedAt ?? message.createdAt, provider: message.provider, status: message.status, toAddresses: message.toAddresses, type: "message" as const };
}

function toCallInteractionDto(call: typeof communicationCalls.$inferSelect) {
  return { channelId: call.channelId, direction: call.direction, durationSeconds: call.durationSeconds, id: call.id, occurredAt: call.startedAt ?? call.createdAt, participants: call.participants, provider: call.provider, status: call.status, type: "call" as const };
}

function mapChannelType(type?: string | null, provider?: string | null) {
  if (type === "phone" && provider === "quo") return "sms";
  return type ?? "unknown";
}

function participantLabel(participants: Array<{ phone?: string; name?: string }> | null | undefined) {
  return (participants ?? []).map((item) => item.name ?? item.phone).filter(Boolean).join(", ") || "Unknown participant";
}

/** Explicit human binding; never guesses a lead from a phone number for an AI action. */
export async function linkCommunicationLead(database: typeof db, conversationId: string, input: { leadId: string; expectedLeadId: string | null }, actor: Actor) {
  return database.transaction(async (tx) => {
    const database = tx as unknown as typeof import("@scalyns/db").db;
    const [conversation] = await tx.select().from(communicationConversations).where(and(eq(communicationConversations.workspaceId, actor.workspaceId), eq(communicationConversations.id, conversationId), isNull(communicationConversations.archivedAt))).for("update");
    if (!conversation?.connectorConfigId || conversation.provider !== "quo") throw notFound("communication_conversation_not_found");
    await assertIntegrationUse(database, actor.workspaceId, conversation.connectorConfigId, "communications.read", { historical: true });
    if (conversation.leadId !== input.expectedLeadId) throw conflict("ai_sources_changed");
    await assertLeadAction(database, actor, input.leadId, "update");
    if (conversation.leadId && conversation.leadId !== input.leadId) await assertLeadAction(database, actor, conversation.leadId, "update");
    const [messages, calls] = await Promise.all([
      tx.select({ leadId: communicationMessages.leadId }).from(communicationMessages).where(and(eq(communicationMessages.workspaceId, actor.workspaceId), eq(communicationMessages.conversationId, conversationId))),
      tx.select({ leadId: communicationCalls.leadId }).from(communicationCalls).where(and(eq(communicationCalls.workspaceId, actor.workspaceId), eq(communicationCalls.conversationId, conversationId))),
    ]);
    if ([...messages, ...calls].some((item) => item.leadId && item.leadId !== conversation.leadId && item.leadId !== input.leadId)) throw badRequest("ai_source_binding_ambiguous");
    await tx.update(communicationConversations).set({ leadId: input.leadId, leadLinkSource: "manual", updatedAt: new Date() }).where(eq(communicationConversations.id, conversationId));
    await tx.update(communicationMessages).set({ leadId: input.leadId }).where(and(eq(communicationMessages.workspaceId, actor.workspaceId), eq(communicationMessages.conversationId, conversationId)));
    await tx.update(communicationCalls).set({ leadId: input.leadId }).where(and(eq(communicationCalls.workspaceId, actor.workspaceId), eq(communicationCalls.conversationId, conversationId)));
    await createAuditLog(database, { action: "communication.lead_linked", workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "lead", resourceId: input.leadId, metadata: { conversationId, previousLeadId: conversation.leadId } });
    return { linked: true };
  });
}

function contactName(contact: typeof contacts.$inferSelect) {
  return contact.fullName || [contact.firstName, contact.lastName].filter(Boolean).join(" ") || contact.primaryPhone || contact.primaryEmail || "Unnamed contact";
}

export async function testQuoConnector(database: typeof db, connectorConfigId: string, actor: { secretsEncryptionKey?: string; workspaceId: string; membershipId?: string; userId?: string } & QuoRequestContext) {
  const config = await getConnectorConfig(database, actor.workspaceId, connectorConfigId);
  if (config.connectorKey !== "quo") throw badRequest("not_quo_connector");
  const apiKey = requireQuoApiKey(config.config, actor.secretsEncryptionKey);
  try {
    const numbers = await quoRequest<{ data: QuoPhoneNumber[] }>(apiKey, "/v1/phone-numbers", {}, actor);
    if (config.credentialTestRequired || config.disconnectedAt) {
      const importedChannels = await database.select({ externalId: communicationChannels.externalId }).from(communicationChannels).where(and(eq(communicationChannels.workspaceId, actor.workspaceId), eq(communicationChannels.connectorConfigId, config.id)));
      const accessibleIds = new Set((numbers.data ?? []).map((number) => number.id));
      if (importedChannels.some((channel) => channel.externalId && !accessibleIds.has(channel.externalId))) throw badRequest("integration_account_mismatch");
    }
    await database.transaction(async (tx) => {
    const [updated] = await tx.update(connectorConfigs).set({ config: { ...config.config, quo: { ...objectValue(config.config.quo), phoneNumbers: numbers.data ?? [] } }, enabled: config.disconnectedAt ? true : !config.pausedAt, pausedAt: config.disconnectedAt ? null : config.pausedAt, disconnectedAt: null, lastTestedAt: new Date(), lastTestError: null, credentialTestRequired: false, status: "connected", version: sql`${connectorConfigs.version} + 1`, updatedAt: new Date() }).where(and(eq(connectorConfigs.id, config.id), eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.version, config.version))).returning({ id: connectorConfigs.id });
    if (!updated) throw conflict("integration_changed");
    await createAuditLog(tx as unknown as typeof db, { action: "integration.test.succeeded", workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "integration", resourceId: config.id });
    });
    return { phoneNumbers: numbers.data ?? [] };
  } catch (error) {
    if (error instanceof Error && error.message === "integration_changed") throw error;
    await database.transaction(async (tx) => {
      await tx.update(connectorConfigs).set({ lastTestedAt: new Date(), lastTestError: "integration_connection_test_failed", updatedAt: new Date(), version: sql`${connectorConfigs.version} + 1` }).where(and(eq(connectorConfigs.id, config.id), eq(connectorConfigs.version, config.version)));
      await createAuditLog(tx as unknown as typeof db, { action: "integration.test.failed", workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "integration", resourceId: config.id });
    });
    throw badRequest(error instanceof Error && error.message === "integration_account_mismatch" ? "integration_account_mismatch" : "integration_connection_test_failed");
  }
}

export async function syncQuoCommunications(database: typeof db, input: SyncCommunicationsInput, actor: Actor & { secretsEncryptionKey?: string } & QuoRequestContext, execution?: IntegrationExecution) {
  const connection = input.connectorConfigId ? await getConnectorConfig(database, actor.workspaceId, input.connectorConfigId) : await getDefaultQuoConfig(database, actor.workspaceId);
  const lock = await pool.connect();
  const name = `quo-sync:${actor.workspaceId}:${connection.id}`;
  let acquired = false;
  try {
    acquired = Boolean((await lock.query("select pg_try_advisory_lock(hashtextextended($1,0)) as acquired", [name])).rows[0]?.acquired);
    if (!acquired) throw conflict("quo_sync_already_running");
    return await runQuoCommunications(database, { ...input, connectorConfigId: connection.id }, actor, execution);
  } finally {
    try { if (acquired) await lock.query("select pg_advisory_unlock(hashtextextended($1,0))", [name]); }
    finally { lock.release(); }
  }
}

async function runQuoCommunications(database: typeof db, input: SyncCommunicationsInput, actor: Actor & { secretsEncryptionKey?: string } & QuoRequestContext, execution?: IntegrationExecution) {
  const config = input.connectorConfigId ? await getConnectorConfig(database, actor.workspaceId, input.connectorConfigId) : await getDefaultQuoConfig(database, actor.workspaceId);
  if (config.connectorKey !== "quo") throw badRequest("not_quo_connector");
  await assertIntegrationUse(database, actor.workspaceId, config.id, "communications.sync");
  const apiKey = requireQuoApiKey(config.config, actor.secretsEncryptionKey);
  const context = { logger: actor.logger, correlationId: actor.correlationId ?? execution?.jobId ?? randomUUID() };
  const counts: QuoSyncCounts = { calls: 0, channels: 0, conversations: 0, crmContacts: 0, crmLeads: 0, identities: 0, messages: 0, participants: 0, conversationPages: 0, messagePages: 0, callPages: 0 };
  const failures: QuoRequestError[] = [];
  const warnings: QuoSyncWarning[] = [];
  const warn = (code: string) => { const existing = warnings.find((item) => item.code === code); if (existing) existing.count++; else warnings.push({ code, count: 1 }); };
  const remember = (error: QuoRequestError) => { if (!failures.includes(error)) failures.push(error); };
  const attempt = async <T>(operation: () => Promise<T>): Promise<T | undefined> => {
    try { return await operation(); }
    catch (error) {
      if (!(error instanceof QuoRequestError)) throw error;
      remember(error);
      if (isQuoGlobalFailure(error)) throw error;
      return undefined;
    }
  };
  let lastRequestAt = 0;
  const request = async <T>(path: string) => {
    const wait = 125 - (Date.now() - lastRequestAt);
    if (wait > 0) await new Promise((done) => setTimeout(done, wait));
    await execution?.beforeNetwork(); lastRequestAt = Date.now();
    return quoRequest<T>(apiKey, path, {}, context);
  };
  const persist = <T>(operation: (database: typeof db) => Promise<T>) => execution ? execution.persist(operation) : database.transaction((tx) => operation(tx as unknown as typeof db));
  const automation = quoAutomationConfig(config.config);
  let phoneNumbers: QuoPhoneNumber[] | undefined;
  const cursor = readQuoContactCursor(objectValue(config.config.quo).contactsNextPageToken, actor.secretsEncryptionKey);
  let contactsNextPageToken = cursor.pageToken;
  let contactsHaveMore = Boolean(contactsNextPageToken);
  const cursorReset = () => {
    warn("quo_contacts_cursor_reset");
    context.logger?.info(`Quo contacts pagination restarted [${context.correlationId}]`);
  };
  if (cursor.reset) cursorReset();
  let contactsComplete = false;
  const quo = objectValue(config.config.quo);
  let conversationsSyncToken = stringValue(quo.conversationsSyncToken);
  let repairCursor = stringValue(quo.participantsRepairCursor);
  let freshness: QuoSyncFreshness = { ...(safeQuoFreshness(objectValue(quo.lastSyncSummary).freshness) ?? { latestActivityAt: null, checkedThrough: null, numbers: [] }), recentPending: true, historyPending: true, contactsPending: true };
  try {
  phoneNumbers = (await request<{ data: QuoPhoneNumber[] }>("/v1/phone-numbers")).data;
  const internalPhones = phoneNumbers.map((number) => number.number ?? number.formattedNumber);
  const syncParticipants = async (conversationId: string, participants: Parameters<typeof upsertQuoConversationParticipants>[1]["participants"]) => {
    const result = await persist((database) => upsertQuoConversationParticipants(database, { configId: config.id, conversationId, workspaceId: actor.workspaceId, internalPhones, automation, membershipId: actor.membershipId, participants }));
    counts.participants += result.participants; counts.crmContacts += result.crmContacts; counts.crmLeads += result.crmLeads;
  };
  const syncedConversations = new Map<string, typeof communicationConversations.$inferSelect>();
  const seenMessages = new Set<string>(); const seenCalls = new Set<string>();
  const timeline = await syncQuoTimeline(database, phoneNumbers, { workspaceId: actor.workspaceId, configId: config.id, storedState: conversationsSyncToken, key: actor.secretsEncryptionKey, pageSize: input.limit, context, onStateToken: (value) => { conversationsSyncToken = value; } }, {
    request, attempt, persist, warn, countPage: (kind) => { counts[kind]++; }, participants: quoParticipantPhones,
    external: (phones) => phones.filter((phone) => !phonesOverlap([phone], internalPhones)),
    channel: async (phoneNumber) => {
      await assertIntegrationUse(database, actor.workspaceId, config.id, "communications.sync");
      const channel = await persist((tx) => upsertQuoChannel(tx, { configId: config.id, phoneNumber, workspaceId: actor.workspaceId })); counts.channels++; return channel.id;
    },
    conversation: async (channelId, conversation) => {
      const association = await findPhoneAssociation(database, actor.workspaceId, quoParticipantPhones(conversation.participants).filter((phone) => !phonesOverlap([phone], internalPhones)));
      const row = await persist((database) => upsertQuoConversation(database, { association, channelId, configId: config.id, conversation, internalPhones, workspaceId: actor.workspaceId }));
      await syncParticipants(row.id, quoParticipants(conversation.participants));
      if (!syncedConversations.has(conversation.id)) counts.conversations++;
      syncedConversations.set(conversation.id, row);
      return row;
    },
    message: async (row, message, historical) => {
        const targetConversation = await resolveSyncedQuoConversation(database, { fallback: row, message, syncedConversations, workspaceId: actor.workspaceId });
        if (!targetConversation) return;
        const messageAssociation = await findPhoneAssociation(database, actor.workspaceId, conversationPhonesForMessage(message).filter((phone) => !phonesOverlap([phone], internalPhones)));
        await persist((database) => upsertQuoMessage(database, { association: mergeAssociation(targetConversation, messageAssociation), channelId: targetConversation.channelId!, configId: config.id, conversationId: targetConversation.id, message, workspaceId: actor.workspaceId, historical }));
        await syncParticipants(targetConversation.id, quoMessageParticipants(message));
        if (message.direction === "incoming" && !historical) {
          const contactId = mergeAssociation(targetConversation, messageAssociation).contactId;
          if (contactId) await persist((database) => qualifyQuoInboundOpportunity(database, { automation, contactId, membershipId: actor.membershipId, workspaceId: actor.workspaceId, occurredAt: parseDate(message.createdAt) ?? new Date() }));
        }
        if (!seenMessages.has(message.id)) { counts.messages++; seenMessages.add(message.id); }
    },
    call: async (row, call) => {
        const targetConversation = await resolveSyncedQuoConversation(database, { call, fallback: row, syncedConversations, workspaceId: actor.workspaceId });
        if (!targetConversation) return;
        const callAssociation = await findPhoneAssociation(database, actor.workspaceId, quoParticipantPhones(call.participants).filter((phone) => !phonesOverlap([phone], internalPhones)));
        await persist((database) => upsertQuoCall(database, { association: mergeAssociation(targetConversation, callAssociation), channelId: targetConversation.channelId!, configId: config.id, conversationId: targetConversation.id, call, workspaceId: actor.workspaceId }));
        await syncParticipants(targetConversation.id, quoParticipants(call.participants));
        if (!seenCalls.has(call.id)) { counts.calls++; seenCalls.add(call.id); }
    },
  });
  conversationsSyncToken = timeline.stateToken; freshness = timeline.freshness;
  // Contact enrichment and old participant repairs run after every number's recent lane.
  const identitiesSummary = await attempt(() => syncQuoIdentities(request, persist, { automation, configId: config.id, membershipId: actor.membershipId, workspaceId: actor.workspaceId, pageToken: contactsNextPageToken, counts, context,
    cursorResetUsed: cursor.reset, onCursorReset: cursorReset, onCursorChange: (value) => { contactsNextPageToken = value; }, pages: input.contactsPages ?? 20,
  }));
  if (identitiesSummary) { contactsNextPageToken = identitiesSummary.nextPageToken; contactsHaveMore = identitiesSummary.hasMore; contactsComplete = true; }
  else warn("quo_names_unavailable");
  const knownConversations = await database.select().from(communicationConversations).where(and(eq(communicationConversations.workspaceId, actor.workspaceId), eq(communicationConversations.connectorConfigId, config.id), isNull(communicationConversations.archivedAt), repairCursor ? sql`${communicationConversations.id} > ${repairCursor}::uuid` : undefined)).orderBy(communicationConversations.id).limit(200);
  for (const conversation of knownConversations) {
    const rows = await database.select().from(communicationConversationParticipants).where(eq(communicationConversationParticipants.conversationId, conversation.id));
    await syncParticipants(conversation.id, [...quoParticipants(conversation.participants), ...rows.map((row) => ({ phone: row.addressType === "phone" ? row.address ?? undefined : undefined, externalId: row.externalId ?? undefined, name: row.displayName ?? undefined }))]);
  }
  repairCursor = knownConversations.length === 200 ? knownConversations.at(-1)!.id : undefined;
  } catch (error) {
    if (!(error instanceof QuoRequestError)) throw error;
    remember(error);
  }
  freshness.contactsPending = !contactsComplete || contactsHaveMore;
  const summary: QuoSyncSummary = { ...counts, diagnostics: failures.slice(0, 20).map((error) => error.diagnostic), warnings, contactsHasMore: freshness.contactsPending, hasMore: freshness.contactsPending || freshness.recentPending || freshness.historyPending, freshness, incomplete: failures.length > 0 };
  const [finished] = await persist((database) => database.update(connectorConfigs).set({ config: { ...config.config, quo: { ...objectValue(config.config.quo), syncMembershipId: actor.membershipId, contactsNextPageToken: encryptSecret(contactsNextPageToken, actor.secretsEncryptionKey) ?? null, conversationsSyncToken, participantsRepairCursor: repairCursor ?? null, lastSyncSummary: { ...summary, syncedAt: new Date().toISOString() }, ...(phoneNumbers ? { phoneNumbers } : {}) } }, lastError: failures[0]?.message ?? null, ...(phoneNumbers ? { lastSyncAt: new Date() } : {}), updatedAt: new Date() }).where(and(eq(connectorConfigs.id, config.id), eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.version, config.version))).returning({ id: connectorConfigs.id }));
  if (!finished) throw conflict("integration_changed");
  // Classify new/scheduled interactions now, without waiting for the periodic lifecycle worker.
  try {
    const lifecycleActor = await resolveLifecycleActor(database, actor.workspaceId);
    if (lifecycleActor) await reconcileCustomerLifecycle(database, actor.workspaceId, lifecycleActor);
  } catch { /* lifecycle must not fail the provider sync */ }
  if (failures.length) throw new QuoSyncError(summary, failures[0]!, failures.some((error) => error.diagnostic.retryable), Math.max(...failures.map((error) => error.retryAfterMs)));
  actor.logger?.info(`Quo synchronization completed [${context.correlationId}]: ${JSON.stringify({ ...counts, warnings })}`);
  return summary;
}

export async function sendSms(database: typeof db, input: SendSmsInput, actor: Actor & { secretsEncryptionKey?: string } & QuoRequestContext) {
  await requireExternalDelivery(database, actor.workspaceId);
  const [channel] = await database.select().from(communicationChannels).where(and(eq(communicationChannels.id, input.channelId), eq(communicationChannels.workspaceId, actor.workspaceId))).limit(1);
  if (!channel || !channel.connectorConfigId) throw notFound("communication_channel_not_found");
  if (channel.provider === "quo") return sendQuoSms(database, input, actor, channel);
  throw badRequest("sms_provider_not_supported");
}

async function sendQuoSms(database: typeof db, input: SendSmsInput, actor: Actor & { secretsEncryptionKey?: string } & QuoRequestContext, channel: typeof communicationChannels.$inferSelect) {
  const config = await assertIntegrationUse(database, actor.workspaceId, channel.connectorConfigId!, "sms.send");
  if (input.conversationId) {
    const [conversation] = await database.select({ id: communicationConversations.id }).from(communicationConversations).where(and(eq(communicationConversations.id, input.conversationId), eq(communicationConversations.workspaceId, actor.workspaceId), eq(communicationConversations.channelId, channel.id))).limit(1);
    if (!conversation) throw notFound("communication_conversation_not_found");
  }
  const apiKey = requireQuoApiKey(config.config, actor.secretsEncryptionKey);
  const from = channel.externalId ?? channel.address;
  if (!from || (!/^PN[\w-]+$/.test(from) && !isQuoE164(from))) throw badRequest("quo_sender_invalid");
  if (!input.content.trim() || input.content.length > 1600) throw badRequest("quo_message_content_invalid");
  if (input.to.some((phone) => !isQuoE164(phone))) throw badRequest("quo_recipient_invalid");
  const result = await quoRequest<{ data: QuoMessage }>(apiKey, "/v1/messages", {
    body: JSON.stringify({ content: input.content, from, to: input.to }),
    method: "POST",
  }, actor);
  const message = result.data;
  const association = await findPhoneAssociation(database, actor.workspaceId, input.to);
  const conversationId = input.conversationId ?? await resolveConversationForOutbound(database, { association, channelId: channel.id, configId: config.id, message, workspaceId: actor.workspaceId });
  const row = await upsertQuoMessage(database, { association, channelId: channel.id, configId: config.id, conversationId, message, workspaceId: actor.workspaceId });
  await database.insert(communicationEvents).values({ connectorConfigId: config.id, eventType: "message.sent", externalId: message.id, messageId: row.id, payload: message as unknown as Record<string, unknown>, provider: "quo", workspaceId: actor.workspaceId });
  return row;
}

function requireQuoApiKey(config: Record<string, unknown>, secretsEncryptionKey?: string) {
  const apiKey = readQuoApiKey(config, secretsEncryptionKey);
  if (!apiKey) throw badRequest("quo_api_key_required");
  return apiKey;
}

async function getDefaultQuoConfig(database: typeof db, workspaceId: string) {
  const [config] = await database.select().from(connectorConfigs).where(and(eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.connectorKey, "quo"))).orderBy(desc(connectorConfigs.updatedAt)).limit(1);
  if (!config) throw badRequest("quo_not_configured");
  return config;
}

async function upsertQuoChannel(database: typeof db, input: { configId: string; phoneNumber: QuoPhoneNumber; workspaceId: string }) {
  const [existing] = await database.select().from(communicationChannels).where(and(eq(communicationChannels.workspaceId, input.workspaceId), eq(communicationChannels.provider, "quo"), eq(communicationChannels.externalId, input.phoneNumber.id))).limit(1);
  const values = { address: input.phoneNumber.number ?? input.phoneNumber.formattedNumber ?? null, capabilities: input.phoneNumber.restrictions ?? {}, connectorConfigId: input.configId, label: input.phoneNumber.name || input.phoneNumber.formattedNumber || input.phoneNumber.number || "Quo number", lastSyncAt: new Date(), rawPayload: input.phoneNumber as unknown as Record<string, unknown>, status: "connected", updatedAt: new Date() };
  if (existing) {
    const [updated] = await database.update(communicationChannels).set(values).where(eq(communicationChannels.id, existing.id)).returning();
    return updated!;
  }
  const [created] = await database.insert(communicationChannels).values({ ...values, externalId: input.phoneNumber.id, provider: "quo", type: "phone", workspaceId: input.workspaceId }).returning();
  return created!;
}

async function syncQuoIdentities(request: <T>(path: string) => Promise<T>, persist: <T>(operation: (database: typeof db) => Promise<T>) => Promise<T>, input: { automation: QuoAutomationConfig; configId: string; membershipId: string; workspaceId: string; pageToken?: string; counts: QuoSyncCounts; context: QuoRequestContext; cursorResetUsed: boolean; onCursorReset: () => void; onCursorChange: (value: string | undefined) => void; pages: number }) {
  let pageToken = input.pageToken;
  let cursorResetUsed = input.cursorResetUsed;
  let restartPending = false;
  for (let page = 0; page < input.pages; page += 1) {
    const params = new URLSearchParams({ maxResults: "50" });
    if (pageToken) params.set("pageToken", pageToken);
    let payload: { data: QuoContact[]; nextPageToken?: string | null };
    try { payload = await request<typeof payload>(`/v1/contacts?${params.toString()}`); }
    catch (error) {
      if (!pageToken || !isInvalidQuoContactCursorError(error)) throw error;
      pageToken = undefined;
      input.onCursorChange(undefined);
      if (cursorResetUsed) throw error;
      cursorResetUsed = true;
      restartPending = true;
      input.onCursorReset();
      continue; // Failed requests consume the same bounded page budget.
    }
    if (payload.nextPageToken != null && typeof payload.nextPageToken !== "string") throw quoFailure("quo_contacts_response_invalid", "/v1/contacts", input.context, 200);
    for (const contact of payload.data ?? []) {
      const result = await persist((database) => upsertQuoIdentity(database, { automation: input.automation, configId: input.configId, contact, membershipId: input.membershipId, workspaceId: input.workspaceId }));
      if (result) {
        input.counts.crmContacts += result.crmContactCreated ? 1 : 0;
        input.counts.crmLeads += result.crmLeadCreated ? 1 : 0;
      }
      input.counts.identities += 1;
    }
    if (payload.nextPageToken && payload.nextPageToken === pageToken) throw quoFailure("quo_contacts_pagination_stalled", "/v1/contacts", input.context, 200);
    pageToken = payload.nextPageToken ?? undefined;
    restartPending = false;
    input.onCursorChange(pageToken);
    if (!pageToken) break;
  }
  return { nextPageToken: pageToken, hasMore: restartPending || Boolean(pageToken) };
}

async function upsertQuoIdentity(database: typeof db, input: { automation: QuoAutomationConfig; configId: string; contact: QuoContact; membershipId: string; workspaceId: string }) {
  const identity = quoIdentityFromContact(input.contact);
  if (!identity.externalId) return null;
  const [existing] = await database.select().from(communicationIdentities).where(and(eq(communicationIdentities.workspaceId, input.workspaceId), eq(communicationIdentities.provider, "quo"), eq(communicationIdentities.connectorConfigId, input.configId), eq(communicationIdentities.externalId, identity.externalId))).limit(1);
  const automated = await ensureQuoIdentityCrmLink(database, { automation: input.automation, identity, existingContactId: existing?.contactId, membershipId: input.membershipId, workspaceId: input.workspaceId });
  const association = mergeAssociations(automated.association, await findIdentityAssociation(database, input.workspaceId, identity));
  const values = { avatarUrl: identity.avatarUrl, connectorConfigId: input.configId, contactId: association.contactId, displayName: identity.displayName, email: identity.email, firstName: identity.firstName, lastName: identity.lastName, leadId: association.leadId, organizationId: association.organizationId, phone: identity.phone, rawPayload: input.contact as unknown as Record<string, unknown>, source: identity.source, updatedAt: new Date() };
  if (existing) {
    const [updated] = await database.update(communicationIdentities).set(values).where(eq(communicationIdentities.id, existing.id)).returning();
    if (updated?.contactId) await enrichFallbackContact(database, input.workspaceId, updated.contactId, identity);
    return updated ? { identity: updated, crmContactCreated: automated.crmContactCreated, crmLeadCreated: automated.crmLeadCreated } : null;
  }
  const [created] = await database.insert(communicationIdentities).values({ ...values, externalId: identity.externalId, provider: "quo", workspaceId: input.workspaceId }).returning();
  if (created?.contactId) await enrichFallbackContact(database, input.workspaceId, created.contactId, identity);
  return created ? { identity: created, crmContactCreated: automated.crmContactCreated, crmLeadCreated: automated.crmLeadCreated } : null;
}

async function ensureQuoIdentityCrmLink(database: typeof db, input: { automation: QuoAutomationConfig; identity: ReturnType<typeof quoIdentityFromContact>; existingContactId?: string | null; membershipId: string; workspaceId: string }): Promise<{ association: Association; crmContactCreated: boolean; crmLeadCreated: boolean }> {
  const [existingContact] = input.existingContactId ? await database.select().from(contacts).where(and(eq(contacts.workspaceId, input.workspaceId), eq(contacts.id, input.existingContactId), isNull(contacts.archivedAt))).limit(1) : [];
  let association = existingContact ? await contactAssociation(database, input.workspaceId, existingContact) : await findIdentityAssociation(database, input.workspaceId, input.identity);
  let crmContactCreated = false;
  // Directory imports enrich contacts only. Opportunities are created from real inbound interactions.
  if (!input.automation.createContact || association.contactId || (!input.identity.phone && !input.identity.email && !input.identity.displayName)) return { association, crmContactCreated, crmLeadCreated: false };

  const [contact] = await database.insert(contacts).values({
    createdByMembershipId: input.membershipId,
    ownerMembershipId: input.membershipId,
    fullName: !isTechnicalContactName(input.identity.name, input.identity.phone) ? input.identity.name : contactFallbackName(input.identity.phone, input.identity.email),
    firstName: input.identity.firstName,
    lastName: input.identity.lastName,
    primaryEmail: input.identity.email,
    primaryPhone: input.identity.phone,
    type: "person",
    workspaceId: input.workspaceId,
  }).returning();
  if (!contact) return { association, crmContactCreated, crmLeadCreated: false };
  crmContactCreated = true;
  for (const [index, phone] of input.identity.phones.entries()) await database.insert(contactPhones).values({ contactId: contact.id, isPrimary: index === 0, label: "Quo", phone }).onConflictDoNothing();
  for (const [index, email] of input.identity.emails.entries()) await database.insert(contactEmails).values({ contactId: contact.id, isPrimary: index === 0, label: "Quo", email }).onConflictDoNothing();
  association = { contactId: contact.id, organizationId: contact.organizationId ?? undefined };
  return { association, crmContactCreated, crmLeadCreated: false };
}

/** A real inbound interaction may qualify a directory contact into a Sales opportunity, backdated to the interaction. */
async function qualifyQuoInboundOpportunity(database: typeof db, input: { automation: QuoAutomationConfig; contactId: string; membershipId: string; occurredAt: Date; workspaceId: string }) {
  if (!input.automation.createLeadForNewContact) return;
  const linkedLeadIds = (await database.select({ leadId: leadContactLinks.leadId }).from(leadContactLinks).where(eq(leadContactLinks.contactId, input.contactId))).map((link) => link.leadId);
  const existing = await database.select({ id: leads.id }).from(leads).where(and(
    eq(leads.workspaceId, input.workspaceId),
    isNull(leads.archivedAt),
    or(eq(leads.primaryContactId, input.contactId), linkedLeadIds.length ? inArray(leads.id, linkedLeadIds) : undefined),
  )).limit(1);
  if (existing.length) return;
  const target = await resolveQuoLeadTarget(database, input.workspaceId, input.automation);
  if (!target) return;
  const [contact] = await database.select().from(contacts).where(and(eq(contacts.id, input.contactId), eq(contacts.workspaceId, input.workspaceId), isNull(contacts.archivedAt))).limit(1);
  const title = contact ? contactName(contact) : "Quo lead";
  const [lead] = await database.insert(leads).values({
    createdByMembershipId: input.membershipId,
    createdAt: input.occurredAt,
    acquiredAt: input.occurredAt, acquisitionDateSource: "quo_first_inbound",
    primaryContactId: input.contactId,
    pipelineId: target.pipelineId,
    source: "Quo",
    stageId: target.stageId,
    status: "open",
    title,
    workspaceId: input.workspaceId,
  }).returning();
  if (lead) await database.insert(leadContactLinks).values({ contactId: input.contactId, leadId: lead.id, role: "primary" }).onConflictDoNothing();
}

async function resolveQuoLeadTarget(database: typeof db, workspaceId: string, automation: QuoAutomationConfig) {
  const [configuredPipeline] = automation.pipelineId ? await database.select().from(pipelines).where(and(eq(pipelines.id, automation.pipelineId), eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt))).limit(1) : [];
  const [pipeline] = configuredPipeline ? [configuredPipeline] : await database.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.isDefault, true), isNull(pipelines.archivedAt))).orderBy(asc(pipelines.createdAt)).limit(1);
  if (!pipeline) return null;
  const [configuredStage] = automation.stageId ? await database.select().from(pipelineStages).where(and(eq(pipelineStages.id, automation.stageId), eq(pipelineStages.pipelineId, pipeline.id), eq(pipelineStages.workspaceId, workspaceId), isNull(pipelineStages.archivedAt))).limit(1) : [];
  const [stage] = configuredStage ? [configuredStage] : await database.select().from(pipelineStages).where(and(eq(pipelineStages.pipelineId, pipeline.id), eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.type, "open"), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order)).limit(1);
  return stage ? { pipelineId: pipeline.id, stageId: stage.id } : null;
}

async function upsertQuoConversationParticipants(database: typeof db, input: { configId: string; conversationId: string; participants: Array<{ phone?: string; name?: string; raw?: Record<string, unknown>; externalId?: string }>; workspaceId: string; internalPhones: Array<string | null | undefined>; automation: QuoAutomationConfig; membershipId: string }) {
  let synced = 0; let crmContacts = 0; let crmLeads = 0;
  for (const participant of input.participants) {
    if (phonesOverlap([participant.phone], input.internalPhones)) {
      await database.delete(communicationConversationParticipants).where(and(eq(communicationConversationParticipants.workspaceId, input.workspaceId), eq(communicationConversationParticipants.conversationId, input.conversationId), eq(communicationConversationParticipants.address, participant.phone!)));
      continue;
    }
    const identity = await resolveQuoParticipantIdentity(database, { configId: input.configId, participant, workspaceId: input.workspaceId });
    let association = mergeAssociations(identity ? { contactId: identity.contactId ?? undefined, leadId: identity.leadId ?? undefined, organizationId: identity.organizationId ?? undefined } : {}, await findPhoneAssociation(database, input.workspaceId, [participant.phone].filter((phone): phone is string => Boolean(phone))));
    if (!association.contactId && input.automation.createContact && participant.phone && isQuoE164(participant.phone)) {
      const automated = await ensureQuoIdentityCrmLink(database, { automation: input.automation, identity: quoIdentityFromContact({ id: identity?.externalId, name: participant.name, phone: participant.phone }), membershipId: input.membershipId, workspaceId: input.workspaceId });
      association = mergeAssociations(automated.association, association);
      crmContacts += automated.crmContactCreated ? 1 : 0; crmLeads += automated.crmLeadCreated ? 1 : 0;
      if (identity && association.contactId) await database.update(communicationIdentities).set({ contactId: association.contactId, leadId: association.leadId, updatedAt: new Date() }).where(eq(communicationIdentities.id, identity.id));
    }
    const address = participant.phone ?? participant.externalId ?? participant.name;
    if (!address) continue;
    const providerName = identity ? storedQuoName(identity) : undefined;
    const displayName = providerName ?? participant.name ?? identity?.displayName ?? null;
    const values = { address, addressType: participant.phone ? "phone" : "provider", contactId: association.contactId, displayName, externalId: identity?.externalId ?? participant.externalId ?? null, identityId: identity?.id ?? null, leadId: association.leadId, organizationId: association.organizationId, rawPayload: participant.raw, role: "participant", updatedAt: new Date() };
    const [existing] = await database.select().from(communicationConversationParticipants).where(and(eq(communicationConversationParticipants.conversationId, input.conversationId), eq(communicationConversationParticipants.provider, "quo"), eq(communicationConversationParticipants.address, address))).limit(1);
    if (existing) await database.update(communicationConversationParticipants).set(values).where(eq(communicationConversationParticipants.id, existing.id));
    else await database.insert(communicationConversationParticipants).values({ ...values, conversationId: input.conversationId, provider: "quo", workspaceId: input.workspaceId });
    if (association.contactId && providerName && identity) await enrichFallbackContact(database, input.workspaceId, association.contactId, quoIdentityFromContact(identity.rawPayload as QuoContact));
    synced += 1;
  }
  const participants = await database.select().from(communicationConversationParticipants).where(and(eq(communicationConversationParticipants.workspaceId, input.workspaceId), eq(communicationConversationParticipants.conversationId, input.conversationId)));
  const externalParticipants = participants.filter((participant) => !phonesOverlap([participant.address], input.internalPhones));
  if (externalParticipants.length === 1 && externalParticipants[0]!.contactId) await database.update(communicationConversations).set({ contactId: externalParticipants[0]!.contactId, updatedAt: new Date() }).where(and(eq(communicationConversations.workspaceId, input.workspaceId), eq(communicationConversations.id, input.conversationId), isNull(communicationConversations.contactId)));
  return { participants: synced, crmContacts, crmLeads };
}

async function resolveQuoParticipantIdentity(database: typeof db, input: { configId: string; participant: { phone?: string; name?: string; externalId?: string }; workspaceId: string }) {
  if (input.participant.externalId) {
    const [identity] = await database.select().from(communicationIdentities).where(and(eq(communicationIdentities.workspaceId, input.workspaceId), eq(communicationIdentities.connectorConfigId, input.configId), eq(communicationIdentities.provider, "quo"), isNull(communicationIdentities.archivedAt), eq(communicationIdentities.externalId, input.participant.externalId))).limit(1);
    if (identity && storedQuoName(identity)) return identity;
  }
  if (input.participant.phone) {
    const identities = await database.select().from(communicationIdentities).where(and(eq(communicationIdentities.workspaceId, input.workspaceId), eq(communicationIdentities.connectorConfigId, input.configId), eq(communicationIdentities.provider, "quo"), isNull(communicationIdentities.archivedAt)));
    const candidates = identities.filter((row) => phonesOverlap([row.phone, ...quoIdentityFromContact(row.rawPayload as QuoContact).phones], [input.participant.phone]));
    const identity = candidates.find((row) => storedQuoName(row)) ?? candidates.find((row) => !row.externalId.startsWith("phone:")) ?? candidates[0];
    if (identity) return identity;
  }
  const externalId = input.participant.externalId ?? participantIdentityExternalId(input.participant);
  if (!externalId) return null;
  const association = await findPhoneAssociation(database, input.workspaceId, [input.participant.phone].filter((phone): phone is string => Boolean(phone)));
  const values = { connectorConfigId: input.configId, contactId: association.contactId, displayName: input.participant.name ?? input.participant.phone ?? null, leadId: association.leadId, organizationId: association.organizationId, phone: input.participant.phone ?? null, rawPayload: {}, updatedAt: new Date() };
  const [created] = await database.insert(communicationIdentities).values({ ...values, externalId, provider: "quo", workspaceId: input.workspaceId }).onConflictDoNothing().returning();
  if (created) return created;
  const [existing] = await database.select().from(communicationIdentities).where(and(eq(communicationIdentities.workspaceId, input.workspaceId), eq(communicationIdentities.provider, "quo"), eq(communicationIdentities.externalId, externalId))).limit(1);
  return existing ?? null;
}

async function upsertQuoConversation(database: typeof db, input: { association: Association; channelId: string; configId: string; conversation: QuoConversation; workspaceId: string; internalPhones?: Array<string | null | undefined> }) {
  const lastActivityAt = parseDate(input.conversation.lastActivityAt ?? input.conversation.updatedAt);
  const participants = quoParticipants(input.conversation.participants).filter((participant) => !phonesOverlap([participant.phone], input.internalPhones ?? []));
  const title = quoConversationTitle(input.conversation, participants);
  const values = { channelId: input.channelId, connectorConfigId: input.configId, contactId: input.association.contactId, leadId: input.association.leadId, organizationId: input.association.organizationId, lastActivityAt, participants, rawPayload: input.conversation as unknown as Record<string, unknown>, title, updatedAt: new Date() };
  const [existing] = await database.select().from(communicationConversations).where(and(eq(communicationConversations.workspaceId, input.workspaceId), eq(communicationConversations.provider, "quo"), eq(communicationConversations.externalId, input.conversation.id))).limit(1);
  if (existing) {
    const [updated] = await database.update(communicationConversations).set({ ...values, lastActivityAt: sql`greatest(${communicationConversations.lastActivityAt},${lastActivityAt})`, contactId: input.association.contactId ?? existing.contactId, leadId: sql`case when ${communicationConversations.leadLinkSource}='manual' then ${communicationConversations.leadId} else ${input.association.leadId ?? existing.leadId} end`, organizationId: input.association.organizationId ?? existing.organizationId }).where(eq(communicationConversations.id, existing.id)).returning();
    return updated!;
  }
  const [created] = await database.insert(communicationConversations).values({ ...values, externalId: input.conversation.id, provider: "quo", status: "open", workspaceId: input.workspaceId }).returning();
  return created!;
}

async function upsertQuoMessage(database: typeof db, input: { association: Association; channelId: string; configId: string; conversationId: string; message: QuoMessage; workspaceId: string; historical?: boolean }) {
  return database.transaction(async (tx) => {
  const database = tx as unknown as typeof import("@scalyns/db").db;
  const [binding] = await database.select().from(communicationConversations).where(and(eq(communicationConversations.id, input.conversationId), eq(communicationConversations.workspaceId, input.workspaceId))).for("update");
  if (!binding || binding.connectorConfigId !== input.configId) throw notFound("communication_conversation_not_found");
  if (binding.leadLinkSource === "manual") input = { ...input, association: { ...input.association, leadId: binding.leadId ?? undefined } };
  const direction = input.message.direction === "incoming" ? "inbound" : "outbound";
  const createdAt = parseDate(input.message.createdAt) ?? new Date();
  const values = { body: input.message.text, channelId: input.channelId, connectorConfigId: input.configId, contactId: input.association.contactId, conversationId: input.conversationId, direction, fromAddress: phoneFromUnknown(input.message.from), leadId: input.association.leadId, organizationId: input.association.organizationId, providerUserId: input.message.userId, rawPayload: input.message as unknown as Record<string, unknown>, receivedAt: direction === "inbound" ? createdAt : null, sentAt: direction === "outbound" ? createdAt : null, status: mapQuoMessageStatus(input.message.status), toAddresses: (input.message.to ?? []).map(phoneFromUnknown).filter((phone): phone is string => Boolean(phone)), updatedAt: new Date() };
  const [existing] = await database.select().from(communicationMessages).where(and(eq(communicationMessages.workspaceId, input.workspaceId), eq(communicationMessages.provider, "quo"), eq(communicationMessages.externalId, input.message.id))).limit(1);
  await database.update(communicationConversations).set({ lastActivityAt: sql`greatest(${communicationConversations.lastActivityAt},${createdAt})`, ...(!existing && !input.historical && direction === "inbound" && (!binding.readAt || createdAt > binding.readAt) ? { unreadCount: 1 } : {}), updatedAt: new Date() }).where(and(eq(communicationConversations.id, input.conversationId), eq(communicationConversations.workspaceId, input.workspaceId)));
  if (existing) {
    const [updated] = await database.update(communicationMessages).set(values).where(eq(communicationMessages.id, existing.id)).returning();
    return updated!;
  }
  const [created] = await database.insert(communicationMessages).values({ ...values, createdAt, externalId: input.message.id, provider: "quo", workspaceId: input.workspaceId }).returning();
  if (created && !input.historical && direction === "inbound" && input.association.leadId) {
    await emitAutomationEvent(database, {
      workspaceId: input.workspaceId, type: "communication.inbound", resourceType: "lead", resourceId: input.association.leadId,
      dedupeKey: `quo-message:${created.externalId}`,
      payload: { leadId: input.association.leadId, messageId: created.id, conversationId: input.conversationId, channelId: input.channelId, provider: "quo", preview: (created.body ?? "").slice(0, 240), direction: "inbound" },
      occurredAt: createdAt,
    });
  }
  return created!;
  });
}

async function upsertQuoCall(database: typeof db, input: { association: Association; call: QuoCall; channelId: string; configId: string; conversationId: string; workspaceId: string }) {
  return database.transaction(async (tx) => {
  const database = tx as unknown as typeof import("@scalyns/db").db;
  const [binding] = await database.select().from(communicationConversations).where(and(eq(communicationConversations.id, input.conversationId), eq(communicationConversations.workspaceId, input.workspaceId))).for("update");
  if (!binding || binding.connectorConfigId !== input.configId) throw notFound("communication_conversation_not_found");
  if (binding.leadLinkSource === "manual") input = { ...input, association: { ...input.association, leadId: binding.leadId ?? undefined } };
  const startedAt = parseDate(input.call.createdAt);
  const values = { answeredAt: parseDate(input.call.answeredAt), channelId: input.channelId, completedAt: parseDate(input.call.completedAt), connectorConfigId: input.configId, contactId: input.association.contactId, conversationId: input.conversationId, direction: input.call.direction === "incoming" ? "inbound" : "outbound", durationSeconds: input.call.duration, leadId: input.association.leadId, organizationId: input.association.organizationId, participants: quoParticipantPhones(input.call.participants), providerUserId: input.call.userId, rawPayload: input.call as unknown as Record<string, unknown>, startedAt, status: input.call.status, updatedAt: new Date() };
  const [existing] = await database.select().from(communicationCalls).where(and(eq(communicationCalls.workspaceId, input.workspaceId), eq(communicationCalls.provider, "quo"), eq(communicationCalls.externalId, input.call.id))).limit(1);
  if (startedAt) await database.update(communicationConversations).set({ lastActivityAt: sql`greatest(${communicationConversations.lastActivityAt},${startedAt})`, updatedAt: new Date() }).where(and(eq(communicationConversations.id, input.conversationId), eq(communicationConversations.workspaceId, input.workspaceId)));
  if (existing) {
    const [updated] = await database.update(communicationCalls).set(values).where(eq(communicationCalls.id, existing.id)).returning();
    return updated!;
  }
  const [created] = await database.insert(communicationCalls).values({ ...values, externalId: input.call.id, provider: "quo", workspaceId: input.workspaceId }).returning();
  return created!;
  });
}

async function resolveConversationForOutbound(database: typeof db, input: { association: Association; channelId: string; configId: string; message: QuoMessage; workspaceId: string }) {
  if (input.message.conversationId) {
    const row = await upsertQuoConversation(database, { association: input.association, channelId: input.channelId, configId: input.configId, conversation: { id: input.message.conversationId, lastActivityAt: input.message.createdAt, participants: input.message.to ?? [], phoneNumberId: input.message.phoneNumberId ?? "" }, workspaceId: input.workspaceId });
    return row.id;
  }
  throw badRequest("quo_conversation_missing");
}

async function resolveSyncedQuoConversation(database: typeof db, input: { call?: QuoCall; fallback: typeof communicationConversations.$inferSelect; message?: QuoMessage; syncedConversations: Map<string, typeof communicationConversations.$inferSelect>; workspaceId: string }) {
  const externalConversationId = input.message?.conversationId ?? input.call?.conversationId;
  if (externalConversationId) {
    const synced = input.syncedConversations.get(externalConversationId);
    if (synced) return synced.channelId === input.fallback.channelId && synced.connectorConfigId === input.fallback.connectorConfigId ? synced : null;
    const [existing] = await database.select().from(communicationConversations).where(and(eq(communicationConversations.workspaceId, input.workspaceId), eq(communicationConversations.provider, "quo"), eq(communicationConversations.externalId, externalConversationId))).limit(1);
    return existing?.channelId === input.fallback.channelId && existing?.connectorConfigId === input.fallback.connectorConfigId ? existing : null;
  }
  const interactionPhones = input.message ? conversationPhonesForMessage(input.message) : quoParticipantPhones(input.call?.participants);
  return phonesOverlap(interactionPhones, participantPhones(input.fallback.participants)) ? input.fallback : null;
}

function conversationPhonesForMessage(message: QuoMessage) {
  return [phoneFromUnknown(message.from), ...(message.to ?? []).map(phoneFromUnknown)].filter((phone): phone is string => Boolean(phone));
}

function quoMessageParticipants(message: QuoMessage) {
  return [message.from, ...(message.to ?? [])].map((participant) => ({ externalId: externalIdFromUnknown(participant), name: nameFromUnknown(participant), phone: phoneFromUnknown(participant), raw: objectValue(participant) })).filter((participant) => participant.externalId || participant.name || participant.phone);
}

function participantPhones(participants: Array<{ phone?: string; name?: string }> | null | undefined) {
  return (participants ?? []).map((participant) => participant.phone).filter((phone): phone is string => Boolean(phone));
}

function mergeAssociation(conversation: typeof communicationConversations.$inferSelect, association: Association): Association {
  return { contactId: association.contactId ?? conversation.contactId ?? undefined, leadId: association.leadId ?? conversation.leadId ?? undefined, organizationId: association.organizationId ?? conversation.organizationId ?? undefined };
}

function mergeAssociations(primary: Association, fallback: Association): Association {
  return { contactId: primary.contactId ?? fallback.contactId, leadId: primary.leadId ?? fallback.leadId, organizationId: primary.organizationId ?? fallback.organizationId };
}

function quoConversationTitle(conversation: QuoConversation, participants: Array<{ phone?: string; name?: string }>) {
  const raw = conversation as unknown as Record<string, unknown>;
  const title = firstString(raw.name, raw.title, raw.displayName, raw.contactName, raw.customerName, nestedString(raw.contact, "name"), nestedString(raw.customer, "name"));
  return title || participants.map((participant) => participant.name || participant.phone).filter(Boolean).join(", ") || "Quo conversation";
}

function quoParticipants(value: unknown[] | null | undefined) {
  return (value ?? []).map((participant) => ({ externalId: externalIdFromUnknown(participant), name: nameFromUnknown(participant), phone: phoneFromUnknown(participant), raw: objectValue(participant) })).filter((participant) => participant.externalId || participant.name || participant.phone);
}

function quoParticipantPhones(value: unknown[] | null | undefined) {
  return quoParticipants(value).map((participant) => participant.phone).filter((phone): phone is string => Boolean(phone));
}

function phoneFromUnknown(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const object = value as Record<string, unknown>;
  return firstPhoneString(object.phoneNumber, object.phone, object.number, object.value, object.address, object.formattedNumber, nestedString(object.phoneNumber, "number"), nestedString(object.phone, "number"), ...deepStringsByKey(value, ["phone", "phoneNumber", "number", "formattedNumber"]));
}

function nameFromUnknown(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const object = value as Record<string, unknown>;
  return firstString(object.name, object.displayName, object.fullName, object.contactName, nestedString(object.contact, "name"), ...deepStringsByKey(value, ["displayName", "fullName", "contactName", "name"]));
}

function externalIdFromUnknown(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const object = value as Record<string, unknown>;
  return firstString(object.id, object.externalId, object.contactId, nestedString(object.contact, "id"), ...deepStringsByKey(value, ["externalId", "contactId", "id"]));
}

function participantIdentityExternalId(participant: { externalId?: string; phone?: string; name?: string }) {
  return participant.externalId ?? (participant.phone ? (phoneDigits(participant.phone) ? `phone:${phoneDigits(participant.phone)}` : `address:${participant.phone.trim().toLowerCase()}`) : undefined) ?? (participant.name ? `name:${participant.name.toLowerCase()}` : undefined);
}

async function enrichFallbackContact(database: typeof db, workspaceId: string, contactId: string, identity: ReturnType<typeof quoIdentityFromContact>) {
  const [contact] = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId), isNull(contacts.archivedAt))).for("update");
  if (!contact) return;
  const currentName = contact.fullName ?? [contact.firstName, contact.lastName].filter(Boolean).join(" ");
  const nameUpdate = identity.name && isPhoneFallbackName(currentName, contact.primaryPhone) ? { fullName: identity.name, firstName: identity.firstName ?? identity.name, lastName: identity.lastName ?? null } : {};
  await database.update(contacts).set({ ...nameUpdate, primaryEmail: contact.primaryEmail || identity.email, primaryPhone: contact.primaryPhone || identity.phone, updatedAt: new Date() }).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)));
  const phones = await database.select().from(contactPhones).where(eq(contactPhones.contactId, contactId));
  for (const phone of identity.phones) if (!phones.some((row) => phonesOverlap([row.phone], [phone]))) await database.insert(contactPhones).values({ contactId, phone, label: "Quo", isPrimary: !contact.primaryPhone && phone === identity.phone });
  const emails = await database.select().from(contactEmails).where(eq(contactEmails.contactId, contactId));
  for (const email of identity.emails) if (!emails.some((row) => row.email.toLowerCase() === email)) await database.insert(contactEmails).values({ contactId, email, label: "Quo", isPrimary: !contact.primaryEmail && email === identity.email });
}

function nestedString(value: unknown, key: string): string | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? stringValue((value as Record<string, unknown>)[key]) : undefined;
}

function firstString(...values: unknown[]) {
  return values.map(stringValue).find(Boolean);
}

function firstPhoneString(...values: unknown[]) {
  return values.map(stringValue).find((value) => Boolean(value && phoneDigits(value).length >= 7));
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function deepStringsByKey(value: unknown, keys: string[], depth = 0): string[] {
  if (!value || depth > 5) return [];
  if (Array.isArray(value)) return value.flatMap((item) => deepStringsByKey(item, keys, depth + 1));
  if (typeof value !== "object") return [];
  const normalizedKeys = new Set(keys.map((key) => key.toLowerCase()));
  const results: string[] = [];
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (normalizedKeys.has(key.toLowerCase())) {
      const direct = stringValue(child);
      if (direct) results.push(direct);
      if (Array.isArray(child) || child && typeof child === "object") results.push(...leafStrings(child));
    }
    results.push(...deepStringsByKey(child, keys, depth + 1));
  }
  return Array.from(new Set(results));
}

function leafStrings(value: unknown): string[] {
  if (typeof value === "string") return stringValue(value) ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(leafStrings);
  if (!value || typeof value !== "object") return [];
  return Object.values(value as Record<string, unknown>).flatMap(leafStrings);
}

interface Association { contactId?: string; leadId?: string; organizationId?: string }

async function findPhoneAssociation(database: typeof db, workspaceId: string, phones: string[]): Promise<Association> {
  if (!phones.some((phone) => phoneDigits(phone))) return {};
  const contactPhoneRows = await database.select({ contact: contacts, phone: contactPhones.phone }).from(contactPhones).innerJoin(contacts, eq(contactPhones.contactId, contacts.id)).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt)));
  const contactPhoneMatch = contactPhoneRows.find((row) => phonesOverlap(phones, [row.phone]));
  if (contactPhoneMatch) return contactAssociation(database, workspaceId, contactPhoneMatch.contact);

  const primaryContacts = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt)));
  const primaryContact = primaryContacts.find((contact) => phonesOverlap(phones, [contact.primaryPhone]));
  if (primaryContact) return contactAssociation(database, workspaceId, primaryContact);

  const organizationPhoneRows = await database.select({ organization: organizations, phone: organizationPhones.phone }).from(organizationPhones).innerJoin(organizations, eq(organizationPhones.organizationId, organizations.id)).where(and(eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt)));
  const organizationPhoneMatch = organizationPhoneRows.find((row) => phonesOverlap(phones, [row.phone]));
  if (organizationPhoneMatch) return { organizationId: organizationPhoneMatch.organization.id };

  const primaryOrganizations = await database.select().from(organizations).where(and(eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt)));
  const primaryOrganization = primaryOrganizations.find((organization) => phonesOverlap(phones, [organization.primaryPhone]));
  return primaryOrganization ? { organizationId: primaryOrganization.id } : {};
}

async function findIdentityAssociation(database: typeof db, workspaceId: string, identity: { email?: string; phone?: string; phones?: string[] }): Promise<Association> {
  const phoneAssociation = await findPhoneAssociation(database, workspaceId, identity.phones ?? [identity.phone].filter((phone): phone is string => Boolean(phone)));
  if (phoneAssociation.contactId) return phoneAssociation;
  if (!identity.email) return phoneAssociation;
  const [contactEmailMatch] = await database.select({ contact: contacts }).from(contactEmails).innerJoin(contacts, eq(contactEmails.contactId, contacts.id)).where(and(eq(contacts.workspaceId, workspaceId), eq(contactEmails.email, identity.email), isNull(contacts.archivedAt))).limit(1);
  if (contactEmailMatch) return contactAssociation(database, workspaceId, contactEmailMatch.contact);
  const [primaryEmailMatch] = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.primaryEmail, identity.email), isNull(contacts.archivedAt))).limit(1);
  return primaryEmailMatch ? contactAssociation(database, workspaceId, primaryEmailMatch) : phoneAssociation;
}

async function contactAssociation(database: typeof db, workspaceId: string, contact: typeof contacts.$inferSelect): Promise<Association> {
  const [leadLink] = await database.select().from(leadContactLinks).where(eq(leadContactLinks.contactId, contact.id)).limit(1);
  const [lead] = leadLink ? await database.select().from(leads).where(and(eq(leads.id, leadLink.leadId), eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt))).limit(1) : [];
  return { contactId: contact.id, leadId: lead?.id, organizationId: contact.organizationId ?? undefined };
}

function phonesOverlap(left: Array<string | null | undefined>, right: Array<string | null | undefined>) {
  const leftKeys = new Set(left.flatMap(phoneMatchKeys));
  return right.flatMap(phoneMatchKeys).some((key) => leftKeys.has(key));
}

function phoneMatchKeys(value: string | undefined | null) {
  const digits = phoneDigits(value);
  if (!digits) return [];
  const keys = [digits];
  if (digits.length === 11 && digits.startsWith("1")) keys.push(digits.slice(1));
  if (digits.length >= 10) keys.push(digits.slice(-10));
  return Array.from(new Set(keys));
}

function phoneDigits(value: string | undefined | null) {
  return (value ?? "").replace(/\D/g, "");
}

function parseDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function mapQuoMessageStatus(status: string) {
  if (status === "received") return "received";
  if (status === "undelivered") return "failed";
  return status;
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function quoAutomationConfig(config: Record<string, unknown>): QuoAutomationConfig {
  const automation = objectValue(objectValue(config.quo).automation);
  return {
    createContact: automation.createContact === true,
    createLeadForNewContact: automation.createLeadForNewContact === true,
    pipelineId: stringValue(automation.pipelineId),
    stageId: stringValue(automation.stageId),
  };
}

export function buildQuoConfigUpdate(input: { apiKey?: string; defaultPhoneNumberId?: string; webhookKey?: string }, secretsEncryptionKey?: string) {
  return {
    quo: {
      apiKey: input.apiKey ? encryptSecret(input.apiKey, secretsEncryptionKey) : undefined,
      defaultPhoneNumberId: input.defaultPhoneNumberId,
      webhookKey: input.webhookKey ? encryptSecret(input.webhookKey, secretsEncryptionKey) : undefined,
    },
  };
}
