import { useMemo, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { ActionMenu, CampaignStatusBadge, EmptyPanel, formatDate, formatDateTime, formatNumber, formatPercent } from "./shared";
import type { EmailAccount, EmailCampaign } from "./types";

type StatusFilter = "all" | "draft" | "scheduled" | "sending" | "completed" | "failed";

export function EmailCampaigns(props: {
  accounts: EmailAccount[];
  busy: boolean;
  campaigns: EmailCampaign[];
  onArchive: (campaign: EmailCampaign) => void;
  onCancel: (campaign: EmailCampaign) => void;
  onCreate: () => void;
  onDuplicate: (campaign: EmailCampaign) => void;
  onEdit: (campaign: EmailCampaign) => void;
  onOpen: (campaignId: string) => void;
  permissions: { canManage: boolean; canSend: boolean };
}) {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"created" | "performance" | "sent">("created");
  const [period, setPeriod] = useState<"all" | "7" | "30" | "90">("all");

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: props.campaigns.length, draft: 0, scheduled: 0, sending: 0, completed: 0, failed: 0 };
    for (const campaign of props.campaigns) result[campaign.status] = (result[campaign.status] ?? 0) + 1;
    return result;
  }, [props.campaigns]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const cutoff = period === "all" ? 0 : Date.now() - Number(period) * 24 * 60 * 60 * 1000;
    const rows = props.campaigns.filter((campaign) => {
      if (status !== "all" && campaign.status !== status) return false;
      if (needle && !`${campaign.name} ${campaign.subject}`.toLowerCase().includes(needle)) return false;
      const anchor = campaign.startedAt ?? campaign.scheduledAt ?? campaign.createdAt;
      if (cutoff && anchor && new Date(anchor).getTime() < cutoff) return false;
      return true;
    });
    return rows.sort((a, b) => {
      if (sort === "sent") return (b.stats?.sent ?? 0) - (a.stats?.sent ?? 0);
      if (sort === "performance") return openRate(b) - openRate(a);
      return new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime();
    });
  }, [period, props.campaigns, search, sort, status]);

  const filters: Array<{ key: StatusFilter; label: string }> = [
    { key: "all", label: text("All", "Todas") },
    { key: "draft", label: text("Drafts", "Rascunhos") },
    { key: "scheduled", label: text("Scheduled", "Agendadas") },
    { key: "sending", label: text("Sending", "Enviando") },
    { key: "completed", label: text("Completed", "Concluídas") },
    { key: "failed", label: text("Failed", "Falhas") },
  ];

  function actionsFor(campaign: EmailCampaign) {
    const actions = [];
    if (campaign.status === "draft" && props.permissions.canManage) {
      actions.push({ label: text("Edit draft", "Editar rascunho"), onSelect: () => props.onEdit(campaign) });
    } else {
      actions.push({ label: text("Open report", "Ver relatório"), onSelect: () => props.onOpen(campaign.id) });
    }
    if (campaign.status === "scheduled") {
      if (props.permissions.canManage) actions.push({ label: text("Edit campaign", "Editar campanha"), onSelect: () => props.onEdit(campaign) });
      if (props.permissions.canSend) actions.push({ danger: false, label: text("Cancel scheduling", "Cancelar agendamento"), onSelect: () => props.onCancel(campaign) });
    }
    if (campaign.status === "sending" && props.permissions.canSend) {
      actions.push({ label: text("Cancel sending", "Cancelar envio"), onSelect: () => props.onCancel(campaign) });
    }
    if (props.permissions.canManage) {
      actions.push({ label: text("Duplicate", "Duplicar"), onSelect: () => props.onDuplicate(campaign) });
    }
    if (campaign.status !== "sending" && props.permissions.canManage) {
      actions.push({ danger: true, label: campaign.status === "draft" ? text("Delete draft", "Excluir rascunho") : text("Archive", "Arquivar"), onSelect: () => props.onArchive(campaign) });
    }
    return actions;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {filters.map((filter) => (
            <button
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${status === filter.key ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`}
              key={filter.key}
              type="button"
              onClick={() => setStatus(filter.key)}
            >
              {filter.label}{counts[filter.key] ? ` (${counts[filter.key]})` : ""}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <svg className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-subtle" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              className="h-9 w-full rounded-lg border border-surface-border bg-surface-panel pl-9 pr-3 text-sm text-text-primary outline-none focus:border-brand sm:w-64"
              placeholder={text("Search campaigns...", "Buscar campanhas...")}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <select className="h-9 rounded-lg border border-surface-border bg-surface-panel px-2 text-xs text-text-primary" value={period} onChange={(event) => setPeriod(event.target.value as typeof period)}>
            <option value="all">{text("Any date", "Qualquer data")}</option>
            <option value="7">{text("Last 7 days", "Últimos 7 dias")}</option>
            <option value="30">{text("Last 30 days", "Últimos 30 dias")}</option>
            <option value="90">{text("Last 90 days", "Últimos 90 dias")}</option>
          </select>
          <select className="h-9 rounded-lg border border-surface-border bg-surface-panel px-2 text-xs text-text-primary" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
            <option value="created">{text("Newest first", "Mais recentes")}</option>
            <option value="sent">{text("Most sent", "Mais enviados")}</option>
            <option value="performance">{text("Best open rate", "Melhor abertura")}</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyPanel
          action={props.permissions.canManage ? <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="button" onClick={props.onCreate}>+ {text("New campaign", "Nova campanha")}</button> : undefined}
          description={props.campaigns.length === 0 ? text("Create your first campaign to start reaching your audience.", "Crie sua primeira campanha para começar a alcançar seu público.") : text("Try a different search or filter.", "Tente outra busca ou filtro.")}
          title={props.campaigns.length === 0 ? text("No campaigns yet", "Nenhuma campanha ainda") : text("No campaigns found", "Nenhuma campanha encontrada")}
        />
      ) : (
        <>
          <div className="relative z-10 hidden overflow-visible rounded-2xl border border-surface-border bg-surface-panel shadow-sm md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-surface-border bg-surface-canvas text-[11px] uppercase tracking-wide text-text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">{text("Campaign", "Campanha")}</th>
                  <th className="px-3 py-2.5 font-semibold">{text("Status", "Status")}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{text("Recipients", "Destinatários")}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{text("Delivered", "Entregues")}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{text("Opens", "Aberturas")}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{text("Clicks", "Cliques")}</th>
                  <th className="px-3 py-2.5 font-semibold">{text("Date", "Data")}</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {filtered.map((campaign) => (
                  <tr className="transition hover:bg-surface-panel-muted" key={campaign.id}>
                    <td className="max-w-[280px] px-4 py-3">
                      <button className="block w-full truncate text-left text-sm font-medium text-text-primary hover:text-brand" type="button" onClick={() => campaign.status === "draft" && props.permissions.canManage ? props.onEdit(campaign) : props.onOpen(campaign.id)}>
                        {campaign.name}
                      </button>
                      <div className="truncate text-xs text-text-muted">{campaign.subject}</div>
                    </td>
                    <td className="px-3 py-3"><CampaignStatusBadge status={campaign.status} /></td>
                    <td className="px-3 py-3 text-right text-xs text-text-muted">{formatNumber(campaign.stats?.total)}</td>
                    <td className="px-3 py-3 text-right text-xs text-text-muted">{formatNumber(campaign.stats?.delivered)}</td>
                    <td className="px-3 py-3 text-right text-xs text-text-muted">{formatNumber(campaign.stats?.opened)} <span className="text-text-subtle">({formatPercent(openRate(campaign))})</span></td>
                    <td className="px-3 py-3 text-right text-xs text-text-muted">{formatNumber(campaign.stats?.clicked)} <span className="text-text-subtle">({formatPercent(clickRate(campaign))})</span></td>
                    <td className="px-3 py-3 text-xs text-text-muted">{formatDate(campaign.startedAt ?? campaign.scheduledAt ?? campaign.createdAt)}</td>
                    <td className="px-3 py-3 text-right"><div className="flex justify-end"><ActionMenu actions={actionsFor(campaign)} /></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden">
            {filtered.map((campaign) => (
              <div className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm" key={campaign.id}>
                <div className="flex items-start justify-between gap-2">
                  <button className="min-w-0 text-left" type="button" onClick={() => campaign.status === "draft" && props.permissions.canManage ? props.onEdit(campaign) : props.onOpen(campaign.id)}>
                    <div className="truncate text-sm font-semibold text-text-primary">{campaign.name}</div>
                    <div className="mt-0.5 truncate text-xs text-text-muted">{campaign.subject}</div>
                  </button>
                  <ActionMenu actions={actionsFor(campaign)} />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <CampaignStatusBadge status={campaign.status} />
                  <span className="text-xs text-text-muted">{formatDateTime(campaign.startedAt ?? campaign.scheduledAt ?? campaign.createdAt)}</span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <MiniStat label={text("Sent", "Enviados")} value={formatNumber(campaign.stats?.sent)} />
                  <MiniStat label={text("Opens", "Aberturas")} value={formatPercent(openRate(campaign))} />
                  <MiniStat label={text("Clicks", "Cliques")} value={formatPercent(clickRate(campaign))} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function MiniStat(props: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-surface-canvas px-2 py-1.5">
      <div className="text-[10px] text-text-muted">{props.label}</div>
      <div className="text-sm font-semibold text-text-primary">{props.value}</div>
    </div>
  );
}

function openRate(campaign: EmailCampaign) {
  const sent = campaign.stats?.sent ?? 0;
  return sent > 0 ? ((campaign.stats?.opened ?? 0) / sent) * 100 : 0;
}

function clickRate(campaign: EmailCampaign) {
  const sent = campaign.stats?.sent ?? 0;
  return sent > 0 ? ((campaign.stats?.clicked ?? 0) / sent) * 100 : 0;
}

