import { fetchJson, t } from "@scalyns/sdk";
import { MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from "react";

type FlowStatus = "active" | "archived" | "draft" | "paused";
type NodeKind = "trigger" | "action" | "condition" | "wait";
type AutomationModule = "pipeline" | "contacts" | "activities" | "email" | "webhooks" | "system";
type EditorMode = "list" | "builder";

interface AutomationFlow {
  actions: AutomationAction[];
  conditions: AutomationCondition[];
  createdAt: string;
  description?: string | null;
  id: string;
  name: string;
  status: FlowStatus;
  triggerConfig: Record<string, unknown>;
  triggerType: string;
  updatedAt?: string;
}

interface AutomationAction { config: Record<string, unknown>; module: AutomationModule; type: string }
interface AutomationCondition { field: string; operator: string; value?: unknown }
interface WorkflowNode { config: Record<string, unknown>; id: string; kind: NodeKind; label: string; module: AutomationModule; type: string; x: number; y: number }
interface WorkflowEdge { from: string; id: string; to: string }
interface WorkflowGraph { edges: WorkflowEdge[]; nodes: WorkflowNode[] }
interface NodeDefinition { description: string; kind: NodeKind; module: AutomationModule; title: string; type: string; soon?: boolean }
interface CatalogOption { label: string; value: string }
interface WorkflowCatalog { activityTypes: CatalogOption[]; emailAccounts: CatalogOption[]; emailTemplates: CatalogOption[]; leadTags: CatalogOption[]; memberships: CatalogOption[]; pipelines: CatalogOption[]; stages: Array<CatalogOption & { pipelineId: string }> }

const nodeLibrary: NodeDefinition[] = [
  { kind: "trigger", module: "pipeline", title: "Novo lead", type: "lead.created", description: "Quando um card entra no pipeline." },
  { kind: "trigger", module: "pipeline", title: "Mudança de etapa", type: "lead.moved", description: "Quando um card muda de etapa ou status." },
  { kind: "trigger", module: "pipeline", title: "Lead ganho", type: "lead.won", description: "Quando uma oportunidade é ganha." },
  { kind: "trigger", module: "contacts", title: "Contato criado", type: "contact.created", description: "Quando uma pessoa ou organização é criada." },
  { kind: "trigger", module: "activities", title: "Atividade concluída", type: "activity.completed", description: "Quando uma tarefa, call ou reunião é finalizada." },
  { kind: "trigger", module: "system", title: "Evento via API", type: "api.event_received", description: "Recebe eventos externos para iniciar fluxos." },
  { kind: "action", module: "pipeline", title: "Mover lead", type: "move_lead", description: "Move o card para outra etapa ou pipeline." },
  { kind: "action", module: "pipeline", title: "Adicionar tag", type: "add_lead_tag", description: "Adiciona uma tag ao lead/card." },
  { kind: "action", module: "contacts", title: "Atualizar contato", type: "update_contact", description: "Atualiza campos de pessoa ou organização." },
  { kind: "action", module: "activities", title: "Criar tarefa", type: "create_activity", description: "Cria uma tarefa interna para o time." },
  { kind: "action", module: "webhooks", title: "Chamar webhook", type: "call_webhook", description: "Envia dados para n8n, Make, Zapier ou API própria." },
  { kind: "action", module: "email", title: "Enviar e-mail", type: "send_email", description: "Envia um template ou mensagem para o contato principal do lead." },
  { kind: "condition", module: "pipeline", title: "If / Else", type: "if_else", description: "Divide o fluxo por campo, etapa, origem ou score." },
  { kind: "condition", module: "email", title: "Abriu e-mail?", type: "email_opened", description: "Condição futura para campanhas." , soon: true },
  { kind: "wait", module: "system", title: "Aguardar tempo", type: "wait_duration", description: "Espera minutos, horas ou dias antes de continuar." },
  { kind: "wait", module: "system", title: "Esperar condição", type: "wait_until", description: "Espera até uma condição acontecer." },
];

const starterTemplates: Array<{ description: string; graph: WorkflowGraph; title: string }> = [
  { title: "Pipeline: qualificado para proposta", description: "Quando um lead chegar em uma etapa, mover para outra etapa e criar follow-up.", graph: linearGraph(["lead.moved", "move_lead", "create_activity"]) },
  { title: "Venda ganha: webhook", description: "Quando um lead for ganho, chamar um webhook externo.", graph: linearGraph(["lead.won", "call_webhook"]) },
  { title: "Novo contato: enriquecer", description: "Quando um contato for criado, atualizar campo e criar tarefa.", graph: linearGraph(["contact.created", "update_contact", "create_activity"]) },
];

const moduleStyles: Record<AutomationModule, string> = {
  activities: "border-amber-200 bg-amber-50 text-amber-700",
  contacts: "border-emerald-200 bg-emerald-50 text-emerald-700",
  email: "border-purple-200 bg-purple-50 text-purple-700",
  pipeline: "border-blue-200 bg-blue-50 text-blue-700",
  system: "border-slate-200 bg-slate-100 text-slate-700",
  webhooks: "border-rose-200 bg-rose-50 text-rose-700",
};

const kindStyles: Record<NodeKind, string> = {
  action: "border-blue-200 bg-white",
  condition: "border-amber-200 bg-amber-50",
  trigger: "border-emerald-200 bg-emerald-50",
  wait: "border-slate-200 bg-slate-50",
};

const defaultGraph: WorkflowGraph = { nodes: [nodeFrom("lead.moved", 160, 180)], edges: [] };

export function AutomationsPage(props: { workspaceId: string }) {
  const [mode, setMode] = useState<EditorMode>("list");
  const [automations, setAutomations] = useState<AutomationFlow[]>([]);
  const [catalog, setCatalog] = useState<WorkflowCatalog>({ activityTypes: [], emailAccounts: [], emailTemplates: [], leadTags: [], memberships: [], pipelines: [], stages: [] });
  const [currentFlow, setCurrentFlow] = useState<AutomationFlow | null>(null);
  const [workflowName, setWorkflowName] = useState("Novo Workflow");
  const [workflowDescription, setWorkflowDescription] = useState("");
  const [workflowStatus, setWorkflowStatus] = useState<FlowStatus>("draft");
  const [graph, setGraph] = useState<WorkflowGraph>(defaultGraph);
  const [selectedNodeId, setSelectedNodeId] = useState(defaultGraph.nodes[0]?.id ?? "");
  const [connectingFrom, setConnectingFrom] = useState("");
  const [draggingNodeId, setDraggingNodeId] = useState("");
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [panning, setPanning] = useState(false);
  const [lastPointer, setLastPointer] = useState({ x: 0, y: 0 });
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLDivElement>(null);

  useEffect(() => { void loadAutomations(); }, [props.workspaceId]);

  async function loadAutomations() {
    setLoading(true);
    setError("");
    try {
      const response = await fetchJson("/automations", { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(payload));
      setAutomations(payload.automations ?? []);
      await loadCatalog();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }

  async function loadCatalog() {
    const [pipelineResponse, membershipResponse, activityTypeResponse, tagResponse, emailAccountsResponse, emailTemplatesResponse] = await Promise.all([
      fetchJson("/pipelines", { workspaceId: props.workspaceId }),
      fetchJson("/memberships", { workspaceId: props.workspaceId }),
      fetchJson("/activity-types", { workspaceId: props.workspaceId }),
      fetchJson("/leads/tags", { workspaceId: props.workspaceId }),
      fetchJson("/email/accounts", { workspaceId: props.workspaceId }),
      fetchJson("/email/templates", { workspaceId: props.workspaceId }),
    ]);
    const [pipelinePayload, membershipPayload, activityTypePayload, tagPayload, emailAccountsPayload, emailTemplatesPayload] = await Promise.all([
      pipelineResponse.json(),
      membershipResponse.json(),
      activityTypeResponse.json(),
      tagResponse.json(),
      emailAccountsResponse.json(),
      emailTemplatesResponse.json(),
    ]);
    const pipelines = (pipelinePayload.pipelines ?? []).map((pipeline: { id: string; name: string }) => ({ label: pipeline.name, value: pipeline.id }));
    const stageResults = await Promise.all(pipelines.map(async (pipeline: CatalogOption) => {
      const response = await fetchJson(`/pipelines/${pipeline.value}/stages`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      return (payload.stages ?? []).map((stage: { id: string; name: string; pipelineId: string }) => ({ label: `${pipeline.label} / ${stage.name}`, pipelineId: stage.pipelineId, value: stage.id }));
    }));
    setCatalog({
      activityTypes: (activityTypePayload.activityTypes ?? []).map((item: { key: string; label: string }) => ({ label: item.label, value: item.key })),
      emailAccounts: (emailAccountsPayload.accounts ?? []).map((account: { displayName?: string; email: string; id: string; type: string }) => ({ label: `${account.displayName || account.email} (${account.type})`, value: account.id })),
      emailTemplates: (emailTemplatesPayload.templates ?? []).map((template: { id: string; name: string; subject: string }) => ({ label: `${template.name} — ${template.subject}`, value: template.id })),
      leadTags: (tagPayload.tags ?? []).map((item: { name?: string; tag?: string } | string) => typeof item === "string" ? { label: item, value: item } : { label: item.name ?? item.tag ?? "", value: item.name ?? item.tag ?? "" }).filter((item: CatalogOption) => item.value),
      memberships: (membershipPayload.memberships ?? []).map((item: { membership: { id: string }; user?: { email?: string; name?: string } }) => ({ label: item.user?.name ?? item.user?.email ?? item.membership.id, value: item.membership.id })),
      pipelines,
      stages: stageResults.flat(),
    });
  }

  function createWorkflow(template?: WorkflowGraph) {
    const nextGraph = cloneGraph(template ?? defaultGraph);
    setCurrentFlow(null);
    setWorkflowName("Novo Workflow");
    setWorkflowDescription("");
    setWorkflowStatus("draft");
    setGraph(nextGraph);
    setSelectedNodeId(nextGraph.nodes[0]?.id ?? "");
    setValidationErrors([]);
    setMode("builder");
  }

  function openWorkflow(flow: AutomationFlow) {
    const flowGraph = graphFromFlow(flow);
    setCurrentFlow(flow);
    setWorkflowName(flow.name);
    setWorkflowDescription(flow.description ?? "");
    setWorkflowStatus(flow.status === "archived" ? "draft" : flow.status);
    setGraph(flowGraph);
    setSelectedNodeId(flowGraph.nodes[0]?.id ?? "");
    setValidationErrors([]);
    setMode("builder");
  }

  async function duplicateWorkflow(flow: AutomationFlow) {
    const response = await fetchJson("/automations", {
      body: flowPayload(`${flow.name} (copy)`, flow.description ?? "", "draft", graphFromFlow(flow)),
      csrf: true,
      method: "POST",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) setError(getApiErrorMessage(await response.json()));
    await loadAutomations();
  }

  async function removeWorkflow(flow: AutomationFlow) {
    if (!confirm("Excluir este workflow?")) return;
    const response = await fetchJson(`/automations/${flow.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    if (!response.ok) setError(getApiErrorMessage(await response.json()));
    await loadAutomations();
  }

  async function setWorkflowActive(flow: AutomationFlow, active: boolean) {
    const errors = validateGraph(graphFromFlow(flow));
    if (active && errors.length) {
      setError(errors.join(" "));
      return;
    }
    const response = await fetchJson(`/automations/${flow.id}/${active ? "activate" : "pause"}`, { csrf: true, method: "POST", workspaceId: props.workspaceId });
    if (!response.ok) setError(getApiErrorMessage(await response.json()));
    await loadAutomations();
  }

  async function saveWorkflow(nextStatus = workflowStatus) {
    const errors = validateGraph(graph);
    setValidationErrors(errors);
    if (nextStatus === "active" && errors.length) return;
    setSaving(true);
    const body = flowPayload(workflowName, workflowDescription, nextStatus, graph);
    const response = await fetchJson(currentFlow ? `/automations/${currentFlow.id}` : "/automations", {
      body,
      csrf: true,
      method: currentFlow ? "PATCH" : "POST",
      workspaceId: props.workspaceId,
    });
    const payload = await response.json();
    setSaving(false);
    if (!response.ok) {
      setError(getApiErrorMessage(payload));
      return;
    }
    const saved = payload.automation as AutomationFlow;
    setCurrentFlow(saved);
    setWorkflowStatus(saved.status === "archived" ? "draft" : saved.status);
    await loadAutomations();
  }

  function addNode(definition: NodeDefinition) {
    if (definition.soon) return;
    const nextNode = nodeFrom(definition.type, 220 + graph.nodes.length * 40, 220 + graph.nodes.length * 30);
    setGraph((current) => ({ ...current, nodes: [...current.nodes, nextNode] }));
    setSelectedNodeId(nextNode.id);
  }

  function updateNode(patch: Partial<WorkflowNode>) {
    setGraph((current) => ({ ...current, nodes: current.nodes.map((node) => node.id === selectedNodeId ? { ...node, ...patch } : node) }));
  }

  function updateNodeConfig(key: string, value: string) {
    setGraph((current) => ({ ...current, nodes: current.nodes.map((node) => node.id === selectedNodeId ? { ...node, config: { ...node.config, [key]: value } } : node) }));
  }

  function deleteNode(nodeId: string) {
    setGraph((current) => ({ nodes: current.nodes.filter((node) => node.id !== nodeId), edges: current.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId) }));
    setSelectedNodeId((current) => current === nodeId ? "" : current);
  }

  function connectTo(nodeId: string) {
    if (!connectingFrom || connectingFrom === nodeId) {
      setConnectingFrom(nodeId);
      return;
    }
    const exists = graph.edges.some((edge) => edge.from === connectingFrom && edge.to === nodeId);
    if (!exists) setGraph((current) => ({ ...current, edges: [...current.edges, { id: `edge-${Date.now()}`, from: connectingFrom, to: nodeId }] }));
    setConnectingFrom("");
  }

  function canvasPoint(event: ReactMouseEvent) {
    const rect = canvasRef.current?.getBoundingClientRect();
    return { x: ((event.clientX - (rect?.left ?? 0)) - pan.x) / zoom, y: ((event.clientY - (rect?.top ?? 0)) - pan.y) / zoom };
  }

  function handleCanvasMove(event: ReactMouseEvent<HTMLDivElement>) {
    if (draggingNodeId) {
      const point = canvasPoint(event);
      setGraph((current) => ({ ...current, nodes: current.nodes.map((node) => node.id === draggingNodeId ? { ...node, x: point.x - 110, y: point.y - 34 } : node) }));
      return;
    }
    if (panning) {
      setPan((current) => ({ x: current.x + event.clientX - lastPointer.x, y: current.y + event.clientY - lastPointer.y }));
      setLastPointer({ x: event.clientX, y: event.clientY });
    }
  }

  const selectedNode = graph.nodes.find((node) => node.id === selectedNodeId);
  const activeCount = automations.filter((flow) => flow.status === "active").length;

  if (loading) return <div className="flex items-center justify-center py-20 text-sm text-slate-500">{t("common.loading")}</div>;
  if (mode === "builder") return <WorkflowBuilder action={{ addNode, connectTo, deleteNode, handleCanvasMove, saveWorkflow, setMode, setPanning, setWorkflowActive: setWorkflowStatus, updateNode, updateNodeConfig }} canvasRef={canvasRef} catalog={catalog} connectingFrom={connectingFrom} currentFlow={currentFlow} draggingNodeId={draggingNodeId} error={error} graph={graph} lastPointer={lastPointer} pan={pan} saving={saving} selectedNode={selectedNode} selectedNodeId={selectedNodeId} setDraggingNodeId={setDraggingNodeId} setLastPointer={setLastPointer} setPan={setPan} setSelectedNodeId={setSelectedNodeId} setWorkflowDescription={setWorkflowDescription} setWorkflowName={setWorkflowName} setZoom={setZoom} validationErrors={validationErrors} workflowDescription={workflowDescription} workflowName={workflowName} workflowStatus={workflowStatus} zoom={zoom} />;

  return (
    <div className="space-y-6">
      <section className="rounded-[28px] border border-surface-border bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-400">Automation / Workflows</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Workflows</h2>
            <p className="mt-2 max-w-3xl text-sm text-slate-500">Crie automações visuais para pipeline, leads, contatos, campanhas e tarefas internas em um builder visual simples e integrado ao CRM.</p>
          </div>
          <button className="rounded-2xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800" type="button" onClick={() => createWorkflow()}>
            Criar Workflow
          </button>
        </div>
        <div className="mt-6 grid gap-3 md:grid-cols-4">
          <SummaryCard label="Workflows" value={automations.length} />
          <SummaryCard label="Ativos" value={activeCount} />
          <SummaryCard label="Pausados" value={automations.filter((flow) => flow.status === "paused").length} />
          <SummaryCard label="Contatos ativos" value="0" />
        </div>
      </section>

      {error ? <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div> : null}

      {automations.length === 0 ? (
        <section className="grid gap-5 lg:grid-cols-[1fr_420px]">
          <div className="rounded-[28px] border border-dashed border-slate-300 bg-white p-10 text-center shadow-sm">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-slate-950 text-2xl text-white">↯</div>
            <h3 className="mt-5 text-2xl font-semibold text-slate-950">Nenhum workflow criado ainda</h3>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-500">Comece do zero ou use um template para montar o fluxo visual no canvas.</p>
            <button className="mt-6 rounded-2xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white" type="button" onClick={() => createWorkflow()}>Criar Workflow</button>
          </div>
          <TemplatePanel onUse={(graph) => createWorkflow(graph)} />
        </section>
      ) : (
        <section className="grid gap-5 xl:grid-cols-[1fr_360px]">
          <div className="overflow-hidden rounded-[24px] border border-surface-border bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-surface-border px-5 py-4">
              <h3 className="font-semibold text-slate-950">Workflows existentes</h3>
              <button className="rounded-xl border border-surface-border px-3 py-2 text-sm text-slate-600" type="button" onClick={() => void loadAutomations()}>{t("common.refresh")}</button>
            </div>
            <div className="divide-y divide-slate-100">
              {automations.map((flow) => <WorkflowRow flow={flow} key={flow.id} onDelete={() => void removeWorkflow(flow)} onDuplicate={() => void duplicateWorkflow(flow)} onEdit={() => openWorkflow(flow)} onToggle={() => void setWorkflowActive(flow, flow.status !== "active")} />)}
            </div>
          </div>
          <TemplatePanel onUse={(graph) => createWorkflow(graph)} />
        </section>
      )}
    </div>
  );
}

function WorkflowBuilder(props: {
  action: {
    addNode: (definition: NodeDefinition) => void;
    connectTo: (nodeId: string) => void;
    deleteNode: (nodeId: string) => void;
    handleCanvasMove: (event: ReactMouseEvent<HTMLDivElement>) => void;
    saveWorkflow: (status?: FlowStatus) => Promise<void>;
    setMode: (mode: EditorMode) => void;
    setPanning: (value: boolean) => void;
    setWorkflowActive: (status: FlowStatus) => void;
    updateNode: (patch: Partial<WorkflowNode>) => void;
    updateNodeConfig: (key: string, value: string) => void;
  };
  canvasRef: React.RefObject<HTMLDivElement | null>;
  catalog: WorkflowCatalog;
  connectingFrom: string;
  currentFlow: AutomationFlow | null;
  draggingNodeId: string;
  error: string;
  graph: WorkflowGraph;
  lastPointer: { x: number; y: number };
  pan: { x: number; y: number };
  saving: boolean;
  selectedNode?: WorkflowNode;
  selectedNodeId: string;
  setDraggingNodeId: (id: string) => void;
  setLastPointer: (point: { x: number; y: number }) => void;
  setPan: (point: { x: number; y: number }) => void;
  setSelectedNodeId: (id: string) => void;
  setWorkflowDescription: (value: string) => void;
  setWorkflowName: (value: string) => void;
  setZoom: (value: number | ((current: number) => number)) => void;
  validationErrors: string[];
  workflowDescription: string;
  workflowName: string;
  workflowStatus: FlowStatus;
  zoom: number;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-slate-100">
      <header className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button className="rounded-xl border border-surface-border px-3 py-2 text-sm text-slate-600" type="button" onClick={() => props.action.setMode("list")}>Voltar</button>
          <div className="min-w-0">
            <input className="w-full min-w-[280px] bg-transparent text-lg font-semibold text-slate-950 outline-none" value={props.workflowName} onChange={(event) => props.setWorkflowName(event.target.value)} />
            <input className="w-full min-w-[420px] bg-transparent text-xs text-slate-500 outline-none" placeholder="Descrição do workflow" value={props.workflowDescription} onChange={(event) => props.setWorkflowDescription(event.target.value)} />
          </div>
          <StatusBadge status={props.workflowStatus} />
        </div>
        <div className="flex items-center gap-2">
          <button className="rounded-xl border border-surface-border px-4 py-2 text-sm text-slate-600" type="button" onClick={() => props.setZoom((current) => Math.max(0.5, Number((current - 0.1).toFixed(2))))}>-</button>
          <span className="w-14 text-center text-xs text-slate-500">{Math.round(props.zoom * 100)}%</span>
          <button className="rounded-xl border border-surface-border px-4 py-2 text-sm text-slate-600" type="button" onClick={() => props.setZoom((current) => Math.min(1.6, Number((current + 0.1).toFixed(2))))}>+</button>
          <button className="rounded-xl border border-surface-border px-4 py-2 text-sm text-slate-600" type="button" onClick={() => { props.setPan({ x: 80, y: 80 }); props.setZoom(1); }}>Fit view</button>
          <button className="rounded-xl border border-surface-border px-4 py-2 text-sm text-slate-600" type="button" onClick={() => props.action.saveWorkflow("draft")}>{props.saving ? "Salvando..." : "Salvar rascunho"}</button>
          <button className="rounded-xl border border-surface-border px-4 py-2 text-sm text-slate-600" type="button" onClick={() => alert("Teste de workflow será conectado ao motor de execução em etapa futura.")}>Testar</button>
          <button className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white" type="button" onClick={() => props.action.saveWorkflow("active")}>Ativar</button>
        </div>
      </header>

      {props.error ? <div className="border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-700">{props.error}</div> : null}
      {props.validationErrors.length ? <div className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-sm text-amber-800">{props.validationErrors.join(" ")}</div> : null}

      <div className="grid min-h-0 flex-1 grid-cols-[280px_minmax(0,1fr)_340px]">
        <aside className="overflow-auto border-r border-slate-200 bg-white p-4">
          <h3 className="font-semibold text-slate-950">Adicionar nós</h3>
          <p className="mt-1 text-xs leading-5 text-slate-500">Clique para adicionar ao canvas. Depois conecte usando o botão Conectar no card.</p>
          {(["trigger", "action", "condition", "wait"] as NodeKind[]).map((kind) => <NodeLibrarySection kind={kind} key={kind} onAdd={props.action.addNode} />)}
        </aside>

        <main
          className="relative overflow-hidden bg-slate-950/5"
          ref={props.canvasRef}
          onMouseDown={(event) => { if (event.target === props.canvasRef.current) { props.action.setPanning(true); props.setLastPointer({ x: event.clientX, y: event.clientY }); } }}
          onMouseMove={props.action.handleCanvasMove}
          onMouseUp={() => { props.setDraggingNodeId(""); props.action.setPanning(false); }}
          onMouseLeave={() => { props.setDraggingNodeId(""); props.action.setPanning(false); }}
          onWheel={(event) => { event.preventDefault(); props.setZoom((current) => Math.max(0.45, Math.min(1.8, Number((current + (event.deltaY < 0 ? 0.08 : -0.08)).toFixed(2))))); }}
        >
          <div className="absolute inset-0 opacity-80" style={{ backgroundImage: "linear-gradient(#cbd5e1 1px, transparent 1px), linear-gradient(90deg, #cbd5e1 1px, transparent 1px)", backgroundSize: `${24 * props.zoom}px ${24 * props.zoom}px`, backgroundPosition: `${props.pan.x}px ${props.pan.y}px` }} />
          <div className="absolute left-4 top-4 z-20 rounded-2xl border border-slate-200 bg-white/90 px-4 py-2 text-xs text-slate-500 shadow-sm backdrop-blur">Arraste o fundo para mover o quadro. Use scroll para zoom. Clique na saída de um nó e na entrada de outro para conectar.</div>
          <div className="absolute origin-top-left" style={{ transform: `translate(${props.pan.x}px, ${props.pan.y}px) scale(${props.zoom})`, width: 2200, height: 1400 }}>
            <svg className="absolute inset-0 h-full w-full overflow-visible">
              <defs>
                <marker id="arrow" markerHeight="8" markerWidth="8" orient="auto" refX="7" refY="4">
                  <path d="M 0 0 L 8 4 L 0 8 z" fill="#0f172a" />
                </marker>
              </defs>
              {props.graph.edges.map((edge) => <WorkflowEdgeLine edge={edge} key={edge.id} nodes={props.graph.nodes} />)}
            </svg>
            {props.graph.nodes.map((node) => <WorkflowNodeCard connecting={props.connectingFrom === node.id} key={node.id} node={node} selected={props.selectedNodeId === node.id} onConnect={() => props.action.connectTo(node.id)} onDelete={() => props.action.deleteNode(node.id)} onMouseDown={(event) => { event.stopPropagation(); props.setSelectedNodeId(node.id); props.setDraggingNodeId(node.id); }} onSelect={() => props.setSelectedNodeId(node.id)} />)}
          </div>
        </main>

        <aside className="overflow-auto border-l border-slate-200 bg-white p-4">
          <h3 className="font-semibold text-slate-950">Configuração</h3>
          {props.selectedNode ? <NodeInspector catalog={props.catalog} node={props.selectedNode} onConfig={props.action.updateNodeConfig} onUpdate={props.action.updateNode} /> : <div className="mt-4 rounded-2xl border border-dashed border-slate-200 p-6 text-sm text-slate-500">Selecione um nó para editar suas configurações.</div>}
        </aside>
      </div>
    </div>
  );
}

function NodeLibrarySection(props: { kind: NodeKind; onAdd: (definition: NodeDefinition) => void }) {
  const items = nodeLibrary.filter((node) => node.kind === props.kind);
  return <section className="mt-5"><h4 className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">{kindLabel(props.kind)}</h4><div className="space-y-2">{items.map((item) => <button className="w-full rounded-2xl border border-surface-border bg-white p-3 text-left transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50" disabled={item.soon} key={item.type} type="button" onClick={() => props.onAdd(item)}><div className="flex items-center gap-2"><ModuleBadge module={item.module} /><span className="text-sm font-medium text-slate-900">{item.title}</span></div><p className="mt-1 text-xs leading-5 text-slate-500">{item.description}</p></button>)}</div></section>;
}

function WorkflowNodeCard(props: { connecting: boolean; node: WorkflowNode; onConnect: () => void; onDelete: () => void; onMouseDown: (event: ReactMouseEvent) => void; onSelect: () => void; selected: boolean }) {
  return <article className={`absolute w-[240px] rounded-3xl border p-4 shadow-lg ${kindStyles[props.node.kind]} ${props.selected ? "ring-2 ring-slate-950" : ""} ${props.connecting ? "ring-2 ring-blue-500" : ""}`} style={{ left: props.node.x, top: props.node.y }} onClick={(event) => { event.stopPropagation(); props.onSelect(); }}><button aria-label="Entrada" className="absolute -left-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full border-2 border-white bg-slate-900 shadow" type="button" onClick={(event) => { event.stopPropagation(); props.onConnect(); }} /><button aria-label="Saída" className="absolute -right-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full border-2 border-white bg-blue-600 shadow" type="button" onClick={(event) => { event.stopPropagation(); props.onConnect(); }} /><div className="cursor-move" onMouseDown={props.onMouseDown}><div className="flex items-center justify-between gap-2"><ModuleBadge module={props.node.module} /><span className="text-[11px] uppercase tracking-[0.14em] text-slate-400">{kindLabel(props.node.kind)}</span></div><h4 className="mt-3 font-semibold text-slate-950">{props.node.label}</h4><p className="mt-1 truncate text-xs text-slate-500">{props.node.type}</p></div><div className="mt-4 flex gap-2"><button className="rounded-lg bg-slate-950 px-3 py-1.5 text-xs font-medium text-white" type="button" onClick={(event) => { event.stopPropagation(); props.onConnect(); }}>{props.connecting ? "Escolher destino" : "Conectar"}</button><button className="rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-600" type="button" onClick={(event) => { event.stopPropagation(); props.onDelete(); }}>Excluir</button></div></article>;
}

function WorkflowEdgeLine(props: { edge: WorkflowEdge; nodes: WorkflowNode[] }) {
  const from = props.nodes.find((node) => node.id === props.edge.from);
  const to = props.nodes.find((node) => node.id === props.edge.to);
  if (!from || !to) return null;
  const x1 = from.x + 240;
  const y1 = from.y + 72;
  const x2 = to.x;
  const y2 = to.y + 72;
  const mid = Math.max(80, Math.abs(x2 - x1) / 2);
  return <path d={`M ${x1} ${y1} C ${x1 + mid} ${y1}, ${x2 - mid} ${y2}, ${x2} ${y2}`} fill="none" markerEnd="url(#arrow)" stroke="#0f172a" strokeWidth="2" />;
}

function NodeInspector(props: { catalog: WorkflowCatalog; node: WorkflowNode; onConfig: (key: string, value: string) => void; onUpdate: (patch: Partial<WorkflowNode>) => void }) {
  return <div className="mt-4 space-y-4"><label className="block text-sm"><span className="font-medium text-slate-700">Nome do nó</span><input className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2" value={props.node.label} onChange={(event) => props.onUpdate({ label: event.target.value })} /></label><div className="rounded-2xl border border-surface-border bg-slate-50 p-3 text-sm"><ModuleBadge module={props.node.module} /><div className="mt-2 text-xs text-slate-500">Tipo: {props.node.type}</div></div><ConfigFields catalog={props.catalog} node={props.node} onConfig={props.onConfig} /></div>;
}

function ConfigFields(props: { catalog: WorkflowCatalog; node: WorkflowNode; onConfig: (key: string, value: string) => void }) {
  const selectedPipeline = String(props.node.config.pipelineId ?? props.node.config.targetPipelineId ?? "");
  const stageOptions = selectedPipeline ? props.catalog.stages.filter((stage) => stage.pipelineId === selectedPipeline) : props.catalog.stages;
  if (props.node.type === "lead.moved") return <><ConfigSelect label="Pipeline" name="pipelineId" node={props.node} onConfig={props.onConfig} options={props.catalog.pipelines} /><ConfigSelect label="Quando chegar na etapa" name="toStageId" node={props.node} onConfig={props.onConfig} options={stageOptions} /><ConfigSelect label="Etapa anterior opcional" name="fromStageId" node={props.node} onConfig={props.onConfig} options={stageOptions} optional /></>;
  if (props.node.type === "move_lead") return <><ConfigSelect label="Pipeline destino" name="targetPipelineId" node={props.node} onConfig={(key, value) => { props.onConfig(key, value); props.onConfig("stageId", ""); }} options={props.catalog.pipelines} /><ConfigSelect label="Etapa destino" name="stageId" node={props.node} onConfig={props.onConfig} options={stageOptions} /></>;
  if (props.node.type === "call_webhook") return <><ConfigInput label="Webhook URL" name="url" node={props.node} onConfig={props.onConfig} /><ConfigInput label="Secret" name="secret" node={props.node} onConfig={props.onConfig} /></>;
  if (props.node.type === "send_email") return <><ConfigSelect label="Conta de envio" name="accountId" node={props.node} onConfig={props.onConfig} options={props.catalog.emailAccounts} /><ConfigSelect label="Template" name="templateId" node={props.node} onConfig={props.onConfig} options={props.catalog.emailTemplates} optional /><ConfigInput label="Assunto alternativo" name="subject" node={props.node} onConfig={props.onConfig} /><ConfigInput label="Texto alternativo" name="textBody" node={props.node} onConfig={props.onConfig} /><ConfigInput label="HTML alternativo" name="htmlBody" node={props.node} onConfig={props.onConfig} /></>;
  if (props.node.type === "create_activity") return <><ConfigSelect label="Tipo de atividade" name="activityType" node={props.node} onConfig={props.onConfig} options={props.catalog.activityTypes} /><ConfigSelect label="Responsável" name="ownerMembershipId" node={props.node} onConfig={props.onConfig} options={props.catalog.memberships} optional /><ConfigInput label="Título da tarefa" name="title" node={props.node} onConfig={props.onConfig} /><ConfigInput label="Prazo" name="dueIn" node={props.node} onConfig={props.onConfig} /></>;
  if (props.node.type === "add_lead_tag") return <ConfigSelect label="Tag" name="tag" node={props.node} onConfig={props.onConfig} options={props.catalog.leadTags} optional />;
  if (props.node.kind === "condition") return <><ConfigSelect label="Campo" name="field" node={props.node} onConfig={props.onConfig} options={[{ label: "Etapa do pipeline", value: "stageId" }, { label: "Pipeline", value: "pipelineId" }, { label: "Origem", value: "source" }, { label: "Tag", value: "tag" }, { label: "Score", value: "score" }]} /><ConfigSelect label="Operador" name="operator" node={props.node} onConfig={props.onConfig} options={[{ label: "Igual a", value: "equals" }, { label: "Diferente de", value: "not_equals" }, { label: "Contém", value: "contains" }, { label: "Existe", value: "exists" }, { label: "Maior que", value: "greater_than" }, { label: "Menor que", value: "less_than" }]} /><ConfigInput label="Valor" name="value" node={props.node} onConfig={props.onConfig} /></>;
  if (props.node.kind === "wait") return <><ConfigInput label="Duração" name="duration" node={props.node} onConfig={props.onConfig} /><ConfigInput label="Unidade" name="unit" node={props.node} onConfig={props.onConfig} /></>;
  return <><ConfigSelect label="Campo" name="field" node={props.node} onConfig={props.onConfig} options={[{ label: "Nome", value: "name" }, { label: "E-mail", value: "email" }, { label: "Telefone", value: "phone" }, { label: "Responsável", value: "ownerMembershipId" }, { label: "Origem", value: "source" }]} /><ConfigInput label="Valor" name="value" node={props.node} onConfig={props.onConfig} /></>;
}

function ConfigInput(props: { label: string; name: string; node: WorkflowNode; onConfig: (key: string, value: string) => void }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{props.label}</span><input className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2" value={String(props.node.config[props.name] ?? "")} onChange={(event) => props.onConfig(props.name, event.target.value)} /></label>; }
function ConfigSelect(props: { label: string; name: string; node: WorkflowNode; onConfig: (key: string, value: string) => void; optional?: boolean; options: CatalogOption[] }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{props.label}</span><select className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2" value={String(props.node.config[props.name] ?? "")} onChange={(event) => props.onConfig(props.name, event.target.value)}><option value="">{props.optional ? "Opcional" : "Selecione"}</option>{props.options.map((optionItem) => <option key={optionItem.value} value={optionItem.value}>{optionItem.label}</option>)}</select></label>; }
function WorkflowRow(props: { flow: AutomationFlow; onDelete: () => void; onDuplicate: () => void; onEdit: () => void; onToggle: () => void }) { const graph = graphFromFlow(props.flow); return <div className="grid gap-3 px-5 py-4 text-sm md:grid-cols-[minmax(0,1fr)_120px_120px_150px_240px] md:items-center"><div className="min-w-0"><button className="truncate text-left font-semibold text-slate-950 hover:underline" type="button" onClick={props.onEdit}>{props.flow.name}</button><p className="mt-1 truncate text-xs text-slate-500">{props.flow.description || "Sem descrição"}</p></div><StatusBadge status={props.flow.status} /><div className="text-slate-500">0 ativos</div><div className="text-xs text-slate-500">{formatDate(props.flow.updatedAt ?? props.flow.createdAt)}</div><div className="flex flex-wrap gap-2"><button className="rounded-lg border px-3 py-1.5 text-xs" type="button" onClick={props.onEdit}>Editar</button><button className="rounded-lg border px-3 py-1.5 text-xs" type="button" onClick={props.onDuplicate}>Duplicar</button><button className="rounded-lg border px-3 py-1.5 text-xs" type="button" onClick={props.onToggle}>{props.flow.status === "active" ? "Pausar" : "Ativar"}</button><button className="rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-600" type="button" onClick={props.onDelete}>Excluir</button></div><div className="hidden text-xs text-slate-400 md:col-span-5">{graph.nodes.length} nós · {graph.edges.length} conexões</div></div>; }
function TemplatePanel(props: { onUse: (graph: WorkflowGraph) => void }) { return <aside className="rounded-[24px] border border-surface-border bg-white p-5 shadow-sm"><h3 className="font-semibold text-slate-950">Começar com template</h3><p className="mt-1 text-sm text-slate-500">Modelos inspirados em CRM e gestão de projetos.</p><div className="mt-4 space-y-3">{starterTemplates.map((template) => <button className="w-full rounded-2xl border border-surface-border p-4 text-left transition hover:border-slate-300 hover:bg-slate-50" key={template.title} type="button" onClick={() => props.onUse(template.graph)}><div className="font-medium text-slate-950">{template.title}</div><p className="mt-1 text-xs leading-5 text-slate-500">{template.description}</p></button>)}</div></aside>; }
function SummaryCard(props: { label: string; value: number | string }) { return <div className="rounded-2xl border border-surface-border bg-slate-50 p-4"><div className="text-2xl font-semibold text-slate-950">{props.value}</div><div className="mt-1 text-xs font-medium uppercase tracking-[0.16em] text-slate-400">{props.label}</div></div>; }
function StatusBadge(props: { status: string }) { const styles: Record<string, string> = { active: "bg-emerald-100 text-emerald-700", draft: "bg-slate-100 text-slate-600", paused: "bg-amber-100 text-amber-700" }; return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${styles[props.status] ?? "bg-slate-100 text-slate-600"}`}>{props.status}</span>; }
function ModuleBadge(props: { module: AutomationModule }) { return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${moduleStyles[props.module]}`}>{moduleLabel(props.module)}</span>; }

function flowPayload(name: string, description: string, status: FlowStatus, graph: WorkflowGraph) { const trigger = graph.nodes.find((node) => node.kind === "trigger"); const actions = graph.nodes.filter((node) => node.kind === "action").map((node) => ({ config: node.config, module: node.module, type: node.type })); const conditions = graph.nodes.filter((node) => node.kind === "condition").map((node) => ({ field: String(node.config.field ?? node.type), operator: String(node.config.operator ?? "exists"), value: node.config.value })); return { actions, conditions, description, name, status, triggerConfig: { graph }, triggerType: trigger?.type ?? "workflow.manual" }; }
function linearGraph(types: string[]): WorkflowGraph { const nodes = types.map((type, index) => nodeFrom(type, 120 + index * 320, 180)); return { nodes, edges: nodes.slice(1).map((node, index) => ({ id: `edge-template-${index}`, from: nodes[index]!.id, to: node.id })) }; }
function validateGraph(graph: WorkflowGraph) { const errors: string[] = []; if (!graph.nodes.some((node) => node.kind === "trigger")) errors.push("Adicione pelo menos um trigger."); if (graph.nodes.length > 1 && graph.edges.length === 0) errors.push("Conecte os nós antes de ativar."); const connected = new Set(graph.edges.flatMap((edge) => [edge.from, edge.to])); const disconnected = graph.nodes.filter((node) => graph.nodes.length > 1 && !connected.has(node.id)); if (disconnected.length) errors.push(`Existem ${disconnected.length} nós desconectados.`); for (const node of graph.nodes) { if (node.type !== "send_email") continue; if (!node.config.accountId) errors.push("Configure a conta de envio no nó de e-mail."); if (!node.config.templateId && !node.config.subject) errors.push("Configure um template ou assunto alternativo no nó de e-mail."); if (!node.config.templateId && !node.config.textBody && !node.config.htmlBody) errors.push("Configure um template ou corpo alternativo no nó de e-mail."); } return errors; }
function graphFromFlow(flow: AutomationFlow): WorkflowGraph { const graph = (flow.triggerConfig?.graph ?? {}) as Partial<WorkflowGraph>; if (Array.isArray(graph.nodes) && Array.isArray(graph.edges)) return { nodes: graph.nodes, edges: graph.edges }; const nodes = [nodeFrom(flow.triggerType || "workflow.manual", 160, 180), ...flow.actions.map((action, index) => nodeFrom(action.type, 480 + index * 300, 180, action.config))]; return { nodes, edges: nodes.slice(1).map((node, index) => ({ id: `edge-${index}`, from: nodes[index]!.id, to: node.id })) }; }
function nodeFrom(type: string, x: number, y: number, config: Record<string, unknown> = {}): WorkflowNode { const definition = nodeLibrary.find((item) => item.type === type) ?? { description: type, kind: "action" as NodeKind, module: "system" as AutomationModule, title: type, type }; return { config, id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, kind: definition.kind, label: definition.title, module: definition.module, type: definition.type, x, y }; }
function cloneGraph(graph: WorkflowGraph): WorkflowGraph { const idMap = new Map<string, string>(); const nodes = graph.nodes.map((node) => { const id = `node-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`; idMap.set(node.id, id); return { ...node, config: { ...node.config }, id }; }); return { nodes, edges: graph.edges.flatMap((edge) => idMap.get(edge.from) && idMap.get(edge.to) ? [{ id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, from: idMap.get(edge.from)!, to: idMap.get(edge.to)! }] : []) }; }
function kindLabel(kind: NodeKind) { const labels: Record<NodeKind, string> = { action: "Ações", condition: "Condições", trigger: "Triggers", wait: "Esperas" }; return labels[kind]; }
function moduleLabel(module: AutomationModule) { const labels: Record<AutomationModule, string> = { activities: "Atividades", contacts: "Contatos", email: "E-mail", pipeline: "Pipeline", system: "Sistema", webhooks: "Webhooks" }; return labels[module]; }
function formatDate(value?: string) { return value ? new Date(value).toLocaleString() : "-"; }
function getApiErrorMessage(payload: unknown) { if (payload && typeof payload === "object" && "message" in payload) return String((payload as { message?: unknown }).message); if (payload && typeof payload === "object" && "error" in payload) return String((payload as { error?: unknown }).error); return t("error.request_failed"); }
