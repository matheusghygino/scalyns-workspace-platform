import { apiBaseUrl, getLocale } from "@scalyns/sdk";
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  LoadingState,
  Overlay,
  PageHeader,
  Select,
  Tabs,
  Textarea,
} from "@scalyns/ui";
import { ChangeEvent, useEffect, useMemo, useState } from "react";

import { navigateCrmPage } from "../../navigation-events";
import { crmText as text } from "../../use-crm-locale";
import { socialApi, uploadSocialMedia } from "./api";
import {
  EmptySocialState,
  SocialAccountAvatar,
  SocialPlatformBadge,
  SocialStatusBadge,
  fromDateTimeLocal,
  socialFormatDateTime,
  toDateTimeLocal,
} from "./shared";
import {
  formatLabel,
  type SocialAccount,
  type SocialClient,
  type SocialPost,
  type SocialPostTarget,
} from "./types";

type SocialTab = "list" | "calendar";

interface MediaDraft {
  contentType: string;
  fileName: string;
  id: string;
  previewUrl: string;
  sizeBytes: number;
}

interface ComposerState {
  body: string;
  clientId: string;
  editing?: SocialPost;
  firstComment: string;
  linkUrl: string;
  media: MediaDraft[];
  targets: Record<string, { format: string; selected: boolean }>;
  title: string;
}

const statusFilters = [
  "all",
  "draft",
  "pending_approval",
  "approved",
  "scheduled",
  "published",
  "failed",
] as const;

function defaultFormat(platform: string, media: MediaDraft[]): string {
  if (platform === "facebook_page") return "facebook_post";
  if (media.length > 1) return "carousel";
  if (media[0]?.contentType.startsWith("video/")) return "reel";
  return "feed_image";
}

function instagramFormats(media: MediaDraft[]): string[] {
  if (media.length > 1) return ["carousel"];
  if (media[0]?.contentType.startsWith("video/")) return ["reel", "feed_video", "story"];
  return ["feed_image", "story"];
}

function formatsFor(platform: string, media: MediaDraft[]): string[] {
  return platform === "facebook_page" ? ["facebook_post"] : instagramFormats(media);
}

function mediaSrc(path: string) {
  if (/^https?:/i.test(path)) return path;
  return `${apiBaseUrl}${path}`;
}

