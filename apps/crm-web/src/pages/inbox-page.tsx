import { fetchJson, getLocale, quoErrorMessage } from "@scalyns/sdk";
import { Alert, Badge, Button, Input, Overlay, QuoSyncDiagnostics, QuoSyncStatus, Select } from "@scalyns/ui";
import type { QuoDiagnostic, QuoSyncWarning, QuoSyncFreshness } from "@scalyns/sdk";
import { FormEvent, useEffect, useRef, useState } from "react";
import { AiConversationPanel } from "./ai/ai-conversation-panel";
import { crmText as text } from "../use-crm-locale";

interface Channel { address?: string | null; capabilities?: Record<string, unknown>; channel: string; id: string; label: string; provider: string; status: string; connectorConfigId?: string | null; lastExecutedAt?: string | null; freshness?: QuoSyncFreshness }
interface ContactSummary { email?: string | null; id: string; name: string; phone?: string | null; type: string }
interface OrganizationSummary { id: string; name: string }
interface Conversation { channel: string; channelAddress?: string | null; channelId?: string | null; contact?: ContactSummary | null; id: string; leadId?: string | null; identity: string; lastActivityAt?: string | null; lastMessagePreview?: string | null; organization?: OrganizationSummary | null; participants?: Array<{ phone?: string; name?: string }>; provider: string; status: string; title: string; unreadCount: number; unresponded: boolean }
interface MessageInteraction { body?: string | null; direction: string; fromAddress?: string | null; id: string; occurredAt?: string | null; provider: string; status: string; toAddresses?: string[]; type: "message" }
interface CallInteraction { direction: string; durationSeconds?: number | null; id: string; occurredAt?: string | null; participants?: string[]; provider: string; status: string; type: "call" }
type Interaction = MessageInteraction | CallInteraction;

const statusOptions = ["all", "open", "done"] as const;

