import { createHash } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { communicationConversations, type db } from "@scalyns/db";
import type { QuoSyncFreshness } from "@scalyns/api-contracts";
import { encryptSecret } from "../../shared/crypto/secrets.js";
import { isQuoE164, isQuoPageTokenPath, quoFailure, QuoRequestError, type QuoRequestContext } from "./quo-client.js";
import { numberState, readNumberStates, readThreadState, resourceState, writeThreadState, type QuoNumberState, type QuoWindow } from "./quo-sync-state.js";
import type { QuoCall, QuoConversation, QuoMessage, QuoPhoneNumber } from "./communication.service.js";

type Thread = typeof communicationConversations.$inferSelect;
type Page<T> = { data: T[]; nextPageToken?: string | null };
type Hooks = {
  request: <T>(path: string) => Promise<T>;
  attempt: <T>(operation: () => Promise<T>) => Promise<T | undefined>;
  persist: <T>(operation: (database: typeof db) => Promise<T>) => Promise<T>;
  channel: (phone: QuoPhoneNumber) => Promise<string>;
  conversation: (channelId: string, data: QuoConversation) => Promise<Thread>;
  message: (thread: Thread, message: QuoMessage, historical: boolean) => Promise<void>;
  call: (thread: Thread, call: QuoCall) => Promise<void>;
  participants: (value: unknown[] | undefined) => string[];
  external: (participants: string[]) => string[];
  warn: (code: string) => void;
  countPage: (kind: "conversationPages" | "messagePages" | "callPages") => void;
};

const recentPendingSql = sql`(coalesce(sync_state->'messages'->>'through','') < sync_state->>'targetThrough' or coalesce(sync_state->'calls'->>'through','') < sync_state->>'targetThrough')`;
const historyPendingSql = sql`(coalesce(sync_state->'messages'->'history'->>'done','false') <> 'true' or coalesce(sync_state->'calls'->'history'->>'done','false') <> 'true')`;

