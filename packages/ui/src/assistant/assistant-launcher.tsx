import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { AssistantConnection, AssistantConversation, AssistantMessage, AssistantPendingAction, AssistantStreamEvent } from "@scalyns/api-contracts";
import { Alert, Badge, Button, Field, LoadingState, Select, Textarea } from "../primitives";
import { AppIcon } from "../app-icon";

export interface AssistantLauncherProps {
  workspaceId: string; workspaceName?: string; locale: "en" | "pt-BR";
  request: <T>(workspaceId: string, path: string, options?: { method?: "GET" | "POST" | "DELETE"; body?: unknown; signal?: AbortSignal }) => Promise<T>;
  stream: (workspaceId: string, conversationId: string, body: unknown, signal: AbortSignal, onEvent: (event: AssistantStreamEvent) => void) => Promise<void>;
  enabled?: boolean;
}
type CapabilityState = "loading" | "ready" | "error";
/** Product-neutral panel. Credentials and transcripts are never stored in browser storage. */
export function AssistantLauncher({ workspaceId, workspaceName, locale, request, stream, enabled = true }: AssistantLauncherProps) {
  const pt = locale === "pt-BR";
  const panelId = useId(); const composerId = useId(); const launcher = useRef<HTMLButtonElement>(null);
  const [capabilityState, setCapabilityState] = useState<CapabilityState>("loading"); const [capabilityAttempt, setCapabilityAttempt] = useState(0);
  const [readOnly, setReadOnly] = useState(true); const [open, setOpen] = useState(false);
  const [connections, setConnections] = useState<AssistantConnection[]>([]); const [connectionId, setConnectionId] = useState(""); const [model, setModel] = useState("");
  const [conversations, setConversations] = useState<AssistantConversation[]>([]); const [conversationId, setConversationId] = useState(""); const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState(""); const [partial, setPartial] = useState(""); const [status, setStatus] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null); const lock = useRef(false); const bottom = useRef<HTMLDivElement>(null); const wasOpen = useRef(false);
  function focusComposer() { document.getElementById(composerId)?.focus(); }
  useEffect(() => {
    controller.current?.abort();
    setOpen(false); setConversations([]); setConversationId(""); setMessages([]); setInput(""); setPartial(""); setStatus(""); setError(""); setActionBusy([]);
  }, [workspaceId]);
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    setCapabilityState("loading");
    void request<{ connections: AssistantConnection[]; readOnly?: boolean }>(workspaceId, "/capabilities", { signal: abort.signal }).then((value) => {
      if (abort.signal.aborted) return;
      const first = value.connections[0];
      setCapabilityState("ready"); setReadOnly(value.readOnly !== false); setConnections(value.connections); setConnectionId(first?.id ?? ""); setModel(first?.models[0] ?? "");
    }).catch(() => {
      if (abort.signal.aborted) return;
      setCapabilityState("error"); setConnections([]); setConnectionId(""); setModel("");
    });
    return () => abort.abort();
  }, [capabilityAttempt, enabled, request, workspaceId]);
  useEffect(() => { if (!enabled) { controller.current?.abort(); setOpen(false); } }, [enabled]);
  useEffect(() => {
    if (!open || capabilityState !== "ready" || !connections.length) return;
    const abort = new AbortController();
    void request<{ conversations: AssistantConversation[] }>(workspaceId, "/conversations", { signal: abort.signal }).then((value) => {
      if (!abort.signal.aborted) setConversations(value.conversations);
    }).catch((failure) => { if (!abort.signal.aborted) setError(errorText(failure, pt)); });
    return () => abort.abort();
  }, [capabilityState, connections.length, open, pt, request, workspaceId]);
  useEffect(() => { if (open && capabilityState === "ready" && connections.length) document.getElementById(composerId)?.focus(); }, [capabilityState, composerId, connections.length, open]);
  useEffect(() => { if (wasOpen.current && !open) launcher.current?.focus(); wasOpen.current = open; }, [open]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "nearest" }); }, [messages, partial, status]);
  const selected = connections.find((value) => value.id === connectionId);
  function close() { controller.current?.abort(); setOpen(false); setPartial(""); setStatus(""); }
  function newConversation() { if (busy) return; setConversationId(""); setMessages([]); setPartial(""); setError(""); setActionBusy([]); focusComposer(); }
  function updateAction(updated: AssistantPendingAction) {
    setMessages((rows) => rows.map((message) => message.actions.some((action) => action.id === updated.id) ? { ...message, actions: message.actions.map((action) => action.id === updated.id ? updated : action) } : message));
  }
  async function applyAction(action: AssistantPendingAction) {
    if (actionBusy.includes(action.id) || action.status !== "pending") return;
    setActionBusy((ids) => [...ids, action.id]); setError("");
    try {
      const value = await request<{ action: AssistantPendingAction }>(workspaceId, `/actions/${action.id}/apply`, { method: "POST", body: { version: action.version } });
      updateAction(value.action);
    } catch (failure) { setError(errorText(failure, pt)); }
    finally { setActionBusy((ids) => ids.filter((id) => id !== action.id)); }
  }
  async function discardAction(action: AssistantPendingAction) {
    if (actionBusy.includes(action.id) || action.status !== "pending") return;
    setActionBusy((ids) => [...ids, action.id]); setError("");
    try {
      const value = await request<{ action: AssistantPendingAction }>(workspaceId, `/actions/${action.id}/discard`, { method: "POST", body: { version: action.version } });
      updateAction(value.action);
    } catch (failure) { setError(errorText(failure, pt)); }
    finally { setActionBusy((ids) => ids.filter((id) => id !== action.id)); }
  }
  async function load(id: string) {
    if (busy) return;
    setMessages([]); setPartial(""); setError(""); setConversationId(id); setBusy(true);
    try { const value = await request<{ messages: AssistantMessage[] }>(workspaceId, `/conversations/${id}`); setMessages(value.messages); }
    catch (failure) { setError(errorText(failure, pt)); }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); const value = input.trim(); if (!value || !selected || !model || lock.current) return;
    lock.current = true; setBusy(true); setError(""); setPartial(""); setStatus("thinking");
    const abort = new AbortController(); controller.current = abort;
    try {
      let id = conversationId;
      if (!id) { const created = await request<{ conversation: AssistantConversation }>(workspaceId, "/conversations", { method: "POST", body: { title: value.slice(0, 100) }, signal: abort.signal }); id = created.conversation.id; setConversationId(id); setConversations((rows) => [created.conversation, ...rows]); }
      setMessages((rows) => [...rows, { id: crypto.randomUUID(), role: "user", text: value, sources: [], actions: [], createdAt: new Date().toISOString() }]); setInput("");
      await stream(workspaceId, id, { text: value, connectionId, model, requestId: crypto.randomUUID() }, abort.signal, (update) => {
        if (abort.signal.aborted) return;
        if (update.type === "delta") setPartial((text) => text + update.text);
        if (update.type === "reset") setPartial("");
        if (update.type === "status") setStatus(update.text);
        if (update.type === "done") { setPartial(""); setMessages((rows) => [...rows, update.message]); setStatus(""); }
      });
    } catch (failure) { if (!abort.signal.aborted) setError(errorText(failure, pt)); }
    finally { lock.current = false; setBusy(false); setStatus(""); controller.current = null; }
  }
  if (!enabled) return null;
  return <>
    {!open ? <button aria-controls={panelId} aria-expanded={false} aria-haspopup="dialog" aria-label={pt ? "Abrir chat Scalyns" : "Open Scalyns chat"} className="scalyns-assistant-launcher fixed z-40 flex h-14 w-14 items-center justify-center rounded-full bg-action text-white shadow-lg hover:bg-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={() => setOpen(true)} ref={launcher} title={pt ? "Abrir chat Scalyns" : "Open Scalyns chat"} type="button"><AppIcon className="h-6 w-6" name="ai" /><span className="sr-only">{pt ? "Abrir chat Scalyns" : "Open Scalyns chat"}</span></button> : <aside aria-label={pt ? "Chat Scalyns" : "Scalyns chat"} className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[100vw] flex-col border-l border-surface-border bg-surface-panel text-text-primary shadow-2xl sm:w-[29rem]" id={panelId} onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
      <header className="flex items-center justify-between gap-3 border-b border-surface-border p-4"><div className="min-w-0"><h2 className="font-semibold">Scalyns AI</h2><p className="truncate text-xs text-text-muted">{workspaceName ?? workspaceId}</p></div><div className="flex items-center gap-2"><Badge tone="info">{readOnly ? pt ? "Consulta" : "Read only" : pt ? "Pode alterar" : "Can edit"}</Badge><Button aria-label={pt ? "Fechar chat" : "Close chat"} onClick={close} size="sm">✕</Button></div></header>
      {capabilityState === "loading" ? <div className="flex min-h-0 flex-1 items-center justify-center p-4"><LoadingState label={pt ? "Preparando o chat…" : "Preparing chat…"} /></div> : null}
      {capabilityState === "error" ? <div className="min-h-0 flex-1 p-4"><Alert title={pt ? "Chat indisponível" : "Chat unavailable"} tone="danger">{pt ? "Não foi possível carregar o assistente. Verifique a conexão e tente novamente." : "Could not load the assistant. Check your connection and try again."}<div className="mt-3"><Button onClick={() => setCapabilityAttempt((value) => value + 1)} size="sm">{pt ? "Tentar novamente" : "Try again"}</Button></div></Alert></div> : null}
      {capabilityState === "ready" ? <>
        {connections.length ? <div className="space-y-3 border-b border-surface-border p-4">
          <div className="flex items-center gap-2"><Field className="min-w-0 flex-1" label={pt ? "Conversa" : "Conversation"}><Select disabled={busy} value={conversationId} onChange={(event) => event.target.value ? void load(event.target.value) : newConversation()}><option value="">{pt ? "Nova conversa" : "New conversation"}</option>{conversations.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}</Select></Field><Button disabled={busy} onClick={newConversation} size="sm">{pt ? "Nova" : "New"}</Button></div>
          <div className="grid grid-cols-2 gap-2"><Field label={pt ? "Provedor" : "Provider"}><Select disabled={busy} value={connectionId} onChange={(event) => { const next = connections.find((row) => row.id === event.target.value); setConnectionId(next?.id ?? ""); setModel(next?.models[0] ?? ""); }}>
            {connections.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}</Select></Field><Field label={pt ? "Modelo" : "Model"}><Select disabled={busy} value={model} onChange={(event) => setModel(event.target.value)}>{selected?.models.map((value) => <option key={value} value={value}>{value}</option>)}</Select></Field></div>
        </div> : <div className="border-b border-surface-border p-4"><Alert tone="info">{pt ? "Peça ao administrador para configurar e testar um provedor no Hub de Integrações e habilitar a capacidade de assistente para CRM/ERP." : "Ask an administrator to configure and test a provider in the Integration Hub and enable its assistant capability for CRM/ERP."}</Alert></div>}
        <div aria-live="polite" aria-busy={busy} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {!messages.length && !busy ? <p className="text-sm leading-6 text-text-muted">{readOnly ? pt ? "Pergunte sobre contatos, oportunidades, atividades, documentos ou indicadores do ERP. Exemplo: quais são os recebíveis atuais em BRL?" : "Ask about contacts, opportunities, activities, documents or ERP metrics. Example: what are the current BRL receivables?" : pt ? "Consulte dados ou peça uma alteração. Exemplo: adicione uma nota no card X, crie uma atividade para amanhã ou prepare um orçamento." : "Look up data or request a change. Example: add a note to card X, create an activity for tomorrow, or prepare a quote."}</p> : null}
          {messages.map((message) => <article className={`rounded-lg p-3 text-sm ${message.role === "user" ? "ml-6 bg-surface-canvas" : "mr-2 border border-surface-border"}`} key={message.id}><p className="mb-1 text-xs font-semibold text-text-muted">{message.role === "user" ? pt ? "Você" : "You" : "Scalyns AI"}</p>{message.text ? <div className="whitespace-pre-wrap break-words leading-6">{message.text}</div> : null}{message.actions.length ? <div className="mt-3 space-y-2">{message.actions.map((action) => <AssistantActionCard action={action} busy={busy || actionBusy.includes(action.id)} key={action.id} onApply={() => void applyAction(action)} onDiscard={() => void discardAction(action)} pt={pt} />)}</div> : null}{message.sources.length ? <ul className="mt-3 flex flex-wrap gap-1" aria-label={pt ? "Fontes consultadas" : "Sources"}>{message.sources.slice(0, 8).map((source, index) => <li className="max-w-full truncate rounded bg-surface-canvas px-2 py-1 text-xs text-text-muted" key={`${source.kind}:${source.id}:${index}`} title={`${source.app} · ${source.kind} · ${source.id}`}>{source.label}</li>)}{message.sources.length > 8 ? <li className="text-xs text-text-muted">+{message.sources.length - 8}</li> : null}</ul> : null}</article>)}
          {partial ? <article className="mr-2 whitespace-pre-wrap break-words rounded-lg border border-surface-border p-3 text-sm leading-6">{partial}</article> : null}
          {busy ? <LoadingState label={status === "thinking" ? pt ? "Analisando…" : "Thinking…" : pt ? "Consultando dados autorizados…" : "Reading authorized data…"} /> : null}
          {error ? <Alert tone="danger">{error}</Alert> : null}<div ref={bottom} />
        </div>
        {connections.length ? <form className="space-y-2 border-t border-surface-border p-4" onSubmit={(event) => void submit(event)} style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}><Textarea aria-label={pt ? "Mensagem para o assistente" : "Message the assistant"} disabled={busy || !selected} id={composerId} maxLength={4000} onChange={(event) => setInput(event.target.value)} placeholder={readOnly ? pt ? "O que você precisa consultar?" : "What do you need to look up?" : pt ? "O que você quer consultar ou alterar?" : "What do you want to look up or change?"} rows={3} value={input} /><div className="flex items-center justify-between gap-2"><p className="text-xs text-text-muted">{pt ? "Seus acessos continuam valendo." : "Your access permissions still apply."}</p>{busy ? <Button onClick={() => controller.current?.abort()} size="sm">{pt ? "Parar" : "Stop"}</Button> : <Button disabled={!selected || !model || !input.trim()} size="sm" type="submit" variant="primary">{pt ? "Enviar" : "Send"}</Button>}</div></form> : null}
      </> : null}
    </aside>}
  </>;
}
function AssistantActionCard({ action, busy, onApply, onDiscard, pt }: { action: AssistantPendingAction; busy: boolean; onApply: () => void; onDiscard: () => void; pt: boolean }) {
  const status = action.status === "pending" ? pt ? "Aguardando confirmação" : "Awaiting confirmation"
    : action.status === "applying" ? pt ? "Aplicando…" : "Applying…"
    : action.status === "applied" ? pt ? "Aplicado" : "Applied"
    : action.status === "discarded" ? pt ? "Descartado" : "Discarded"
    : action.status === "expired" ? pt ? "Expirado" : "Expired"
    : pt ? "Falhou" : "Failed";
  const tone: "success" | "danger" | "warning" | "neutral" = action.status === "applied" ? "success" : action.status === "failed" || action.status === "expired" ? "danger" : action.status === "pending" ? "warning" : "neutral";
  return <div className="rounded-lg border border-surface-border bg-surface-panel p-3">
    <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="font-semibold text-text-primary">{action.preview.title}</p><p className="mt-1 text-xs leading-5 text-text-muted">{action.preview.summary}</p></div><Badge tone={tone}>{status}</Badge></div>
    {action.preview.details.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-text-muted">{action.preview.details.map((detail, index) => <li key={`${action.id}:detail:${index}`}>{detail}</li>)}</ul> : null}
    {action.preview.warnings.length ? <div className="mt-2"><Alert tone="warning">{action.preview.warnings.join(" ")}</Alert></div> : null}
    {action.result ? <p className="mt-2 text-xs leading-5 text-text-primary">{action.result.message}</p> : null}
    {action.errorCode && action.status === "failed" ? <p className="mt-2 text-xs text-text-muted">{action.errorCode}</p> : null}
    {action.status === "pending" ? <div className="mt-3 flex gap-2"><Button disabled={busy} onClick={onApply} size="sm" variant="primary">{pt ? "Confirmar" : "Confirm"}</Button><Button disabled={busy} onClick={onDiscard} size="sm">{pt ? "Descartar" : "Discard"}</Button></div> : null}
  </div>;
}
function errorText(error: unknown, pt: boolean) {
  const code = error instanceof Error ? error.message : "";
  if (["assistant_history_access_changed", "assistant_access_changed"].includes(code)) return pt ? "Seu acesso mudou. Inicie uma nova conversa para usar o contexto atual." : "Your access changed. Start a new conversation with the current context.";
  if (["assistant_action_expired", "assistant_action_changed", "assistant_action_not_pending", "assistant_action_in_progress"].includes(code)) return pt ? "Esta ação mudou, expirou ou já foi processada. Atualize a conversa e prepare novamente." : "This action changed, expired or was already processed. Refresh the conversation and prepare it again.";
  if (["lead_changed", "activity_version_changed", "ai_report_not_ready", "assistant_action_invalid"].includes(code)) return pt ? "Os dados mudaram desde a preparação. Atualize a conversa e prepare a ação novamente." : "The data changed since this action was prepared. Refresh the conversation and prepare it again.";
  if (["permission_denied", "app_access_denied", "assistant_command_denied", "assistant_permission_denied"].includes(code)) return pt ? "Seu acesso não permite concluir esta ação." : "Your access does not allow this action.";
  if (["ai_daily_limit_reached", "ai_rate_limited", "rate_limited"].includes(code)) return pt ? "O limite de uso foi atingido. Tente depois ou ajuste o orçamento com o administrador." : "A usage limit was reached. Try later or ask an administrator to review the budget.";
  if (["assistant_connection_unavailable", "assistant_connection_changed"].includes(code)) return pt ? "O provedor não está disponível para este acesso. Atualize a página ou confirme os grants no Hub." : "The provider is unavailable for this access. Refresh or check the Hub grants.";
  if (code === "assistant_context_limit" || code === "assistant_conversation_limit") return pt ? "Inicie uma nova conversa ou faça uma consulta mais específica." : "Start a new conversation or narrow your query.";
  return pt ? "Não foi possível concluir a resposta. Nenhuma alteração de negócio foi executada." : "The response could not be completed. No business changes were executed.";
}