export function InboxPage(props: { workspaceId: string }) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [reply, setReply] = useState("");
  const [query, setQuery] = useState("");
  const [channelFilter, setChannelFilter] = useState("all");
  const [channelIdFilter, setChannelIdFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<(typeof statusOptions)[number]>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [unrespondedOnly, setUnrespondedOnly] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [sending, setSending] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ diagnostics?: QuoDiagnostic[]; warnings?: QuoSyncWarning[] } | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0); const [loadingMore, setLoadingMore] = useState(false);
  const listRequest = useRef<AbortController | null>(null); const detailRequest = useRef<AbortController | null>(null);
  const loaded = useRef(100); const selectedRef = useRef<string | null>(null);

  useEffect(() => { selectedRef.current = null; setSelectedId(null); setSelectedConversation(null); }, [props.workspaceId]);
  useEffect(() => { void loadInbox(query, "reset"); return () => { listRequest.current?.abort(); detailRequest.current?.abort(); }; }, [props.workspaceId, channelFilter, channelIdFilter, statusFilter, unreadOnly, unrespondedOnly]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden && !syncing && !sending && !aiOpen) void loadInbox(); }, 15_000);
    return () => window.clearInterval(timer);
  }, [props.workspaceId, channelFilter, channelIdFilter, statusFilter, unreadOnly, unrespondedOnly, query, selectedId, syncing, sending, aiOpen]);

  async function loadInbox(search = query, mode: "refresh" | "reset" | "more" = "refresh") {
    if (mode === "more" && !nextCursor) return;
    listRequest.current?.abort(); const controller = new AbortController(); listRequest.current = controller;
    setLoading(mode !== "more"); setLoadingMore(mode === "more");
    setError("");
    try {
      const params = new URLSearchParams({ status: statusFilter });
      if (channelFilter !== "all") params.set("channel", channelFilter);
      if (channelIdFilter !== "all") params.set("channelId", channelIdFilter);
      if (search.trim()) params.set("q", search.trim());
      if (unreadOnly) params.set("unread", "true");
      if (unrespondedOnly) params.set("unresponded", "true");
      params.set("limit", "100");
      if (mode === "more" && nextCursor) params.set("cursor", nextCursor);
      const options = { workspaceId: props.workspaceId, signal: controller.signal };
      const [channelsResponse, conversationsResponse] = await Promise.all([fetchJson("/communications/channels", options), fetchJson(`/communications/conversations?${params}`, options)]);
      if (!channelsResponse.ok) { setError(getApiErrorMessage(await channelsResponse.json())); return; }
      if (!conversationsResponse.ok) { setError(getApiErrorMessage(await conversationsResponse.json())); return; }
      const channelsPayload = await channelsResponse.json() as { channels: Channel[] };
      let conversationsPayload = await conversationsResponse.json() as { conversations: Conversation[]; pagination?: { nextCursor: string | null; total: number } };
      const nextConversations = [...conversationsPayload.conversations ?? []];
      const target = mode === "refresh" ? loaded.current : 100;
      while (mode === "refresh" && nextConversations.length < target && conversationsPayload.pagination?.nextCursor) {
        params.set("cursor", conversationsPayload.pagination.nextCursor);
        const response = await fetchJson(`/communications/conversations?${params}`, options);
        if (!response.ok) throw new Error("inbox_page_failed");
        conversationsPayload = await response.json() as typeof conversationsPayload; nextConversations.push(...conversationsPayload.conversations);
      }
      if (controller.signal.aborted) return;
      setChannels(channelsPayload.channels ?? []);
      setNextCursor(conversationsPayload.pagination?.nextCursor ?? null); setTotal(conversationsPayload.pagination?.total ?? nextConversations.length);
      if (mode === "more") {
        setConversations((items) => { const unique = [...new Map([...items, ...nextConversations].map((item) => [item.id, item])).values()]; loaded.current = unique.length; return unique; });
        return;
      }
      const unique = [...new Map(nextConversations.map((item) => [item.id, item])).values()]; loaded.current = unique.length;
      setConversations(unique);
      const requestedId = selectedRef.current ?? new URLSearchParams(window.location.search).get("conversationId");
      const nextSelected = requestedId && nextConversations.some((item) => item.id === requestedId) ? requestedId : nextConversations[0]?.id ?? null;
      if (nextSelected) await loadConversation(nextSelected);
      else { setSelectedId(null); setSelectedConversation(null); setInteractions([]); }
    } catch { if (!controller.signal.aborted) setError("Request failed."); }
    finally { if (listRequest.current === controller) { setLoading(false); setLoadingMore(false); } }
  }

  async function loadConversation(id: string) {
    detailRequest.current?.abort(); const controller = new AbortController(); detailRequest.current = controller;
    selectedRef.current = id;
    setSelectedId(id);
    setError("");
    let response: Response;
    try { response = await fetchJson(`/communications/conversations/${id}`, { workspaceId: props.workspaceId, signal: controller.signal }); }
    catch { if (!controller.signal.aborted) setError("Request failed."); return; }
    if (!response.ok) { setError(getApiErrorMessage(await response.json())); return; }
    const payload = await response.json() as { conversation: Conversation; interactions: Interaction[] };
    if (controller.signal.aborted || selectedRef.current !== id) return;
    setSelectedConversation(payload.conversation);
    setInteractions(payload.interactions ?? []);
    setConversations((items) => items.map((item) => item.id === payload.conversation.id ? payload.conversation : item));
  }

  async function syncProvider() {
    setSyncing(true);
    setError("");
    setSyncFeedback(null);
    try {
      const selectedChannel = channels.find((channel) => channel.id === channelIdFilter);
      const response = await fetchJson("/communications/sync/quo", { body: { limit: 50, contactsPages: 2, connectorConfigId: selectedChannel?.connectorConfigId ?? undefined }, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const payload = await response.json();
      await loadInbox();
      setSyncFeedback(response.ok ? payload : { diagnostics: payload.details?.diagnostics, warnings: payload.details?.summary?.warnings });
      if (!response.ok) setError(getApiErrorMessage(payload));
    } catch { setError(text("Synchronization request failed.", "A solicitação de sincronização falhou."));
    } finally { setSyncing(false); }
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    const conversation = selectedConversation;
    const to = (conversation?.participants ?? []).map((item) => item.phone).filter((phone): phone is string => Boolean(phone));
    if (!conversation?.channelId || conversation.channel !== "sms" || !to.length || !reply.trim()) return;
    setSending(true);
    setError("");
    try {
      const response = await fetchJson("/communications/messages/send-sms", { body: { channelId: conversation.channelId, content: reply.trim(), conversationId: conversation.id, to }, csrf: true, method: "POST", workspaceId: props.workspaceId });
      if (!response.ok) { setError(getApiErrorMessage(await response.json())); return; }
      setReply("");
      await loadConversation(conversation.id);
    } finally { setSending(false); }
  }

  const selected = selectedConversation ?? conversations.find((item) => item.id === selectedId) ?? null;

  return (
    <div className="flex h-[calc(100vh-132px)] min-h-[680px] flex-col overflow-hidden rounded-[28px] border border-surface-border bg-surface-panel shadow-sm">
      <header className="flex flex-col gap-3 border-b border-surface-border px-5 py-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-text-primary">Inbox</h2>
          <p className="text-sm text-text-muted">Unified customer conversations by CRM contact and channel.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
           <span>{conversations.length} {text("loaded", "carregadas")} / {total}</span>
          <Button size="sm" disabled={!selected || selected.provider !== "quo"} onClick={() => setAiOpen(true)}>{text("AI / linked lead", "IA / lead vinculado")}</Button>
          <Button size="sm" disabled={syncing} onClick={() => void syncProvider()}>{syncing ? "Syncing" : "Sync providers"}</Button>
        </div>
      </header>
      {error ? <Alert className="rounded-none border-x-0 border-t-0" tone="danger">{error}</Alert> : null}
      {channels.some((channel) => channel.provider === "quo") ? <div className="max-h-40 overflow-auto border-b border-surface-border px-4 py-2">{[...new Map(channels.filter((channel) => channel.provider === "quo" && (channelIdFilter === "all" || channel.id === channelIdFilter)).map((channel) => [channel.connectorConfigId, channel])).values()].map((channel) => <QuoSyncStatus key={channel.connectorConfigId ?? channel.id} freshness={channel.freshness} executedAt={channel.lastExecutedAt} locale={getLocale()} compact />)}</div> : null}
      {syncFeedback ? <div className="max-h-64 overflow-auto px-4"><QuoSyncDiagnostics {...syncFeedback} locale={getLocale()} /></div> : null}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)_320px]">
        <ConversationList channels={channels} channelFilter={channelFilter} channelIdFilter={channelIdFilter} conversations={conversations} loading={loading} loadingMore={loadingMore} hasMore={Boolean(nextCursor)} onLoadMore={() => void loadInbox(query, "more")} query={query} selectedId={selectedId} statusFilter={statusFilter} unreadOnly={unreadOnly} unrespondedOnly={unrespondedOnly} onChannelFilter={setChannelFilter} onChannelIdFilter={setChannelIdFilter} onQueryChange={setQuery} onSearch={() => void loadInbox(query, "reset")} onSelect={(id) => void loadConversation(id)} onStatusFilter={setStatusFilter} onUnreadOnly={setUnreadOnly} onUnrespondedOnly={setUnrespondedOnly} />
        <ConversationThread conversation={selected} interactions={interactions} reply={reply} sending={sending} onReplyChange={setReply} onSubmit={(event) => void sendReply(event)} />
        <ContactPanel conversation={selected} />
      </div>
      {aiOpen && selected ? <Overlay open title={text("Conversation AI and CRM lead", "IA da conversa e lead do CRM")} size="lg" onClose={() => setAiOpen(false)}><AiConversationPanel key={`${props.workspaceId}:${selected.id}`} workspaceId={props.workspaceId} conversation={selected} onLinked={() => loadConversation(selected.id)} /></Overlay> : null}
    </div>
  );
}

