import type { AiDailyReport } from "@scalyns/sdk";
import { Alert, Button, Card } from "@scalyns/ui";
import { crmText as text } from "../../use-crm-locale";

export function ExecutiveReportView({ report, busy, onRefresh, onActions }: { report: AiDailyReport; busy: boolean; onRefresh: () => void; onActions: () => void }) {
  const e = report.executive, m = report.metrics, b = m?.business;
  return <div className="space-y-4" data-testid="executive-report">
    <Card title={text("Team overview", "Visão da equipe")} actions={<div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy || !["ready", "partial"].includes(report.state)} onClick={onRefresh}>{text("Refresh executive edition", "Atualizar edição executiva")}</Button><Button size="sm" onClick={onActions}>{text("Open action plan", "Abrir plano de ação")}</Button></div>}>
      <p className="text-sm leading-7">{e?.overview ?? (["ready", "partial"].includes(report.state) ? text("Refresh the executive edition to consolidate the stored analyses and current business-date indicators.", "Atualize a edição executiva para consolidar as análises armazenadas e os indicadores por data de negócio.") : text("The executive report will be available after analysis.", "O relatório executivo estará disponível após a análise."))}</p>
      {!e && ["ready", "partial"].includes(report.state) ? <p className="mt-3 text-xs text-text-muted">{text("Refresh this edition to apply the new business-date indicators to an older report, using its stored analyses.", "Atualize esta edição para aplicar os indicadores por data de negócio a um relatório antigo, usando as análises já armazenadas.")}</p> : null}
    </Card>
    {m ? <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[
      [text("New leads", "Novos leads"), b?.newLeads], [text("Reactivated (included)", "Reativados (incluídos)"), b?.reactivatedLeads],
      [text("First cleanings / wins", "Primeiras limpezas / ganhos"), b?.wonLeads], [text("Returning customers served", "Clientes atendidos novamente"), b?.returningCustomers],
      [text("Completed cleanings", "Limpezas realizadas"), b?.completedServices], [text("Meaningful conversations", "Conversas efetivas"), m.dialogueContacts],
      [text("Awaiting team", "Aguardando equipe"), m.awaitingTeam], [text("Missed calls", "Ligações não atendidas"), m.missedCalls],
    ].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-surface-border bg-surface-panel p-3"><p className="text-xs text-text-muted">{label}</p><p className="mt-2 text-xl font-semibold">{value ?? "—"}</p></div>)}</div> : null}
    {e ? <div className="grid gap-4 lg:grid-cols-2">{[[text("What worked well", "Pontos fortes"), e.strengths], [text("Attention points", "Pontos de atenção"), e.attention], [text("What to improve", "O que melhorar"), e.improve], [text("What to maintain", "O que manter"), e.maintain]].map(([title, points]) => <Card key={String(title)} title={String(title)}>{(points as string[]).length ? <ul className="list-disc space-y-3 pl-4 text-sm leading-6">{(points as string[]).map((point) => <li key={point}>{point}</li>)}</ul> : <p className="text-sm text-text-muted">{text("No sufficiently supported highlights in the available evidence.", "Nenhum destaque suficientemente sustentado pelas evidências disponíveis.")}</p>}</Card>)}</div> : null}
    {e?.coverageNote ? <Alert tone="warning">{e.coverageNote}</Alert> : null}
    <p className="text-xs leading-5 text-text-muted">{text("Commercial indicators cover the authorized CRM records across sources. Communication indicators cover the selected Quo numbers. The PDF is the executive team edition; the executable plan and evidence are in the technical details.", "Os indicadores comerciais abrangem os registros autorizados do CRM em todas as origens. O atendimento abrange os números Quo selecionados. O PDF é a edição executiva da equipe; o plano executável e as evidências estão nos detalhes técnicos.")}{e ? ` · ${text("Revision", "Revisão")} ${e.revision}` : ""}</p>
  </div>;
}