/** Fixed windows, per-number cursors and round-robin work keep a busy number from starving the others. */
export async function syncQuoTimeline(database: typeof db, phones: QuoPhoneNumber[], input: { workspaceId: string; configId: string; storedState: unknown; key?: string; pageSize: number; context: QuoRequestContext; onStateToken: (value: string) => void }, hooks: Hooks) {
  const now = new Date().toISOString();
  const states = readNumberStates(input.storedState, input.key, now);
  const channels = new Map<string, string>();
  const resets = new Set<string>(); const blockedDiscovery = new Set<string>();
  for (const phone of phones) { channels.set(phone.id, await hooks.channel(phone)); states[phone.id] = numberState(states[phone.id], now); }
  const stateForSave = () => encryptSecret(JSON.stringify(Object.fromEntries(phones.map((phone) => [phone.id, states[phone.id]]))), input.key)!;
  const scope = (channelId: string) => and(eq(communicationConversations.workspaceId, input.workspaceId), eq(communicationConversations.connectorConfigId, input.configId), eq(communicationConversations.channelId, channelId), isNull(communicationConversations.archivedAt));
  const saveState = async (row: Thread, state: ReturnType<typeof readThreadState>) => {
    await hooks.persist((tx) => tx.update(communicationConversations).set({ syncState: writeThreadState(state, input.key) }).where(and(eq(communicationConversations.id, row.id), eq(communicationConversations.workspaceId, input.workspaceId), eq(communicationConversations.connectorConfigId, input.configId))));
  };
  const fetchPage = async <T>(endpoint: string, params: URLSearchParams, resetKey: string, onReset: () => Promise<void>): Promise<Page<T>> => {
    try { return await hooks.request<Page<T>>(`${endpoint}?${params}`); }
    catch (error) {
      if (!(error instanceof QuoRequestError) || !params.has("pageToken") || error.diagnostic.upstreamStatus !== 400 || error.diagnostic.endpoint !== endpoint || !(error.diagnostic.fields?.length ? error.diagnostic.fields.some((field) => isQuoPageTokenPath(field.path)) : /^\/?pageToken\s*:/i.test(error.diagnostic.providerMessage ?? ""))) throw error;
      params.delete("pageToken"); await onReset();
      if (resets.has(resetKey)) throw error;
      resets.add(resetKey); hooks.warn("quo_timeline_cursor_reset");
      return hooks.request<Page<T>>(`${endpoint}?${params}`);
    }
  };
  const fetchConversations = async (phone: QuoPhoneNumber, window: QuoWindow, advance: boolean, unfiltered = false) => {
    const discoveryKey = `${phone.id}:${window.after ?? "history"}:${window.before}`;
    if (blockedDiscovery.has(discoveryKey)) return false;
    const params = new URLSearchParams({ maxResults: String(input.pageSize), phoneNumbers: phone.id });
    if (!unfiltered) params.set("updatedBefore", window.before);
    if (!unfiltered && window.after) params.set("updatedAfter", window.after);
    if (window.pageToken) params.set("pageToken", window.pageToken);
    const result = await hooks.attempt(async () => {
      const page = await fetchPage<QuoConversation>("/v1/conversations", params, discoveryKey, async () => { window.pageToken = undefined; window.done = false; input.onStateToken(stateForSave()); }); hooks.countPage("conversationPages");
      for (const conversation of page.data) {
        if (conversation.phoneNumberId !== phone.id) throw quoFailure("quo_channel_mismatch", "/v1/conversations", input.context, 200);
        const row = await hooks.conversation(channels.get(phone.id)!, conversation);
        const state = readThreadState(row.syncState, input.key);
        const revision = createHash("sha256").update(JSON.stringify([conversation.lastActivityAt, conversation.updatedAt, conversation.lastActivityId, conversation.name, conversation.participants])).digest("hex");
        if (state.revision !== revision || !state.targetThrough || Date.parse(state.targetThrough) < Date.parse(now) - 5 * 60_000) {
          state.revision = revision; state.targetThrough = now; await saveState(row, state);
        }
      }
      if (page.nextPageToken != null && typeof page.nextPageToken !== "string") throw quoFailure("quo_response_invalid", "/v1/conversations", input.context, 200);
      if (page.nextPageToken && page.nextPageToken === window.pageToken) throw quoFailure("quo_conversations_pagination_stalled", "/v1/conversations", input.context, 200);
      if (advance) { window.pageToken = page.nextPageToken ?? undefined; window.done = !window.pageToken; }
      input.onStateToken(stateForSave());
      return true;
    });
    if (!result) blockedDiscovery.add(discoveryKey);
    return result === true;
  };
  // The v1 updatedAt field is nullable: an unfiltered head also discovers activity-only updates.
  for (const phone of phones) {
    const state = states[phone.id]!;
    await fetchConversations(phone, { before: now, done: false }, false, true);
    if (!state.recent.pageToken) await fetchConversations(phone, state.recent, true);
  }
  for (let round = 0; round < 2; round++) for (const phone of phones) {
    const state = states[phone.id]!;
    if (!state.recent.done) await fetchConversations(phone, state.recent, true);
  }

  const runResources = async (lane: "recent" | "history", budget: number) => {
    let remaining = budget;
    const failed = new Set<string>();
    while (remaining > 0) {
      let progressed = false;
      for (const phone of phones) {
        if (!remaining) break;
        const candidates = await database.select().from(communicationConversations).where(and(scope(channels.get(phone.id)!), sql`sync_state ? 'targetThrough'`, lane === "recent" ? recentPendingSql : sql`${historyPendingSql} and not ${recentPendingSql}`)).orderBy(sql`${communicationConversations.lastActivityAt} desc nulls last`, communicationConversations.id).limit(30);
        const row = candidates.find((candidate) => !failed.has(candidate.id));
        if (!row) continue;
        const state = readThreadState(row.syncState, input.key); const target = state.targetThrough!;
        const participants = [...new Set(hooks.external(hooks.participants(row.participants)))];
        for (const kind of ["messages", "calls"] as const) {
          const resource = resourceState(state[kind], row.lastActivityAt?.toISOString() ?? null, target); state[kind] = resource;
          const window = resource[lane];
          if (window.done) continue;
          if (!participants.length || kind === "messages" && (participants.length > 10 || !participants.every(isQuoE164)) || kind === "calls" && participants.length !== 1) {
            if (lane === "recent") hooks.warn(kind === "calls" ? "quo_calls_group_unsupported" : participants.length > 10 ? "quo_messages_group_limit" : "quo_messages_unsupported_participant");
            resource.recent.done = true; resource.history.done = true; resource.through = target;
            progressed = true; await saveState(row, state); continue;
          }
          if (!remaining) break;
          remaining--; progressed = true;
          const success = await hooks.attempt(async () => {
            const params = new URLSearchParams({ phoneNumberId: phone.id, maxResults: "100", createdBefore: window.before });
            if (window.after) params.set("createdAfter", window.after);
            if (window.pageToken) params.set("pageToken", window.pageToken);
            for (const participant of participants) params.append("participants", participant);
            const page = await fetchPage<QuoMessage | QuoCall>(`/v1/${kind}`, params, `${row.id}:${kind}:${lane}`, async () => { window.pageToken = undefined; window.done = false; await saveState(row, state); });
            hooks.countPage(kind === "messages" ? "messagePages" : "callPages");
            for (const item of page.data) {
              if (item.phoneNumberId && item.phoneNumberId !== phone.id) throw quoFailure("quo_channel_mismatch", `/v1/${kind}`, input.context, 200);
              if (kind === "messages") await hooks.message(row, item as QuoMessage, lane === "history" || Date.parse(item.createdAt ?? now) < Date.parse(now) - 7 * 86_400_000); else await hooks.call(row, item as QuoCall);
            }
            if (page.nextPageToken != null && typeof page.nextPageToken !== "string") throw quoFailure("quo_response_invalid", `/v1/${kind}`, input.context, 200);
            if (page.nextPageToken && page.nextPageToken === window.pageToken) throw quoFailure("quo_interactions_pagination_stalled", `/v1/${kind}`, input.context, 200);
            window.pageToken = page.nextPageToken ?? undefined; window.done = !window.pageToken;
            if (lane === "recent" && window.done) resource.through = window.before;
            await saveState(row, state); return true;
          });
          if (!success) failed.add(row.id);
        }
      }
      if (!progressed) break;
    }
  };
  await runResources("recent", 112);
  // Old discovery and interaction backfill use their own small budget after all recent lanes.
  for (const phone of phones) if (!states[phone.id]!.history.done) await fetchConversations(phone, states[phone.id]!.history, true, true);
  await runResources("recent", 28);
  await runResources("history", 28);

  const freshness = await describeQuoTimeline(database, phones, channels, states, input.workspaceId, input.configId);
  return { stateToken: stateForSave(), freshness };
}