function ConversationList(props: { channels: Channel[]; channelFilter: string; channelIdFilter: string; conversations: Conversation[]; loading: boolean; loadingMore: boolean; hasMore: boolean; onLoadMore: () => void; query: string; selectedId: string | null; statusFilter: (typeof statusOptions)[number]; unreadOnly: boolean; unrespondedOnly: boolean; onChannelFilter: (value: string) => void; onChannelIdFilter: (value: string) => void; onQueryChange: (value: string) => void; onSearch: () => void; onSelect: (id: string) => void; onStatusFilter: (value: (typeof statusOptions)[number]) => void; onUnreadOnly: (value: boolean) => void; onUnrespondedOnly: (value: boolean) => void }) {
  return <aside className="flex min-h-0 flex-col border-r border-surface-border bg-surface-canvas">
    <form className="space-y-3 border-b border-surface-border p-3" onSubmit={(event) => { event.preventDefault(); props.onSearch(); }}>
      <Input placeholder="Search conversations" value={props.query} onChange={(event) => props.onQueryChange(event.target.value)} />
      <div className="grid gap-2">
        <Select value={props.channelFilter} onChange={(event) => props.onChannelFilter(event.target.value)}>
          <option value="all">All channels</option>
          {[...new Set(props.channels.map((channel) => channel.channel))].filter(Boolean).map((channel) => <option key={channel} value={channel}>{channelLabel(channel)}</option>)}
        </Select>
        <Select value={props.channelIdFilter} onChange={(event) => props.onChannelIdFilter(event.target.value)}>
          <option value="all">All Quo numbers</option>
          {props.channels.filter((channel) => channel.provider === "quo").map((channel) => <option key={channel.id} value={channel.id}>{channel.label}{channel.address ? ` · ${channel.address}` : ""}</option>)}
        </Select>
      <div className="grid grid-cols-2 gap-2">
        <Select value={props.statusFilter} onChange={(event) => props.onStatusFilter(event.target.value as (typeof statusOptions)[number])}>{statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}</Select>
      </div>
      </div>
      <div className="flex gap-2">
        <FilterToggle active={props.unreadOnly} label="Unread" onClick={() => props.onUnreadOnly(!props.unreadOnly)} />
        <FilterToggle active={props.unrespondedOnly} label="Needs reply" onClick={() => props.onUnrespondedOnly(!props.unrespondedOnly)} />
      </div>
    </form>
    <div className="min-h-0 flex-1 overflow-auto p-2">
      {props.loading ? <p className="px-3 py-6 text-sm text-text-muted">Loading inbox...</p> : null}
      {!props.loading && !props.conversations.length ? <p className="px-3 py-6 text-sm text-text-muted">No conversations match these filters.</p> : null}
      {props.conversations.map((conversation) => <button className={`mb-1 w-full rounded-2xl border px-3 py-3 text-left transition ${conversation.id === props.selectedId ? "border-slate-900 bg-surface-panel shadow-sm" : "border-transparent hover:border-surface-border hover:bg-surface-panel"}`} key={conversation.id} type="button" onClick={() => props.onSelect(conversation.id)}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-text-primary">{conversation.title}</div>
            <div className="truncate text-xs text-text-muted">{conversation.lastMessagePreview || conversation.identity}</div>
          </div>
          {conversation.unreadCount ? <Badge tone="info">{conversation.unreadCount}</Badge> : null}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-text-muted"><ChannelBadge channel={conversation.channel} /> <span>{formatTime(conversation.lastActivityAt)}</span></div>
      </button>)}
      {props.hasMore ? <Button className="my-2 w-full" disabled={props.loadingMore || props.loading} onClick={props.onLoadMore}>{props.loadingMore ? text("Loading…", "Carregando…") : text("Load more conversations", "Carregar mais conversas")}</Button> : null}
    </div>
  </aside>;
}

