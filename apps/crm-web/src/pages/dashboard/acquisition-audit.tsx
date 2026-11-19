import { fetchJson } from "@scalyns/sdk";
import { Alert, Button, Overlay } from "@scalyns/ui";
import { useEffect, useState } from "react";
import { crmText as text } from "../../use-crm-locale";

interface AuditRecord { eventId: string; leadId: string | null; name: string; source: string; reason: string; acquiredAt: string | null; dateSource: string; previousServiceAt: string | null; firstServiceAt: string | null; counted: boolean }
interface Audit { summary: { newLeads: number; reactivatedLeads: number; wonLeads: number; unknownDates: number; ambiguousIdentities?: number; undatedServices?: number; timezone: string; asOf: string; bySource: Array<{ source: string; arrivals: number; newLeads: number; wonLeads: number }> }; legacyCardCount: number; records: AuditRecord[] }
const reasonLabel = (reason: string) => ({ initial: text("First acquisition", "Primeira aquisição"), reactivated: text("Return after >90 days", "Retorno após mais de 90 dias"), same_cycle: text("Already in this cycle", "Já pertence ao mesmo ciclo"), recurring: text("Returning customer", "Cliente recorrente"), historical_card: text("Historical/portfolio card", "Card histórico ou de carteira"), unknown_date: text("Original date unknown", "Data de origem desconhecida"), ambiguous_identity: text("Identity needs review", "Identidade precisa de revisão"), future_event: text("Future event", "Evento futuro") }[reason] ?? reason);

export function AcquisitionAudit({ workspaceId, filterQuery, onClose }: { workspaceId: string; filterQuery: string; onClose: () => void }) {
  const [data, setData] = useState<Audit | null>(null), [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try { const response = await fetchJson(`/dashboard/acquisition-audit?${filterQuery}`, { workspaceId, signal: controller.signal }); const value = await response.json(); if (!response.ok) throw new Error(value.message ?? value.error); if (!controller.signal.aborted) setData(value); }
      catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure)); }
    })();
    return () => controller.abort();
  }, [workspaceId, filterQuery]);
  const date = (value: string | null) => value ? new Date(value).toLocaleString(document.documentElement.lang, { timeZone: data?.summary.timezone ?? "America/New_York" }) : "—";
  function exportCsv() {
    if (!data) return;
    const rows = [["event", "lead", "name", "source", "counted", "reason", "business_date", "date_source", "previous_cleaning", "first_cleaning"], ...data.records.map((row) => [row.eventId, row.leadId, row.name, row.source, row.counted, row.reason, row.acquiredAt, row.dateSource, row.previousServiceAt, row.firstServiceAt])];
    const blob = new Blob(["\uFEFF" + rows.map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob), link = document.createElement("a"); link.href = url; link.download = "lead-count-reconciliation.csv"; link.click(); URL.revokeObjectURL(url);
  }
  return <Overlay open size="lg" title={text("Lead count reconciliation", "Conciliação da contagem de leads")} closeLabel={text("Close", "Fechar")} onClose={onClose} footer={<Button onClick={exportCsv} disabled={!data}>{text("Export reconciliation CSV", "Exportar conciliação CSV")}</Button>}>
    {error ? <Alert tone="danger">{error}</Alert> : !data ? <p>{text("Loading…", "Carregando…")}</p> : <div className="space-y-4">
      <p className="text-sm text-text-muted">{text("One customer per acquisition cycle. Wins use the first completed cleaning; a return becomes new only when the request arrives after more than 90 days without service.", "Um cliente por ciclo de aquisição. Ganhos usam a primeira limpeza concluída; o retorno só vira novo quando a solicitação chega após mais de 90 dias sem serviço.")}</p>
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">{[[text("New leads", "Novos leads"), data.summary.newLeads], [text("Reactivated (included)", "Reativados (incluídos)"), data.summary.reactivatedLeads], [text("First cleanings / wins", "Primeiras limpezas / ganhos"), data.summary.wonLeads], [text("Cards created in period", "Cards criados no período"), data.legacyCardCount]].map(([label, value]) => <div key={label} className="rounded-lg border border-surface-border p-3"><p className="text-xs text-text-muted">{label}</p><strong className="text-xl">{value}</strong></div>)}</div>
      {data.summary.unknownDates ? <Alert tone="warning">{data.summary.unknownDates} {text("records lack an original acquisition date. Their import date is not treated as a new lead.", "registros não têm data original de aquisição. A data de importação não é tratada como novo lead.")}</Alert> : null}
      {data.summary.ambiguousIdentities ? <Alert tone="warning">{data.summary.ambiguousIdentities} {text("source records match more than one contact and need identity review before counting as a new lead.", "registros da fonte correspondem a mais de um contato e precisam de revisão de identidade antes de contar como novo lead.")}</Alert> : null}
      {data.summary.undatedServices ? <Alert tone="warning">{data.summary.undatedServices} {text("completed services in the available history have no confirmed date. Their customers' acquisition history needs review.", "serviços concluídos no histórico disponível não têm data confirmada. O histórico de aquisição desses clientes precisa de revisão.")}</Alert> : null}
      <p className="text-xs text-text-muted">{text("Source arrivals include only records already synchronized. Compare the Google Local Services row with the platform's total for the same dates.", "As chegadas por origem incluem somente os registros já sincronizados. Compare a linha Google Local Services com o total da plataforma nas mesmas datas.")}</p>
      <table className="w-full text-left text-xs"><thead><tr><th>{text("Source", "Origem")}</th><th>{text("Imported source arrivals", "Chegadas importadas da fonte")}</th><th>{text("Unique new cycles", "Novos ciclos únicos")}</th><th>{text("Wins", "Ganhos")}</th></tr></thead><tbody>{data.summary.bySource.map((source) => <tr className="border-t border-surface-border" key={source.source}><td className="py-2">{source.source}</td><td>{source.arrivals}</td><td>{source.newLeads}</td><td>{source.wonLeads}</td></tr>)}</tbody></table>
      <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-xs"><thead><tr><th>{text("Customer / event", "Cliente / evento")}</th><th>{text("Business date", "Data de negócio")}</th><th>{text("Classification", "Classificação")}</th><th>{text("Previous cleaning", "Limpeza anterior")}</th><th>{text("First cleaning", "Primeira limpeza")}</th></tr></thead><tbody>{data.records.map((row) => <tr className="border-t border-surface-border align-top" key={row.eventId}><td className="py-2 pr-3">{row.leadId ? <a className="text-brand underline" href={`?page=pipeline&leadId=${row.leadId}&workspaceId=${workspaceId}`}>{row.name}</a> : row.name}<small className="block text-text-muted">{row.source} · {row.dateSource}</small></td><td className="pr-3">{date(row.acquiredAt)}</td><td className="pr-3">{row.counted ? "✓ " : ""}{reasonLabel(row.reason)}</td><td>{date(row.previousServiceAt)}</td><td>{date(row.firstServiceAt)}</td></tr>)}</tbody></table></div>
      <p className="text-xs text-text-muted">{data.summary.timezone} · {text("Calculated", "Calculado")}: {date(data.summary.asOf)}</p>
    </div>}
  </Overlay>;
}
