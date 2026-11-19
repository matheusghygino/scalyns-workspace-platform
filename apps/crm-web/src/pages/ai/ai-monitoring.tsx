import type {
  AiConnectionTest,
  AiMonitoring,
  AiMonitoringAnalysis,
  AiMonitoringScan,
  AiSettings,
} from "@scalyns/sdk";
import { Alert, Badge, Button, Select } from "@scalyns/ui";
import { useCallback, useEffect, useState } from "react";
import { crmText as text } from "../../use-crm-locale";
import { aiError, aiRequest } from "./ai-client";

const analysisState: Record<string, [string, string]> = {
  pending: ["Processing", "Processando"],
  queued: ["Queued", "Na fila"],
  running: ["Processing", "Processando"],
  ready: ["Ready for review", "Pronta para revisão"],
  applied: ["Applied", "Aplicada"],
  discarded: ["Discarded", "Descartada"],
  failed: ["Failed", "Falhou"],
};
const scanState: Record<string, [string, string]> = {
  pending: ["Queued", "Na fila"],
  running: ["Running", "Executando"],
  completed: ["Completed", "Concluída"],
  failed: ["Failed", "Falhou"],
  canceled: ["Canceled", "Cancelada"],
};
const scanItemState: Record<string, [string, string]> = {
  pending: ["Dispatched", "Enfileirado"],
  review: ["Review", "Revisão"],
  failed: ["Failed", "Falhou"],
  applied: ["Applied", "Aplicado"],
};
const jobState: Record<string, [string, string]> = {
  pending: ["Queued", "Na fila"],
  retry: ["Retrying", "Retentativa"],
  running: ["Running", "Executando"],
  succeeded: ["Completed", "Concluída"],
  dead: ["Failed", "Falhou"],
  failed: ["Failed", "Falhou"],
};
function effectiveAnalysisState(state: string | null, job: string | null) {
  return state === "pending" ? job === "running" ? "running" : ["dead", "failed"].includes(job ?? "") ? "failed" : "queued" : state ?? "queued";
}
function localized(labels: Record<string, [string, string]>, value: string) {
  const [en, pt] = labels[value] ?? [value, value];
  return text(en, pt);
}
function number(value: number | null | undefined) {
  return new Intl.NumberFormat("pt-BR").format(value ?? 0);
}
function money(value: number | null | undefined) {
  return new Intl.NumberFormat("pt-BR", {
    currency: "USD",
    maximumFractionDigits: 4,
    style: "currency",
  }).format((value ?? 0) / 1_000_000);
}
function dateTime(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString("pt-BR") : "—";
}
function relativeAge(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)} min`;
  return `${Math.floor(seconds / 3_600)} h`;
}
function windowLabel(scan: AiMonitoringScan) {
  if (!scan.windowStart || !scan.windowEnd) return scan.day;
  return `${dateTime(scan.windowStart)} → ${dateTime(new Date(new Date(scan.windowEnd).getTime() - 1).toISOString())}`;
}
function scanTone(state: string) {
  if (state === "failed") return "danger" as const;
  if (state === "completed") return "success" as const;
  if (state === "running") return "info" as const;
  return "neutral" as const;
}
function canCancelScan(scan: AiMonitoringScan) {
  return scan.state === "pending" || scan.state === "running";
}
function analysisTone(state: string) {
  if (state === "failed") return "danger" as const;
  if (state === "applied") return "success" as const;
  if (state === "ready") return "warning" as const;
  return "neutral" as const;
}

export function AiMonitoringPanel({
  settings,
  workspaceId,
  view = "executions",
}: {
  settings: AiSettings;
  workspaceId: string;
  view?: "connections" | "executions";
}) {
  const [monitoring, setMonitoring] = useState<AiMonitoring | null>(null);
  const [error, setError] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [canceling, setCanceling] = useState("");
  const [testing, setTesting] = useState("");
  const [scanFilter, setScanFilter] = useState("recent");
  const [analysisFilter, setAnalysisFilter] = useState("all");
  const [testResults, setTestResults] = useState<
    Record<string, { message: string; tone: "danger" | "success" }>
  >({});
  const [fetching, setFetching] = useState(true);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const payload = await aiRequest<AiMonitoring>(workspaceId, "/ai/monitoring", { signal });
        if (!signal?.aborted) {
          setMonitoring(payload);
          setError("");
        }
      } catch (failure) {
        if (!signal?.aborted) setError(aiError(failure));
      } finally {
        if (!signal?.aborted) setFetching(false);
      }
    },
    [workspaceId],
  );
  useEffect(() => {
    const controller = new AbortController();
    setFetching(true);
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  async function testConnection(connection: AiSettings["connections"][number]) {
    setTesting(connection.id);
    setTestResults((current) => {
      const next = { ...current };
      delete next[connection.id];
      return next;
    });
    try {
      const result = await aiRequest<AiConnectionTest>(
        workspaceId,
        `/ai/connections/${connection.id}/test-inference`,
        { method: "POST" },
      );
      setTestResults((current) => ({
        ...current,
        [connection.id]: {
          message: text(
            `LLM responded in ${result.latencyMs} ms · ${result.model} · ${result.usage.totalTokens} tokens · ${result.output ?? "no text"}`,
            `LLM respondeu em ${result.latencyMs} ms · ${result.model} · ${result.usage.totalTokens} tokens · ${result.output ?? "sem texto"}`,
          ),
          tone: "success",
        },
      }));
    } catch (failure) {
      setTestResults((current) => ({
        ...current,
        [connection.id]: { message: aiError(failure), tone: "danger" },
      }));
    } finally {
      setTesting("");
    }
  }
  async function cancelScan(scan: AiMonitoringScan) {
    if (
      !window.confirm(
        text(
          `Cancel the scan "${scan.ruleName}"? Queued work will be stopped and cannot be resumed.`,
          `Cancelar a varredura "${scan.ruleName}"? O trabalho na fila será interrompido e não poderá ser retomado.`,
        ),
      )
    )
      return;
    setCanceling(scan.id);
    setCancelError("");
    try {
      await aiRequest(workspaceId, `/ai/reconciliation/runs/${scan.id}/cancel`, {
        method: "POST",
      });
      await load();
    } catch (failure) {
      setCancelError(aiError(failure));
    } finally {
      setCanceling("");
    }
  }
  async function archiveScan(scan: AiMonitoringScan) {
    if (!window.confirm(text("Archive this scan from the visible history?", "Arquivar esta varredura do histórico visível?"))) return;
    setCanceling(scan.id); setCancelError("");
    try { await aiRequest(workspaceId, `/ai/reconciliation/runs/${scan.id}/archive`, { method: "POST" }); await load(); }
    catch (failure) { setCancelError(aiError(failure)); }
    finally { setCanceling(""); }
  }
  const active = Boolean(
    monitoring &&
      (monitoring.scans.some((scan) => ["pending", "running"].includes(scan.state)) ||
        monitoring.analyses.some((analysis) => analysis.state === "pending") ||
        monitoring.jobs.pending + monitoring.jobs.running + monitoring.jobs.retry > 0),
  );
  useEffect(() => {
    if (!monitoring) return;
    const timer = window.setInterval(
      () => {
        if (!document.hidden) void load();
      },
      active ? 5_000 : 30_000,
    );
    return () => window.clearInterval(timer);
  }, [active, load, monitoring]);

  const connections = settings.connections.filter((connection) => connection.budget && connection.usage);
  const visibleScans = monitoring?.scans.filter((scan) => scanFilter === "all" || (scanFilter === "recent" ? scan.state !== "canceled" : scanFilter === "active" ? ["pending", "running"].includes(scan.state) || scan.analysisCounts.queued + scan.analysisCounts.running > 0 : scan.state === scanFilter)) ?? [];
  const visibleAnalyses = monitoring?.analyses.filter((analysis) => analysisFilter === "all" || effectiveAnalysisState(analysis.state, analysis.jobState) === analysisFilter) ?? [];
  const worker = monitoring?.worker;
  const workerReference = worker?.running ? worker.lastStartedAt : worker?.lastCompletedAt;
  const workerAgeSeconds = workerReference
    ? Math.max(0, Math.floor((Date.now() - new Date(workerReference).getTime()) / 1_000))
    : null;
  const workerTone = !worker
    ? ("neutral" as const)
    : worker.running
      ? ("info" as const)
      : workerAgeSeconds === null
        ? ("warning" as const)
        : workerAgeSeconds <= 60
          ? ("success" as const)
          : workerAgeSeconds <= 120
            ? ("warning" as const)
            : ("danger" as const);
  const workerLabel = !worker
    ? text("Waiting for worker", "Aguardando worker")
    : worker.running
      ? text(
          `Worker processing · ${workerAgeSeconds === null ? "now" : relativeAge(workerAgeSeconds)}`,
          `Worker processando · ${workerAgeSeconds === null ? "agora" : relativeAge(workerAgeSeconds)}`,
        )
      : workerAgeSeconds === null
        ? text("Worker has not contacted the API", "Worker ainda não contatou a API")
        : text(
            `Worker active · ${relativeAge(workerAgeSeconds)} ago`,
            `Worker ativo · há ${relativeAge(workerAgeSeconds)}`,
          );
  return (
    <section className="space-y-4 rounded-2xl border border-brand/30 bg-brand/5 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-text-primary">
              {view === "connections" ? text("AI connections and direct test", "Conexões de IA e teste direto") : text("AI monitoring", "Monitoramento de IA")}
            </h2>
            <Badge tone={active ? "info" : "success"}>
              {active ? text("Processing", "Processando") : text("Up to date", "Atualizado")}
            </Badge>
            {monitoring ? <Badge tone={workerTone}>{workerLabel}</Badge> : null}
          </div>
          <p className="mt-1 text-xs leading-5 text-text-muted">
            {text(
              "Connection health, scans, recent analyses, errors and LLM usage. Updates automatically while something is running.",
              "Saúde das conexões, varreduras, análises recentes, erros e uso da LLM. Atualiza sozinho enquanto algo estiver rodando.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={fetching} onClick={() => void load()}>
            {fetching ? text("Refreshing…", "Atualizando…") : text("Refresh", "Atualizar")}
          </Button>
          <a
            className="inline-flex items-center rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary"
            href="?page=connectors&hub=1"
          >
            {text("Open integrations", "Abrir integrações")}
          </a>
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {cancelError ? <Alert tone="danger">{cancelError}</Alert> : null}
      {monitoring && !worker?.lastStartedAt ? (
        <Alert tone="warning">
          {text(
            "The worker has not contacted the API since this restart. Check the scalyns_worker container and its logs.",
            "O worker ainda não contatou a API desde este reinício. Confira o container scalyns_worker e seus logs.",
          )}
        </Alert>
      ) : null}
      {monitoring &&
      !worker?.running &&
      workerAgeSeconds !== null &&
      workerAgeSeconds > 120 ? (
        <Alert tone="danger">
          {text(
            `The worker has not contacted the API for ${relativeAge(workerAgeSeconds)}. Queued scans will stay pending until it is fixed.`,
            `O worker não contata a API há ${relativeAge(workerAgeSeconds)}. Varreduras na fila ficarão pendentes até isso ser corrigido.`,
          )}
        </Alert>
      ) : null}
      {!monitoring && fetching ? (
        <p className="text-sm text-text-muted">{text("Loading monitoring.", "Carregando monitoramento.")}</p>
      ) : null}

      {view === "connections" ? <>{connections.length ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {connections.map((connection) => {
            const usage = connection.usage!;
            const budget = connection.budget!;
            const tokens = usage.knownTokens + usage.heldTokens;
            const tokenPercent = Math.min(100, Math.round((tokens / budget.dailyTokenLimit) * 100));
            const requestPercent = Math.min(
              100,
              Math.round((usage.requests / budget.dailyRequestLimit) * 100),
            );
            return (
              <div className="rounded-xl border border-surface-border bg-surface-panel p-3" key={connection.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-text-primary">{connection.label}</p>
                    <p className="text-xs text-text-muted">{connection.provider}</p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Badge tone={connection.verified ? "success" : "warning"}>
                      {connection.verified ? text("Verified", "Verificada") : text("Test required", "Teste necessário")}
                    </Badge>
                    <Badge tone={connection.active ? "success" : "danger"}>
                      {connection.active ? text("Active", "Ativa") : text("Inactive", "Inativa")}
                    </Badge>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-text-muted">{text("Requests today", "Requisições hoje")}</dt>
                    <dd className="font-semibold text-text-primary">
                      {number(usage.requests)} / {number(budget.dailyRequestLimit)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">{text("Known tokens", "Tokens conhecidos")}</dt>
                    <dd className="font-semibold text-text-primary">{number(usage.knownTokens)}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">{text("Reserved tokens", "Tokens reservados")}</dt>
                    <dd className="font-semibold text-text-primary">{number(usage.heldTokens)}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">{text("Estimated cost", "Custo estimado")}</dt>
                    <dd className="font-semibold text-text-primary">{money(usage.estimatedCostMicrousd)}</dd>
                  </div>
                </dl>
                <div className="mt-3 space-y-2">
                  <div>
                    <div className="flex justify-between text-[11px] text-text-muted">
                      <span>{text("Request limit", "Limite de requisições")}</span>
                      <span>{requestPercent}%</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-panel-muted">
                      <div className="h-full rounded-full bg-action" style={{ width: `${requestPercent}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-text-muted">
                      <span>{text("Token limit", "Limite de tokens")}</span>
                      <span>{tokenPercent}%</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-panel-muted">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${tokenPercent}%` }} />
                    </div>
                  </div>
                </div>
                {usage.unknownRequests ? (
                  <p className="mt-2 text-xs text-warning-foreground">
                    {text(
                      `${usage.unknownRequests} request(s) with unknown usage.`,
                      `${usage.unknownRequests} requisição(ões) com consumo desconhecido.`,
                    )}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button
                    disabled={testing === connection.id || !connection.active}
                    onClick={() => void testConnection(connection)}
                    size="sm"
                  >
                    {testing === connection.id
                      ? text("Testing LLM…", "Testando LLM…")
                      : text("Test LLM now", "Testar LLM agora")}
                  </Button>
                  <span className="text-[11px] text-text-subtle">
                    {text(
                      "Direct provider call; no Quo, recipe or worker.",
                      "Chamada direta ao provedor; sem Quo, receita ou worker.",
                    )}
                  </span>
                </div>
                {testResults[connection.id] ? (
                  <p
                    className={`mt-2 text-xs ${
                      testResults[connection.id]!.tone === "success"
                        ? "text-success"
                        : "text-danger"
                    }`}
                  >
                    {testResults[connection.id]!.message}
                  </p>
                ) : null}
                <p className="mt-2 text-[11px] text-text-subtle">
                  {text("UTC day", "Dia UTC")}: {usage.day}
                </p>
              </div>
            );
          })}
        </div>
      ) : (
        <Alert tone="warning">
          {text(
            "Connection usage is visible to administrators. Ask an administrator to review the LLM budget and credentials.",
            "O consumo das conexões é visível para administradores. Peça a um administrador para revisar o orçamento e as credenciais da LLM.",
          )}
        </Alert>
      )}</> : null}

      {view === "executions" ? <>
      <Alert tone="info">{text(
        "A scan distributes conversations into analyses. Follow each analysis from Queued to Processing and Ready for review. The report becomes ready only after its executive synthesis.",
        "A varredura distribui as conversas em análises. Acompanhe cada análise de Na fila para Processando e Pronta para revisão. O relatório fica pronto após a consolidação executiva.",
      )}</Alert>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-surface-border bg-surface-panel p-3">
          <h3 className="text-sm font-semibold text-text-primary">{text("Quo sources", "Fontes Quo")}</h3>
          <div className="mt-2 space-y-2">
            {monitoring?.sources.length ? (
              monitoring.sources.map((source) => (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-canvas px-3 py-2" key={source.id}>
                  <div>
                    <p className="text-sm font-medium text-text-primary">{source.label}</p>
                    <p className="text-xs text-text-muted">
                      {text("Last sync", "Última sincronização")}: {dateTime(source.lastSyncAt)}
                    </p>
                    {source.lastError || source.lastTestError ? (
                      <p className="mt-1 text-xs text-danger">{source.lastError ?? source.lastTestError}</p>
                    ) : null}
                  </div>
                  <Badge tone={source.status === "connected" ? "success" : "warning"}>{source.status}</Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-text-muted">{text("No Quo source connected.", "Nenhuma fonte Quo conectada.")}</p>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-surface-border bg-surface-panel p-3">
          <h3 className="text-sm font-semibold text-text-primary">
            {text("Background jobs", "Processos em segundo plano")}
          </h3>
          {monitoring ? (
            <>
              <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                {[
                  [text("Queued", "Na fila"), monitoring.jobs.pending + monitoring.jobs.retry],
                  [text("Running", "Executando"), monitoring.jobs.running],
                  [text("Failed", "Falharam"), monitoring.jobs.failed],
                  [text("Completed", "Concluídos"), monitoring.jobs.succeeded],
                ].map(([label, value]) => (
                  <div className="rounded-lg bg-surface-canvas px-2 py-2" key={String(label)}>
                    <p className="text-[11px] text-text-muted">{label}</p>
                    <p className="font-semibold text-text-primary">{number(Number(value))}</p>
                  </div>
                ))}
              </div>
              {monitoring.jobs.recentFailures.length ? (
                <div className="mt-3 space-y-1">
                  <p className="text-xs font-semibold text-danger">{text("Recent failures", "Falhas recentes")}</p>
                  {monitoring.jobs.recentFailures.map((failure) => (
                    <p className="text-xs text-text-muted" key={failure.id}>
                      {failure.kind} · {localized(jobState, failure.state)} · {failure.errorCode ?? "—"} · {dateTime(failure.createdAt)}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-xs text-text-muted">{text("No recent job failures.", "Nenhuma falha recente.")}</p>
              )}
            </>
          ) : (
            <p className="mt-2 text-sm text-text-muted">{text("Loading jobs.", "Carregando processos.")}</p>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-surface-border bg-surface-panel p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-text-primary">{text("Scans", "Varreduras")}</h3>
          <span className="text-xs text-text-muted">
            {`${visibleScans.length} ${text("visible", "visíveis")}`}
          </span>
          <Select aria-label={text("Scan status", "Estado da varredura")} className="max-w-xs" value={scanFilter} onChange={(event) => setScanFilter(event.target.value)}>
            <option value="recent">{text("Recent (hide canceled)", "Recentes (ocultar canceladas)")}</option>
            <option value="active">{text("In progress", "Em andamento")}</option>
            <option value="completed">{text("Dispatched", "Distribuídas")}</option>
            <option value="failed">{text("Failed", "Falharam")}</option>
            <option value="canceled">{text("Canceled", "Canceladas")}</option>
            <option value="all">{text("All", "Todas")}</option>
          </Select>
        </div>
        <div className="mt-2 space-y-3">
          {visibleScans.length ? (
            visibleScans.map((scan) => (
              <ScanRow
                canceling={canceling === scan.id}
                key={scan.id}
                onCancel={() => void cancelScan(scan)}
                onArchive={settings.canManage ? () => void archiveScan(scan) : undefined}
                scan={scan}
                workspaceId={workspaceId}
              />
            ))
          ) : (
            <p className="text-sm text-text-muted">{text("No scans registered yet.", "Nenhuma varredura registrada ainda.")}</p>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-surface-border bg-surface-panel p-3">
        <h3 className="text-sm font-semibold text-text-primary">{text("Recent analyses", "Análises recentes")}</h3>
        <Select aria-label={text("Analysis status", "Estado da análise")} className="mt-2 max-w-xs" value={analysisFilter} onChange={(event) => setAnalysisFilter(event.target.value)}>
          {[ ["all", text("All", "Todas")], ["queued", text("Queued", "Na fila")], ["running", text("Processing", "Processando")], ["ready", text("Ready for review", "Prontas para revisão")], ["applied", text("Applied", "Aplicadas")], ["failed", text("Failed", "Falharam")] ].map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </Select>
        <div className="mt-2 divide-y divide-surface-border">
          {visibleAnalyses.length ? (
            visibleAnalyses.map((analysis) => (
              <AnalysisRow analysis={analysis} key={analysis.id} workspaceId={workspaceId} />
            ))
          ) : (
            <p className="py-3 text-sm text-text-muted">{text("No analyses yet.", "Nenhuma análise ainda.")}</p>
          )}
        </div>
      </div>
      </> : null}
    </section>
  );
}

function ScanRow({
  canceling,
  onCancel,
  onArchive,
  scan,
  workspaceId,
}: {
  canceling: boolean;
  onCancel: () => void;
  onArchive?: () => void;
  scan: AiMonitoringScan;
  workspaceId: string;
}) {
  const [visibleItems, setVisibleItems] = useState(20);
  const items = scan.items;
  const review = scan.analysisCounts.ready;
  const failed = scan.analysisCounts.failed;
  const linkedLeads = new Set(items.map((item) => item.leadId).filter(Boolean)).size;
  const analyses = items.filter((item) => item.analysisId).length;
  const pending = scan.analysisCounts.queued + scan.analysisCounts.running;
  const progress = analyses ? Math.min(100, Math.round(((analyses - pending) / analyses) * 100)) : scan.state === "completed" ? 100 : 0;
  return (
    <div className="rounded-lg border border-surface-border bg-surface-canvas p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-text-primary">{scan.ruleName}</p>
            <Badge tone={scanTone(scan.state)}>{scan.state === "completed" ? pending ? text("Scan dispatched · analyses pending", "Varredura distribuída · análises pendentes") : failed ? text("Finished with failures", "Finalizada com falhas") : text("Finished", "Finalizada") : localized(scanState, scan.state)}</Badge>
          </div>
          <p className="mt-1 text-xs text-text-muted">{windowLabel(scan)} · {scan.timezone}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[11px] text-text-subtle">{dateTime(scan.createdAt)}</p>
          {canCancelScan(scan) ? (
            <Button
              disabled={canceling}
              onClick={onCancel}
              size="sm"
              variant="dangerSecondary"
            >
              {canceling
                ? text("Canceling…", "Cancelando…")
                : text("Cancel scan", "Cancelar varredura")}
            </Button>
          ) : null}
          {onArchive && !canCancelScan(scan) && !pending ? <Button size="sm" disabled={canceling} onClick={onArchive}>{text("Archive", "Arquivar")}</Button> : null}
        </div>
      </div>
      <p className="mt-2 text-xs text-text-muted">{text("Analysis progress", "Progresso das análises")}: {analyses - pending}/{analyses} · {text("Queued", "Na fila")}: {scan.analysisCounts.queued} · {text("Processing", "Processando")}: {scan.analysisCounts.running} · {text("Applied", "Aplicadas")}: {scan.analysisCounts.applied}</p>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
        <Stat label={text("Conversations", "Conversas")} value={number(scan.totalItems)} />
        <Stat label={text("Queued", "Enfileiradas")} value={number(scan.processedItems)} />
        <Stat label={text("Review", "Revisão")} value={number(review)} />
        <Stat label={text("Failed", "Falhas")} value={number(failed)} />
        <Stat label={text("Linked leads", "Leads vinculados")} value={number(linkedLeads)} />
      </div>
      {scan.totalItems ? (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-panel-muted">
          <div className="h-full rounded-full bg-action" style={{ width: `${progress}%` }} />
        </div>
      ) : null}
      {scan.errorCode && scan.state !== "canceled" ? (
        <p className="mt-2 text-xs text-danger">{scan.errorCode}</p>
      ) : null}
      {items.length ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-semibold text-text-muted">
            {text("Items", "Itens")} ({items.length})
          </summary>
          <ul className="mt-2 space-y-1 text-xs">
            {items.slice(0, visibleItems).map((item) => (
              <li className="flex flex-wrap items-center gap-2 text-text-muted" key={item.id}>
                {item.leadId ? (
                  <a
                    className="font-semibold text-brand underline"
                    href={`?page=pipeline&leadId=${item.leadId}&workspaceId=${workspaceId}`}
                  >
                    {item.leadTitle ?? item.leadId.slice(0, 8)}
                  </a>
                ) : (
                  <span>—</span>
                )}
                <span>{item.analysisState ? localized(analysisState, effectiveAnalysisState(item.analysisState, item.jobState)) : localized(scanItemState, item.state)}</span>
                {item.conversationId ? <a className="underline" href={`?page=inbox&conversationId=${item.conversationId}&workspaceId=${workspaceId}`}>{text("Open conversation", "Abrir conversa")}</a> : null}
                {item.errorCode ? <span className="text-danger">{item.errorCode}</span> : null}
              </li>
            ))}
          </ul>
          {visibleItems < items.length ? <Button size="sm" className="mt-2" onClick={() => setVisibleItems(visibleItems + 30)}>{text("Show more", "Mostrar mais")}</Button> : null}
        </details>
      ) : null}
    </div>
  );
}

function AnalysisRow({ analysis, workspaceId }: { analysis: AiMonitoringAnalysis; workspaceId: string }) {
  const tokens = analysis.usage.totalTokens || analysis.usage.reservedTokens;
  const state = effectiveAnalysisState(analysis.state, analysis.jobState);
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-xs">
      <div className="min-w-0 flex-1">
        <a
          className="font-semibold text-text-primary underline decoration-brand/40 hover:decoration-brand"
          href={`?page=pipeline&leadId=${analysis.leadId}&workspaceId=${workspaceId}`}
        >
          {analysis.leadTitle}
        </a>
        <p className="mt-1 text-text-muted">{analysis.ruleName} · {analysis.model} · {dateTime(analysis.createdAt)}</p>
        {analysis.errorCode || analysis.jobErrorCode ? (
          <p className="mt-1 text-danger">{analysis.errorCode ?? analysis.jobErrorCode}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={analysisTone(state)}>{localized(analysisState, state)}</Badge>
        <span className="text-text-muted">{tokens ? `${number(tokens)} ${analysis.usage.totalTokens ? "tok" : text("reserved", "reservados")}` : text("Not dispatched yet", "Ainda não enviada à LLM")}</span>
        {tokens ? <span className="text-text-muted">{money(analysis.usage.estimatedCostMicrousd)}</span> : null}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-surface-panel px-2 py-1.5">
      <p className="text-[10px] text-text-muted">{label}</p>
      <p className="font-semibold text-text-primary">{value}</p>
    </div>
  );
}