function ConversationThread(props: { conversation: Conversation | null; interactions: Interaction[]; reply: string; sending: boolean; onReplyChange: (value: string) => void; onSubmit: (event: FormEvent) => void }) {
  if (!props.conversation) return <main className="flex items-center justify-center p-8 text-sm text-text-muted">Select a conversation.</main>;
  const participants = props.conversation.participants ?? [];
  const canReply = props.conversation.channel === "sms" && participants.length > 0 && participants.length <= 10 && participants.every((participant) => /^\+[1-9]\d{1,14}$/.test(participant.phone ?? ""));
  return <main className="flex min-h-0 flex-col bg-surface-panel">
    <div className="border-b border-surface-border px-5 py-4">
      <div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-semibold text-text-primary">{props.conversation.title}</h3><ChannelBadge channel={props.conversation.channel} />{props.conversation.unresponded ? <Badge tone="warning">Needs reply</Badge> : null}</div>
      <p className="mt-1 text-sm text-text-muted">{props.conversation.identity} via {props.conversation.channelAddress || props.conversation.provider}</p>
    </div>
    <div className="min-h-0 flex-1 space-y-3 overflow-auto bg-surface-canvas p-5">
      {props.interactions.length ? props.interactions.map((interaction) => interaction.type === "message" ? <MessageBubble interaction={interaction} key={interaction.id} /> : <CallEvent interaction={interaction} key={interaction.id} />) : <p className="text-sm text-text-muted">No interactions synced for this conversation yet.</p>}
    </div>
    <form className="border-t border-surface-border p-4" onSubmit={props.onSubmit}>
      <div className="flex gap-2">
        <Input className="flex-1" disabled={!canReply} maxLength={1600} placeholder={canReply ? "Reply on this channel..." : "Replies for this channel are not enabled yet"} value={props.reply} onChange={(event) => props.onReplyChange(event.target.value)} />
        <Button variant="primary" disabled={props.sending || !props.reply.trim() || !canReply} type="submit">{props.sending ? "Sending" : "Send"}</Button>
      </div>
      <p className="mt-2 text-xs text-text-muted">Composer capabilities come from the selected channel. SMS is currently backed by the configured provider.</p>
    </form>
  </main>;
}

