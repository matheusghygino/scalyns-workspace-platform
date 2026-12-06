import { Alert, Button, Input, LoadingState, Select, Tabs, Textarea } from "@scalyns/ui";
import { FormEvent, useEffect, useRef, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { socialApi } from "./api";
import {
  EmptySocialState,
  RatingStars,
  SocialAccountAvatar,
  SocialPlatformBadge,
  SocialStatusBadge,
  socialFormatDateTime,
} from "./shared";
import type {
  SocialAccount,
  SocialClient,
  SocialEngagementDetail,
  SocialEngagementItem,
} from "./types";

type StatusFilter = "open" | "unread" | "replied" | "resolved" | "all";

export function SocialInboxPage(props: { permissions: string[]; workspaceId: string }) {
  const canReply = props.permissions.includes("social.engagement.reply.workspace");
  const canCreateLead = canReply && props.permissions.includes("leads.create.workspace");
  const [items, setItems] = useState<SocialEngagementItem[]>([]);
  const [counts, setCounts] = useState({ open: 0, reviews: 0, total: 0, unread: 0 });
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SocialEngagementDetail | null>(null);
  const [clients, setClients] = useState<SocialClient[]>([]);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [status, setStatus] = useState<StatusFilter>("open");
  const [typeFilter, setTypeFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [reply, setReply] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selectedRef = useRef<string | null>(null);

  useEffect(() => {
    void loadReference();
  }, [props.workspaceId]);
  useEffect(() => {
    void loadInbox("reset");
  }, [props.workspaceId, status, typeFilter, clientFilter, accountFilter]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden && !sending) void loadInbox("refresh");
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [props.workspaceId, status, typeFilter, clientFilter, accountFilter, sending]);

  async function loadReference() {
    try {
      const [clientsPayload, accountsPayload] = await Promise.all([
        socialApi.clients(props.workspaceId),
        socialApi.accounts(props.workspaceId),
      ]);
      setClients(clientsPayload.clients ?? []);
      setAccounts(accountsPayload.accounts ?? []);
    } catch {
      // Reference filters are optional; the inbox still loads.
    }
  }

  async function loadInbox(mode: "refresh" | "reset" | "more") {
    if (mode === "more" && !nextCursor) return;
    setLoading(mode !== "more");
    setError("");
    try {
      const params: Record<string, string> = { limit: "50", status };
      if (typeFilter !== "all") params.type = typeFilter;
      if (clientFilter !== "all") params.clientId = clientFilter;
      if (accountFilter !== "all") params.accountId = accountFilter;
      if (search.trim()) params.search = search.trim();
      if (mode === "more" && nextCursor) params.cursor = nextCursor;
      const payload = await socialApi.engagement(props.workspaceId, params);
      setCounts(payload.counts);
      setNextCursor(payload.pagination.nextCursor);
      if (mode === "more")
        setItems((current) => [
          ...new Map([...current, ...payload.items].map((item) => [item.id, item])).values(),
        ]);
      else {
        const unique = [...new Map(payload.items.map((item) => [item.id, item])).values()];
        setItems(unique);
        const target =
          selectedRef.current && unique.some((item) => item.id === selectedRef.current)
            ? selectedRef.current
            : (unique[0]?.id ?? null);
        if (target) await openItem(target);
        else {
          setSelectedId(null);
          setDetail(null);
        }
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not load the social inbox.", "Não foi possível carregar o inbox social."),
      );
    } finally {
      setLoading(false);
    }
  }

  async function openItem(id: string) {
    selectedRef.current = id;
    setSelectedId(id);
    setLoadingDetail(true);
    setError("");
    try {
      const payload = await socialApi.engagementDetail(props.workspaceId, id);
      setDetail(
        payload.item.status === "unread"
          ? { ...payload, item: { ...payload.item, status: "read" } }
          : payload,
      );
      setReply("");
      setItems((current) =>
        current.map((item) =>
          item.id === id && item.status === "unread" ? { ...item, status: "read" } : item,
        ),
      );
      if (payload.item.status === "unread")
        await socialApi
          .updateEngagement(props.workspaceId, id, { status: "read" })
          .catch(() => undefined);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not load the item.", "Não foi possível carregar o item."),
      );
    } finally {
      setLoadingDetail(false);
    }
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    if (!detail || !reply.trim()) return;
    setSending(true);
    setError("");
    try {
      await socialApi.replyEngagement(props.workspaceId, detail.item.id, reply.trim());
      setNotice(text("Reply published.", "Resposta publicada."));
      await openItem(detail.item.id);
      await loadInbox("refresh");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not publish the reply.", "Não foi possível publicar a resposta."),
      );
    } finally {
      setSending(false);
    }
  }

  async function changeStatus(next: "read" | "resolved" | "ignored" | "unread") {
    if (!detail) return;
    setBusy(`status:${next}`);
    try {
      await socialApi.updateEngagement(props.workspaceId, detail.item.id, { status: next });
      await openItem(detail.item.id);
      await loadInbox("refresh");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not update the item.", "Não foi possível atualizar o item."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function convertToLead() {
    if (!detail) return;
    setBusy("lead");
    try {
      const result = await socialApi.convertEngagement(props.workspaceId, detail.item.id);
      setNotice(`${text("Lead created", "Lead criado")}: ${result.leadId.slice(0, 8)}`);
      await openItem(detail.item.id);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not create a lead.", "Não foi possível criar o lead."),
      );
    } finally {
      setBusy(null);
    }
  }

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const detailItem = detail?.item ?? null;

  return (
    <div className="flex h-[calc(100vh-132px)] min-h-[680px] flex-col overflow-hidden rounded-[28px] border border-surface-border bg-surface-panel shadow-sm">
      <header className="flex flex-col gap-3 border-b border-surface-border px-5 py-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-text-primary">
            {text("Comments and reviews", "Comentários e avaliações")}
          </h2>
          <p className="text-sm text-text-muted">
            {text(
              "Reply to Instagram/Facebook comments and Facebook reviews without leaving the CRM.",
              "Responda comentários do Instagram/Facebook e avaliações do Facebook sem sair do CRM.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
          <span>
            {counts.unread} {text("unread", "não lidos")}
          </span>
          <span>·</span>
          <span>
            {counts.open} {text("open", "em aberto")}
          </span>
          <span>·</span>
          <span>
            {counts.reviews} {text("reviews", "avaliações")}
          </span>
        </div>
      </header>
      {error ? (
        <Alert className="rounded-none border-x-0 border-t-0" tone="danger">
          {error}
        </Alert>
      ) : null}
      {notice ? (
        <Alert className="rounded-none border-x-0 border-t-0" tone="success">
          {notice}
        </Alert>
      ) : null}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="flex min-h-0 flex-col border-r border-surface-border bg-surface-canvas">
          <div className="space-y-2 border-b border-surface-border p-3">
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void loadInbox("reset");
              }}
            >
              <Input
                placeholder={text("Search author or text", "Buscar autor ou texto")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <Button type="submit">{text("Search", "Buscar")}</Button>
            </form>
            <div className="grid grid-cols-2 gap-2">
              <Select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                <option value="all">{text("All types", "Todos os tipos")}</option>
                <option value="comment">{text("Comments", "Comentários")}</option>
                <option value="review">{text("Reviews", "Avaliações")}</option>
              </Select>
              <Select
                value={clientFilter}
                onChange={(event) => setClientFilter(event.target.value)}
              >
                <option value="all">{text("All clients", "Todos os clientes")}</option>
                {clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </Select>
              <Select
                className="col-span-2"
                value={accountFilter}
                onChange={(event) => setAccountFilter(event.target.value)}
              >
                <option value="all">{text("All accounts", "Todas as contas")}</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.displayName}
                  </option>
                ))}
              </Select>
            </div>
            <Tabs
              items={[
                { label: text("Open", "Abertos"), value: "open" },
                { label: text("Unread", "Não lidos"), value: "unread" },
                { label: text("Replied", "Respondidos"), value: "replied" },
                { label: text("Resolved", "Resolvidos"), value: "resolved" },
                { label: text("All", "Todos"), value: "all" },
              ]}
              onChange={(value) => setStatus(value as StatusFilter)}
              value={status}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {loading ? (
              <div className="p-4">
                <LoadingState label={text("Loading inbox", "Carregando inbox")} />
              </div>
            ) : items.length === 0 ? (
              <div className="p-4">
                <EmptySocialState
                  description={text(
                    "New comments and reviews will appear here.",
                    "Novos comentários e avaliações aparecerão aqui.",
                  )}
                  title={text("Inbox is clear", "Inbox limpo")}
                />
              </div>
            ) : (
              <ul className="divide-y divide-surface-border">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      className={`w-full px-3 py-3 text-left transition hover:bg-surface-panel-muted ${item.id === selectedId ? "bg-brand-soft/50" : ""}`}
                      onClick={() => void openItem(item.id)}
                      type="button"
                    >
                      <div className="flex items-start gap-3">
                        <SocialAccountAvatar
                          avatarUrl={item.authorAvatarUrl ?? item.account.avatarUrl}
                          name={item.authorName ?? item.account.displayName}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate text-sm ${item.status === "unread" ? "font-semibold text-text-primary" : "font-medium text-text-primary"}`}
                            >
                              {item.authorName || text("Social user", "Usuário social")}
                            </span>
                            <span className="shrink-0 text-[10px] text-text-subtle">
                              {socialFormatDateTime(item.receivedAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs text-text-muted">
                            {item.body || text("No text", "Sem texto")}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <SocialPlatformBadge platform={item.platform} />
                            <span className="text-[10px] text-text-subtle">{item.client.name}</span>
                            <RatingStars rating={item.rating} />
                            {item.status === "unread" ? (
                              <span className="size-1.5 rounded-full bg-brand" />
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {nextCursor ? (
              <div className="p-3">
                <Button className="w-full" onClick={() => void loadInbox("more")} type="button">
                  {text("Load more", "Carregar mais")}
                </Button>
              </div>
            ) : null}
          </div>
        </aside>

        <section className="flex min-h-0 flex-col">
          {!selected && !loadingDetail ? (
            <div className="flex flex-1 items-center justify-center p-8">
              <EmptySocialState
                description={text(
                  "Select a comment or review to reply.",
                  "Selecione um comentário ou avaliação para responder.",
                )}
                title={text("Choose an item", "Escolha um item")}
              />
            </div>
          ) : loadingDetail ? (
            <div className="p-8">
              <LoadingState label={text("Loading item", "Carregando item")} />
            </div>
          ) : detail && detailItem ? (
            <>
              <div className="border-b border-surface-border p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <SocialAccountAvatar
                      avatarUrl={detailItem.authorAvatarUrl ?? selected?.account.avatarUrl}
                      name={detailItem.authorName ?? text("Social user", "Usuário social")}
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-text-primary">
                          {detailItem.authorName || text("Social user", "Usuário social")}
                        </h3>
                        <SocialPlatformBadge platform={detailItem.platform} />
                        <SocialStatusBadge status={detailItem.status} />
                        <RatingStars rating={detailItem.rating} />
                      </div>
                      <div className="mt-1 text-xs text-text-muted">
                        {detail.client.name} · {detail.account.displayName} ·{" "}
                        {socialFormatDateTime(detailItem.receivedAt)}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {detailItem.permalink ? (
                      <a
                        className="text-xs font-semibold text-brand underline"
                        href={detailItem.permalink}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {text("Open on platform", "Abrir na plataforma")}
                      </a>
                    ) : null}
                    {!detailItem.leadId && canCreateLead ? (
                      <Button
                        size="sm"
                        disabled={busy === "lead"}
                        onClick={() => void convertToLead()}
                      >
                        {text("Create lead", "Criar lead")}
                      </Button>
                    ) : null}
                    {canReply ? (
                      <Button
                        size="sm"
                        disabled={busy === "status:resolved"}
                        onClick={() => void changeStatus("resolved")}
                      >
                        {text("Resolve", "Resolver")}
                      </Button>
                    ) : null}
                    {canReply ? (
                      <Button
                        size="sm"
                        disabled={busy === "status:ignored"}
                        onClick={() => void changeStatus("ignored")}
                      >
                        {text("Ignore", "Ignorar")}
                      </Button>
                    ) : null}
                  </div>
                </div>
                <p className="mt-4 whitespace-pre-wrap rounded-xl border border-surface-border bg-surface-canvas p-3 text-sm text-text-primary">
                  {detailItem.body || text("No text", "Sem texto")}
                </p>
                {detailItem.leadId ? (
                  <div className="mt-2 text-xs text-success">
                    {text("Linked lead", "Lead vinculado")}: {detailItem.leadId.slice(0, 8)}
                  </div>
                ) : null}
              </div>
              <div className="min-h-0 flex-1 overflow-auto p-5">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                  {text("Reply history", "Histórico de respostas")}
                </h4>
                {detail.replies.length === 0 ? (
                  <p className="mt-2 text-sm text-text-muted">
                    {text("No replies yet.", "Nenhuma resposta ainda.")}
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {detail.replies.map((item) => (
                      <li
                        className="rounded-xl border border-surface-border p-3 text-sm"
                        key={item.id}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
                          <span>{socialFormatDateTime(item.sentAt ?? item.createdAt)}</span>
                          <SocialStatusBadge status={item.status} />
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-text-primary">{item.body}</p>
                        {item.errorMessage ? (
                          <p className="mt-1 text-xs text-danger">{item.errorMessage}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {canReply ? (
                <form
                  className="border-t border-surface-border p-4"
                  onSubmit={(event) => void sendReply(event)}
                >
                  <Textarea
                    className="min-h-24"
                    maxLength={2200}
                    placeholder={text("Write a public reply...", "Escreva uma resposta pública...")}
                    value={reply}
                    onChange={(event) => setReply(event.target.value)}
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-xs text-text-subtle">{reply.length}/2200</span>
                    <Button disabled={sending || !reply.trim()} type="submit" variant="primary">
                      {sending
                        ? text("Publishing...", "Publicando...")
                        : text("Reply", "Responder")}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="border-t border-surface-border p-4 text-sm text-text-muted">
                  {text(
                    "You do not have permission to reply.",
                    "Você não tem permissão para responder.",
                  )}
                </div>
              )}
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
