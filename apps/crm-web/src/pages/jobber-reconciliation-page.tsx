import { fetchJson } from "@scalyns/sdk";
import { Alert, Badge, Button, EmptyState, Input, Overlay, Pagination, Select, Tabs } from "@scalyns/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { crmText as text } from "../use-crm-locale";
import {
  actionBody, actionLabel, buildReviewQueues, crmRecordLabel, formatJobberAmount, formatJobberDate, searchText,
  type CrmContact, type CrmLead, type QueueId, type ReconciliationPayload, type ReviewAction, type ReviewItem,
} from "./jobber-ops-model";

type Props = { onOpenConnectors: () => void; workspaceId: string };
type ActionRequest = { item: ReviewItem; action: ReviewAction; linkedCrmId?: string };
type Progress = { done: number; total: number; current: string };

export function JobberReconciliationPage(props: Props) {
  return <JobberOpsWorkspace {...props} key={props.workspaceId} />;
}

function JobberOpsWorkspace({ onOpenConnectors, workspaceId }: Props) {
  const [data, setData] = useState<ReconciliationPayload | null>(null);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [outcomes, setOutcomes] = useState("");
  const [activeQueue, setActiveQueue] = useState<QueueId>("contacts");
  const [showHistory, setShowHistory] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [selected, setSelected] = useState<string[]>([]);
  const [details, setDetails] = useState<{ item: ReviewItem; linking: boolean } | null>(null);
  const [bulkLinkOpen, setBulkLinkOpen] = useState(false);
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<Progress | null>(null);
  const lock = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  const load = useCallback(async (signal: AbortSignal, initial = false, fresh = false) => {
    setFetching(true);
    try {
      // One snapshot loads every queue. Tabs, search, sort and pagination are handled locally;
      // only the explicit Refresh re-scans Jobber.
      const params = new URLSearchParams({ queue: "contacts", page: "1", limit: "500", q: "", sort: "recent" });
      if (fresh) params.set("fresh", "1");
      const response = await fetchJson(`/connectors/jobber/reconciliation?${params}`, { workspaceId, signal, cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || text("Could not load Jobber Ops.", "Não foi possível carregar o Jobber Ops."));
      signal.throwIfAborted();
      const next = payload as ReconciliationPayload;
      setData(next);
      if (initial) setActiveQueue(buildReviewQueues(next).find((queue) => queue.id !== "history" && queue.items.length)?.id ?? "contacts");
      return next;
    } finally { if (!signal.aborted) setFetching(false); }
  }, [workspaceId]);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void load(controller.signal, true).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    });
    return () => controller.abort();
  }, [load]);

  const allQueues = buildReviewQueues(data);
  const queues = allQueues.filter((item) => item.id !== "history" || showHistory);
  const queue = queues.find((item) => item.id === activeQueue)!;
  const needle = searchText(query);
  const filtered = queue.items.filter((item) => searchText([item.name, item.subtitle, item.context, item.status, item.jobberId, item.note].join(" ")).includes(needle))
    .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : (Date.parse(b.date || "") || 0) - (Date.parse(a.date || "") || 0));
  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const actionable = filtered.filter((item) => item.action);
  const pageActionable = visible.filter((item) => item.action);
  const selectedItems = actionable.filter((item) => selected.includes(item.key));
  const selectedLinkItems = selectedItems.filter((item) => item.linkAction);
  const suggestedLinkItems = selectedLinkItems.filter((item) => recommendedCandidateId(item));
  const selectedPageCount = pageActionable.filter((item) => selected.includes(item.key)).length;
  const busy = Boolean(progress) || fetching;
  const countFor = (item: typeof queue) => data?.pagination?.totals[item.id] ?? item.items.length;
  const reviewCount = queues.filter((item) => item.id !== "history").reduce((total, item) => total + countFor(item), 0);

  function togglePage(checked: boolean) {
    const keys = pageActionable.map((item) => item.key);
    setSelected((current) => checked ? [...new Set([...current, ...keys])] : current.filter((key) => !keys.includes(key)));
  }

  async function refresh() {
    if (lock.current || fetching || !lifetime.current) return;
    setError("");
    try {
      const next = await load(lifetime.current.signal, false, true);
      const keys = new Set(buildReviewQueues(next).flatMap((group) => group.items.map((item) => item.key)));
      setSelected((current) => current.filter((key) => keys.has(key)));
    } catch (failure) { if (!lifetime.current.signal.aborted) setError(errorMessage(failure)); }
  }

  async function executeBatch(requests: ActionRequest[]) {
    const signal = lifetime.current?.signal;
    if (lock.current || fetching || !signal || signal.aborted || !requests.length) return;
    lock.current = true;
    setError(""); setNotice(""); setOutcomes(""); setFailures({});
    setProgress({ done: 0, total: requests.length, current: text("Batch", "Lote") });
    let succeeded = 0; let created = 0; let updated = 0; let won = 0; let recurring = 0;
    const failed: Record<string, string> = {};
    try {
      const groups = new Map<ReviewAction, ActionRequest[]>();
      for (const request of requests) groups.set(request.action, [...(groups.get(request.action) ?? []), request]);
      const chunks = [...groups.values()].flatMap((group) => Array.from({ length: Math.ceil(group.length / 25) }, (_, index) => group.slice(index * 25, index * 25 + 25)));
      let done = 0;
      for (const chunk of chunks) {
        if (signal.aborted) return;
        setProgress({ done, total: requests.length, current: text("Batch", "Lote") });
        try {
          const response = await fetchJson("/connectors/jobber/actions/batch", {
            body: { action: chunk[0]!.action, items: chunk.map((request) => ({ crmId: request.item.crmId, jobberId: request.item.jobberId, key: request.item.key, linkedCrmId: request.linkedCrmId, stageId: request.item.stageId, tag: request.item.tag })) },
            csrf: true, method: "POST", workspaceId, signal,
          });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.message || payload.error || text("Batch failed.", "Falha no lote."));
          for (const result of payload.results ?? []) {
            const request = chunk.find((candidate) => candidate.item.key === result.key);
            if (!request) continue;
            if (!result.ok) { failed[request.item.key] = errorMessage(new Error(result.error || "jobber_action_failed")); continue; }
            succeeded++;
            if (result.created === true) created++;
            if (result.outcome === "updated") updated++;
            if (result.status === "won") won++;
            if (result.recurring === true) recurring++;
            setSelected((current) => current.filter((key) => key !== request.item.key));
            setData((current) => current ? removeCompletedItem(current, request) : current);
            setDetails((current) => current?.item.key === request.item.key ? null : current);
          }
        } catch (failure) {
          for (const request of chunk) failed[request.item.key] = errorMessage(failure);
        }
        done += chunk.length;
        setProgress({ done, total: requests.length, current: "" });
      }
      setFailures(failed);
      setNotice(text(`${succeeded} completed · ${Object.keys(failed).length} failed.`, `${succeeded} concluído(s) · ${Object.keys(failed).length} falha(s).`));
      if (created || updated || won || recurring) setOutcomes(text(`${created} created · ${updated} updated · ${won} Won · ${recurring} recurring`, `${created} criado(s) · ${updated} atualizado(s) · ${won} Ganho(s) · ${recurring} recorrente(s)`));
      if (Object.keys(failed).length) setSelected((current) => [...new Set([...current, ...Object.keys(failed)])]);
    } finally {
      lock.current = false;
      if (!signal.aborted) setProgress(null);
    }
  }

  async function execute(requests: ActionRequest[]) {
    if (requests.length > 1) return executeBatch(requests);
    const signal = lifetime.current?.signal;
    if (lock.current || fetching || !signal || signal.aborted || !requests.length) return;
    lock.current = true;
    setError(""); setNotice(""); setOutcomes(""); setFailures({});
    setProgress({ done: 0, total: requests.length, current: requests[0]!.item.key });
    let succeeded = 0;
    let created = 0; let updated = 0; let won = 0; let recurring = 0;
    const failed: Record<string, string> = {};
    try {
      for (const [index, request] of requests.entries()) {
        if (signal.aborted) return;
        setProgress({ done: index, total: requests.length, current: request.item.key });
        try {
          const response = await fetchJson(`/connectors/jobber/actions/${request.action}`, {
            body: actionBody(request.item, request.action, request.linkedCrmId), csrf: true, method: "POST", workspaceId, signal,
          });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.message || payload.error || text("Action failed.", "Falha na ação."));
          signal.throwIfAborted();
          succeeded++;
          if (payload.created === true) created++;
          if (payload.outcome === "updated") updated++;
          if (payload.status === "won") won++;
          if (payload.recurring === true) recurring++;
          setSelected((current) => current.filter((key) => key !== request.item.key));
          setData((current) => current ? removeCompletedItem(current, request) : current);
          setDetails((current) => current?.item.key === request.item.key ? null : current);
        } catch (failure) {
          if (signal.aborted) return;
          failed[request.item.key] = errorMessage(failure);
        }
        setProgress({ done: index + 1, total: requests.length, current: "" });
      }
      setFailures(failed);
      setNotice(text(`${succeeded} completed · ${Object.keys(failed).length} failed.`, `${succeeded} concluído(s) · ${Object.keys(failed).length} falha(s).`));
      if (created || updated || won || recurring) setOutcomes(text(`${created} created · ${updated} updated · ${won} Won · ${recurring} recurring`, `${created} criado(s) · ${updated} atualizado(s) · ${won} Ganho(s) · ${recurring} recorrente(s)`));
      if (Object.keys(failed).length) {
        // Keep failed rows selected for an explicit retry, including single-row actions.
        setSelected((current) => [...new Set([...current, ...Object.keys(failed)])]);
      }
    } finally {
      lock.current = false;
      if (!signal.aborted) setProgress(null);
    }
  }

  async function mergeContactGroup(item: ReviewItem, contactIds: string[]) {
    const signal = lifetime.current?.signal;
    if (lock.current || fetching || !signal || signal.aborted || contactIds.length < 2) return;
    lock.current = true;
    setError(""); setNotice(""); setOutcomes(""); setFailures({});
    setProgress({ done: 0, total: 1, current: item.key });
    try {
      const response = await fetchJson("/connectors/jobber/actions/merge-contact-group", {
        body: { contactIds, jobberClientId: item.jobberId }, csrf: true, method: "POST", workspaceId, signal,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || payload.error || text("Could not merge the contact group.", "Não foi possível mesclar o grupo de contatos."));
      signal.throwIfAborted();
      setDetails(null);
      setNotice(text(`${payload.contactsMerged?.merged ?? 0} contacts merged and linked to Jobber.`, `${payload.contactsMerged?.merged ?? 0} contatos mesclados e vinculados ao Jobber.`));
      await load(signal, false, true);
    } catch (failure) {
      if (!signal.aborted) setError(errorMessage(failure));
    } finally {
      lock.current = false;
      if (!signal.aborted) setProgress(null);
    }
  }

  const openDetails = (item: ReviewItem, linking = false) => setDetails({ item, linking });
  const rowProps = {
    busy, failures, progress, selected,
    onToggle: (key: string, checked: boolean) => setSelected((current) => checked ? [...new Set([...current, key])] : current.filter((value) => value !== key)),
    onDetails: (item: ReviewItem) => openDetails(item, Boolean(item.candidates?.length)),
    onLink: (item: ReviewItem) => openDetails(item, true),
    onAction: (item: ReviewItem) => { if (item.action) void execute([{ item, action: item.action }]); },
  };

  return (
    <div className="min-w-0 space-y-4" data-testid="jobber-ops">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary">Jobber Ops</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
            {data?.connected ? <Badge tone="success">{data.connector?.label || "Jobber"} · {text("Connected", "Conectado")}</Badge> : null}
            <span>{text("Last sync", "Última sincronização")}: {formatJobberDate(data?.connector?.lastSyncAt) || "—"}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => void refresh()}>{fetching && data ? text("Refreshing…", "Atualizando…") : text("Refresh", "Atualizar")}</Button>
          <Button size="sm" disabled={busy} onClick={() => { setShowHistory(!showHistory); setActiveQueue(showHistory ? "contacts" : "history"); setSelected([]); setPage(1); setQuery(""); }}>{showHistory ? text("Back to pending", "Voltar às pendências") : text("Reconciled history", "Histórico conciliado")}</Button>
          <Button size="sm" disabled={Boolean(progress)} onClick={onOpenConnectors}>{text("Open integration", "Abrir integração")}</Button>
        </div>
      </header>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone={Object.keys(failures).length ? "warning" : "success"}><p>{notice}</p>{outcomes ? <p className="mt-1 text-xs">{outcomes}</p> : null}<p className="mt-1 text-xs">{text("Completed items have left the pending queues. Use Refresh before consulting Reconciled history.", "Os itens concluídos saíram das pendências. Use Atualizar antes de consultar o Histórico conciliado.")}</p></Alert> : null}
      {!data && fetching ? <div className="py-16 text-center text-sm text-text-muted" role="status">{text("Loading Jobber Ops…", "Carregando Jobber Ops…")}</div> : null}
      {!data && !fetching ? <EmptyState title={text("Jobber Ops is unavailable", "Jobber Ops indisponível")} action={<Button onClick={() => void refresh()}>{text("Try again", "Tentar novamente")}</Button>} /> : null}
      {data && !data.connected ? <EmptyState title={text("Connect Jobber", "Conecte o Jobber")} description={text("Connect your account and synchronize clients, jobs and visits to review CRM records here.", "Conecte sua conta e sincronize clientes, serviços e visitas para revisar os registros do CRM aqui.")} action={<Button variant="primary" onClick={onOpenConnectors}>{text("Open integration", "Abrir integração")}</Button>} /> : null}

      {data?.connected ? <>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-xs text-text-muted sm:hidden">
          <span><strong className="text-text-primary">{reviewCount}</strong> {text("loaded review items", "pendências carregadas")}</span>
          <span>{data.summary?.clientsImported ?? 0} {text("clients checked", "clientes consultados")}</span>
          <span>{data.summary?.jobsImported ?? 0} {text("jobs checked", "serviços consultados")}</span>
        </div>
        <dl className="hidden grid-cols-2 gap-px overflow-hidden rounded-xl border border-surface-border bg-surface-border sm:grid xl:grid-cols-4">
          {[
            [text("Loaded review items", "Pendências carregadas"), reviewCount],
            [text("Jobber clients checked", "Clientes Jobber consultados"), data.summary?.clientsImported ?? 0],
            [text("Jobber jobs checked", "Serviços Jobber consultados"), data.summary?.jobsImported ?? 0],
            [text("CRM records checked", "Registros CRM consultados"), (data.summary?.contactsChecked ?? 0) + (data.summary?.leadsChecked ?? 0)],
          ].map(([label, value]) => <div className="flex flex-wrap items-baseline justify-between gap-2 bg-surface-panel px-4 py-3" key={label}>
            <dt className="text-xs text-text-muted">{label}</dt><dd className="text-lg font-semibold tabular-nums text-text-primary">{value}</dd>
          </div>)}
        </dl>

        <section className="min-w-0 overflow-hidden rounded-xl border border-surface-border bg-surface-panel" aria-label={text("Review queues", "Filas de revisão")}>
          <div className="space-y-3 border-b border-surface-border p-4">
            <fieldset disabled={busy}>
              <div className="hidden sm:block"><Tabs value={activeQueue} items={queues.map((item) => ({ value: item.id, label: <span className="inline-flex items-center gap-2">{item.label}<span className="rounded bg-current/10 px-1.5 text-xs tabular-nums">{countFor(item)}</span></span> }))} onChange={(id) => { setActiveQueue(id); setSelected([]); setQuery(""); setPage(1); }} /></div>
              <Select className="sm:hidden" aria-label={text("Review queue", "Fila de revisão")} value={activeQueue} onChange={(event) => { setActiveQueue(event.target.value as QueueId); setSelected([]); setQuery(""); setPage(1); }}>{queues.map((item) => <option value={item.id} key={item.id}>{item.label} ({countFor(item)})</option>)}</Select>
            </fieldset>
            <p className="hidden text-sm text-text-muted sm:block">{queue.description}</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input aria-label={text("Search this queue", "Buscar nesta fila")} className="min-w-0 sm:max-w-lg" placeholder={text("Search name, phone, service or lead…", "Buscar nome, telefone, serviço ou lead…")} value={query} disabled={busy} onChange={(event) => { setQuery(event.target.value); setPage(1); setSelected([]); }} />
              <Select aria-label={text("Sort queue", "Ordenar fila")} className="sm:ml-auto sm:w-48" value={sort} disabled={busy} onChange={(event) => { setSort(event.target.value); setPage(1); }}>
                <option value="recent">{text("Most recent first", "Mais recentes primeiro")}</option>
                <option value="name">{text("Name A–Z", "Nome A–Z")}</option>
              </Select>
            </div>
          </div>

          {progress ? <div className="space-y-2 border-b border-info-border bg-info-soft px-4 py-3 text-sm text-info-foreground" role="status" aria-live="polite">
            <span>{text("Processing", "Processando")} {progress.done}/{progress.total}…</span>
            <progress aria-label={text("Batch progress", "Progresso do lote")} className="block h-1.5 w-full accent-action" value={progress.done} max={progress.total} />
          </div> : null}

          {actionable.length ? <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-b border-surface-border bg-surface-canvas px-4 py-3 text-xs" aria-label={text("Batch actions", "Ações em lote")}>
            <span className="font-semibold text-text-primary">{selectedItems.length} {text("selected", "selecionado(s)")}</span>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => togglePage(true)}>{text("Select page", "Selecionar página")}</Button>
            <Button size="sm" variant="ghost" disabled={busy || selectedItems.length === actionable.length} onClick={() => setSelected(actionable.map((item) => item.key))}>{text("Select all loaded matches", "Selecionar todos os resultados carregados")} ({actionable.length})</Button>
            {selectedItems.length ? <>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSelected([])}>{text("Clear", "Limpar")}</Button>
              {selectedLinkItems.length ? <>
                <Button size="sm" variant="ghost" disabled={busy || !suggestedLinkItems.length} onClick={() => void execute(suggestedLinkItems.map((item) => ({ action: item.linkAction!, item, linkedCrmId: recommendedCandidateId(item) })))}>{queue.id === "contacts" ? text("Link suggested contacts", "Vincular contatos sugeridos") : text("Link suggested leads", "Vincular leads sugeridos")} ({suggestedLinkItems.length})</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setBulkLinkOpen(true)}>{text("Link selected to existing records", "Vincular selecionados a registros existentes")}</Button>
              </> : null}
              <Button className="sm:ml-auto" size="sm" variant="primary" disabled={busy} onClick={() => void execute(selectedItems.map((item) => ({ item, action: item.action! })))}>{queue.actionLabel} ({selectedItems.length})</Button>
            </> : null}
          </div> : null}

          {!filtered.length ? <div className="px-4 py-12 text-center">
            <p className="font-semibold text-text-primary">{query ? text("No matching records", "Nenhum resultado encontrado") : totalItems > 0 ? text("More items remain in this queue", "Ainda há itens nesta fila") : text("Nothing to review in this queue", "Nenhuma pendência nesta fila")}</p>
            <p className="mt-1 text-sm text-text-muted">{query ? text("Try another name, phone or service.", "Tente outro nome, telefone ou serviço.") : totalItems > 0 ? text("Refresh to load the next page.", "Atualize para carregar a próxima página.") : text("Choose another queue to continue.", "Escolha outra fila para continuar.")}</p>
            {!query && totalItems > 0 ? <Button className="mt-4" size="sm" variant="primary" disabled={busy} onClick={() => void refresh()}>{text("Refresh", "Atualizar")}</Button> : null}
          </div> : <>
            <div className="hidden max-h-[min(60vh,640px)] overflow-auto lg:block">
              <table className="w-full min-w-[800px] table-fixed text-left text-sm" aria-label={text("Jobber review items", "Itens de revisão Jobber")}>
                <colgroup><col className="w-12" /><col /><col className="w-[25%]" /><col className="w-[20%]" /><col className="w-48" /></colgroup>
                <thead className="sticky top-0 z-10 border-b border-surface-border bg-surface-canvas text-xs text-text-muted">
                  <tr>
                    <th className="px-4 py-3" scope="col">{pageActionable.length ? <SelectionBox label={text("Select this page", "Selecionar esta página")} checked={selectedPageCount === pageActionable.length} mixed={selectedPageCount > 0 && selectedPageCount < pageActionable.length} disabled={busy} onChange={togglePage} /> : null}</th>
                    <th className="px-3 py-3" scope="col">{text("Client / service", "Cliente / serviço")}</th>
                    <th className="px-3 py-3" scope="col">{text("CRM / status", "CRM / situação")}</th>
                    <th className="px-3 py-3" scope="col">{text("Date / value", "Data / valor")}</th>
                    <th className="px-3 py-3 text-right" scope="col">{text("Actions", "Ações")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">{visible.map((item) => <tr className={selected.includes(item.key) ? "bg-info-soft/40" : "hover:bg-surface-canvas"} key={item.key}>
                  <td className="px-4 py-4 align-top">{item.action ? <SelectionBox label={`${text("Select", "Selecionar")} ${item.name}`} checked={selected.includes(item.key)} disabled={busy} onChange={(checked) => rowProps.onToggle(item.key, checked)} /> : null}</td>
                  <td className="px-3 py-3 align-top"><RowIdentity item={item} onDetails={rowProps.onDetails} onLink={rowProps.onLink} failure={failures[item.key]} /></td>
                  <td className="px-3 py-3 align-top"><RowContext item={item} /></td>
                  <td className="px-3 py-3 align-top"><RowFacts item={item} /></td>
                  <td className="px-3 py-3 align-top"><RowActions {...rowProps} item={item} /></td>
                </tr>)}</tbody>
              </table>
            </div>
            <div className="divide-y divide-surface-border lg:hidden">{visible.map((item) => <article className="space-y-3 p-4" key={item.key}>
              <div className="flex items-start gap-3">
                {item.action ? <div className="pt-1"><SelectionBox label={`${text("Select", "Selecionar")} ${item.name}`} checked={selected.includes(item.key)} disabled={busy} onChange={(checked) => rowProps.onToggle(item.key, checked)} /></div> : null}
                <div className="min-w-0 flex-1"><RowIdentity item={item} onDetails={rowProps.onDetails} onLink={rowProps.onLink} failure={failures[item.key]} /></div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><RowContext item={item} /><RowFacts item={item} /></div>
              <RowActions {...rowProps} item={item} />
            </article>)}</div>
          </>}
          <fieldset disabled={busy} className="border-t border-surface-border">
            <Pagination className="!rounded-none !border-0 !shadow-none" firstItem={totalItems ? (currentPage - 1) * pageSize + 1 : 0} lastItem={Math.min(currentPage * pageSize, totalItems)} page={currentPage} pageSize={pageSize} pageSizeOptions={[100, 250, 500]} totalItems={totalItems} totalPages={totalPages} onPageChange={(value) => { setSelected([]); setPage(value); }} onPageSizeChange={(size) => { setSelected([]); setPageSize(size); setPage(1); }} labels={{ showing: text("Showing {first}–{last} of {total}", "Exibindo {first}–{last} de {total}"), rows: text("Rows", "Linhas"), previous: text("Previous", "Anterior"), next: text("Next", "Próxima") }} />
          </fieldset>
        </section>

        <details className="rounded-lg border border-surface-border px-4 py-3 text-xs text-text-muted">
          <summary className="cursor-pointer font-medium">{text("About queues and selection", "Sobre as filas e a seleção")}</summary>
          <p className="mt-2 leading-5">{text("100 records per page by default, with server-side search and pagination. Queue and page changes reuse a recent Jobber Ops snapshot; Refresh forces a fresh scan. Batch selection updates the visible queue locally; failures remain available for retry.", "100 registros por página por padrão, com busca e paginação no servidor. Mudanças de fila e página reutilizam um snapshot recente do Jobber Ops; Atualizar força uma varredura nova. A seleção em lote atualiza a fila visível localmente; falhas continuam disponíveis para retentativa.")}</p>
        </details>
      </> : null}
      {details ? <ItemDetails key={details.item.key} item={details.item} linking={details.linking} busy={busy} error={failures[details.item.key]} workspaceId={workspaceId} onClose={() => setDetails(null)} onLinking={() => setDetails({ ...details, linking: true })} onAction={(action, linkedCrmId) => void execute([{ item: details.item, action, linkedCrmId }])} onMergeGroup={(contactIds) => void mergeContactGroup(details.item, contactIds)} /> : null}
      {bulkLinkOpen ? <BulkLinkDialog busy={busy} items={selectedLinkItems} kind={queue.id === "contacts" ? "contact" : "lead"} workspaceId={workspaceId} onClose={() => setBulkLinkOpen(false)} onConfirm={(assignments) => { setBulkLinkOpen(false); void execute(assignments.flatMap(({ crmId, key }) => { const item = selectedLinkItems.find((candidate) => candidate.key === key); return item?.linkAction ? [{ action: item.linkAction, item, linkedCrmId: crmId }] : []; })); }} /> : null}
    </div>
  );
}

