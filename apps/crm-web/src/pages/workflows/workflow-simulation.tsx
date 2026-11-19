import { fetchJson } from "@scalyns/sdk";
import { Alert, Button, Field, Input, Overlay } from "@scalyns/ui";
import { useEffect, useState } from "react";

import { crmText as text } from "../../use-crm-locale";

interface SimulationStep { id: string; type: string; willRun: boolean; matched?: boolean; minutes?: number; fields?: string[]; title?: string; body?: string; recipient?: string | null; subject?: string | null; content?: string; text?: string; url?: string; stageId?: string; ruleId?: string; channelId?: string }

export function WorkflowSimulation(props: { flowId: string; onClose: () => void; workspaceId: string }) {
  const [query, setQuery] = useState(""); const [leads, setLeads] = useState<Array<{ id: string; title: string }>>([]); const [leadId, setLeadId] = useState("");
  const [result, setResult] = useState<{ conditionsMatched: boolean; steps: SimulationStep[] } | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController(); setLeads([]);
    if (query.trim().length < 2) return () => controller.abort();
    const timer = window.setTimeout(() => {
      void fetchJson(`/leads?limit=10&page=1&search=${encodeURIComponent(query.trim())}`, { signal: controller.signal, workspaceId: props.workspaceId }).then(async (response) => {
        if (!response.ok || controller.signal.aborted) return;
        const payload = await response.json() as { leads?: Array<{ id: string; title: string }> };
        if (!controller.signal.aborted) setLeads(payload.leads ?? []);
      }).catch(() => undefined);
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [props.workspaceId, query]);
  async function simulate() {
    if (!leadId || busy) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetchJson(`/automations/${props.flowId}/simulate`, { body: { leadId }, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message ?? "automation_simulation_failed");
      setResult(payload as { conditionsMatched: boolean; steps: SimulationStep[] });
    } catch (failure) { setError(failure instanceof Error ? failure.message : "automation_simulation_failed"); }
    finally { setBusy(false); }
  }
  return <Overlay open onClose={props.onClose} title={text("Simulate workflow", "Simular workflow")} description={text("No CRM changes, messages or external calls are made.", "Nenhuma alteração no CRM, mensagem ou chamada externa é feita.")} size="md">
    <div className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field label={text("Find a lead", "Buscar lead")} description={text("Type at least two characters. Simulation uses the lead's current data.", "Digite pelo menos dois caracteres. A simulação usa os dados atuais do lead.")}><Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></Field>
      {leads.length ? <Field label={text("Lead", "Lead")}><select className="w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={leadId} onChange={(event) => setLeadId(event.target.value)}><option value="">{text("Select", "Selecione")}</option>{leads.map((lead) => <option key={lead.id} value={lead.id}>{lead.title}</option>)}</select></Field> : null}
      <Button disabled={busy || !leadId} onClick={() => void simulate()} variant="primary">{busy ? text("Simulating…", "Simulando…") : text("Run simulation", "Executar simulação")}</Button>
      {result ? <div className="space-y-2">
        <Alert tone={result.conditionsMatched ? "success" : "warning"}>{result.conditionsMatched ? text("The top-level conditions match.", "As condições principais correspondem.") : text("The top-level conditions do not match; the workflow would be skipped.", "As condições principais não correspondem; o workflow seria ignorado.")}</Alert>
        <ol className="space-y-2">{result.steps.map((step, index) => <li className={`rounded-lg border p-3 text-sm ${step.willRun ? "border-surface-border" : "border-dashed border-surface-border opacity-60"}`} key={`${step.id}-${index}`}><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{index + 1}. {step.type}</span><span className="text-xs text-text-muted">{step.willRun ? text("would run", "executaria") : text("skipped", "ignorado")}</span></div>{step.type === "branch" ? <p className="mt-1 text-xs text-text-muted">{step.matched ? text("Then path", "Caminho então") : text("Else path", "Caminho senão")}</p> : null}{step.title ? <p className="mt-1 whitespace-pre-wrap">{step.title}</p> : null}{step.content ? <p className="mt-1 whitespace-pre-wrap">{step.content}</p> : null}{step.text ? <p className="mt-1 whitespace-pre-wrap">{step.text}</p> : null}{step.body ? <p className="mt-1 whitespace-pre-wrap">{step.body}</p> : null}{step.minutes ? <p className="mt-1 text-xs text-text-muted">{text("Wait", "Espera")}: {step.minutes} min</p> : null}{step.recipient ? <p className="mt-1 text-xs text-text-muted">{text("Recipient", "Destinatário")}: {step.recipient}</p> : null}{step.url ? <p className="mt-1 break-all text-xs text-text-muted">{step.url}</p> : null}</li>)}</ol>
      </div> : null}
    </div>
  </Overlay>;
}
