import { Card, EmptyState, Field, Input as UiInput, Select as UiSelect, Textarea as UiTextarea } from "@scalyns/ui";
import { FormEvent, useEffect, useState } from "react";
import { EmailAccount } from "./email-account-model";

export interface EmailThread {
  emailAccountId?: string | null;
  folder?: string | null;
  id: string;
  lastMessageAt?: string | null;
  participants?: Array<{ email: string; name?: string }>;
  subject?: string | null;
  unreadCount?: number;
}

export interface EmailMessage {
  createdAt?: string;
  direction: string;
  error?: string | null;
  fromEmail: string;
  folder?: string | null;
  htmlBody?: string | null;
  id: string;
  readAt?: string | null;
  receivedAt?: string | null;
  sentAt?: string | null;
  status: string;
  subject?: string | null;
  textBody?: string | null;
  toRecipients?: Array<{ email: string; name?: string }>;
}

const primaryButtonClass = "rounded-lg bg-action px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-action-hover disabled:opacity-50";
const secondaryButtonClass = "rounded-lg border border-surface-border px-4 py-3 text-sm font-medium text-text-primary hover:bg-surface-canvas disabled:opacity-50";

export function InboxTab(props: {
  accountId: string;
  accounts: EmailAccount[];
  busy: string;
  folder: string;
  onAccountChange: (value: string) => void;
  onCloseThread: () => void;
  onFolderChange: (value: string) => void;
  onSend: (event: FormEvent<HTMLFormElement>) => void;
  onMarkRead: (messageId: string, read: boolean) => void;
  selectedThread: { messages: EmailMessage[]; thread: EmailThread } | null;
  threads: EmailThread[];
  onLoadThread: (id: string) => void;
  onSyncInbox: () => void;
}) {
  const canSync = props.accounts.some((account) => account.imapHost && account.type !== "marketing");
  const selectedId = props.selectedThread?.thread.id;
  const sendAccounts = props.accounts.filter((account) => account.type !== "marketing");
  const [composer, setComposer] = useState<{ body: string; subject: string; to: string; type: "reply" | "forward" } | null>(null);
  const selectedThreadId = props.selectedThread?.thread.id;

  useEffect(() => {
    setComposer(null);
  }, [selectedThreadId]);

  function replyTo(message: EmailMessage) {
    setComposer({ body: quotedBody(message), subject: replySubject(message.subject || props.selectedThread?.thread.subject), to: message.fromEmail, type: "reply" });
  }

  function forward(message: EmailMessage) {
    setComposer({ body: forwardedBody(message), subject: forwardSubject(message.subject || props.selectedThread?.thread.subject), to: "", type: "forward" });
  }

  return (
    <section className="min-h-[560px] overflow-hidden rounded-panel border border-surface-border bg-surface-panel shadow-sm lg:h-[calc(100vh-190px)] lg:min-h-[680px]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border bg-surface-canvas px-5 py-4">
        <div>
          <h3 className="text-lg font-semibold text-text-primary">Caixa de entrada</h3>
          <p className="text-sm text-text-muted">Emails enviados pelo CRM e recebidos via IMAP.</p>
        </div>
        <div className="grid w-full grid-cols-1 gap-2 sm:w-auto sm:grid-cols-none sm:flex sm:flex-wrap sm:items-center">
          <select className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={props.accountId} onChange={(event) => props.onAccountChange(event.currentTarget.value)}>
            <option value="all">Todas as contas</option>
            {props.accounts.filter((account) => account.type !== "marketing").map((account) => <option key={account.id} value={account.id}>{account.displayName || account.email}</option>)}
          </select>
          <select className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={props.folder} onChange={(event) => props.onFolderChange(event.currentTarget.value)}>
            <option value="inbox">Recebidos</option>
            <option value="sent">Enviados</option>
            <option value="spam">Spam/Junk</option>
            <option value="all">Todos</option>
          </select>
          <button className={secondaryButtonClass} disabled={!canSync || props.busy === "sync-inbox"} type="button" onClick={props.onSyncInbox}>{props.busy === "sync-inbox" ? "Sincronizando..." : "Sincronizar"}</button>
        </div>
      </div>
      <div className="grid h-[calc(100%-129px)] min-h-0 sm:h-[calc(100%-73px)] lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside className={`min-h-0 border-b border-surface-border lg:block lg:border-b-0 lg:border-r ${props.selectedThread ? "hidden" : "block"}`}>
          <div className="border-b border-surface-border px-4 py-3 text-xs font-semibold uppercase tracking-[0.2em] text-text-subtle">Conversas ({props.threads.length})</div>
          <div className="h-[calc(100%-45px)] overflow-y-auto">
            {props.threads.map((thread) => (
              <button className={`block w-full border-b border-surface-border px-4 py-4 text-left transition hover:bg-surface-canvas ${selectedId === thread.id ? "bg-violet-50" : "bg-surface-panel"}`} key={thread.id} type="button" onClick={() => props.onLoadThread(thread.id)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className={`truncate text-text-primary ${thread.unreadCount ? "font-bold" : "font-semibold"}`}>{thread.subject || "(sem assunto)"}</div>
                    <div className="mt-1 truncate text-sm text-text-muted">{thread.participants?.map((item) => item.name || item.email).join(", ") || "Sem participantes"}</div>
                    <div className="mt-2 flex gap-2">
                      <span className="rounded-full bg-surface-panel-muted px-2 py-0.5 text-[11px] font-medium text-text-muted">{folderLabel(thread.folder)}</span>
                      {thread.unreadCount ? <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">{thread.unreadCount} novo(s)</span> : null}
                    </div>
                  </div>
                  <div className="shrink-0 text-xs text-text-subtle">{formatShortDate(thread.lastMessageAt)}</div>
                </div>
              </button>
            ))}
            {props.threads.length === 0 ? <div className="p-4"><Empty text="Nenhuma conversa ainda. Clique em Sincronizar inbox depois de receber um email." /></div> : null}
          </div>
        </aside>
        <main className={`min-h-0 min-w-0 overflow-hidden lg:block ${props.selectedThread ? "block" : "hidden"}`}>
          {props.selectedThread ? (
            <div className="flex h-full min-h-0 flex-col">
              <div className="shrink-0 border-b border-surface-border px-6 py-5">
                <button className="mb-3 rounded-xl border border-surface-border px-3 py-2 text-sm font-medium text-text-primary lg:hidden" type="button" onClick={props.onCloseThread}>Voltar para conversas</button>
                <h3 className="truncate text-2xl font-semibold tracking-tight text-text-primary">{props.selectedThread.thread.subject || "(sem assunto)"}</h3>
                <p className="mt-1 text-sm text-text-muted">{props.selectedThread.messages.length} mensagem(ns) nesta conversa</p>
              </div>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-surface-canvas p-5">
                {props.selectedThread.messages.map((message) => <EmailMessageCard key={message.id} message={message} fallbackSubject={props.selectedThread?.thread.subject} onForward={forward} onMarkRead={props.onMarkRead} onReply={replyTo} />)}
              </div>
              {composer ? <InlineComposer accounts={sendAccounts} composer={composer} onCancel={() => setComposer(null)} onSubmit={props.onSend} /> : null}
            </div>
          ) : <div className="flex h-full items-center justify-center p-8"><Empty text="Selecione uma conversa para ler o conteudo." /></div>}
        </main>
      </div>
    </section>
  );
}

export function ComposeTab(props: { accounts: EmailAccount[]; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return (
    <Card title="Enviar email" description="Envio 1:1 usando uma conta SMTP conectada.">
      <form className="space-y-3" onSubmit={props.onSubmit}>
        <Select name="accountId" label="Conta" options={props.accounts.map((account) => ({ label: `${account.displayName || account.email} (${account.type})`, value: account.id }))} />
        <Input name="to" label="Destinatarios" placeholder="email@exemplo.com, outro@exemplo.com" />
        <Input name="subject" label="Assunto" />
        <Textarea name="textBody" label="Texto" />
        <Textarea name="htmlBody" label="HTML opcional" optional />
        <button className={primaryButtonClass} disabled={props.accounts.length === 0} type="submit">Enviar</button>
      </form>
    </Card>
  );
}

function EmailMessageCard(props: { fallbackSubject?: string | null; message: EmailMessage; onForward: (message: EmailMessage) => void; onMarkRead: (messageId: string, read: boolean) => void; onReply: (message: EmailMessage) => void }) {
  const message = props.message;
  const date = message.sentAt ?? message.receivedAt ?? message.createdAt;
  const unread = message.direction === "inbound" && !message.readAt;
  return (
    <article className={`max-w-full overflow-hidden rounded-panel border p-5 shadow-sm ${message.direction === "outbound" ? "border-blue-100 bg-blue-50/70" : unread ? "border-blue-200 bg-surface-panel" : "border-surface-border bg-surface-panel"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-text-primary">{message.subject || props.fallbackSubject || "(sem assunto)"}</div>
          <div className="mt-1 text-xs text-text-muted"><span className="font-medium">De:</span> {message.fromEmail}</div>
          <div className="mt-1 text-xs text-text-muted"><span className="font-medium">Para:</span> {message.toRecipients?.map((item) => item.email).join(", ") || "-"}</div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${message.direction === "outbound" ? "bg-blue-100 text-blue-700" : "bg-emerald-100 text-emerald-700"}`}>{message.direction === "outbound" ? "Enviado" : "Recebido"} · {message.status}</span>
          <span className="rounded-full bg-surface-panel-muted px-2 py-0.5 text-xs font-medium text-text-muted">{folderLabel(message.folder)}</span>
          {unread ? <span className="rounded-full bg-blue-600 px-2 py-0.5 text-xs font-semibold text-white">Nao lido</span> : null}
          <span className="text-xs text-text-subtle">{formatDate(date)}</span>
        </div>
      </div>
      {message.error ? <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{message.error}</div> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="rounded-xl border border-surface-border bg-surface-panel px-3 py-2 text-xs font-medium text-text-primary hover:bg-surface-canvas" type="button" onClick={() => props.onReply(message)}>Responder</button>
        <button className="rounded-xl border border-surface-border bg-surface-panel px-3 py-2 text-xs font-medium text-text-primary hover:bg-surface-canvas" type="button" onClick={() => props.onForward(message)}>Encaminhar</button>
        {message.direction === "inbound" ? <button className="rounded-xl border border-surface-border bg-surface-panel px-3 py-2 text-xs font-medium text-text-primary hover:bg-surface-canvas" type="button" onClick={() => props.onMarkRead(message.id, unread)}>{unread ? "Marcar lido" : "Marcar nao lido"}</button> : null}
      </div>
      <EmailBody html={message.htmlBody} text={message.textBody} />
    </article>
  );
}

function EmailBody(props: { html?: string | null; text?: string | null }) {
  if (props.html) return <div className="mt-4 max-h-[520px] max-w-full overflow-auto rounded-lg border border-surface-border bg-surface-panel"><iframe className="h-[500px] w-full min-w-0" sandbox="" srcDoc={emailFrameHtml(props.html)} title="Email HTML" /></div>;
  return <div className="mt-4 max-h-[520px] max-w-full overflow-auto break-words rounded-lg bg-surface-panel p-4 text-sm leading-6 text-text-primary [overflow-wrap:anywhere]">{props.text || "Sem corpo"}</div>;
}

function InlineComposer(props: { accounts: EmailAccount[]; composer: { body: string; subject: string; to: string; type: "reply" | "forward" }; onCancel: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return (
    <form className="shrink-0 border-t border-surface-border bg-surface-panel p-4 shadow-[0_-12px_30px_rgba(15,23,42,0.08)]" onSubmit={props.onSubmit}>
      <div className="mb-3 flex items-center justify-between gap-3"><div className="text-sm font-semibold text-text-primary">{props.composer.type === "reply" ? "Responder" : "Encaminhar"}</div><button className="text-sm text-text-muted hover:text-text-primary" type="button" onClick={props.onCancel}>Fechar</button></div>
      <div className="grid gap-3 lg:grid-cols-[220px_1fr]"><Select name="accountId" label="Conta" options={props.accounts.map((account) => ({ label: account.displayName || account.email, value: account.id }))} /><Input defaultValue={props.composer.to} name="to" label="Para" optional={props.composer.type === "forward"} /></div>
      <div className="mt-3"><Input defaultValue={props.composer.subject} name="subject" label="Assunto" /></div>
      <div className="mt-3"><Textarea defaultValue={props.composer.body} name="textBody" label="Mensagem" /></div>
      <div className="mt-3 flex justify-end gap-2"><button className={secondaryButtonClass} type="button" onClick={props.onCancel}>Cancelar</button><button className={primaryButtonClass} disabled={props.accounts.length === 0} type="submit">Enviar</button></div>
    </form>
  );
}

function Input(props: { defaultValue?: string; label: string; name: string; optional?: boolean; placeholder?: string; type?: string }) {
  return <Field label={props.label}><UiInput defaultValue={props.defaultValue} name={props.name} placeholder={props.placeholder} required={!props.optional} type={props.type ?? "text"} /></Field>;
}

function Textarea(props: { defaultValue?: string; label: string; name: string; optional?: boolean }) {
  return <Field label={props.label}><UiTextarea defaultValue={props.defaultValue} name={props.name} required={!props.optional} /></Field>;
}

function Select(props: { defaultValue?: string; label: string; name: string; options: Array<{ label: string; value: string }>; value?: string }) {
  return <Field label={props.label}><UiSelect defaultValue={props.defaultValue} name={props.name} required value={props.value}><option value="">Selecionar</option>{props.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</UiSelect></Field>;
}

function Empty(props: { text: string }) {
  return <EmptyState description={props.text} title="" />;
}

function formatDate(value?: string | null) {
  return value ? new Date(value).toLocaleString() : "-";
}

function formatShortDate(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return date.toLocaleDateString([], { day: "2-digit", month: "short" });
}

function folderLabel(value?: string | null) {
  if (value === "sent") return "Enviados";
  if (value === "spam") return "Spam";
  if (value === "inbox") return "Recebidos";
  return "Todos";
}

function stripHtml(value?: string | null) {
  return value ? value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
}

function emailFrameHtml(html: string) {
  const cleanHtml = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<iframe[\s\S]*?<\/iframe>/gi, "");
  return `<!doctype html><html><head><base target="_blank"><style>html,body{margin:0;padding:12px;font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#0f172a;overflow-wrap:anywhere;word-break:break-word;}img,video,canvas,svg{max-width:100%!important;height:auto!important;}table{max-width:100%!important;width:auto!important;}pre{white-space:pre-wrap;overflow-wrap:anywhere;}a{color:#2563eb;}</style></head><body>${cleanHtml}</body></html>`;
}

function replySubject(subject?: string | null) {
  const clean = subject?.trim() || "(sem assunto)";
  return /^re:/i.test(clean) ? clean : `Re: ${clean}`;
}

function forwardSubject(subject?: string | null) {
  const clean = subject?.trim() || "(sem assunto)";
  return /^fwd?:/i.test(clean) ? clean : `Fwd: ${clean}`;
}

function quotedBody(message: EmailMessage) {
  const body = message.textBody || stripHtml(message.htmlBody) || "";
  return `\n\n--- Mensagem original ---\nDe: ${message.fromEmail}\nData: ${formatDate(message.sentAt ?? message.receivedAt ?? message.createdAt)}\n\n${body}`;
}

function forwardedBody(message: EmailMessage) {
  const body = message.textBody || stripHtml(message.htmlBody) || "";
  return `\n\n--- Email encaminhado ---\nDe: ${message.fromEmail}\nPara: ${message.toRecipients?.map((item) => item.email).join(", ") || "-"}\nData: ${formatDate(message.sentAt ?? message.receivedAt ?? message.createdAt)}\nAssunto: ${message.subject || "(sem assunto)"}\n\n${body}`;
}