function SelectionBox({ label, checked, mixed = false, disabled, onChange }: { label: string; checked: boolean; mixed?: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = mixed; }, [mixed]);
  return <input aria-label={label} aria-checked={mixed ? "mixed" : checked} className="block h-4 w-4 shrink-0 cursor-pointer rounded border-surface-border accent-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed" type="checkbox" ref={ref} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />;
}

function RowIdentity({ item, onDetails, onLink, failure }: { item: ReviewItem; onDetails: (item: ReviewItem) => void; onLink: (item: ReviewItem) => void; failure?: string }) {
  return <div className="space-y-1 [overflow-wrap:anywhere]">
    <button className="text-left font-semibold leading-5 text-text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus" type="button" onClick={() => onDetails(item)}>{item.name}</button>
    {item.subtitle && item.subtitle !== item.name ? <p className="text-xs leading-5 text-text-muted">{item.subtitle}</p> : null}
    {item.candidates?.length ? <p className="text-xs leading-5 text-info">{item.candidates.length} {text("possible match(es). Use Link existing to confirm.", "possível(is) correspondência(s). Use Vincular existente para confirmar.")}</p> : null}
    {failure ? <div className="text-xs text-danger-foreground"><p>{text("Failed", "Falha")}: {failure}</p>{item.linkAction ? <button className="mt-1 rounded border border-surface-border px-2 py-1 font-semibold text-text-primary" type="button" onClick={() => onLink(item)}>{text("Resolve match", "Resolver correspondência")}</button> : null}</div> : null}
  </div>;
}