function ContactPanel(props: { conversation: Conversation | null }) {
  const contact = props.conversation?.contact;
  return <aside className="hidden min-h-0 flex-col border-l border-surface-border bg-surface-panel-muted lg:flex">
    <div className="border-b border-surface-border p-4"><h3 className="text-sm font-semibold uppercase tracking-wide text-text-muted">CRM Context</h3></div>
    {!props.conversation ? <div className="p-4 text-sm text-text-muted">No conversation selected.</div> : <div className="space-y-4 overflow-auto p-4">
      <section className="rounded-2xl border border-surface-border bg-surface-panel p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">Contact</div>
        {contact ? <><div className="mt-2 text-base font-semibold text-text-primary">{props.conversation.title}</div><div className="mt-2 space-y-1 text-sm text-text-muted"><div>{contact.phone || "No phone"}</div><div>{contact.email || "No email"}</div><div className="capitalize">{contact.type}</div></div></> : <><div className="mt-2 text-base font-semibold text-text-primary">{props.conversation.title}</div><p className="mt-2 text-xs text-text-muted">{text("Quo identity · not linked to a CRM contact", "Identidade Quo · sem contato CRM vinculado")}</p><p className="mt-2 text-sm text-text-muted">Create or link a CRM contact to keep history, notes and tasks attached to this customer.</p></>}
      </section>
      <section className="rounded-2xl border border-surface-border bg-surface-panel p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">Organization</div>
        <div className="mt-2 text-sm text-text-primary">{props.conversation.organization?.name || "No organization linked"}</div>
      </section>
      <section className="rounded-2xl border border-surface-border bg-surface-panel p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">Conversation</div>
        <dl className="mt-2 space-y-2 text-sm text-text-muted"><div className="flex justify-between gap-3"><dt>Channel</dt><dd><ChannelBadge channel={props.conversation.channel} /></dd></div><div className="flex justify-between gap-3"><dt>Status</dt><dd className="capitalize">{props.conversation.status}</dd></div><div className="flex justify-between gap-3"><dt>Identity</dt><dd className="truncate text-right">{props.conversation.identity}</dd></div></dl>
      </section>
      <section className="rounded-2xl border border-dashed border-surface-border bg-surface-panel p-4 text-sm text-text-muted">Tasks and internal notes can be attached here through the existing activities module in the next pass.</section>
    </div>}
  </aside>;
}