export function SocialPostsPage(props: { permissions: string[]; workspaceId: string }) {
  const canCreate = props.permissions.includes("social.posts.create.workspace");
  const canUpdate = props.permissions.includes("social.posts.update.workspace");
  const canApprove = props.permissions.includes("social.posts.approve.workspace");
  const canSchedule = props.permissions.includes("social.posts.schedule.workspace");
  const canPublish = props.permissions.includes("social.posts.publish.workspace");
  const canCancel = props.permissions.includes("social.posts.cancel.workspace");
  const [tab, setTab] = useState<SocialTab>("list");
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [calendarPosts, setCalendarPosts] = useState<SocialPost[]>([]);
  const [clients, setClients] = useState<SocialClient[]>([]);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof statusFilters)[number]>("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [detail, setDetail] = useState<SocialPost | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [scheduleValue, setScheduleValue] = useState(toDateTimeLocal());

  useEffect(() => {
    void loadReference();
  }, [props.workspaceId]);
  useEffect(() => {
    void loadPosts();
  }, [props.workspaceId, statusFilter, clientFilter, accountFilter, search]);
  useEffect(() => {
    if (tab === "calendar") void loadCalendar();
  }, [props.workspaceId, tab, month, clientFilter]);

  async function loadReference() {
    setLoading(true);
    setError("");
    try {
      const [clientsPayload, accountsPayload] = await Promise.all([
        socialApi.clients(props.workspaceId),
        socialApi.accounts(props.workspaceId),
      ]);
      setClients(clientsPayload.clients ?? []);
      setAccounts(accountsPayload.accounts ?? []);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : text("Request failed", "Falha na requisição"),
      );
    } finally {
      setLoading(false);
    }
  }

  async function loadPosts() {
    try {
      const params: Record<string, string> = { limit: "100" };
      if (statusFilter !== "all") params.status = statusFilter;
      if (clientFilter !== "all") params.clientId = clientFilter;
      if (accountFilter !== "all") params.accountId = accountFilter;
      if (search.trim()) params.search = search.trim();
      const payload = await socialApi.posts(props.workspaceId, params);
      setPosts(payload.posts ?? []);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not load posts.", "Não foi possível carregar as publicações."),
      );
    }
  }

  async function loadCalendar() {
    try {
      const from = new Date(month.getFullYear(), month.getMonth(), 1);
      const to = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59);
      const payload = await socialApi.calendar(
        props.workspaceId,
        from,
        to,
        clientFilter !== "all" ? clientFilter : undefined,
      );
      setCalendarPosts(payload.posts ?? []);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not load calendar.", "Não foi possível carregar o calendário."),
      );
    }
  }

  function openNewPost() {
    const firstClient = clients[0];
    const clientAccounts = firstClient
      ? accounts.filter(
          (account) => account.socialClientId === firstClient.id && account.status === "connected",
        )
      : [];
    const targets: ComposerState["targets"] = {};
    for (const account of clientAccounts)
      targets[account.id] = { format: defaultFormat(account.platform, []), selected: true };
    setComposer({
      body: "",
      clientId: firstClient?.id ?? "",
      firstComment: "",
      linkUrl: "",
      media: [],
      targets,
      title: "",
    });
  }

  function openEdit(post: SocialPost) {
    const targets: ComposerState["targets"] = {};
    for (const target of post.targets)
      targets[target.accountId] = { format: target.format, selected: true };
    setComposer({
      body: post.body ?? "",
      clientId: post.client.id,
      editing: post,
      firstComment: post.firstComment ?? "",
      linkUrl: post.linkUrl ?? "",
      media: post.media.map((item) => ({
        contentType: item.contentType,
        fileName: item.fileName,
        id: item.id,
        previewUrl: item.previewUrl,
        sizeBytes: item.sizeBytes,
      })),
      targets,
      title: post.title ?? "",
    });
    setDetail(null);
  }

  function changeComposerClient(clientId: string) {
    setComposer((current) => {
      if (!current) return current;
      const clientAccounts = accounts.filter(
        (account) => account.socialClientId === clientId && account.status === "connected",
      );
      const targets: ComposerState["targets"] = {};
      for (const account of clientAccounts)
        targets[account.id] = current.targets[account.id] ?? {
          format: defaultFormat(account.platform, current.media),
          selected: true,
        };
      return { ...current, clientId, targets };
    });
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    setUploading(true);
    setError("");
    try {
      const uploaded: MediaDraft[] = [];
      for (const file of files) uploaded.push(await uploadSocialMedia(file, props.workspaceId));
      setComposer((current) => {
        if (!current) return current;
        const media = [...current.media, ...uploaded].slice(0, 10);
        const targets = Object.fromEntries(
          Object.entries(current.targets).map(([accountId, target]) => {
            const account = accounts.find((item) => item.id === accountId);
            const allowed = account ? formatsFor(account.platform, media) : [];
            return [
              accountId,
              {
                ...target,
                format: allowed.includes(target.format)
                  ? target.format
                  : defaultFormat(account?.platform ?? "", media),
              },
            ];
          }),
        );
        return { ...current, media, targets };
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not upload media.", "Não foi possível enviar a mídia."),
      );
    } finally {
      setUploading(false);
    }
  }

  function removeMedia(id: string) {
    setComposer((current) => {
      if (!current) return current;
      const media = current.media.filter((item) => item.id !== id);
      const targets = Object.fromEntries(
        Object.entries(current.targets).map(([accountId, target]) => {
          const account = accounts.find((item) => item.id === accountId);
          const allowed = account ? formatsFor(account.platform, media) : [];
          return [
            accountId,
            {
              ...target,
              format: allowed.includes(target.format)
                ? target.format
                : defaultFormat(account?.platform ?? "", media),
            },
          ];
        }),
      );
      return { ...current, media, targets };
    });
  }

  async function savePost(submit: boolean) {
    if (!composer) return;
    const allowedAccountIds = new Set(composerAccounts.map((account) => account.id));
    const selectedTargets = Object.entries(composer.targets).filter(
      ([accountId, target]) => target.selected && allowedAccountIds.has(accountId),
    );
    if (!composer.clientId) {
      setError(text("Choose a client.", "Escolha um cliente."));
      return;
    }
    if (!selectedTargets.length) {
      setError(text("Select at least one account.", "Selecione pelo menos uma conta."));
      return;
    }
    if (!composer.body.trim() && !composer.linkUrl.trim() && composer.media.length === 0) {
      setError(text("Add text, a link or media.", "Adicione texto, link ou mídia."));
      return;
    }
    setBusy("save");
    setError("");
    try {
      const body = {
        body: composer.body.trim() || null,
        firstComment: composer.firstComment.trim() || null,
        linkUrl: composer.linkUrl.trim() || null,
        media: composer.media.map((item) => ({ assetId: item.id })),
        socialClientId: composer.clientId,
        targets: selectedTargets.map(([accountId, target]) => ({
          accountId,
          format: target.format,
        })),
        title: composer.title.trim() || null,
        timezone: clients.find((client) => client.id === composer.clientId)?.timezone,
      };
      const payload = composer.editing
        ? await socialApi.updatePost(
            props.workspaceId,
            composer.editing.id,
            body,
            composer.editing.version,
          )
        : await socialApi.createPost(props.workspaceId, body);
      if (submit) await socialApi.submitPost(props.workspaceId, payload.post.id);
      setComposer(null);
      setNotice(
        submit
          ? text("Post submitted for approval.", "Publicação enviada para aprovação.")
          : text("Draft saved.", "Rascunho salvo."),
      );
      await loadPosts();
      if (tab === "calendar") await loadCalendar();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not save post.", "Não foi possível salvar a publicação."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function postAction(
    post: SocialPost,
    action: "submit" | "approve" | "reject" | "cancel" | "publish" | "archive" | "schedule",
  ) {
    setBusy(`${action}:${post.id}`);
    setError("");
    try {
      if (action === "submit") await socialApi.submitPost(props.workspaceId, post.id);
      else if (action === "approve") await socialApi.approvePost(props.workspaceId, post.id);
      else if (action === "reject") {
        const reason = window.prompt(text("Reason for rejection", "Motivo da rejeição"));
        if (!reason?.trim()) {
          setBusy(null);
          return;
        }
        await socialApi.rejectPost(props.workspaceId, post.id, reason.trim());
      } else if (action === "cancel") await socialApi.cancelPost(props.workspaceId, post.id);
      else if (action === "publish") await socialApi.publishPostNow(props.workspaceId, post.id);
      else if (action === "archive") await socialApi.archivePost(props.workspaceId, post.id);
      else if (action === "schedule") {
        const scheduledAt = fromDateTimeLocal(scheduleValue);
        if (!scheduledAt) {
          setError(text("Choose a valid schedule time.", "Escolha um horário válido."));
          setBusy(null);
          return;
        }
        await socialApi.schedulePost(props.workspaceId, post.id, scheduledAt, post.timezone);
      }
      setNotice(text("Post updated.", "Publicação atualizada."));
      setDetail(null);
      await loadPosts();
      if (tab === "calendar") await loadCalendar();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Post action failed.", "A ação na publicação falhou."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function retryTarget(post: SocialPost, target: SocialPostTarget) {
    setBusy(`retry:${target.id}`);
    try {
      await socialApi.retryTarget(props.workspaceId, post.id, target.id);
      setNotice(text("Retry queued.", "Nova tentativa enfileirada."));
      setDetail(null);
      await loadPosts();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not retry.", "Não foi possível tentar novamente."),
      );
    } finally {
      setBusy(null);
    }
  }

  const composerAccounts = composer
    ? accounts.filter(
        (account) => account.socialClientId === composer.clientId && account.status === "connected",
      )
    : [];
  const selectedCount = composer
    ? Object.values(composer.targets).filter((target) => target.selected).length
    : 0;
  const calendarCells = useMemo(() => buildCalendar(month), [month]);
  const postsByDay = useMemo(() => {
    const map = new Map<string, SocialPost[]>();
    for (const post of calendarPosts) {
      const date = post.scheduledAt ? new Date(post.scheduledAt) : null;
      if (!date) continue;
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      map.set(key, [...(map.get(key) ?? []), post]);
    }
    return map;
  }, [calendarPosts]);

  if (loading) return <LoadingState label={text("Loading posts", "Carregando publicações")} />;

  return (
    <div className="space-y-5">
      <PageHeader
        actions={
          <div className="flex flex-wrap gap-2">
            {clients.length === 0 || accounts.length === 0 ? (
              <Button
                onClick={() =>
                  navigateCrmPage("social-accounts", { workspaceId: props.workspaceId })
                }
              >
                {text("Connect accounts", "Conectar contas")}
              </Button>
            ) : null}
            <Button
              disabled={!canCreate || clients.length === 0 || accounts.length === 0}
              onClick={openNewPost}
              variant="primary"
            >
              {text("New post", "Nova publicação")}
            </Button>
          </div>
        }
        description={text(
          "Draft, review, schedule and publish content for every client account.",
          "Crie, revise, agende e publique conteúdo para todas as contas dos clientes.",
        )}
        eyebrow="Social media"
        title={text("Posts", "Publicações")}
      />

      {error ? (
        <Alert tone="danger" title={text("Action failed", "A ação falhou")}>
          {error}
        </Alert>
      ) : null}
      {notice ? (
        <Alert tone="success" title={text("Done", "Concluído")}>
          {notice}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          items={[
            { label: text("List", "Lista"), value: "list" },
            { label: text("Calendar", "Calendário"), value: "calendar" },
          ]}
          onChange={(value) => setTab(value as SocialTab)}
          value={tab}
        />
        <div className="flex flex-wrap gap-2">
          <Input
            className="w-56"
            placeholder={text("Search posts", "Buscar publicações")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
          >
            {statusFilters.map((status) => (
              <option key={status} value={status}>
                {status === "all"
                  ? text("All statuses", "Todos os status")
                  : status.replaceAll("_", " ")}
              </option>
            ))}
          </Select>
          <Select value={clientFilter} onChange={(event) => setClientFilter(event.target.value)}>
            <option value="all">{text("All clients", "Todos os clientes")}</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </Select>
          <Select value={accountFilter} onChange={(event) => setAccountFilter(event.target.value)}>
            <option value="all">{text("All accounts", "Todas as contas")}</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.displayName}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {tab === "list" ? (
        posts.length === 0 ? (
          <EmptySocialState
            action={
              canCreate && clients.length > 0 && accounts.length > 0 ? (
                <Button onClick={openNewPost}>{text("Create a post", "Criar publicação")}</Button>
              ) : undefined
            }
            description={text(
              "Create a draft, send it for approval and schedule it.",
              "Crie um rascunho, envie para aprovação e agende.",
            )}
            title={text("No posts yet", "Nenhuma publicação ainda")}
          />
        ) : (
          <div className="space-y-3">
            {posts.map((post) => (
              <PostRow
                key={post.id}
                onOpen={() => {
                  setDetail(post);
                  setScheduleValue(toDateTimeLocal(post.scheduledAt));
                }}
                post={post}
              />
            ))}
          </div>
        )
      ) : (
        <Card
          actions={
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
              >
                {text("Previous", "Anterior")}
              </Button>
              <span className="text-sm font-semibold">
                {month.toLocaleDateString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", {
                  month: "long",
                  year: "numeric",
                })}
              </span>
              <Button
                size="sm"
                onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
              >
                {text("Next", "Próximo")}
              </Button>
            </div>
          }
          title={text("Calendar", "Calendário")}
        >
          <div className="grid grid-cols-7 gap-1 text-[11px] font-semibold uppercase text-text-muted">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div className="px-1 py-2 text-center" key={day}>
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell) => {
              const key = `${cell.date.getFullYear()}-${cell.date.getMonth()}-${cell.date.getDate()}`;
              const dayPosts = postsByDay.get(key) ?? [];
              return (
                <button
                  className={`min-h-28 rounded-xl border p-2 text-left align-top transition hover:border-brand ${cell.inMonth ? "border-surface-border bg-surface-panel" : "border-transparent bg-surface-canvas opacity-60"}`}
                  key={key}
                  onClick={() => dayPosts[0] && setDetail(dayPosts[0])}
                  type="button"
                >
                  <div
                    className={`text-xs font-semibold ${cell.isToday ? "text-brand" : "text-text-muted"}`}
                  >
                    {cell.date.getDate()}
                  </div>
                  <div className="mt-1 space-y-1">
                    {dayPosts.slice(0, 3).map((post) => (
                      <div
                        className="rounded-md bg-brand-soft px-1.5 py-1 text-[10px] leading-4 text-text-primary"
                        key={post.id}
                      >
                        <div className="truncate font-semibold">
                          {post.title || post.body || text("Untitled", "Sem título")}
                        </div>
                        <div className="truncate text-text-muted">{post.client.name}</div>
                      </div>
                    ))}
                    {dayPosts.length > 3 ? (
                      <div className="text-[10px] text-text-subtle">+{dayPosts.length - 3}</div>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      <Overlay
        open={Boolean(composer)}
        onClose={() => setComposer(null)}
        size="lg"
        title={
          composer?.editing
            ? text("Edit post", "Editar publicação")
            : text("New post", "Nova publicação")
        }
      >
        {composer ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void savePost(false);
            }}
          >
            <div className="grid gap-3 md:grid-cols-2">
              <Field label={text("Client", "Cliente")}>
                <Select
                  disabled={Boolean(composer.editing)}
                  value={composer.clientId}
                  onChange={(event) => changeComposerClient(event.target.value)}
                >
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={text("Title (internal)", "Título (interno)")}>
                <Input
                  value={composer.title}
                  onChange={(event) =>
                    setComposer((current) =>
                      current ? { ...current, title: event.target.value } : current,
                    )
                  }
                />
              </Field>
            </div>
            <Field label={text("Caption", "Legenda")} description={`${composer.body.length}/2200`}>
              <Textarea
                className="min-h-32"
                maxLength={2200}
                placeholder={text("What are you publishing?", "O que você vai publicar?")}
                value={composer.body}
                onChange={(event) =>
                  setComposer((current) =>
                    current ? { ...current, body: event.target.value } : current,
                  )
                }
              />
            </Field>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label={text("First comment (optional)", "Primeiro comentário (opcional)")}>
                <Input
                  maxLength={2200}
                  value={composer.firstComment}
                  onChange={(event) =>
                    setComposer((current) =>
                      current ? { ...current, firstComment: event.target.value } : current,
                    )
                  }
                />
              </Field>
              <Field label={text("Link (Facebook only)", "Link (somente Facebook)")}>
                <Input
                  placeholder="https://"
                  type="url"
                  value={composer.linkUrl}
                  onChange={(event) =>
                    setComposer((current) =>
                      current ? { ...current, linkUrl: event.target.value } : current,
                    )
                  }
                />
              </Field>
            </div>
            <Field
              label={text("Media", "Mídia")}
              description={text(
                "Images up to 10 items; videos one per post. Formats: JPG, PNG, WEBP, MP4, MOV.",
                "Imagens até 10 itens; vídeos um por publicação. Formatos: JPG, PNG, WEBP, MP4, MOV.",
              )}
            >
              <div className="flex flex-wrap items-center gap-3">
                <input
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                  multiple
                  onChange={(event) => void handleFiles(event)}
                  type="file"
                />
                {uploading ? (
                  <span className="text-xs text-text-muted">
                    {text("Uploading...", "Enviando...")}
                  </span>
                ) : null}
              </div>
              {composer.media.length ? (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {composer.media.map((item) => (
                    <div
                      className="group relative overflow-hidden rounded-xl border border-surface-border bg-surface-canvas"
                      key={item.id}
                    >
                      {item.contentType.startsWith("video/") ? (
                        <video
                          className="aspect-square w-full object-cover"
                          muted
                          src={mediaSrc(item.previewUrl)}
                        />
                      ) : (
                        <img
                          alt={item.fileName}
                          className="aspect-square w-full object-cover"
                          src={mediaSrc(item.previewUrl)}
                        />
                      )}
                      <button
                        className="absolute right-1 top-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white"
                        onClick={() => removeMedia(item.id)}
                        type="button"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </Field>
            <Field
              label={text("Accounts and formats", "Contas e formatos")}
              description={text(
                "A post belongs to one client. Choose the format per account.",
                "Uma publicação pertence a um cliente. Escolha o formato por conta.",
              )}
            >
              {composerAccounts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-surface-border p-4 text-sm text-text-muted">
                  {text(
                    "No connected accounts for this client.",
                    "Nenhuma conta conectada para este cliente.",
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {composerAccounts.map((account) => {
                    const target = composer.targets[account.id] ?? {
                      format: defaultFormat(account.platform, composer.media),
                      selected: true,
                    };
                    const allowed = formatsFor(account.platform, composer.media);
                    return (
                      <div
                        className="flex flex-wrap items-center gap-3 rounded-xl border border-surface-border bg-surface-canvas p-3"
                        key={account.id}
                      >
                        <input
                          checked={target.selected}
                          type="checkbox"
                          onChange={(event) =>
                            setComposer((current) =>
                              current
                                ? {
                                    ...current,
                                    targets: {
                                      ...current.targets,
                                      [account.id]: { ...target, selected: event.target.checked },
                                    },
                                  }
                                : current,
                            )
                          }
                        />
                        <SocialAccountAvatar
                          avatarUrl={account.avatarUrl}
                          name={account.displayName}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold">
                              {account.displayName}
                            </span>
                            <SocialPlatformBadge platform={account.platform} />
                          </div>
                          <div className="text-[11px] text-text-subtle">
                            {account.username ? `@${account.username}` : account.externalAccountId}
                          </div>
                        </div>
                        <Select
                          className="h-9 w-40 text-sm"
                          value={allowed.includes(target.format) ? target.format : allowed[0]}
                          onChange={(event) =>
                            setComposer((current) =>
                              current
                                ? {
                                    ...current,
                                    targets: {
                                      ...current.targets,
                                      [account.id]: { ...target, format: event.target.value },
                                    },
                                  }
                                : current,
                            )
                          }
                        >
                          {allowed.map((format) => (
                            <option key={format} value={format}>
                              {formatLabel(format)[getLocale() === "pt-BR" ? 1 : 0]}
                            </option>
                          ))}
                        </Select>
                      </div>
                    );
                  })}
                </div>
              )}
            </Field>
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={() => setComposer(null)} type="button">
                {text("Cancel", "Cancelar")}
              </Button>
              <Button disabled={busy === "save"} onClick={() => void savePost(false)} type="button">
                {busy === "save"
                  ? text("Saving...", "Salvando...")
                  : text("Save draft", "Salvar rascunho")}
              </Button>
              <Button
                disabled={busy === "save" || selectedCount === 0}
                onClick={() => void savePost(true)}
                type="button"
                variant="primary"
              >
                {text("Save and submit for approval", "Salvar e enviar para aprovação")}
              </Button>
            </div>
            <p className="text-right text-xs text-text-subtle">
              {selectedCount} {text("accounts selected", "contas selecionadas")}
            </p>
          </form>
        ) : null}
      </Overlay>

      <Overlay
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        size="lg"
        title={
          detail?.title ||
          detail?.body?.slice(0, 60) ||
          text("Post details", "Detalhes da publicação")
        }
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <SocialStatusBadge status={detail.status} />
              <span className="text-sm text-text-muted">{detail.client.name}</span>
              <span className="text-xs text-text-subtle">
                {socialFormatDateTime(detail.scheduledAt)}
              </span>
            </div>
            {detail.body ? (
              <p className="whitespace-pre-wrap rounded-xl border border-surface-border bg-surface-canvas p-3 text-sm text-text-primary">
                {detail.body}
              </p>
            ) : null}
            {detail.media.length ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {detail.media.map((media) =>
                  media.contentType.startsWith("video/") ? (
                    <video
                      className="aspect-square w-full rounded-xl object-cover"
                      controls
                      key={media.id}
                      src={mediaSrc(media.previewUrl)}
                    />
                  ) : (
                    <img
                      alt={media.fileName}
                      className="aspect-square w-full rounded-xl object-cover"
                      key={media.id}
                      src={mediaSrc(media.previewUrl)}
                    />
                  ),
                )}
              </div>
            ) : null}
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
                {text("Delivery", "Entrega")}
              </h4>
              <ul className="space-y-2">
                {detail.targets.map((target) => (
                  <li className="rounded-xl border border-surface-border p-3" key={target.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <SocialAccountAvatar
                          avatarUrl={target.account.avatarUrl}
                          name={target.account.displayName}
                          size="sm"
                        />
                        <span className="text-sm font-semibold">{target.account.displayName}</span>
                        <SocialPlatformBadge platform={target.platform} />
                        <SocialStatusBadge status={target.status} />
                      </div>
                      <div className="flex items-center gap-2">
                        {target.permalink ? (
                          <a
                            className="text-xs font-semibold text-brand underline"
                            href={target.permalink}
                            rel="noreferrer"
                            target="_blank"
                          >
                            {text("Open post", "Abrir publicação")}
                          </a>
                        ) : null}
                        {target.status === "failed" && canPublish ? (
                          <Button
                            size="sm"
                            disabled={busy === `retry:${target.id}`}
                            onClick={() => void retryTarget(detail, target)}
                          >
                            {text("Retry", "Tentar novamente")}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {target.errorMessage ? (
                      <p className="mt-1 text-xs text-danger">{target.errorMessage}</p>
                    ) : null}
                    <div className="mt-1 text-[11px] text-text-subtle">
                      {formatLabel(target.format)[getLocale() === "pt-BR" ? 1 : 0]} ·{" "}
                      {target.scheduledAt
                        ? socialFormatDateTime(target.scheduledAt)
                        : text("no schedule", "sem agendamento")}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            {detail.rejectionReason ? (
              <Alert tone="warning" title={text("Rejected", "Rejeitado")}>
                {detail.rejectionReason}
              </Alert>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2 border-t border-surface-border pt-3">
              {(detail.status === "draft" || detail.status === "rejected") && canUpdate ? (
                <Button onClick={() => openEdit(detail)}>{text("Edit", "Editar")}</Button>
              ) : null}
              {(detail.status === "draft" || detail.status === "rejected") && canUpdate ? (
                <Button
                  disabled={busy === `submit:${detail.id}`}
                  onClick={() => void postAction(detail, "submit")}
                >
                  {text("Submit for approval", "Enviar para aprovação")}
                </Button>
              ) : null}
              {detail.status === "pending_approval" && canApprove ? (
                <Button
                  disabled={busy === `approve:${detail.id}`}
                  onClick={() => void postAction(detail, "approve")}
                  variant="primary"
                >
                  {text("Approve", "Aprovar")}
                </Button>
              ) : null}
              {detail.status === "pending_approval" && canApprove ? (
                <Button
                  disabled={busy === `reject:${detail.id}`}
                  onClick={() => void postAction(detail, "reject")}
                >
                  {text("Reject", "Rejeitar")}
                </Button>
              ) : null}
              {(detail.status === "approved" || detail.status === "scheduled") && canSchedule ? (
                <div className="flex items-center gap-2">
                  <Input
                    className="w-56"
                    type="datetime-local"
                    value={scheduleValue}
                    onChange={(event) => setScheduleValue(event.target.value)}
                  />
                  <Button
                    disabled={busy === `schedule:${detail.id}`}
                    onClick={() => void postAction(detail, "schedule")}
                  >
                    {text("Schedule", "Agendar")}
                  </Button>
                </div>
              ) : null}
              {(detail.status === "approved" || detail.status === "scheduled") && canPublish ? (
                <Button
                  disabled={busy === `publish:${detail.id}`}
                  onClick={() => void postAction(detail, "publish")}
                  variant="primary"
                >
                  {text("Publish now", "Publicar agora")}
                </Button>
              ) : null}
              {detail.status === "scheduled" && canCancel ? (
                <Button
                  disabled={busy === `cancel:${detail.id}`}
                  onClick={() => void postAction(detail, "cancel")}
                >
                  {text("Cancel schedule", "Cancelar agendamento")}
                </Button>
              ) : null}
              {canUpdate && ["draft", "rejected", "cancelled", "failed"].includes(detail.status) ? (
                <Button
                  disabled={busy === `archive:${detail.id}`}
                  onClick={() => void postAction(detail, "archive")}
                  variant="danger"
                >
                  {text("Archive", "Arquivar")}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Overlay>
    </div>
  );
}

function PostRow(props: { onOpen: () => void; post: SocialPost }) {
  return (
    <button
      className="w-full rounded-2xl border border-surface-border bg-surface-panel p-4 text-left shadow-sm transition hover:border-brand"
      onClick={props.onOpen}
      type="button"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {props.post.media[0] ? (
            props.post.media[0].contentType.startsWith("video/") ? (
              <video
                className="size-14 shrink-0 rounded-xl border border-surface-border object-cover"
                muted
                src={mediaSrc(props.post.media[0].previewUrl)}
              />
            ) : (
              <img
                alt=""
                className="size-14 shrink-0 rounded-xl border border-surface-border object-cover"
                src={mediaSrc(props.post.media[0].previewUrl)}
              />
            )
          ) : (
            <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-lg font-semibold text-brand">
              #
            </span>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-semibold text-text-primary">
                {props.post.title ||
                  props.post.body ||
                  text("Untitled post", "Publicação sem título")}
              </span>
              <SocialStatusBadge status={props.post.status} />
            </div>
            <div className="mt-1 text-xs text-text-muted">
              {props.post.client.name} ·{" "}
              {props.post.scheduledAt
                ? socialFormatDateTime(props.post.scheduledAt)
                : socialFormatDateTime(props.post.createdAt)}{" "}
              · {props.post.targets.length} {text("accounts", "contas")}
            </div>
            <div className="mt-2 flex -space-x-2">
              {props.post.targets.slice(0, 4).map((target) => (
                <SocialAccountAvatar
                  key={target.id}
                  avatarUrl={target.account.avatarUrl}
                  name={target.account.displayName}
                  size="sm"
                />
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {props.post.targets.map((target) => (
            <span className="text-[11px] text-text-subtle" key={target.id}>
              {formatLabel(target.format)[getLocale() === "pt-BR" ? 1 : 0]}
            </span>
          ))}
        </div>
      </div>
    </button>
  );
}

function buildCalendar(month: Date) {
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  const end = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const first = new Date(start);
  first.setDate(first.getDate() - first.getDay());
  const last = new Date(end);
  last.setDate(last.getDate() + (6 - last.getDay()));
  const cells: Array<{ date: Date; inMonth: boolean; isToday: boolean }> = [];
  const today = new Date();
  for (const cursor = new Date(first); cursor <= last; cursor.setDate(cursor.getDate() + 1)) {
    cells.push({
      date: new Date(cursor),
      inMonth: cursor.getMonth() === month.getMonth(),
      isToday: cursor.toDateString() === today.toDateString(),
    });
  }
  return cells;
}