function RowContext({ item }: { item: ReviewItem }) {
  return <div className="space-y-1.5 [overflow-wrap:anywhere]">
    <Badge tone={item.crmId ? "neutral" : "warning"}>{item.status}</Badge>
    {item.context ? <p className="text-xs leading-5 text-text-muted">{item.context}</p> : null}
    {item.stageId ? <p className="text-xs leading-5 text-text-primary">{item.note}</p> : null}
    {typeof item.confidence === "number" && item.confidence < 90 ? <p className="text-xs text-warning-foreground">{text("Possible match", "Correspondência possível")} · {item.confidence}%</p> : null}
  </div>;
}

function RowFacts({ item }: { item: ReviewItem }) {
  const amount = formatJobberAmount(item);
  return <div className="space-y-1 text-xs text-text-muted">
    {item.date ? <><p>{item.dateLabel}</p><p className="tabular-nums text-text-primary">{formatJobberDate(item.date) || "—"}</p></> : null}
    {amount ? <p className="text-sm font-medium tabular-nums text-text-primary">{amount}</p> : null}
    {!amount && !item.date ? <span>—</span> : null}
  </div>;
}

function RowActions({ item, busy, progress, onAction, onDetails, onLink }: { item: ReviewItem; busy: boolean; progress: Progress | null; onAction: (item: ReviewItem) => void; onDetails: (item: ReviewItem) => void; onLink: (item: ReviewItem) => void }) {
  return <div className="flex flex-wrap items-center gap-2 lg:justify-end">
    {item.action ? <Button size="sm" variant="primary" disabled={busy} onClick={() => onAction(item)}>{progress?.current === item.key ? text("Working…", "Processando…") : actionLabel(item.action)}</Button> : null}
    {item.linkAction ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => onLink(item)}>{text("Link existing", "Vincular existente")}</Button> : null}
    <Button size="sm" variant="ghost" aria-label={text("Details", "Detalhes")} title={text("Details", "Detalhes")} onClick={() => onDetails(item)}><span className="lg:hidden">{text("Details", "Detalhes")}</span><span aria-hidden="true" className="hidden text-lg leading-none lg:inline">⋯</span></Button>
  </div>;
}