function MessageBubble(props: { interaction: MessageInteraction }) {
  const outbound = props.interaction.direction === "outbound";
  return <div className={`flex ${outbound ? "justify-end" : "justify-start"}`}><div className={`max-w-[78%] rounded-2xl px-4 py-3 text-sm shadow-sm ${outbound ? "bg-action text-white" : "border border-surface-border bg-surface-panel text-text-primary"}`}><div className="whitespace-pre-wrap">{props.interaction.body || "(empty message)"}</div><div className={`mt-1 text-[11px] ${outbound ? "text-text-subtle" : "text-text-muted"}`}>{props.interaction.status} · {formatTime(props.interaction.occurredAt)}</div></div></div>;
}

function CallEvent(props: { interaction: CallInteraction }) {
  return <div className="mx-auto max-w-md rounded-2xl border border-surface-border bg-surface-panel px-4 py-3 text-center text-sm text-text-primary shadow-sm"><span className="font-semibold">{props.interaction.direction === "inbound" ? "Incoming" : "Outgoing"} call</span> · {props.interaction.status}{props.interaction.durationSeconds ? ` · ${props.interaction.durationSeconds}s` : ""}<div className="mt-1 text-xs text-text-muted">{formatTime(props.interaction.occurredAt)}</div></div>;
}

function ChannelBadge(props: { channel: string }) {
  return <Badge>{channelLabel(props.channel)}</Badge>;
}

function FilterToggle(props: { active: boolean; label: string; onClick: () => void }) {
  return <Button size="sm" variant={props.active ? "primary" : "secondary"} onClick={props.onClick}>{props.label}</Button>;
}

function channelLabel(channel: string) {
  if (channel === "sms") return "SMS";
  if (channel === "web_chat") return "Web chat";
  return channel.replace(/_/g, " ");
}

function formatTime(value?: string | null) {
  return value ? new Date(value).toLocaleString() : "No activity";
}

function getApiErrorMessage(payload: unknown) {
  const diagnostic = quoErrorMessage(payload);
  if (diagnostic) return diagnostic;
  if (payload && typeof payload === "object" && "message" in payload && typeof (payload as { message?: unknown }).message === "string") {
    const code = (payload as { message: string }).message;
    if (code === "quo_sync_already_running") return text("A Quo synchronization is already running. Its imported data appears as the Inbox refreshes.", "Uma sincronização Quo já está em execução. Os dados importados aparecem conforme o Inbox é atualizado.");
    if (code === "quo_authentication_failed") return text("Quo denied access. Check the saved API key and its access to workspace contacts.", "O Quo negou acesso. Confira a chave API salva e o acesso aos contatos do workspace.");
    if (code === "quo_rate_limited") return text("Quo requested a wait. Automatic jobs retry; check the Synchronizations tab in Integrations.", "O Quo solicitou uma espera. Jobs automáticos tentam novamente; acompanhe a aba Sincronizações em Integrações.");
    if (code === "quo_contacts_response_invalid" || code === "quo_contacts_pagination_stalled") return text("Quo returned an invalid contacts page. Check the synchronization history.", "O Quo retornou uma página de contatos inválida. Confira o histórico de sincronização.");
    return code;
  }
  if (payload && typeof payload === "object" && "error" in payload && typeof (payload as { error?: unknown }).error === "string") return (payload as { error: string }).error;
  return "Request failed.";
}
