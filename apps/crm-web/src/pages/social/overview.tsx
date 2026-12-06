import { getLocale } from "@scalyns/sdk";
import { Alert, Button, Card, LoadingState, PageHeader } from "@scalyns/ui";
import { useEffect, useState } from "react";

import { navigateCrmPage } from "../../navigation-events";
import { crmText as text } from "../../use-crm-locale";
import { socialApi } from "./api";
import {
  EmptySocialState,
  SocialAccountAvatar,
  SocialKpiCard,
  SocialPlatformBadge,
  SocialStatusBadge,
  socialFormatDateTime,
  socialFormatNumber,
} from "./shared";
import type { SocialOverview, SocialPost } from "./types";
import { formatLabel } from "./types";

export function SocialOverviewPage(props: { permissions: string[]; workspaceId: string }) {
  const [overview, setOverview] = useState<SocialOverview | null>(null);
  const [pending, setPending] = useState<SocialPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    void Promise.all([
      socialApi.overview(props.workspaceId),
      socialApi.posts(props.workspaceId, { limit: "8", status: "pending_approval" }),
    ])
      .then(([overviewPayload, postsPayload]) => {
        if (cancelled) return;
        setOverview(overviewPayload);
        setPending(postsPayload.posts ?? []);
      })
      .catch((caught) => {
        if (!cancelled)
          setError(
            caught instanceof Error
              ? caught.message
              : text("Request failed", "Falha na requisição"),
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.workspaceId]);

  if (loading)
    return <LoadingState label={text("Loading social media", "Carregando redes sociais")} />;
  if (error)
    return (
      <Alert
        tone="danger"
        title={text("Could not load social media", "Não foi possível carregar as redes sociais")}
      >
        {error}
      </Alert>
    );
  if (!overview) return null;

  const canCreate = props.permissions.includes("social.posts.create.workspace");
  const canManageAccounts = props.permissions.includes("social.accounts.manage.workspace");
  const accountsByClient = new Map<string, SocialOverview["accounts"]>();
  for (const account of overview.accounts) {
    const list = accountsByClient.get(account.socialClientId) ?? [];
    list.push(account);
    accountsByClient.set(account.socialClientId, list);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => navigateCrmPage("social-accounts", { workspaceId: props.workspaceId })}
            >
              {text("Accounts and clients", "Contas e clientes")}
            </Button>
            <Button
              variant="primary"
              disabled={!canCreate}
              onClick={() => navigateCrmPage("social-posts", { workspaceId: props.workspaceId })}
            >
              {text("New post", "Nova publicação")}
            </Button>
          </div>
        }
        description={text(
          "Publish, schedule and respond to every client account from one place.",
          "Publique, agende e responda às contas de todos os clientes em um só lugar.",
        )}
        eyebrow="Social media"
        title={text("Social media", "Redes sociais")}
      />

      {!overview.metaConfigured ? (
        <Alert
          title={text("Meta app not configured yet", "Aplicativo Meta ainda não configurado")}
          tone="warning"
        >
          {text(
            "Set META_SOCIAL_APP_ID, META_SOCIAL_APP_SECRET and META_SOCIAL_REDIRECT_URI to connect Instagram and Facebook Pages. The same credentials used by META_APP_ID/META_APP_SECRET can be reused.",
            "Configure META_SOCIAL_APP_ID, META_SOCIAL_APP_SECRET e META_SOCIAL_REDIRECT_URI para conectar Instagram e Páginas do Facebook. As mesmas credenciais de META_APP_ID/META_APP_SECRET podem ser reutilizadas.",
          )}
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <SocialKpiCard
          label={text("Connected accounts", "Contas conectadas")}
          value={socialFormatNumber(overview.accounts.length)}
          hint={`${overview.clients.length} ${text("clients", "clientes")}`}
        />
        <SocialKpiCard
          label={text("Scheduled", "Agendadas")}
          tone="success"
          value={socialFormatNumber(overview.counts.scheduled)}
          hint={text("queued to publish", "na fila para publicar")}
        />
        <SocialKpiCard
          label={text("Pending approval", "Aguardando aprovação")}
          tone="warning"
          value={socialFormatNumber(overview.counts.pendingApproval)}
          hint={text("drafts waiting review", "rascunhos em revisão")}
        />
        <SocialKpiCard
          label={text("Unread comments", "Comentários não lidos")}
          tone="brand"
          value={socialFormatNumber(overview.engagement.counts.unread)}
          hint={`${overview.engagement.counts.reviews} ${text("reviews", "avaliações")}`}
        />
        <SocialKpiCard
          label={text("Failed deliveries", "Entregas com falha")}
          tone="danger"
          value={socialFormatNumber(overview.counts.failed)}
          hint={text("need attention", "precisam de atenção")}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card
          title={text("Upcoming", "Próximas publicações")}
          description={text(
            "Approved and scheduled content for the next 14 days.",
            "Conteúdo aprovado e agendado para os próximos 14 dias.",
          )}
        >
          {overview.upcoming.length === 0 ? (
            <EmptySocialState
              action={
                canCreate ? (
                  <Button
                    onClick={() =>
                      navigateCrmPage("social-posts", { workspaceId: props.workspaceId })
                    }
                  >
                    {text("Create a post", "Criar publicação")}
                  </Button>
                ) : undefined
              }
              description={text(
                "Schedule content to see it here.",
                "Agende conteúdo para vê-lo aqui.",
              )}
              title={text("Nothing scheduled", "Nada agendado")}
            />
          ) : (
            <ul className="divide-y divide-surface-border">
              {overview.upcoming.slice(0, 8).map((post) => (
                <li key={post.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-text-primary">
                        {post.title || post.body || text("Untitled post", "Publicação sem título")}
                      </span>
                      <SocialStatusBadge status={post.status} />
                    </div>
                    <div className="mt-1 text-xs text-text-muted">
                      {post.client.name} · {socialFormatDateTime(post.scheduledAt)} ·{" "}
                      {post.targets.length} {text("accounts", "contas")}
                    </div>
                  </div>
                  <div className="flex shrink-0 -space-x-2">
                    {post.targets.slice(0, 3).map((target) => (
                      <SocialAccountAvatar
                        key={target.id}
                        avatarUrl={target.account.avatarUrl}
                        name={target.account.displayName}
                        size="sm"
                      />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title={text("Approval queue", "Fila de aprovação")}
          description={text("Posts waiting for a reviewer.", "Publicações aguardando revisão.")}
        >
          {pending.length === 0 ? (
            <p className="py-6 text-center text-sm text-text-muted">
              {text("No posts waiting for approval.", "Nenhuma publicação aguardando aprovação.")}
            </p>
          ) : (
            <ul className="divide-y divide-surface-border">
              {pending.map((post) => (
                <li key={post.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-text-primary">
                      {post.title || post.body || text("Untitled post", "Publicação sem título")}
                    </span>
                    <SocialStatusBadge status={post.status} />
                  </div>
                  <div className="mt-1 text-xs text-text-muted">
                    {post.client.name} ·{" "}
                    {post.targets
                      .map((target) => formatLabel(target.format)[getLocale() === "pt-BR" ? 1 : 0])
                      .join(", ")}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3">
            <Button
              onClick={() => navigateCrmPage("social-posts", { workspaceId: props.workspaceId })}
            >
              {text("Review posts", "Revisar publicações")}
            </Button>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card
          actions={
            canManageAccounts ? (
              <Button
                size="sm"
                onClick={() =>
                  navigateCrmPage("social-accounts", { workspaceId: props.workspaceId })
                }
              >
                {text("Manage", "Gerenciar")}
              </Button>
            ) : undefined
          }
          title={text("Account health", "Saúde das contas")}
          description={text(
            "Accounts grouped by client and platform.",
            "Contas agrupadas por cliente e plataforma.",
          )}
        >
          {overview.clients.length === 0 ? (
            <EmptySocialState
              action={
                canManageAccounts ? (
                  <Button
                    onClick={() =>
                      navigateCrmPage("social-accounts", { workspaceId: props.workspaceId })
                    }
                  >
                    {text("Connect accounts", "Conectar contas")}
                  </Button>
                ) : undefined
              }
              description={text(
                "Connect Instagram and Facebook Pages to start publishing.",
                "Conecte Instagram e Páginas do Facebook para começar a publicar.",
              )}
              title={text("No client accounts", "Nenhuma conta de cliente")}
            />
          ) : (
            <ul className="space-y-4">
              {overview.clients.map((client) => {
                const accounts = accountsByClient.get(client.id) ?? [];
                return (
                  <li key={client.id}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-text-primary">{client.name}</span>
                      <span className="text-xs text-text-subtle">
                        {accounts.length} {text("accounts", "contas")}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {accounts.length === 0 ? (
                        <span className="text-xs text-text-subtle">
                          {text("No accounts connected", "Nenhuma conta conectada")}
                        </span>
                      ) : (
                        accounts.map((account) => (
                          <span
                            key={account.id}
                            className="inline-flex items-center gap-2 rounded-full border border-surface-border bg-surface-canvas px-2.5 py-1 text-xs"
                          >
                            <SocialAccountAvatar
                              avatarUrl={account.avatarUrl}
                              name={account.displayName}
                              size="sm"
                            />
                            <span className="max-w-40 truncate">{account.displayName}</span>
                            <SocialPlatformBadge platform={account.platform} />
                            <SocialStatusBadge status={account.status} />
                          </span>
                        ))
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card
          actions={
            <Button
              size="sm"
              onClick={() => navigateCrmPage("social-inbox", { workspaceId: props.workspaceId })}
            >
              {text("Open inbox", "Abrir inbox")}
            </Button>
          }
          title={text("Latest comments and reviews", "Últimos comentários e avaliações")}
          description={text(
            "Unread engagement that may need a reply.",
            "Interações não lidas que podem precisar de resposta.",
          )}
        >
          {overview.engagement.items.length === 0 ? (
            <p className="py-6 text-center text-sm text-text-muted">
              {text("No open comments or reviews.", "Nenhum comentário ou avaliação em aberto.")}
            </p>
          ) : (
            <ul className="divide-y divide-surface-border">
              {overview.engagement.items.map((item) => (
                <li key={item.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-text-primary">
                      {item.authorName || text("Social user", "Usuário social")}
                    </span>
                    <SocialStatusBadge status={item.status} />
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-text-muted">
                    {item.body || text("No text", "Sem texto")}
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-text-subtle">
                    <SocialPlatformBadge platform={item.platform} />
                    <span>{item.client.name}</span>
                    <span>·</span>
                    <span>{socialFormatDateTime(item.receivedAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