function ItemDetails({ item, linking, busy, error, workspaceId, onClose, onLinking, onAction, onMergeGroup }: { item: ReviewItem; linking: boolean; busy: boolean; error?: string; workspaceId: string; onClose: () => void; onLinking: () => void; onAction: (action: ReviewAction, crmId?: string) => void; onMergeGroup: (contactIds: string[]) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<CrmContact | CrmLead>>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  useEffect(() => {
    setResults([]); setSearchError(""); setSearching(false);
    if (!linking || !query.trim() || !item.linkAction) return;
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      const path = item.linkAction === "link-contact" ? `/contacts/search?q=${encodeURIComponent(query.trim())}&limit=8` : `/leads/search?q=${encodeURIComponent(query.trim())}`;
      void (async () => {
        try {
          const response = await fetchJson(path, { workspaceId, signal: controller.signal });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error || text("Search failed.", "Falha na busca."));
          if (!controller.signal.aborted) setResults(item.linkAction === "link-contact" ? (payload.contacts ?? []).map((row: { contact: CrmContact }) => row.contact) : payload.leads ?? []);
        } catch (failure) { if (!controller.signal.aborted) setSearchError(errorMessage(failure)); }
        finally { if (!controller.signal.aborted) setSearching(false); }
      })();
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [item.linkAction, linking, query, workspaceId]);

  return <Overlay open placement="right" size="md" title={text("Record details", "Detalhes do registro")} closeLabel={text("Close", "Fechar")} onClose={onClose} footer={<div className="flex flex-wrap gap-2">
    {item.action ? <Button variant="primary" disabled={busy} onClick={() => onAction(item.action!)}>{actionLabel(item.action)}</Button> : null}
    {item.linkAction ? <Button disabled={busy} onClick={onLinking}>{text("Link existing", "Vincular existente")}</Button> : null}
    {safeExternalUrl(item.href) ? <a className="inline-flex items-center rounded-lg border border-surface-border px-3 py-2 text-sm font-semibold text-text-primary" href={safeExternalUrl(item.href)} target="_blank" rel="noreferrer">{text("Open in Jobber", "Abrir no Jobber")} ↗</a> : null}
  </div>}>
    <div className="space-y-5 [overflow-wrap:anywhere]">
      <div><h3 className="text-lg font-semibold text-text-primary">{item.name}</h3><p className="mt-1 text-sm text-text-muted">{item.subtitle}</p></div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <RowContext item={item} />
      {item.note ? <p className="rounded-lg bg-surface-canvas p-3 text-sm leading-6 text-text-muted">{item.note}</p> : null}
      <RowFacts item={item} />
      {item.candidates?.length && item.linkAction ? <section className="space-y-2 rounded-lg border border-info-border bg-info-soft p-3">
        <h3 className="font-semibold text-text-primary">{text("Possible CRM matches", "Possíveis correspondências no CRM")}</h3>
        <p className="text-xs leading-5 text-text-muted">{text("Only exact phone, e-mail or Jobber ID can identify the same person. Names, companies and addresses are never used as identity.", "Somente telefone, e-mail ou ID Jobber idênticos identificam a mesma pessoa. Nome, empresa e endereço nunca são usados como identidade.")}</p>
        <ul className="divide-y divide-surface-border">{item.candidates.map((candidate) => <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={candidate.id}>
          <div className="min-w-0"><p className="break-words text-sm font-medium text-text-primary">{candidate.label}</p><p className="break-words text-xs text-text-muted">{candidate.detail || "—"}</p><p className="text-[11px] text-text-subtle">{candidate.reason} · {candidate.score}% · {candidate.strategy}</p></div>
          <Button size="sm" disabled={busy} onClick={() => onAction(item.linkAction!, candidate.id)}>{text("Link this record", "Vincular este registro")}</Button>
        </li>)}</ul>
        {item.linkAction === "link-contact" && item.candidates.length > 1 ? <Button size="sm" variant="primary" disabled={busy} onClick={() => onMergeGroup(item.candidates!.map((candidate) => candidate.id))}>{text("Merge all and link Jobber", "Mesclar todos e vincular Jobber")}</Button> : null}
      </section> : null}
      <dl className="space-y-3">{item.details.filter((detail) => detail.value).map((detail) => <div key={detail.label}><dt className="text-xs text-text-muted">{detail.label}</dt><dd className="mt-1 text-sm text-text-primary">{detail.value}</dd></div>)}</dl>
      {linking && item.linkAction ?       <section className="space-y-3 border-t border-surface-border pt-4">
        <h3 className="font-semibold">{text("Link an existing CRM record", "Vincular registro existente do CRM")}</h3>
        <p className="text-xs leading-5 text-text-muted">{text("Search by name, phone or e-mail. Click Link next to the correct record. This links the Jobber item without creating a duplicate contact or lead.", "Busque por nome, telefone ou e-mail. Clique em Vincular ao lado do registro correto. Isso associa o item do Jobber sem criar contato ou lead duplicado.")}</p>
        <Input aria-label={text("Search CRM records", "Buscar registros CRM")} placeholder={text("Type a name, phone or email…", "Digite nome, telefone ou e-mail…")} value={query} disabled={busy} onChange={(event) => setQuery(event.target.value)} />
        {searchError ? <Alert tone="danger">{searchError}</Alert> : null}
        {searching ? <p className="text-sm text-text-muted" role="status">{text("Searching…", "Buscando…")}</p> : query.trim() && !results.length && !searchError ? <p className="text-sm text-text-muted">{text("No CRM records found.", "Nenhum registro encontrado no CRM.")}</p> : null}
        <ul className="divide-y divide-surface-border">{results.map((record) => <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={record.id}><span className="min-w-0 flex-1 text-sm">{crmRecordLabel(record)}</span><Button size="sm" disabled={busy} onClick={() => onAction(item.linkAction!, record.id)}>{text("Link", "Vincular")}</Button></li>)}</ul>
      </section> : null}
    </div>
  </Overlay>;
}

function recommendedCandidateId(item: ReviewItem) {
  const [best, next] = item.candidates ?? [];
  if (!best || best.score < 95) return undefined;
  if (next && next.score === best.score) return undefined;
  return best.id;
}

function BulkLinkDialog({ busy, items, kind, workspaceId, onClose, onConfirm }: { busy: boolean; items: ReviewItem[]; kind: "contact" | "lead"; workspaceId: string; onClose: () => void; onConfirm: (assignments: Array<{ crmId: string; key: string }>) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<CrmContact | CrmLead>>([]);
  const [selectedRecords, setSelectedRecords] = useState<Array<CrmContact | CrmLead>>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setResults([]); setError(""); setSearching(false);
    if (!query.trim()) return;
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      const path = kind === "contact" ? `/contacts/search?q=${encodeURIComponent(query.trim())}&limit=12` : `/leads/search?q=${encodeURIComponent(query.trim())}`;
      void (async () => {
        try {
          const response = await fetchJson(path, { workspaceId, signal: controller.signal });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error || text("Search failed.", "Falha na busca."));
          if (!controller.signal.aborted) setResults(kind === "contact" ? (payload.contacts ?? []).map((row: { contact: CrmContact }) => row.contact) : payload.leads ?? []);
        } catch (failure) { if (!controller.signal.aborted) setError(errorMessage(failure)); }
        finally { if (!controller.signal.aborted) setSearching(false); }
      })();
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [kind, query, workspaceId]);

  function applyRecordSelection(next: Array<CrmContact | CrmLead>) {
    setSelectedRecords(next);
    setAssignments((current) => {
      if (!next.length) return {};
      if (next.length === 1) return Object.fromEntries(items.map((item) => [item.key, next[0]!.id]));
      if (next.length === items.length) return Object.fromEntries(items.map((item, index) => [item.key, next[index]!.id]));
      return Object.fromEntries(Object.entries(current).filter(([, crmId]) => next.some((record) => record.id === crmId)));
    });
  }

  function toggleRecord(record: CrmContact | CrmLead) {
    if (selectedRecords.some((candidate) => candidate.id === record.id)) {
      applyRecordSelection(selectedRecords.filter((candidate) => candidate.id !== record.id));
      return;
    }
    applyRecordSelection([...selectedRecords, record]);
  }

  const complete = items.length > 0 && items.every((item) => Boolean(assignments[item.key]));
  const selectedIds = new Set(selectedRecords.map((record) => record.id));

  return <Overlay open placement="right" size="md" title={kind === "contact" ? text("Link selected items to existing contacts", "Vincular selecionados a contatos existentes") : text("Link selected items to existing leads", "Vincular selecionados a leads existentes")} closeLabel={text("Close", "Fechar")} footer={<div className="flex flex-wrap justify-end gap-2">
    <Button disabled={busy} onClick={onClose}>{text("Cancel", "Cancelar")}</Button>
    <Button variant="primary" disabled={busy || !complete} onClick={() => onConfirm(items.map((item) => ({ key: item.key, crmId: assignments[item.key]! })))}>{text("Link selected", "Vincular selecionados")} ({items.length})</Button>
  </div>} onClose={onClose}>
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <p className="text-sm leading-6 text-text-muted">{kind === "contact" ? text("Choose one or more CRM contacts. With one contact, all selected Jobber clients are linked to it. With several, each selected item can be paired with a different contact below.", "Escolha um ou mais contatos do CRM. Com um contato, todos os clientes Jobber selecionados serão vinculados a ele. Com vários, cada item selecionado pode ser associado a um contato diferente abaixo.") : text("Choose one or more CRM leads. With one lead, all selected Jobber jobs are linked to it. With several, each selected item can be paired with a different lead below.", "Escolha um ou mais leads do CRM. Com um lead, todos os serviços Jobber selecionados serão vinculados a ele. Com vários, cada item selecionado pode ser associado a um lead diferente abaixo.")}</p>
      <p className="text-xs font-semibold text-text-primary">{items.length} {text("selected item(s)", "item(ns) selecionado(s)")}</p>
      <Input aria-label={text("Search CRM records", "Buscar registros CRM")} placeholder={kind === "contact" ? text("Type a name, phone or email…", "Digite nome, telefone ou e-mail…") : text("Type a lead name…", "Digite o nome do lead…")} value={query} disabled={busy} onChange={(event) => setQuery(event.target.value)} />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {searching ? <p className="text-sm text-text-muted" role="status">{text("Searching…", "Buscando…")}</p> : query.trim() && !results.length && !error ? <p className="text-sm text-text-muted">{text("No CRM records found.", "Nenhum registro encontrado no CRM.")}</p> : null}
      <ul className="divide-y divide-surface-border">{results.map((record) => <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={record.id}><span className="min-w-0 flex-1 text-sm">{crmRecordLabel(record)}</span><Button size="sm" variant={selectedIds.has(record.id) ? "ghost" : "primary"} disabled={busy} onClick={() => toggleRecord(record)}>{selectedIds.has(record.id) ? text("Selected", "Selecionado") : text("Add", "Adicionar")}</Button></li>)}</ul>
      {selectedRecords.length ? <section className="space-y-3 border-t border-surface-border pt-4">
        <div>
          <h3 className="font-semibold">{text("Selected CRM records", "Registros CRM selecionados")}</h3>
          <div className="mt-2 flex flex-wrap gap-2">{selectedRecords.map((record) => <button className="inline-flex max-w-full items-center gap-1 rounded-full border border-surface-border bg-surface-canvas px-2.5 py-1 text-xs text-text-primary" disabled={busy} key={record.id} onClick={() => toggleRecord(record)} type="button"><span className="truncate">{crmRecordLabel(record)}</span><span aria-hidden="true">×</span></button>)}</div>
        </div>
        <div className="space-y-2">
          <h3 className="font-semibold">{text("Pair each item", "Associar cada item")}</h3>
          <p className="text-xs leading-5 text-text-muted">{text("Adjust the target record for each selected Jobber item before confirming.", "Ajuste o registro de destino de cada item Jobber antes de confirmar.")}</p>
          {items.map((item) => <div className="grid gap-2 rounded-lg border border-surface-border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" key={item.key}>
            <div className="min-w-0"><p className="text-sm font-medium text-text-primary">{item.name}</p><p className="truncate text-xs text-text-muted">{item.subtitle}</p></div>
            <Select aria-label={`${text("Target record for", "Registro de destino para")} ${item.name}`} value={assignments[item.key] ?? ""} disabled={busy} onChange={(event) => setAssignments((current) => ({ ...current, [item.key]: event.target.value }))}>
              <option value="">{text("Choose a record…", "Escolha um registro…")}</option>
              {selectedRecords.map((record) => <option value={record.id} key={record.id}>{crmRecordLabel(record)}</option>)}
            </Select>
          </div>)}
          {!complete ? <p className="text-xs text-warning-foreground">{text("Choose a target record for every selected item.", "Escolha um registro de destino para cada item selecionado.")}</p> : null}
        </div>
      </section> : null}
    </div>
  </Overlay>;
}

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const messages: Record<string, string> = {
    jobber_contact_restore_required: text("The linked contact is archived or missing. Open Contacts in Jobber Ops to restore/import it first.", "O contato vinculado está arquivado ou ausente. Abra Contatos no Jobber Ops e restaure/importe o contato primeiro."),
    jobber_contact_match_ambiguous: text("Multiple contacts match this phone/e-mail. Use Link existing and choose one of the suggested records.", "Mais de um contato corresponde a este telefone/e-mail. Use Vincular existente e escolha um dos registros sugeridos."),
    jobber_lead_match_ambiguous: text("Multiple CRM leads match this customer. Use Link existing and choose one of the suggested records.", "Há mais de um lead para este cliente. Use Vincular existente e escolha um dos registros sugeridos."),
    jobber_job_already_linked: text("This job is already linked to another lead. Refresh the list.", "Este serviço já está vinculado a outro lead. Atualize a lista."),
    jobber_job_cancelled: text("This Jobber service is cancelled; no lead was created.", "Este serviço foi cancelado no Jobber; nenhum lead foi criado."),
    jobber_stage_mapping_invalid: text("Review the pipeline and stage mappings in the Jobber integration.", "Revise o pipeline e o mapeamento de etapas na integração Jobber."),
    jobber_recurring_evidence_required: text("No recurring service evidence was found in the imported Jobber history.", "Não foi encontrada evidência de recorrência no histórico importado do Jobber."),
  };
  return messages[message] || message || text("Could not complete this request.", "Não foi possível concluir esta solicitação.");
}
function removeCompletedItem(data: ReconciliationPayload, { item, action }: ActionRequest): ReconciliationPayload {
  const queues = { ...data.queues };
  const removed = new Set<QueueId>();
  if (action === "create-contact" || action === "link-contact") {
    queues.clientsMissingCrmContact = queues.clientsMissingCrmContact.filter((row) => row.jobberClient.jobberId !== item.jobberId);
    removed.add("contacts");
  }
  if (["create-lead", "link-lead", "review-stage"].includes(action)) {
    queues.jobsMissingCrmLead = queues.jobsMissingCrmLead.filter((row) => row.jobberJob.jobberId !== item.jobberId);
    queues.existingCrmCardsWithJobberActivity = queues.existingCrmCardsWithJobberActivity.filter((row) => row.jobberJob.jobberId !== item.jobberId);
    queues.completedJobsWithOpenCrmLead = queues.completedJobsWithOpenCrmLead.filter((row) => row.jobberJob.jobberId !== item.jobberId);
    removed.add("leads"); removed.add("linked"); removed.add("closings");
  }
  if (action === "move-stage") {
    queues.serviceProgressLeads = queues.serviceProgressLeads.filter((row) => row.jobberVisit.jobberId !== item.jobberId);
    removed.add("stages");
  }
  if (action === "apply-recurring") {
    queues.recurringClientSignals = queues.recurringClientSignals.filter((row) => row.crmLead.id !== item.crmId);
    removed.add("recurring");
  }
  if (!data.pagination) return { ...data, queues };
  const totals = { ...data.pagination.totals };
  for (const queue of removed) totals[queue] = Math.max(0, (totals[queue] ?? 0) - 1);
  return {
    ...data,
    queues,
    pagination: {
      ...data.pagination,
      total: removed.has(data.pagination.queue) ? Math.max(0, data.pagination.total - 1) : data.pagination.total,
      totals,
    },
  };
}
function safeExternalUrl(value?: string | null) { try { const url = new URL(value || ""); return ["http:", "https:"].includes(url.protocol) ? url.href : undefined; } catch { return undefined; } }
