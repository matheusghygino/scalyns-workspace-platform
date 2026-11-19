import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  communicationCalls, communicationChannels, communicationConversationParticipants, communicationConversations,
  communicationMessages, connectorConfigs, crmServices, leads, type aiReports, type db,
} from "@scalyns/db";
import type { AiReportCoverage, AiReportMetrics, AiRuleConfig, AiSource } from "@scalyns/api-contracts";
import { getLead } from "../pipelines/pipeline.service.js";
import { integrationReadWhere } from "../integrations/integration.policy.js";
import { safeQuoFreshness } from "../communications/quo-sync-state.js";
import { readQuoApiKey } from "../connectors/connector.service.js";
import { aiLeadHash, quoContent, summarySchema, transcriptSchema } from "./ai.context.js";
import type { AiActor } from "./ai.policy.js";
import { splitReportSources } from "./ai.report-model.js";
import { listActivities } from "../activities/activity.service.js";
import { listWorkRequests } from "../work-requests/work-request.service.js";
import { resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { acquisitionBusinessSummary } from "../acquisition/acquisition-cycle.service.js";

type Report = typeof aiReports.$inferSelect;
const phone = (value: string) => value.replace(/\D/g, "");
const object = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const emptyReportCoverage = (): AiReportCoverage => ({ syncComplete: false, lastSyncAt: null, warnings: [], transcriptsAvailable: 0, unavailableCalls: 0, analyzedChunks: 0 });

export async function collectReportData(database: typeof db, report: Report, actor: AiActor, config: AiRuleConfig, beforeWork: () => Promise<void> = async () => undefined) {
  const connectionId = String(report.config.sourceConnectionId);
  const window = (column: ReturnType<typeof sql>) => and(sql`${column} >= ${report.windowStart}`, sql`${column} < ${report.windowEnd}`);
  const [channels, messages, calls, participants, sourceRows] = await Promise.all([
    database.select().from(communicationChannels).where(and(eq(communicationChannels.workspaceId, report.workspaceId), eq(communicationChannels.connectorConfigId, connectionId), inArray(communicationChannels.id, config.channelIds))),
    database.select().from(communicationMessages).where(and(eq(communicationMessages.workspaceId, report.workspaceId), eq(communicationMessages.connectorConfigId, connectionId), inArray(communicationMessages.channelId, config.channelIds), window(sql`coalesce(${communicationMessages.sentAt},${communicationMessages.receivedAt},${communicationMessages.createdAt})`))).orderBy(asc(communicationMessages.createdAt), asc(communicationMessages.id)),
    database.select().from(communicationCalls).where(and(eq(communicationCalls.workspaceId, report.workspaceId), eq(communicationCalls.connectorConfigId, connectionId), inArray(communicationCalls.channelId, config.channelIds), window(sql`coalesce(${communicationCalls.startedAt},${communicationCalls.createdAt})`))).orderBy(asc(communicationCalls.startedAt), asc(communicationCalls.id)),
    database.select({ conversationId: communicationConversationParticipants.conversationId, address: communicationConversationParticipants.address, name: communicationConversationParticipants.displayName }).from(communicationConversationParticipants)
      .innerJoin(communicationConversations, eq(communicationConversations.id, communicationConversationParticipants.conversationId))
      .where(and(eq(communicationConversationParticipants.workspaceId, report.workspaceId), eq(communicationConversations.connectorConfigId, connectionId), inArray(communicationConversations.channelId, config.channelIds))),
    database.select().from(connectorConfigs).where(and(eq(connectorConfigs.workspaceId, report.workspaceId), eq(connectorConfigs.id, connectionId))),
  ]);
  const scopedMessages = config.sources.includes("sms") ? messages : [];
  const scopedCalls = config.sources.includes("calls") ? calls : [];
  const ids = [...new Set([...scopedMessages, ...scopedCalls].map((entry) => entry.conversationId).filter((id): id is string => Boolean(id)))];
  const conversations = ids.length ? await database.select().from(communicationConversations).where(and(eq(communicationConversations.workspaceId, report.workspaceId), eq(communicationConversations.connectorConfigId, connectionId), inArray(communicationConversations.id, ids), isNull(communicationConversations.archivedAt))) : [];
  const internalPhones = new Set(channels.map((channel) => phone(channel.address ?? "")));
  const coverage = emptyReportCoverage();
  const source = sourceRows[0];
  const freshness = safeQuoFreshness(object(object(source?.config.quo).lastSyncSummary).freshness);
  coverage.lastSyncAt = source?.lastSyncAt?.toISOString() ?? null;
  const selectedNumbers = channels.map((channel) => freshness?.numbers.find((number) => number.phoneNumberId === channel.externalId));
  const recentWindow = report.windowStart.getTime() >= Date.now() - 7 * 86_400_000;
  const through = new Date(Math.min(report.windowEnd.getTime(), Date.now() - 60_000)).toISOString();
  coverage.syncComplete = selectedNumbers.length > 0 && selectedNumbers.every((number) => number && !number.recentPending && number.checkedThrough && number.checkedThrough >= through && (recentWindow || !number.historyPending));
  if (!coverage.syncComplete) coverage.warnings.push("quo_period_coverage_unverified");
  if (report.windowEnd.getTime() > Date.now()) coverage.warnings.push("observation_period_still_open");
  if ([...scopedMessages, ...scopedCalls].some((entry) => !entry.conversationId)) coverage.warnings.push("quo_unlinked_records_in_metrics");
  if (conversations.length !== ids.length) coverage.warnings.push("quo_archived_conversations_not_analyzed");
  if (scopedMessages.some((message) => !message.body?.trim())) coverage.warnings.push("quo_message_text_unavailable");
  const metrics: AiReportMetrics = {
    messages: scopedMessages.length, inboundMessages: scopedMessages.filter((message) => message.direction === "inbound").length,
    outboundMessages: scopedMessages.filter((message) => message.direction === "outbound").length,
    calls: scopedCalls.length, answeredCalls: scopedCalls.filter((call) => Boolean(call.answeredAt)).length,
    missedCalls: scopedCalls.filter((call) => /missed|no.answer|busy|unanswered/i.test(call.status)).length,
    conversations: conversations.length, externalContacts: 0, dialogueContacts: 0, awaitingTeam: 0, awaitingCustomer: 0, salesOutcomes: {},
    byChannel: channels.map((channel) => ({ id: channel.id, label: channel.label,
      messages: scopedMessages.filter((message) => message.channelId === channel.id).length,
      calls: scopedCalls.filter((call) => call.channelId === channel.id).length,
      missedCalls: scopedCalls.filter((call) => call.channelId === channel.id && /missed|no.answer|busy|unanswered/i.test(call.status)).length,
    })), services: [],
  };
  const items = [];
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  for (const [index, conversation] of conversations.entries()) {
    if (index % 10 === 0) await beforeWork();
    let linkedLead: Awaited<ReturnType<typeof getLead>> | null = null;
    if (conversation.leadId) {
      try { linkedLead = await getLead(database, { ...actor, scope: "workspace", leadId: conversation.leadId }); }
      catch (error) { if (!(error && typeof error === "object" && "status" in error && [403, 404].includes(Number(error.status)))) throw error; }
    } else if (conversation.contactId) {
      const candidates = await database.select({ id: leads.id }).from(leads).where(and(eq(leads.workspaceId, report.workspaceId), eq(leads.primaryContactId, conversation.contactId), eq(leads.pipelineId, String(report.config.pipelineId)), isNull(leads.archivedAt)));
      if (candidates.length === 1) {
        try { linkedLead = await getLead(database, { ...actor, scope: "workspace", leadId: candidates[0]!.id }); }
        catch (error) { if (!(error && typeof error === "object" && "status" in error && [403, 404].includes(Number(error.status)))) throw error; }
      }
    }
    const people = participants.filter((row) => row.conversationId === conversation.id);
    const messageAddresses = scopedMessages.filter((message) => message.conversationId === conversation.id).flatMap((message) => [message.fromAddress ?? "", ...(message.toAddresses ?? [])]);
    const addresses = [...new Set([...people.map((row) => row.address ?? ""), ...conversation.participants.map((participant) => participant.phone ?? ""), ...messageAddresses].map(phone).filter((address) => address.length >= 7 && !internalPhones.has(address)))].sort();
    const personKey = conversation.contactId ? `contact:${conversation.contactId}` : addresses.length ? `phone:${addresses.join(",")}` : `conversation:${conversation.id}`;
    const messageSources: AiSource[] = scopedMessages.filter((message) => message.conversationId === conversation.id && message.body?.trim() && !["failed", "undelivered"].includes(message.status)).map((message) => ({
      id: `sms:${message.id}`, resourceId: message.id, kind: "sms", occurredAt: (message.sentAt ?? message.receivedAt ?? message.createdAt).toISOString(),
      speaker: message.direction === "inbound" ? "external" : message.direction === "outbound" ? "internal" : "unknown", text: message.body!,
    }));
    const callRecords = scopedCalls.filter((call) => call.conversationId === conversation.id).map((call) => ({ id: call.id, externalId: call.externalId, conversationId: call.conversationId, channelId: call.channelId, participants: call.participants, status: call.status, direction: call.direction, durationSeconds: call.durationSeconds, startedAt: (call.startedAt ?? call.createdAt).toISOString(), completedAt: call.completedAt?.toISOString() ?? null }));
    const metadata: AiSource[] = callRecords.map((call) => ({ id: `metadata:${call.id}`, resourceId: call.id, kind: "summary", speaker: "unknown", occurredAt: call.startedAt, text: `Call metadata only: ${call.direction}, status ${call.status}, duration ${call.durationSeconds ?? "unknown"} seconds. This is not a transcript and does not establish dialogue or a business outcome.` }));
    const role = config.reporting?.channelRoles.find((entry) => entry.channelId === conversation.channelId);
    let openActivities: Array<{ id: string; title: string; dueAt: string | null }> = [];
    let openWorkRequests: Array<{ id: string; title: string; status: string }> = [];
    if (linkedLead || conversation.contactId) {
      if (config.planner?.activities) {
        const activities = await listActivities(database, { workspaceId: actor.workspaceId, membershipId: actor.membershipId, scope: "workspace", filters: { limit: 200, offset: 0, status: "pending", ...(linkedLead ? { leadId: linkedLead.id } : { contactId: conversation.contactId! }) } });
        openActivities = activities.activities.filter((activity) => activity.visibility === "workspace").map((activity) => ({ id: activity.id, title: activity.title, dueAt: activity.dueAt?.toISOString() ?? null }));
        if (activities.pagination.hasMore) coverage.warnings.push("crm_open_work_context_limited");
      }
      if (config.planner?.workRequests) {
        const work = await listWorkRequests(database, { access, filters: { limit: 200, offset: 0, visibility: "workspace", ...(conversation.contactId ? { contactId: conversation.contactId } : {}) } });
        openWorkRequests = work.workRequests.filter((request) => !["done", "archived", "canceled"].includes(request.status) && (conversation.contactId || request.relatedProjectRef === `lead:${linkedLead?.id}` || request.customFields.leadId === linkedLead?.id)).map((request) => ({ id: request.id, title: request.title, status: request.status }));
        if (work.total > 200) coverage.warnings.push("crm_open_work_context_limited");
      }
    }
    items.push({
      workspaceId: report.workspaceId, reportId: report.id, conversationId: conversation.id,
      callIds: callRecords.map((call) => call.id),
      leadId: linkedLead?.id ?? null, contactId: conversation.contactId,
      name: conversation.title ?? people.find((row) => row.name)?.name ?? addresses[0] ?? conversation.externalId, personKey,
      sources: splitReportSources([...messageSources, ...metadata]) as unknown as Array<Record<string, unknown>>,
      context: { calls: callRecords, sourcesLoaded: false, channelId: conversation.channelId,
        channelLabel: channels.find((channel) => channel.id === conversation.channelId)?.label ?? "Quo",
        areaHint: role?.area ?? "both", ownerMembershipId: role?.ownerMembershipId ?? conversation.assignedToMembershipId ?? null,
        externalId: conversation.externalId,
        openActivities, openWorkRequests,
        lead: linkedLead ? { id: linkedLead.id, title: linkedLead.title, stageId: linkedLead.stageId, pipelineId: linkedLead.pipelineId, status: linkedLead.status, recordKind: linkedLead.recordKind, snapshotHash: aiLeadHash(linkedLead) } : null,
      },
    });
  }
  // Missed or call-only records may not have a conversation yet. Analyze them by
  // external phone/channel instead of only counting them in volume metrics.
  const unlinkedCalls = scopedCalls.filter((call) => !call.conversationId);
  const callGroups = new Map<string, typeof unlinkedCalls>();
  for (const call of unlinkedCalls) {
    const addresses = [...new Set((call.participants ?? []).map(phone).filter((address) => address.length >= 7 && !internalPhones.has(address)))].sort();
    const key = `${call.channelId ?? "none"}:${addresses[0] ?? call.id}`;
    callGroups.set(key, [...(callGroups.get(key) ?? []), call]);
  }
  for (const [key, groupedCalls] of callGroups) {
    const first = groupedCalls[0]!;
    const addresses = [...new Set(groupedCalls.flatMap((call) => (call.participants ?? []).map(phone)).filter((address) => address.length >= 7 && !internalPhones.has(address)))].sort();
    const role = config.reporting?.channelRoles.find((entry) => entry.channelId === first.channelId);
    const callRecords = groupedCalls.map((call) => ({ id: call.id, externalId: call.externalId, conversationId: call.conversationId, channelId: call.channelId, participants: call.participants, status: call.status, direction: call.direction, durationSeconds: call.durationSeconds, startedAt: (call.startedAt ?? call.createdAt).toISOString(), completedAt: call.completedAt?.toISOString() ?? null }));
    const metadata: AiSource[] = callRecords.map((call) => ({ id: `metadata:${call.id}`, resourceId: call.id, kind: "summary", speaker: "unknown", occurredAt: call.startedAt, text: `Call metadata only: ${call.direction}, status ${call.status}, duration ${call.durationSeconds ?? "unknown"} seconds. This is not a transcript and does not establish dialogue or a business outcome.` }));
    items.push({
      workspaceId: report.workspaceId, reportId: report.id, conversationId: null,
      callIds: callRecords.map((call) => call.id),
      leadId: null, contactId: null,
      name: addresses[0] ?? first.externalId,
      personKey: addresses.length ? `phone:${addresses.join(",")}` : `call:${first.id}`,
      sources: splitReportSources(metadata) as unknown as Array<Record<string, unknown>>,
      context: { calls: callRecords, sourcesLoaded: false, channelId: first.channelId,
        channelLabel: channels.find((channel) => channel.id === first.channelId)?.label ?? "Quo",
        areaHint: role?.area ?? "both", ownerMembershipId: role?.ownerMembershipId ?? null,
        externalId: first.externalId, openActivities: [], openWorkRequests: [], lead: null,
        callOnly: true, groupKey: key,
      },
    });
  }
  metrics.externalContacts = new Set(items.map((item) => item.personKey)).size;
  const services = await database.select().from(crmServices).where(and(eq(crmServices.workspaceId, report.workspaceId), eq(crmServices.countsAsService, true),
    or(window(sql`${crmServices.scheduledAt}`), window(sql`${crmServices.completedAt}`)),
    or(eq(crmServices.provider, "manual"), integrationReadWhere(report.workspaceId, "jobber.read", crmServices.connectorConfigId)),
  ));
  for (const [index, service] of services.entries()) {
    if (index % 20 === 0) await beforeWork();
    if (service.leadId) {
      try { await getLead(database, { ...actor, scope: "workspace", leadId: service.leadId }); }
      catch (error) { if (error && typeof error === "object" && "status" in error && [403, 404].includes(Number(error.status))) continue; throw error; }
    }
    metrics.services.push({ id: service.id, title: service.title, status: service.status, provider: service.provider, scheduledAt: service.scheduledAt?.toISOString() ?? null, completedAt: service.completedAt?.toISOString() ?? null, contactId: service.contactId, leadId: service.leadId });
  }
  coverage.warnings = [...new Set(coverage.warnings)];
  const business = await acquisitionBusinessSummary(database, { ...actor, scope: "workspace" }, { timezone: report.timezone, period: { from: report.windowStart.toISOString(), to: report.windowEnd.toISOString(), endExclusive: true } });
  metrics.business = business.summary;
  return { items, metrics, coverage, jobberConnectionIds: [...new Set(services.filter((service) => service.provider === "jobber" && metrics.services.some((entry) => entry.id === service.id)).map((service) => service.connectorConfigId).filter((id): id is string => Boolean(id)))] };
}

type ReportCall = { id: string; externalId: string; status: string; startedAt: string; completedAt: string | null };
type CallContent = { summary?: string[]; transcript?: Array<{ content: string; start: number; end: number; userId: string | null; identifier: string | null }>; error?: string; status?: string };
const callCacheTtlMs = 24 * 60 * 60_000;

export async function loadReportCallSources(
  database: typeof db,
  workspaceId: string,
  connection: { config: Record<string, unknown> },
  calls: ReportCall[],
  callContent: AiRuleConfig["callContent"],
  beforeNetwork: () => Promise<void>,
  encryptionKey?: string,
  refresh = false,
) {
  let key: string | undefined;
  let keyError: string | undefined;
  try { key = readQuoApiKey(connection.config, encryptionKey); }
  catch { keyError = "quo_api_key_required"; }
  const cachedRows = calls.length ? await database.select({ id: communicationCalls.id, content: communicationCalls.content, contentFetchedAt: communicationCalls.contentFetchedAt, contentError: communicationCalls.contentError })
    .from(communicationCalls).where(and(eq(communicationCalls.workspaceId, workspaceId), inArray(communicationCalls.id, calls.map((call) => call.id)))) : [];
  const cached = new Map(cachedRows.map((row) => [row.id, row]));
  const sources: AiSource[] = [], allSources: AiSource[] = [], warnings: string[] = [];
  let transcriptsAvailable = 0, unavailableCalls = 0;
  for (const call of calls) {
    if (!/^AC[\w-]+$/.test(call.externalId)) {
      unavailableCalls++; warnings.push("quo_call_id_unavailable"); continue;
    }
    const row = cached.get(call.id);
    let content = (row?.content ?? {}) as CallContent;
    const fresh = row?.contentFetchedAt && Date.now() - row.contentFetchedAt.getTime() < callCacheTtlMs;
    if (refresh || !fresh || (!content.summary?.length && !content.transcript?.length)) {
      if (key) {
        const fetched: CallContent = { summary: [], transcript: [] };
        const fetchPart = async (kind: "summary" | "transcript") => {
          try {
            const payload = await quoContent(key!, `/v1/${kind === "transcript" ? "call-transcripts" : "call-summaries"}/${encodeURIComponent(call.externalId)}`, beforeNetwork);
            if (typeof payload === "string") { warnings.push(`quo_call_${kind}_${payload}`); return; }
            if (kind === "summary") {
              const parsed = summarySchema.safeParse(payload);
              if (!parsed.success || parsed.data.data.callId !== call.externalId || parsed.data.data.status !== "completed") return;
              fetched.summary = (parsed.data.data.summary ?? []).filter((text) => text.trim());
            } else {
              const parsed = transcriptSchema.safeParse(payload);
              if (!parsed.success || parsed.data.data.callId !== call.externalId || parsed.data.data.status !== "completed") return;
              fetched.transcript = (parsed.data.data.dialogue ?? []).filter((segment) => segment.content.trim());
            }
          } catch (error) {
            warnings.push(`quo_call_${kind}_${error instanceof Error ? error.message : "unavailable"}`);
          }
        };
        // Both are persisted for approvals; the summary is preferred for the compact LLM input.
        await fetchPart("summary");
        await fetchPart("transcript");
        fetched.status = fetched.summary?.length && fetched.transcript?.length ? "complete" : fetched.summary?.length || fetched.transcript?.length ? "partial" : "unavailable";
        if (!fetched.summary?.length && !fetched.transcript?.length) { unavailableCalls++; warnings.push("quo_call_content_unavailable"); }
        content = fetched;
        await database.update(communicationCalls).set({ content: fetched as unknown as Record<string, unknown>, contentStatus: fetched.status, contentFetchedAt: new Date(), contentError: fetched.status === "unavailable" ? keyError ?? "quo_call_content_unavailable" : null, updatedAt: new Date() }).where(and(eq(communicationCalls.id, call.id), eq(communicationCalls.workspaceId, workspaceId)));
      } else if (content.summary?.length || content.transcript?.length) {
        warnings.push("quo_call_api_key_unavailable_using_cached_content");
      } else {
        unavailableCalls++; warnings.push(keyError ?? "quo_call_content_unavailable");
      }
    }
    const summarySources: AiSource[] = (content.summary ?? []).filter((text) => text.trim()).map((text, index) => ({ id: `call:${call.id}:summary:${index}`, resourceId: call.id, kind: "summary", occurredAt: call.startedAt, text, speaker: "unknown" }));
    const transcriptSources: AiSource[] = (content.transcript ?? []).filter((segment) => segment.content.trim()).map((segment, index) => ({ id: `call:${call.id}:transcript:${index}`, resourceId: call.id, kind: "transcript", occurredAt: call.startedAt, text: segment.content, speaker: segment.userId ? "internal" : segment.identifier ? "external" : "unknown", startSeconds: segment.start, endSeconds: segment.end }));
    if (transcriptSources.length) transcriptsAvailable++;
    const preferred = callContent === "summary"
      ? summarySources.length ? summarySources : transcriptSources
      : callContent === "transcript"
        ? transcriptSources.length ? transcriptSources : summarySources
        : summarySources.length
          ? [...summarySources, ...transcriptSources.slice(0, 12)]
          : transcriptSources;
    sources.push(...preferred);
    allSources.push(...summarySources, ...transcriptSources);
    for (const [kind, list] of [["summary", summarySources], ["transcript", transcriptSources]] as const)
      if (!list.length && !/missed|no.answer|busy|unanswered/i.test(call.status)) warnings.push(`quo_call_${kind}_unavailable`);
  }
  return { sources: splitReportSources(sources), allSources: splitReportSources(allSources), warnings: [...new Set(warnings)], transcriptsAvailable, unavailableCalls };
}