export async function describeQuoTimeline(database: typeof db, phones: QuoPhoneNumber[], channels: Map<string, string>, states: Record<string, QuoNumberState>, workspaceId: string, configId: string): Promise<QuoSyncFreshness> {
  const numbers: QuoSyncFreshness["numbers"] = [];
  for (const phone of phones) {
    const [summary] = await database.select({ latest: sql<string | null>`max(${communicationConversations.lastActivityAt})`, recent: sql<number>`count(*) filter (where ${recentPendingSql})::int`, history: sql<number>`count(*) filter (where sync_state ? 'targetThrough' and ${historyPendingSql})::int` }).from(communicationConversations).where(and(eq(communicationConversations.workspaceId, workspaceId), eq(communicationConversations.connectorConfigId, configId), eq(communicationConversations.channelId, channels.get(phone.id)!), isNull(communicationConversations.archivedAt)));
    const state = states[phone.id]!;
    const recentPending = !state.recent.done || !state.history.done || Number(summary?.recent) > 0;
    if (!recentPending) state.checkedThrough = state.recent.before;
    numbers.push({ phoneNumberId: phone.id, label: phone.name ?? phone.id, latestActivityAt: summary?.latest ? new Date(summary.latest).toISOString() : null, checkedThrough: state.checkedThrough ?? null,
      recentPending, historyPending: !state.history.done || Number(summary?.history) > 0, pendingThreads: Math.max(Number(summary?.recent ?? 0), Number(summary?.history ?? 0)) });
  }
  const checked = numbers.map((number) => number.checkedThrough).filter((value): value is string => Boolean(value)).sort();
  return { numbers, latestActivityAt: numbers.map((number) => number.latestActivityAt).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null,
    checkedThrough: checked.length === numbers.length ? checked[0] ?? null : null, recentPending: numbers.some((number) => number.recentPending), historyPending: numbers.some((number) => number.historyPending), contactsPending: false };
}
