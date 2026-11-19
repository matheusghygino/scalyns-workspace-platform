import { t } from "@scalyns/sdk";
import { useEffect, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { smsApi } from "./api";
import { formatDateTime, formatNumber, SectionCard, StatusDot } from "../email-marketing/shared";
import type { SmsChannel, SmsSuppressionRow } from "./types";

export function SmsSettings(props: {
  canManage: boolean;
  channels: SmsChannel[];
  onOpenIntegrations: () => void;
  onRunJobs: () => Promise<void>;
  workspaceId: string;
}) {
  const [suppressions, setSuppressions] = useState<SmsSuppressionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    void loadSuppressions("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.workspaceId]);

  async function loadSuppressions(query: string) {
    setLoading(true);
    try {
      const result = await smsApi.suppressions(props.workspaceId, query);
      setSuppressions(result.rows ?? []);
      setTotal(result.total ?? 0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? <div className="rounded-xl border border-red-200 bg-danger-soft p-3 text-sm text-danger">{error}</div> : null}

      <SectionCard
        actions={<button className="rounded-lg border border-surface-border px-3 py-1.5 text-xs text-text-primary" type="button" onClick={props.onOpenIntegrations}>{text("Manage in Integrations", "Gerenciar em Integrações")}</button>}
        description={text("SMS sending uses Quo phone numbers connected through the Quo integration.", "O envio de SMS usa números do Quo conectados pela integração Quo.")}
        title={text("Senders (Quo)", "Remetentes (Quo)")}
      >
        {props.channels.length === 0 ? (
          <p className="text-sm text-text-muted">{text("No SMS channel connected. Connect Quo in Integrations to load phone numbers.", "Nenhum canal SMS conectado. Conecte o Quo em Integrações para carregar os números.")}</p>
        ) : (
          <div className="divide-y divide-surface-border">
            {props.channels.map((channel) => (
              <div className="flex flex-wrap items-center gap-3 py-2.5" key={channel.id}>
                <StatusDot tone={channel.status === "connected" ? "success" : channel.status === "error" ? "danger" : "muted"} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-text-primary">{channel.label}</div>
                  <div className="truncate text-xs text-text-muted">{channel.address ?? channel.id}</div>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${channel.status === "connected" ? "bg-success-soft text-success" : channel.status === "error" ? "bg-danger-soft text-danger" : "bg-surface-panel-muted text-text-muted"}`}>{channel.status}</span>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title={text("Sending preferences", "Preferências de envio")}>
        <dl className="grid gap-3 text-sm md:grid-cols-3">
          <div><dt className="text-xs text-text-muted">{text("Standard message", "Mensagem padrão")}</dt><dd className="mt-1 text-sm text-text-primary">160 {text("characters / 1 segment", "caracteres / 1 segmento")}</dd></div>
          <div><dt className="text-xs text-text-muted">{text("Long messages", "Mensagens longas")}</dt><dd className="mt-1 text-sm text-text-primary">153 {text("characters per segment", "caracteres por segmento")}</dd></div>
          <div><dt className="text-xs text-text-muted">{text("Batching", "Envio gradual")}</dt><dd className="mt-1 text-sm text-text-muted">{text("Not available — the queue is processed in order.", "Não disponível — a fila é processada em ordem.")}</dd></div>
        </dl>
        <button className="mt-3 rounded-lg border border-surface-border px-3 py-2 text-xs font-medium text-text-primary" type="button" onClick={() => void props.onRunJobs()}>{text("Process delivery queue now", "Processar fila de envio agora")}</button>
      </SectionCard>

      <SectionCard
        actions={<button className="rounded-lg border border-surface-border px-3 py-1.5 text-xs text-text-primary" type="button" onClick={() => void loadSuppressions(search)}>{text("Refresh", "Atualizar")}</button>}
        description={`${formatNumber(total)} ${text("opted-out phone numbers for this workspace.", "números descadastrados neste workspace.")}`}
        title={text("Unsubscribes and suppressions", "Descadastro e supressões")}
      >
        <p className="text-xs leading-5 text-text-muted">
          {text("Replies containing STOP, SAIR, PARAR, CANCELAR or UNSUBSCRIBE are recorded as opt-outs when campaign replies are synced (opening a campaign report triggers the sync). Opted-out numbers are excluded from future sends.", "Respostas contendo STOP, SAIR, PARAR, CANCELAR ou UNSUBSCRIBE são registradas como descadastro quando as respostas da campanha são sincronizadas (abrir o relatório da campanha dispara a sincronização). Números descadastrados são excluídos dos próximos envios.")}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className="h-9 w-64 rounded-lg border border-surface-border bg-surface-panel px-3 text-sm text-text-primary" placeholder={text("Search phone...", "Buscar telefone...")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          <button className="rounded-lg border border-surface-border px-3 py-2 text-xs text-text-primary" type="button" onClick={() => void loadSuppressions(search)}>{text("Search", "Buscar")}</button>
        </div>
        <div className="mt-3 overflow-x-auto">
          {loading ? (
            <p className="text-sm text-text-muted">{t("common.loading")}</p>
          ) : suppressions.length === 0 ? (
            <p className="text-sm text-text-muted">{text("No suppressions found.", "Nenhuma supressão encontrada.")}</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wide text-text-muted"><tr><th className="py-2 pr-3 font-semibold">{text("Phone", "Telefone")}</th><th className="px-3 py-2 font-semibold">{text("Opted out at", "Descadastrado em")}</th><th className="px-3 py-2 font-semibold">{text("Source", "Origem")}</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {suppressions.map((row) => (
                  <tr key={`${row.phone}-${row.optedOutAt}`}>
                    <td className="py-2 pr-3 text-xs text-text-primary">{row.phone}</td>
                    <td className="px-3 py-2 text-xs text-text-muted">{formatDateTime(row.optedOutAt)}</td>
                    <td className="px-3 py-2 text-xs text-text-muted">{row.source ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SectionCard>

      <SectionCard title={text("Diagnostics", "Diagnóstico")}>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-surface-border bg-surface-canvas p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-text-primary"><StatusDot tone={props.channels.some((channel) => channel.status === "connected") ? "success" : "warning"} /> {text("SMS provider", "Provedor de SMS")}</div>
            <p className="mt-1 text-xs text-text-muted">{props.channels.length > 0 ? text(`${props.channels.length} Quo channel(s) available.`, `${props.channels.length} canal(is) Quo disponível(is).`) : text("Connect Quo to enable SMS sending.", "Conecte o Quo para habilitar o envio de SMS.")}</p>
          </div>
          <div className="rounded-xl border border-surface-border bg-surface-canvas p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-text-primary"><StatusDot tone="info" /> {text("Scheduling", "Agendamento")}</div>
            <p className="mt-1 text-xs text-text-muted">{text("Queued and scheduled SMS campaigns are dispatched by the worker.", "Campanhas SMS agendadas e a fila são processadas pelo worker.")}</p>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}
