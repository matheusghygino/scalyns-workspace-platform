import { fetchJson, getLocale } from "@scalyns/sdk";
import { Alert, Badge, Button, Card, EmptyState, Input, LoadingState, PageHeader } from "@scalyns/ui";
import { FormEvent, useCallback, useEffect, useState } from "react";

import { crmText as text } from "../use-crm-locale";

interface SourceRow { arrived: number; closedRate: number; lost: number; matchRate: number; matched: number; open: number; source: string; unmatched: number; value: number; won: number }
interface AcquisitionLead { arrivedAt: string | null; contactEmail: string | null; contactName: string | null; contactPhone: string | null; id: string; matchedStrategy: string | null; source: string; status: string; valueAmount: string | null; valueCurrency: string | null; wonAt: string | null }
interface LifecycleConfig { cadenceToleranceDays: number; inactiveDays: number; recurringIntervalMaxDays: number; recurringIntervalMinDays: number }

const sourceLabels: Record<string, string> = {
  google_ads: "Google Ads",
  google_local_services: "Google Local Services",
  jobber: "Jobber",
  quo: "Quo",
};

export function AcquisitionPage(props: { permissions: string[]; workspaceId: string }) {
  const canView = props.permissions.includes("analytics.view.workspace");
  const canReconcile = props.permissions.includes("analytics.manage_datasets");
  const canConfigure = props.permissions.includes("integrations.manage.workspace");
  const locale = getLocale();

  const [sources, setSources] = useState<SourceRow[]>([]);
  const [leads, setLeads] = useState<AcquisitionLead[]>([]);
  const [config, setConfig] = useState<LifecycleConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true); setError("");
    try {
      const [summaryResponse, leadsResponse] = await Promise.all([
        fetchJson("/acquisition/summary", { workspaceId: props.workspaceId }),
        fetchJson("/acquisition/leads?status=unmatched&limit=50", { workspaceId: props.workspaceId }),
      ]);
      if (!summaryResponse.ok) { setError(text("Could not load the acquisition summary.", "Não foi possível carregar o resumo de aquisição.")); return; }
      setSources(((await summaryResponse.json()) as { sources: SourceRow[] }).sources ?? []);
      if (leadsResponse.ok) setLeads(((await leadsResponse.json()) as { leads: AcquisitionLead[] }).leads ?? []);
      if (canConfigure) {
        const configResponse = await fetchJson("/lifecycle/config", { workspaceId: props.workspaceId });
        if (configResponse.ok) setConfig(((await configResponse.json()) as { config: LifecycleConfig }).config);
      }
    } catch { setError(text("Request failed.", "A solicitação falhou.")); }
    finally { setLoading(false); }
  }, [canView, canConfigure, props.workspaceId]);

  useEffect(() => { void load(); }, [load]);

  async function reconcile() {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetchJson("/acquisition/reconcile", { csrf: true, method: "POST", workspaceId: props.workspaceId });
      if (!response.ok) { setError(text("Could not reconcile acquisition leads.", "Não foi possível reconciliar os leads de aquisição.")); return; }
      const payload = await response.json() as { matched: number; won: number };
      setNotice(text(`${payload.matched} matched, ${payload.won} closed.`, `${payload.matched} correspondidos, ${payload.won} fechados.`));
      await load();
    } catch { setError(text("Request failed.", "A solicitação falhou.")); }
    finally { setBusy(false); }
  }

  async function saveConfig(event: FormEvent) {
    event.preventDefault();
    setSavingConfig(true); setError(""); setNotice("");
    try {
      const response = await fetchJson("/lifecycle/config", { body: config, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
      if (!response.ok) { setError(text("Could not save the lifecycle settings.", "Não foi possível salvar as configurações de ciclo de vida.")); return; }
      setConfig(((await response.json()) as { config: LifecycleConfig }).config);
      setNotice(text("Lifecycle settings saved.", "Configurações de ciclo de vida salvas."));
    } catch { setError(text("Request failed.", "A solicitação falhou.")); }
    finally { setSavingConfig(false); }
  }

  if (!canView) {
    return <EmptyState title={text("No access to acquisition data", "Sem acesso aos dados de aquisição")} description={text("This page requires the analytics view permission.", "Esta página exige a permissão de visualização de análises.")} />;
  }

  const totals = sources.reduce((acc, row) => ({ arrived: acc.arrived + row.arrived, matched: acc.matched + row.matched, won: acc.won + row.won, unmatched: acc.unmatched + row.unmatched }), { arrived: 0, matched: 0, won: 0, unmatched: 0 });
  const matchRate = totals.arrived ? totals.matched / totals.arrived : 0;
  const closedRate = totals.arrived ? totals.won / totals.arrived : 0;

  return <div className="space-y-5">
    <PageHeader
      eyebrow={text("Acquisition", "Aquisição")}
      title={text("Leads arrived vs closed by source", "Leads que chegaram vs fecharam por fonte")}
      description={text("Compare leads from Quo, Jobber, Google Ads and Google Local Services — including leads that never reached another system — and recover the unmatched ones.", "Compare leads do Quo, Jobber, Google Ads e Google Local Services — inclusive os que nunca chegaram a outro sistema — e recupere os sem correspondência.")}
      actions={canReconcile ? <Button disabled={busy} variant="primary" onClick={() => void reconcile()}>{busy ? text("Reconciling…", "Reconciliando…") : text("Reconcile now", "Reconciliar agora")}</Button> : undefined}
    />
    {error ? <Alert tone="danger">{error}</Alert> : null}
    {notice ? <Alert tone="success">{notice}</Alert> : null}

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label={text("Leads arrived", "Leads recebidos")} value={totals.arrived} />
      <Metric label={text("Leads closed", "Leads fechados")} value={totals.won} />
      <Metric label={text("Unmatched / recoverable", "Sem correspondência / recuperáveis")} value={totals.unmatched} />
      <Metric label={text("Match rate", "Taxa de correspondência")} value={`${Math.round(matchRate * 100)}%`} hint={`${Math.round(closedRate * 100)}% ${text("closed", "fechados")}`} />
    </div>

    <Card title={text("By acquisition source", "Por fonte de aquisição")} description={text("Arrived counts every imported lead. Closed counts leads matched to a won CRM opportunity.", "Recebidos conta todos os leads importados. Fechados conta os leads ligados a uma oportunidade ganha no CRM.")}>
      {loading ? <LoadingState label={text("Loading…", "Carregando…")} /> : !sources.length ? <p className="text-sm text-text-muted">{text("No acquisition leads imported yet. Run a Google Local Services sync or reconcile to populate this view.", "Nenhum lead de aquisição importado ainda. Rode a sincronização do Google Local Services ou reconcilie para preencher esta visão.")}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-text-muted">
              <tr>
                <th className="py-2 pr-3">{text("Source", "Fonte")}</th>
                <th className="py-2 pr-3">{text("Arrived", "Recebidos")}</th>
                <th className="py-2 pr-3">{text("Matched", "Correspondidos")}</th>
                <th className="py-2 pr-3">{text("Closed", "Fechados")}</th>
                <th className="py-2 pr-3">{text("Unmatched", "Sem correspondência")}</th>
                <th className="py-2 pr-3">{text("Match %", "Correspondência %")}</th>
                <th className="py-2 pr-3">{text("Closed %", "Fechados %")}</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((row) => <tr className="border-t border-surface-border" key={row.source}>
                <td className="py-2 pr-3 font-medium text-text-primary">{sourceLabels[row.source] ?? row.source}</td>
                <td className="py-2 pr-3 tabular-nums">{row.arrived}</td>
                <td className="py-2 pr-3 tabular-nums">{row.matched}</td>
                <td className="py-2 pr-3 tabular-nums">{row.won}</td>
                <td className="py-2 pr-3 tabular-nums">{row.unmatched ? <Badge tone="warning">{row.unmatched}</Badge> : 0}</td>
                <td className="py-2 pr-3 tabular-nums">{Math.round(row.matchRate * 100)}%</td>
                <td className="py-2 pr-3 tabular-nums">{Math.round(row.closedRate * 100)}%</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      )}
    </Card>

    <Card title={text("Recoverable leads", "Leads recuperáveis")} description={text("Leads that arrived but have no matching CRM contact by phone or email. These are the ones likely to have gone straight to the ad platform.", "Leads que chegaram mas não têm contato no CRM com o mesmo telefone ou e-mail. São os que provavelmente foram direto para a plataforma de anúncios.")}>
      {loading ? <LoadingState label={text("Loading…", "Carregando…")} /> : !leads.length ? <p className="text-sm text-text-muted">{text("No unmatched leads right now.", "Nenhum lead sem correspondência no momento.")}</p> : (
        <ul className="divide-y divide-surface-border">
          {leads.map((lead) => <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={lead.id}>
            <div className="min-w-0">
              <div className="truncate font-medium text-text-primary">{lead.contactName || lead.contactPhone || lead.contactEmail || text("Unknown contact", "Contato desconhecido")}</div>
              <div className="truncate text-xs text-text-muted">{[sourceLabels[lead.source] ?? lead.source, lead.contactPhone, lead.contactEmail, lead.arrivedAt ? new Date(lead.arrivedAt).toLocaleString(locale) : null].filter(Boolean).join(" · ")}</div>
            </div>
            <Badge tone="warning">{text("Unmatched", "Sem correspondência")}</Badge>
          </li>)}
        </ul>
      )}
    </Card>

    {canConfigure && config ? <Card title={text("Client lifecycle settings", "Configurações do ciclo de vida do cliente")} description={text("Thresholds used to classify clients into the portfolio or re-engagement. Applies to all services, not a specific vertical.", "Limites usados para classificar clientes na carteira ou em reengajamento. Vale para serviços em geral, não uma vertical específica.")}>
      <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={(event) => void saveConfig(event)}>
        <label className="block text-xs font-medium text-text-primary">{text("Inactive after (days)", "Inativo após (dias)")}
          <Input className="mt-1" min={1} type="number" value={config.inactiveDays} onChange={(event) => setConfig({ ...config, inactiveDays: Number(event.target.value) })} />
        </label>
        <label className="block text-xs font-medium text-text-primary">{text("Cadence tolerance (days)", "Tolerância de cadência (dias)")}
          <Input className="mt-1" min={0} type="number" value={config.cadenceToleranceDays} onChange={(event) => setConfig({ ...config, cadenceToleranceDays: Number(event.target.value) })} />
        </label>
        <label className="block text-xs font-medium text-text-primary">{text("Recurring min interval (days)", "Intervalo mínimo recorrente (dias)")}
          <Input className="mt-1" min={1} type="number" value={config.recurringIntervalMinDays} onChange={(event) => setConfig({ ...config, recurringIntervalMinDays: Number(event.target.value) })} />
        </label>
        <label className="block text-xs font-medium text-text-primary">{text("Recurring max interval (days)", "Intervalo máximo recorrente (dias)")}
          <Input className="mt-1" min={1} type="number" value={config.recurringIntervalMaxDays} onChange={(event) => setConfig({ ...config, recurringIntervalMaxDays: Number(event.target.value) })} />
        </label>
        <div className="sm:col-span-2 xl:col-span-4"><Button disabled={savingConfig} type="submit">{savingConfig ? text("Saving…", "Salvando…") : text("Save settings", "Salvar configurações")}</Button></div>
      </form>
    </Card> : null}
  </div>;
}

function Metric(props: { hint?: string; label: string; value: number | string }) {
  return <div className="rounded-panel border border-surface-border bg-surface-panel px-4 py-3 shadow-sm">
    <div className="text-xs font-medium uppercase tracking-wide text-text-muted">{props.label}</div>
    <div className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">{props.value}</div>
    {props.hint ? <div className="text-xs text-text-muted">{props.hint}</div> : null}
  </div>;
}
