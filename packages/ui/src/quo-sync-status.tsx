import type { QuoSyncFreshness } from "@scalyns/api-contracts";
import { Badge } from "./primitives";

export function QuoSyncStatus({ freshness, executedAt, locale, compact = false }: { freshness?: QuoSyncFreshness; executedAt?: string | null; locale: "en" | "pt-BR"; compact?: boolean }) {
  const text = (en: string, pt: string) => locale === "pt-BR" ? pt : en;
  const date = (value: string | null | undefined) => value ? new Date(value).toLocaleString(locale) : "—";
  const pending = !freshness || freshness.recentPending || freshness.historyPending || freshness.contactsPending;
  return <section className="rounded-lg border border-surface-border bg-surface-canvas p-3 text-xs" aria-label={text("Quo data freshness", "Atualidade dos dados Quo")}>
    <div className="flex flex-wrap items-center gap-2"><strong>Quo</strong><Badge tone={pending ? "warning" : "success"}>{!freshness ? text("Coverage not recorded", "Cobertura ainda não registrada") : freshness.recentPending ? text("Recent conversations updating", "Conversas recentes em atualização") : pending ? text("Recent scan complete · backfill pending", "Consulta recente concluída · importação em andamento") : text("Import complete", "Importação concluída")}</Badge></div>
    <dl className={`mt-2 grid gap-x-5 gap-y-1 ${compact ? "md:grid-cols-3" : "sm:grid-cols-2"}`}>
      {executedAt ? <div><dt className="inline text-text-muted">{text("Last execution", "Última execução")}: </dt><dd className="inline">{date(executedAt)}</dd></div> : null}
      <div><dt className="inline text-text-muted">{text("Latest imported activity", "Atividade mais recente importada")}: </dt><dd className="inline">{date(freshness?.latestActivityAt)}</dd></div>
      <div><dt className="inline text-text-muted">{text("Recent scan checked through", "Consulta recente verificada até")}: </dt><dd className="inline">{date(freshness?.checkedThrough)}</dd></div>
    </dl>
    {freshness?.contactsPending ? <p className="mt-2 text-text-muted">{text("The contact directory is still being imported; names are enriched as its pages arrive.", "A agenda de contatos ainda está sendo importada; os nomes são enriquecidos conforme as páginas chegam.")}</p> : null}
    {freshness?.historyPending ? <p className="mt-1 text-text-muted">{text("Older conversations/interactions continue in the next worker batches.", "Conversas e interações antigas continuam nas próximas rodadas do worker.")}</p> : null}
    {freshness?.numbers.length ? <details className="mt-2"><summary className="cursor-pointer font-semibold">{text("Per-number coverage", "Cobertura por número")} ({freshness.numbers.length})</summary><ul className="mt-2 space-y-2">{freshness.numbers.map((number) => <li key={number.phoneNumberId} className="break-words"><strong>{number.label}</strong> · {text("activity", "atividade")}: {date(number.latestActivityAt)} · {text("checked through", "verificado até")}: {date(number.checkedThrough)} · {number.pendingThreads} {text("threads pending", "conversas pendentes")}{number.recentPending ? ` · ${text("recent scan pending", "consulta recente pendente")}` : ""}</li>)}</ul></details> : null}
  </section>;
}
