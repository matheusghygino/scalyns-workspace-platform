import { useCallback, useEffect, useRef, useState } from "react";
import type { IntegrationConnection, IntegrationRuntimeHistory } from "@scalyns/api-contracts";
import { Alert, Badge, Button, Card, LoadingState } from "./primitives";
import type { IntegrationHubProps } from "./integration-hub";
import { QuoSyncDiagnostics } from "./quo-sync-diagnostics";
import { QuoSyncStatus } from "./quo-sync-status";

export function IntegrationRuntimePanel({ workspaceId, connection, enabled, canManage, locale, request }: {
  workspaceId: string; connection: IntegrationConnection; enabled: boolean; canManage: boolean; locale: "en" | "pt-BR"; request: IntegrationHubProps["request"];
}) {
  const text = (en: string, pt: string) => locale === "pt-BR" ? pt : en;
  const [history, setHistory] = useState<IntegrationRuntimeHistory | null>(null);
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const scope = useRef<AbortController | null>(null); const requestId = useRef<string>(crypto.randomUUID()); const lock = useRef(false);
  const refresh = useCallback(async () => {
    const result = await request<IntegrationRuntimeHistory>(workspaceId, `/connections/${connection.id}/runtime`, { signal: scope.current?.signal });
    if (!scope.current?.signal.aborted) setHistory(result);
  }, [request, workspaceId, connection.id]);
  useEffect(() => {
    const controller = new AbortController(); scope.current = controller;
    void refresh().catch(() => { if (!controller.signal.aborted) setError("integration_runtime_request_failed"); });
    return () => controller.abort();
  }, [refresh]);
  const active = history?.jobs.some((job) => ["pending", "retry", "running"].includes(job.state)) ?? false;
  useEffect(() => {
    if ((!active && connection.providerKey !== "quo") || !enabled) return;
    const timer = setInterval(() => { void refresh().catch(() => { if (!scope.current?.signal.aborted) setError("integration_runtime_request_failed"); }); }, 5_000);
    return () => clearInterval(timer);
  }, [refresh, active, enabled, connection.providerKey]);
  async function perform(operation: () => Promise<unknown>, message: string) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try { await operation(); await refresh(); if (!scope.current?.signal.aborted) setNotice(message); }
    catch (failure) { if (!scope.current?.signal.aborted) setError(failure instanceof Error ? failure.message : "integration_runtime_request_failed"); }
    finally { lock.current = false; if (!scope.current?.signal.aborted) setBusy(false); }
  }
  return <div className="space-y-4">
    <Alert tone="info">{text("Persistent execution: the worker imports data and applies only the CRM projections already enabled and authorized. Closing this screen does not cancel a queued job. Counts are per attempt; re-reading a record does not mean a new customer.", "Execução persistente: o worker importa os dados e aplica somente projeções do CRM já habilitadas e autorizadas. Fechar esta tela não cancela o job. Contagens são por tentativa; reconsultar um registro não significa novo cliente.")}</Alert>
    {connection.providerKey === "quo" ? <Alert tone="info">{text("After the first import, Quo contacts and recent conversations are refreshed about once per minute by the worker. Automatic sync can be disabled in CRM Quo setup; pausing the integration also stops it.", "Após a primeira importação, o worker atualiza contatos e conversas recentes do Quo aproximadamente a cada minuto. É possível desativar a atualização automática na configuração Quo do CRM; pausar a integração também interrompe as consultas.")}</Alert> : null}
    {!enabled ? <Alert>{text("The persistent runtime is disabled in this installation. Existing history remains available. Enable INTEGRATION_RUNTIME_ENABLED in API/worker rollout to use it.", "O runtime persistente está desabilitado nesta instalação. O histórico continua disponível. Habilite INTEGRATION_RUNTIME_ENABLED no rollout da API/worker para utilizá-lo.")}</Alert> : null}
    {history?.executorAvailable === false ? <Alert tone="warning">{text("This connection has a legacy job-to-won projection with post-move effects. Its existing synchronization remains in the CRM setup and scheduler. Async adoption of these effects requires the domain outbox increment.", "Esta conexão possui projeção legada de job para ganho, com efeitos após a movimentação. Sua sincronização existente continua na configuração do CRM e no agendador. A adoção assíncrona desses efeitos depende do incremento de outbox do domínio.")}</Alert> : null}
    {error ? <Alert tone="danger"><p>{error === "integration_retry_required" ? text("A previous execution requires review. Use Retry on its failed job after checking the error.", "Uma execução anterior exige revisão. Use Tentar novamente no job com falha após conferir o erro.") : text("Could not complete the operation. Check connection, grants and job status, refresh and retry.", "Não foi possível concluir. Confira conexão, grants e estado do job, atualize e tente novamente.")}</p><code className="mt-1 block break-all text-xs">{error}</code></Alert> : null}
    {notice ? <Alert tone="success">{notice}</Alert> : null}
    <div className="flex flex-wrap gap-2">
      <Button variant="primary" disabled={busy || !enabled || !canManage || history?.executorAvailable !== true || connection.operation !== "active"} onClick={() => void perform(async () => {
        await request(workspaceId, `/connections/${connection.id}/sync`, { method: "POST", body: { requestId: requestId.current }, signal: scope.current?.signal });
        requestId.current = crypto.randomUUID();
      }, text("Synchronization request recorded. Follow its state below.", "Solicitação de sincronização registrada. Acompanhe o estado abaixo."))}>{text("Queue synchronization", "Enfileirar sincronização")}</Button>
      <Button disabled={busy} onClick={() => void perform(refresh, text("History updated.", "Histórico atualizado."))}>{text("Refresh history", "Atualizar histórico")}</Button>
    </div>
    {!history ? <LoadingState label={text("Loading executions…", "Carregando execuções…")} /> : !history.jobs.length ? <p className="text-sm text-text-muted">{text("No persistent execution registered yet. Queue a synchronization to start tracking it here.", "Nenhuma execução persistente registrada ainda. Enfileire uma sincronização para acompanhá-la aqui.")}</p> : history.jobs.map((job) => <Card key={job.id} title={<span className="flex flex-wrap items-center gap-2">{text("Synchronization", "Sincronização")}<Badge tone={job.state === "dead" ? "danger" : job.state === "succeeded" ? "success" : "neutral"}>{job.blockedBy ? text("Blocked by authorization / pause", "Bloqueada por autorização / pausa") : job.recoverable ? text("Awaiting recovery", "Aguardando retomada") : jobState(job.state, locale)}</Badge></span>}>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-text-muted">{text("Job ID", "ID do job")}</dt><dd className="break-all font-mono text-xs">{job.id}</dd></div>
        <div><dt className="text-text-muted">{text("Correlation", "Correlação")}</dt><dd className="break-all font-mono text-xs">{job.correlationId}</dd></div>
        <div><dt className="text-text-muted">{text("Attempts / failures", "Tentativas / falhas")}</dt><dd>{job.attempts} / {job.failures} ({text("limit", "limite")}: {job.maxFailures})</dd></div>
        <div><dt className="text-text-muted">{text("Created", "Criada")}</dt><dd>{new Date(job.createdAt).toLocaleString(locale)}</dd></div>
        {job.completedAt ? <div><dt className="text-text-muted">{text("Finished", "Finalizada")}</dt><dd>{new Date(job.completedAt).toLocaleString(locale)}</dd></div> : <div><dt className="text-text-muted">{text("Eligible after", "Elegível após")}</dt><dd>{new Date(job.runAfter).toLocaleString(locale)}</dd></div>}
      </dl>
      {job.lastErrorCode || job.blockedBy ? <p className="mt-3 break-all text-xs text-text-muted">{job.blockedBy ?? job.lastErrorCode}</p> : null}
      {connection.providerKey === "quo" ? <div className="mt-3"><QuoSyncStatus freshness={job.result.freshness} executedAt={job.completedAt} locale={locale} /></div> : null}
      <QuoSyncDiagnostics diagnostics={job.result.diagnostics} warnings={job.result.warnings} locale={locale} />
      {job.state === "dead" ? <Button className="mt-3" disabled={busy || !enabled || !canManage || !history.executorAvailable || connection.operation !== "active"} onClick={() => void perform(() => request(workspaceId, `/jobs/${job.id}/retry`, { method: "POST", body: { expectedVersion: job.version }, signal: scope.current?.signal }), text("Retry requested. The worker will revalidate permissions and connection.", "Nova tentativa solicitada. O worker revalidará as permissões e a conexão."))}>{text("Retry failed job", "Tentar novamente o job")}</Button> : null}
      <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold">{text("Attempts and recorded counts", "Tentativas e contagens registradas")}</summary><ul className="mt-3 space-y-3">{history.attempts.filter((attempt) => attempt.jobId === job.id).map((attempt) => <li key={attempt.id} className="rounded-lg bg-surface-canvas p-3 text-xs"><p>{text("Attempt", "Tentativa")} {attempt.attempt}: {jobState(attempt.state, locale)} · {new Date(attempt.startedAt).toLocaleString(locale)}</p><p className="mt-1 break-words text-text-muted">{attempt.executedBy}{attempt.errorCode ? ` · ${attempt.errorCode}` : ""}</p><p className="mt-2 break-words">{text("Fetched", "Consultados")}: {Object.entries(attempt.result.fetchedCounts).map(([entity, count]) => `${entity}: ${count}`).join(" · ") || "—"}</p><p className="mt-1 break-words">{text("CRM effects", "Efeitos no CRM")}: {Object.entries(attempt.result.projectionCounts).map(([entity, count]) => `${entity}: ${count}`).join(" · ") || "—"}</p></li>)}</ul></details>
      <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold">{text("Versioned events", "Eventos versionados")}</summary><ul className="mt-3 space-y-2">{history.events.filter((entry) => entry.jobId === job.id).map((entry) => <li className="break-words text-xs text-text-muted" key={entry.id}>v{entry.version} · {entry.type} · {entry.source} · {new Date(entry.receivedAt).toLocaleString(locale)}</li>)}</ul></details>
    </Card>)}
  </div>;
}

function jobState(state: string, locale: string): string {
  const labels: Record<string, [string, string]> = { pending: ["Queued", "Na fila"], running: ["Running", "Executando"], retry: ["Waiting / retry", "Aguardando / retentativa"], succeeded: ["Completed", "Concluída"], dead: ["Failed — review", "Falha — revisar"], failed: ["Failed", "Falhou"], partial: ["Checkpoint persisted", "Checkpoint persistido"], abandoned: ["Recovered after lease expiry", "Retomada após expiração do lease"], deferred: ["Deferred by administration", "Adiada por decisão administrativa"] };
  return labels[state]?.[locale === "pt-BR" ? 1 : 0] ?? state;
}
