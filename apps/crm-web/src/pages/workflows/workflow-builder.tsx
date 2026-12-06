import { Badge, Button, Field, Input, Select, Textarea } from "@scalyns/ui";
import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { crmText as text } from "../../use-crm-locale";
import { WorkflowSimulation } from "./workflow-simulation";
import {
  actionStepTypes, newStep, stepTypeLabel, stepTypes, triggerTypeLabel, triggerTypes, validateDefinition,
  type ConditionOperator, type WorkflowActionStepType, type WorkflowConditions, type WorkflowDefinition, type WorkflowStep, type WorkflowStepType, type WorkflowTriggerType,
} from "./model";

export interface WorkflowOptions {
  aiRules: Array<{ id: string; name: string }>;
  channels: Array<{ id: string; label: string }>;
  emailAccounts: Array<{ id: string; label: string }>;
  emailTemplates: Array<{ id: string; name: string; subject: string }>;
  marketingSequences: Array<{ id: string; name: string; status: string }>;
  members: Array<{ email: string; id: string; name: string }>;
  pipelines: Array<{ id: string; name: string }>;
  slackConnections: Array<{ id: string; label: string }>;
  stages: Array<{ id: string; name: string; order: number; pipelineId: string; type: string }>;
}

export interface WorkflowDraft {
  definition: WorkflowDefinition;
  description: string;
  name: string;
  status: "active" | "draft" | "paused";
}

type Position = { x: number; y: number };

export function WorkflowBuilder(props: { busy: boolean; draft: WorkflowDraft; error: string; options: WorkflowOptions; onClose: () => void; onSave: (draft: WorkflowDraft, status: "active" | "draft") => void; flowId?: string; workspaceId: string }) {
  const [draft, setDraft] = useState<WorkflowDraft>(props.draft);
  const [mode, setMode] = useState<"guided" | "canvas">("guided");
  const [selectedStepId, setSelectedStepId] = useState<string | null>(draft.definition.steps[0]?.id ?? null);
  const [newType, setNewType] = useState<WorkflowStepType>("create_activity");
  const [positions, setPositions] = useState<Record<string, Position>>({ trigger: { x: 24, y: 128 } });
  const [localError, setLocalError] = useState("");
  const [simulateOpen, setSimulateOpen] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  function connectNode(id: string) {
    if (!connectFrom) { setConnectFrom(id); return; }
    if (connectFrom === id) { setConnectFrom(null); return; }
    const sourceId = connectFrom; setConnectFrom(null);
    const target = definition.steps.find((step) => step.id === id);
    if (!target) return;
    const remaining = definition.steps.filter((step) => step.id !== id);
    const sourceIndex = sourceId === "trigger" ? -1 : remaining.findIndex((step) => step.id === sourceId);
    remaining.splice(sourceIndex + 1, 0, target);
    updateDefinition({ steps: remaining });
  }
  const definition = draft.definition;
  const validation = validateDefinition(definition);
  const update = (patch: Partial<WorkflowDraft>) => setDraft({ ...draft, ...patch });
  const updateDefinition = (patch: Partial<WorkflowDefinition>) => update({ definition: { ...definition, ...patch } });
  const updateTrigger = (patch: Partial<WorkflowDefinition["trigger"]>) => updateDefinition({ trigger: { ...definition.trigger, ...patch } });
  const updateStep = (id: string, config: Record<string, unknown>) => updateDefinition({ steps: definition.steps.map((step) => step.id === id ? { ...step, config } : step) });
  const removeStep = (id: string) => { updateDefinition({ steps: definition.steps.filter((step) => step.id !== id) }); if (selectedStepId === id) setSelectedStepId(null); };
  const moveStep = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= definition.steps.length) return;
    const steps = [...definition.steps];
    const current = steps[index]!; steps[index] = steps[target]!; steps[target] = current;
    updateDefinition({ steps });
  };
  function addStep() {
    const step = newStep(newType);
    updateDefinition({ steps: [...definition.steps, step] });
    setSelectedStepId(step.id);
    setPositions((current) => ({ ...current, [step.id]: { x: 300 + (definition.steps.length) * 240, y: 128 } }));
  }
  function save(status: "active" | "draft") {
    setLocalError("");
    if (!draft.name.trim()) { setLocalError(text("Give the workflow a name.", "Dê um nome ao workflow.")); return; }
    if (status === "active" && validation.length) { setLocalError(validation.join(" ")); return; }
    props.onSave(draft, status);
  }
  const selectedStep = definition.steps.find((step) => step.id === selectedStepId) ?? null;
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3"><Button onClick={props.onClose} size="sm">← {text("Back", "Voltar")}</Button><Badge>{draft.status === "active" ? text("Active", "Ativa") : draft.status === "paused" ? text("Paused", "Pausada") : text("Draft", "Rascunho")}</Badge></div>
      <div className="flex flex-wrap gap-2"><Button disabled={props.busy || !props.flowId} onClick={() => setSimulateOpen(true)} size="sm">{text("Simulate", "Simular")}</Button><Button disabled={props.busy} onClick={() => save("draft")} size="sm">{text("Save draft", "Salvar rascunho")}</Button><Button disabled={props.busy} onClick={() => save("active")} size="sm" variant="primary">{text("Save and activate", "Salvar e ativar")}</Button></div>
    </div>
    {props.error ? <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-sm text-danger-foreground">{props.error}</div> : null}
    {localError ? <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-sm text-danger-foreground">{localError}</div> : null}

    <div className="grid gap-3 rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm md:grid-cols-2">
      <Field label={`${text("Workflow name", "Nome do workflow")} *`}><Input value={draft.name} onChange={(event) => update({ name: event.target.value })} /></Field>
      <Field label={text("Description", "Descrição")}><Input value={draft.description} onChange={(event) => update({ description: event.target.value })} /></Field>
    </div>

    <div className="flex w-fit items-center gap-1 rounded-xl border border-surface-border bg-surface-panel p-1">
      <button className={`rounded-lg px-4 py-2 text-sm font-medium ${mode === "guided" ? "bg-action text-white" : "text-text-muted"}`} type="button" onClick={() => setMode("guided")}>{text("Guided builder", "Construtor guiado")}</button>
      <button className={`rounded-lg px-4 py-2 text-sm font-medium ${mode === "canvas" ? "bg-action text-white" : "text-text-muted"}`} type="button" onClick={() => setMode("canvas")}>{text("Visual canvas", "Canvas visual")}</button>
    </div>

    {mode === "guided" ? <>
      <TriggerCard definition={definition} options={props.options} onChange={updateTrigger} />
      <section className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm"><Field label={text("Daily run limit", "Limite diário de execuções")} description={text("Shared by automatic events and the daily schedule. Manual runs are also counted.", "Compartilhado por eventos automáticos e pelo agendamento diário. Execuções manuais também contam.")}><Input type="number" min={1} max={5000} value={definition.limits?.dailyRuns ?? 200} onChange={(event) => updateDefinition({ limits: { dailyRuns: Math.max(1, Math.min(5000, Number(event.target.value) || 200)) } })} /></Field></section>
      <ConditionsCard definition={definition} onChange={(conditions) => updateDefinition({ conditions })} />
      <section className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-text-primary">{text("Steps", "Passos")}</h3><div className="flex gap-2"><Select aria-label={text("Step type", "Tipo de passo")} value={newType} onChange={(event) => setNewType(event.target.value as WorkflowStepType)}>{stepTypes.map((type) => <option key={type} value={type}>{stepTypeLabel(type)}</option>)}</Select><Button onClick={addStep} size="sm">+ {text("Add step", "Adicionar passo")}</Button></div></div>
        {definition.steps.length === 0 ? <p className="mt-3 rounded-xl border border-dashed border-surface-border p-4 text-center text-xs text-text-muted">{text("Add at least one step. Steps run in the order shown.", "Adicione pelo menos um passo. Os passos rodam na ordem exibida.")}</p> : <div className="mt-3 space-y-3">{definition.steps.map((step, index) => <div className="rounded-xl border border-surface-border bg-surface-canvas p-3" key={step.id}>
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold">{index + 1}. {stepTypeLabel(step.type)}</span><div className="flex gap-1.5"><Button disabled={index === 0} onClick={() => moveStep(index, -1)} size="sm">↑</Button><Button disabled={index === definition.steps.length - 1} onClick={() => moveStep(index, 1)} size="sm">↓</Button><Button onClick={() => removeStep(step.id)} size="sm" variant="dangerSecondary">{text("Remove", "Remover")}</Button></div></div>
          <StepConfigEditor options={props.options} step={step} onChange={(config) => updateStep(step.id, config)} />
        </div>)}</div>}
      </section>
    </> : <CanvasBuilder connectFrom={connectFrom} definition={definition} onAdd={addStep} onConnectNode={connectNode} onRemove={removeStep} onSelect={setSelectedStepId} positions={positions} selectedStepId={selectedStepId} setPositions={setPositions}>
      {selectedStep ? <div className="rounded-2xl border border-surface-border bg-surface-panel p-4"><h3 className="text-sm font-semibold">{stepTypeLabel(selectedStep.type)}</h3><StepConfigEditor options={props.options} step={selectedStep} onChange={(config) => updateStep(selectedStep.id, config)} /></div> : null}
    </CanvasBuilder>}

    <section className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-text-primary">{text("Before activating", "Antes de ativar")}</h3>
      {validation.length === 0 ? <p className="mt-2 text-xs text-success">{text("Everything looks good.", "Tudo certo.")}</p> : <ul className="mt-2 space-y-1 text-xs text-warning">{validation.map((message) => <li key={message}>• {message}</li>)}</ul>}
      <p className="mt-3 text-[11px] leading-5 text-text-subtle">{text("Runs are asynchronous and audited. Effects are never repeated after an interrupted or expired execution. A workflow can trigger another workflow up to three levels deep. Waits pause the run without holding a lease.", "As execuções são assíncronas e auditadas. Efeitos não são repetidos após execução interrompida ou expirada. Um workflow pode acionar outro até três níveis. Esperas pausam a execução sem manter lease.")}</p>
    </section>
    {simulateOpen && props.flowId ? <WorkflowSimulation flowId={props.flowId} onClose={() => setSimulateOpen(false)} workspaceId={props.workspaceId} /> : null}
  </div>;
}

function TriggerCard(props: { definition: WorkflowDefinition; onChange: (patch: Partial<WorkflowDefinition["trigger"]>) => void; options: WorkflowOptions }) {
  const trigger = props.definition.trigger;
  const stages = props.options.stages.filter((stage) => !trigger.pipelineId || stage.pipelineId === trigger.pipelineId);
  const changeType = (next: WorkflowTriggerType) => props.onChange({ type: next, stageId: undefined, fromStageId: undefined, days: next === "lead.stage_dwell" ? 60 : undefined, status: undefined, activityType: undefined, channelId: undefined, time: next === "schedule.daily" ? "09:00" : undefined, timezone: next === "schedule.daily" ? "UTC" : undefined });
  return <section className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
    <h3 className="text-sm font-semibold text-text-primary">{text("When this happens", "Quando isto acontecer")}</h3>
    <div className="mt-3 grid gap-3 md:grid-cols-2">
      <Field label={text("Trigger", "Gatilho")}><Select value={trigger.type} onChange={(event) => changeType(event.target.value as WorkflowTriggerType)}>{triggerTypes.map((type) => <option key={type} value={type}>{triggerTypeLabel(type)}</option>)}</Select></Field>
      {(trigger.type === "lead.created" || trigger.type === "lead.moved" || trigger.type === "lead.stage_dwell" || trigger.type === "lead.field_changed" || trigger.type === "lead.status_changed") ? <Field label={text("Pipeline", "Pipeline")}><Select value={trigger.pipelineId ?? ""} onChange={(event) => props.onChange({ pipelineId: event.target.value || undefined, stageId: undefined, fromStageId: undefined })}><option value="">{trigger.type === "lead.stage_dwell" ? text("Select", "Selecione") : text("Any pipeline", "Qualquer pipeline")}</option>{props.options.pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}</Select></Field> : null}
      {(trigger.type === "lead.moved" || trigger.type === "lead.stage_dwell" || trigger.type === "lead.field_changed") ? <Field label={trigger.type === "lead.stage_dwell" ? text("Stage", "Etapa") : text("Stage (optional)", "Etapa (opcional)")}><Select value={trigger.stageId ?? ""} onChange={(event) => props.onChange({ stageId: event.target.value || undefined })}><option value="">{trigger.type === "lead.stage_dwell" ? text("Select", "Selecione") : text("Any stage", "Qualquer etapa")}</option>{stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</Select></Field> : null}
      {trigger.type === "lead.status_changed" ? <Field label={text("Status", "Status")}><Select value={trigger.status ?? ""} onChange={(event) => props.onChange({ status: (event.target.value || undefined) as "won" | "lost" | undefined })}><option value="">{text("Won or lost", "Ganho ou perdido")}</option><option value="won">{text("Won", "Ganho")}</option><option value="lost">{text("Lost", "Perdido")}</option></Select></Field> : null}
      {trigger.type === "lead.stage_dwell" ? <Field label={text("Days in stage", "Dias na etapa")} description={text("The automation runs once when the lead reaches this many full days in the selected stage.", "A automacao roda uma vez quando o lead completa essa quantidade de dias na etapa selecionada.")}><Input min={0} type="number" value={trigger.days ?? 60} onChange={(event) => props.onChange({ days: Math.max(0, Number(event.target.value) || 0) })} /></Field> : null}
      {trigger.type === "activity.completed" ? <Field label={text("Activity type", "Tipo de atividade")}><Select value={trigger.activityType ?? ""} onChange={(event) => props.onChange({ activityType: event.target.value || undefined })}><option value="">{text("Any type", "Qualquer tipo")}</option>{["task", "call", "meeting", "email_followup", "note", "visit"].map((type) => <option key={type} value={type}>{type}</option>)}</Select></Field> : null}
      {trigger.type === "communication.inbound" ? <Field label={text("SMS channel", "Canal SMS")}><Select value={trigger.channelId ?? ""} onChange={(event) => props.onChange({ channelId: event.target.value || undefined })}><option value="">{text("Any channel", "Qualquer canal")}</option>{props.options.channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.label}</option>)}</Select></Field> : null}
      {trigger.type === "schedule.daily" ? <><Field label={text("Daily time (HH:MM)", "Horário diário (HH:MM)")}><Input type="time" value={trigger.time ?? "09:00"} onChange={(event) => props.onChange({ time: event.target.value })} /></Field><Field label={text("Timezone", "Fuso horário")} description={text("IANA timezone, for example America/New_York.", "Fuso IANA, por exemplo America/New_York.")}><Input value={trigger.timezone ?? "UTC"} onChange={(event) => props.onChange({ timezone: event.target.value })} /></Field></> : null}
    </div>
  </section>;
}

function ConditionsCard(props: { definition: WorkflowDefinition; onChange: (conditions: WorkflowDefinition["conditions"]) => void }) {
  const conditions = props.definition.conditions ?? { match: "all" as const, rules: [] };
  const updateRule = (index: number, patch: Partial<{ field: string; operator: ConditionOperator; value: string }>) => props.onChange({ ...conditions, rules: conditions.rules.map((rule, position) => position === index ? { ...rule, ...patch } : rule) });
  return <section className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-text-primary">{text("Conditions (optional)", "Condições (opcional)")}</h3><div className="flex gap-2"><Select aria-label={text("Condition match", "Combinação de condições")} value={conditions.match} onChange={(event) => props.onChange({ ...conditions, match: event.target.value as "all" | "any" })}><option value="all">{text("All must match", "Todas devem corresponder")}</option><option value="any">{text("Any can match", "Qualquer uma pode corresponder")}</option></Select><Button onClick={() => props.onChange({ ...conditions, rules: [...conditions.rules, { field: "lead.status", operator: "equals", value: "open" }] })} size="sm">+ {text("Add condition", "Adicionar condição")}</Button></div></div>
    {conditions.rules.length === 0 ? <p className="mt-3 text-xs text-text-muted">{text("No condition: the workflow runs for every matching event.", "Sem condição: o workflow roda para todo evento correspondente.")}</p> : <div className="mt-3 space-y-2">{conditions.rules.map((rule, index) => <div className="grid gap-2 md:grid-cols-[1.4fr_1fr_1fr_auto]" key={index}>
      <Field label={text("Field", "Campo")}><Input placeholder="lead.status ou lead.custom.campo" value={rule.field} onChange={(event) => updateRule(index, { field: event.target.value })} /></Field>
      <Field label={text("Operator", "Operador")}><Select value={rule.operator} onChange={(event) => updateRule(index, { operator: event.target.value as ConditionOperator })}>{["equals", "not_equals", "contains", "not_contains", "exists", "not_exists", "gt", "gte", "lt", "lte", "in", "not_in"].map((operator) => <option key={operator} value={operator}>{operator}</option>)}</Select></Field>
      <Field label={text("Value", "Valor")}><Input value={String(rule.value ?? "")} onChange={(event) => updateRule(index, { value: event.target.value })} /></Field>
      <Button className="self-end" onClick={() => props.onChange({ ...conditions, rules: conditions.rules.filter((_, position) => position !== index) })} size="sm">{text("Remove", "Remover")}</Button>
    </div>)}</div>}
    <p className="mt-2 text-[11px] text-text-subtle">{text("Examples: lead.status, lead.source, lead.custom.need, contact.email, activity.type.", "Exemplos: lead.status, lead.source, lead.custom.need, contact.email, activity.type.")}</p>
  </section>;
}

export function StepConfigEditor(props: { onChange: (config: Record<string, unknown>) => void; options: WorkflowOptions; step: WorkflowStep }) {
  const config = props.step.config;
  const value = (key: string) => String(config[key] ?? "");
  const set = (key: string, next: unknown) => props.onChange({ ...config, [key]: next });
  switch (props.step.type) {
    case "update_lead":
      return <UpdateLeadFields config={config} members={props.options.members} onChange={props.onChange} />;
    case "move_stage":
      return <div className="mt-3"><Field label={text("Destination stage", "Etapa de destino")}><Select value={value("stageId")} onChange={(event) => { const stageId = event.target.value; const stage = props.options.stages.find((entry) => entry.id === stageId); props.onChange({ ...config, stageId, ...(stage ? { pipelineId: stage.pipelineId } : {}) }); }}><option value="">{text("Select", "Selecione")}</option>{props.options.stages.map((stage) => <option key={stage.id} value={stage.id}>{props.options.pipelines.find((pipeline) => pipeline.id === stage.pipelineId)?.name} / {stage.name}</option>)}</Select></Field></div>;
    case "create_activity":
      return <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Field label={text("Title", "Título")}><Input value={value("title")} onChange={(event) => set("title", event.target.value)} /></Field>
        <Field label={text("Type", "Tipo")}><Select value={value("activityType")} onChange={(event) => set("activityType", event.target.value)}>{["task", "call", "meeting", "email_followup", "note", "visit"].map((type) => <option key={type} value={type}>{type}</option>)}</Select></Field>
        <Field label={text("Due in minutes", "Prazo em minutos")}><Input min={0} type="number" value={value("dueInMinutes")} onChange={(event) => set("dueInMinutes", Number(event.target.value))} /></Field>
        <Field label={text("Priority", "Prioridade")}><Select value={value("priority")} onChange={(event) => set("priority", event.target.value)}>{["low", "medium", "high", "urgent"].map((priority) => <option key={priority} value={priority}>{priority}</option>)}</Select></Field>
        <Field label={text("Description", "Descrição")}><Input value={value("description")} onChange={(event) => set("description", event.target.value)} /></Field>
        <label className="flex items-end gap-2 pb-2 text-sm"><input checked={config.assignToOwner !== false} type="checkbox" onChange={(event) => set("assignToOwner", event.target.checked)} />{text("Assign to lead owner", "Atribuir ao responsável do lead")}</label>
      </div>;
    case "create_note":
      return <div className="mt-3"><Field label={text("Note", "Nota")}><Textarea rows={3} value={value("body")} onChange={(event) => set("body", event.target.value)} /></Field></div>;
    case "send_email":
      return <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Field label={text("Sender account", "Conta de envio")}><Select value={value("accountId")} onChange={(event) => set("accountId", event.target.value)}><option value="">{text("Select", "Selecione")}</option>{props.options.emailAccounts.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}</Select></Field>
        <Field label={text("Template", "Template")}><Select value={value("templateId")} onChange={(event) => set("templateId", event.target.value)}><option value="">{text("No template", "Sem template")}</option>{props.options.emailTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</Select></Field>
        <Field label={text("Alternative subject", "Assunto alternativo")}><Input value={value("subject")} onChange={(event) => set("subject", event.target.value)} /></Field>
        <Field label={text("Alternative body", "Corpo alternativo")}><Textarea rows={3} value={value("textBody")} onChange={(event) => set("textBody", event.target.value)} /></Field>
        <p className="text-[11px] text-text-muted md:col-span-2">{text("Only the primary contact email is used. Templates and content support {{lead.title}}, {{contact.name}} and other fields.", "Somente o e-mail do contato principal é usado. Templates e conteúdo aceitam {{lead.title}}, {{contact.name}} e outros campos.")}</p>
      </div>;
    case "send_sms":
      return <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Field label={text("SMS channel", "Canal SMS")}><Select value={value("channelId")} onChange={(event) => set("channelId", event.target.value)}><option value="">{text("Select", "Selecione")}</option>{props.options.channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.label}</option>)}</Select></Field>
        <Field label={text("Message", "Mensagem")}><Textarea maxLength={1600} rows={3} value={value("content")} onChange={(event) => set("content", event.target.value)} /></Field>
        <p className="text-[11px] text-text-muted md:col-span-2">{text("Sent to the primary contact phone. Quo A2P registration and the sms.send grant are required.", "Enviado ao telefone do contato principal. Registro A2P no Quo e grant sms.send são necessários.")}</p>
      </div>;
    case "notify_slack":
      return <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Field label={text("Slack connection", "Conexão Slack")}><Select value={value("connectionId")} onChange={(event) => set("connectionId", event.target.value)}><option value="">{text("First connected", "Primeira conectada")}</option>{props.options.slackConnections.map((connection) => <option key={connection.id} value={connection.id}>{connection.label}</option>)}</Select></Field>
        <Field label={text("Channel ID", "ID do canal")}><Input placeholder="C0123456789" value={value("channelId")} onChange={(event) => set("channelId", event.target.value)} /></Field>
        <Field label={text("Message", "Mensagem")}><Textarea rows={3} value={value("text")} onChange={(event) => set("text", event.target.value)} /></Field>
        <p className="text-[11px] text-text-muted md:col-span-2">{text("Requires the Slack connection and the slack.notify grant.", "Requer a conexão Slack e o grant slack.notify.")}</p>
      </div>;
    case "http_request":
      return <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Field label={text("HTTPS URL", "URL HTTPS")}><Input placeholder="https://example.com/hook" value={value("url")} onChange={(event) => set("url", event.target.value)} /></Field>
        <Field label={text("Method", "Método")}><Select value={value("method")} onChange={(event) => set("method", event.target.value)}>{["POST", "PUT", "PATCH", "GET"].map((method) => <option key={method} value={method}>{method}</option>)}</Select></Field>
        <Field label={text("Body", "Corpo")}><Textarea rows={3} value={value("body")} onChange={(event) => set("body", event.target.value)} /></Field>
        <Field label={text("HMAC secret (optional)", "Segredo HMAC (opcional)")}><Input type="password" value={value("secret")} onChange={(event) => set("secret", event.target.value)} /></Field>
        <p className="text-[11px] text-text-muted md:col-span-2">{text("Private addresses are blocked. The signature header is x-scalyns-signature.", "Endereços privados são bloqueados. O cabeçalho de assinatura é x-scalyns-signature.")}</p>
      </div>;
    case "run_ai_analysis":
      return <div className="mt-3"><Field label={text("AI recipe", "Receita de IA")}><Select value={value("ruleId")} onChange={(event) => set("ruleId", event.target.value)}><option value="">{text("Select", "Selecione")}</option>{props.options.aiRules.map((rule) => <option key={rule.id} value={rule.id}>{rule.name}</option>)}</Select></Field><p className="mt-1 text-[11px] text-text-muted">{text("Uses the most recently confirmed Quo conversation for this lead. Review/automatic rules still apply.", "Usa a conversa Quo confirmada mais recente deste lead. As regras de revisão/automático continuam valendo.")}</p></div>;
    case "enroll_in_sequence":
    case "cancel_sequence_enrollment":
      return <div className="mt-3"><Field label={text("Marketing sequence", "Sequência de marketing")}><Select value={value("sequenceId")} onChange={(event) => set("sequenceId", event.target.value)}><option value="">{text("Select", "Selecione")}</option>{props.options.marketingSequences.map((sequence) => <option key={sequence.id} value={sequence.id}>{sequence.name} ({sequence.status})</option>)}</Select></Field></div>;
    case "wait":
      return <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Field label={text("Wait (minutes)", "Esperar (minutos)")} description={text("Up to 30 days. The worker resumes the remaining steps.", "Até 30 dias. O worker retoma os passos restantes.")}><Input type="number" min={1} max={43200} value={Number(config.minutes ?? 1440)} onChange={(event) => set("minutes", Math.max(1, Math.min(43200, Number(event.target.value) || 1440)))} /></Field>
        <Field label={text("Reason (optional)", "Motivo (opcional)")}><Input value={value("reason")} onChange={(event) => set("reason", event.target.value)} /></Field>
      </div>;
    case "branch": {
      const conditions = (config.conditions ?? { match: "all" as const, rules: [] }) as WorkflowConditions;
      const thenSteps = Array.isArray(config.then) ? config.then as WorkflowStep[] : [];
      const elseSteps = Array.isArray(config.else) ? config.else as WorkflowStep[] : [];
      return <div className="mt-3 space-y-3">
        <InlineConditions conditions={conditions} onChange={(next) => set("conditions", next)} />
        <NestedStepsEditor label={text("Then", "Então")} options={props.options} steps={thenSteps} onChange={(steps) => set("then", steps)} />
        <NestedStepsEditor label={text("Else", "Senão")} options={props.options} steps={elseSteps} onChange={(steps) => set("else", steps)} />
      </div>;
    }
    case "stop":
      return <p className="mt-3 text-xs text-text-muted">{text("Ends this workflow execution successfully.", "Encerra esta execução com sucesso.")}</p>;
    default:
      return null;
  }
}

function InlineConditions(props: { conditions: WorkflowConditions; onChange: (conditions: WorkflowConditions) => void }) {
  const updateRule = (index: number, patch: Partial<{ field: string; operator: ConditionOperator; value: string }>) => props.onChange({ ...props.conditions, rules: props.conditions.rules.map((rule, position) => position === index ? { ...rule, ...patch } : rule) });
  return <fieldset className="rounded-xl border border-surface-border p-3"><legend className="px-1 text-xs font-semibold">{text("Branch condition", "Condição da ramificação")}</legend><div className="flex flex-wrap items-center justify-between gap-2"><Select aria-label={text("Condition match", "Combinação de condições")} value={props.conditions.match} onChange={(event) => props.onChange({ ...props.conditions, match: event.target.value as "all" | "any" })}><option value="all">{text("All must match", "Todas devem corresponder")}</option><option value="any">{text("Any can match", "Qualquer uma pode corresponder")}</option></Select><Button size="sm" onClick={() => props.onChange({ ...props.conditions, rules: [...props.conditions.rules, { field: "lead.status", operator: "equals", value: "open" }] })}>+ {text("Rule", "Regra")}</Button></div>{props.conditions.rules.map((rule, index) => <div className="mt-2 grid gap-2 md:grid-cols-[1.4fr_1fr_1fr_auto]" key={index}><Input aria-label={text("Field", "Campo")} value={rule.field} onChange={(event) => updateRule(index, { field: event.target.value })} /><Select aria-label={text("Operator", "Operador")} value={rule.operator} onChange={(event) => updateRule(index, { operator: event.target.value as ConditionOperator })}>{["equals", "not_equals", "contains", "not_contains", "exists", "not_exists", "gt", "gte", "lt", "lte", "in", "not_in"].map((operator) => <option key={operator} value={operator}>{operator}</option>)}</Select><Input aria-label={text("Value", "Valor")} value={String(rule.value ?? "")} onChange={(event) => updateRule(index, { value: event.target.value })} /><Button size="sm" onClick={() => props.onChange({ ...props.conditions, rules: props.conditions.rules.filter((_, position) => position !== index) })}>{text("Remove", "Remover")}</Button></div>)}</fieldset>;
}
function NestedStepsEditor(props: { label: string; options: WorkflowOptions; steps: WorkflowStep[]; onChange: (steps: WorkflowStep[]) => void }) {
  const [type, setType] = useState<WorkflowActionStepType>("create_activity");
  const update = (id: string, config: Record<string, unknown>) => props.onChange(props.steps.map((step) => step.id === id ? { ...step, config } : step));
  const move = (index: number, direction: -1 | 1) => { const target = index + direction; if (target < 0 || target >= props.steps.length) return; const next = [...props.steps]; const current = next[index]!; next[index] = next[target]!; next[target] = current; props.onChange(next); };
  return <fieldset className="rounded-xl border border-border p-3"><legend className="px-1 text-xs font-semibold">{props.label}</legend><div className="flex flex-wrap gap-2"><Select aria-label={text("Step type", "Tipo de passo")} value={type} onChange={(event) => setType(event.target.value as WorkflowActionStepType)}>{actionStepTypes.map((item) => <option key={item} value={item}>{stepTypeLabel(item)}</option>)}</Select><Button size="sm" onClick={() => props.onChange([...props.steps, newStep(type)])}>+ {text("Step", "Passo")}</Button></div>{props.steps.map((step, index) => <div className="mt-2 rounded-lg bg-surface-canvas p-2" key={step.id}><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">{index + 1}. {stepTypeLabel(step.type)}</span><div className="flex gap-1"><Button disabled={index === 0} size="sm" onClick={() => move(index, -1)}>↑</Button><Button disabled={index === props.steps.length - 1} size="sm" onClick={() => move(index, 1)}>↓</Button><Button size="sm" onClick={() => props.onChange(props.steps.filter((item) => item.id !== step.id))}>{text("Remove", "Remover")}</Button></div></div><StepConfigEditor options={props.options} step={step} onChange={(config) => update(step.id, config)} /></div>)}</fieldset>;
}
function UpdateLeadFields(props: { config: Record<string, unknown>; members: WorkflowOptions["members"]; onChange: (config: Record<string, unknown>) => void }) {
  const fields = Object.entries((props.config.customFields ?? {}) as Record<string, unknown>).map(([key, value]) => ({ key, value: String(value ?? "") }));
  const setFields = (next: Array<{ key: string; value: string }>) => props.onChange({ ...props.config, customFields: Object.fromEntries(next.filter((item) => item.key.trim()).map((item) => [item.key.trim(), item.value])) });
  const tags = (key: "addTags" | "removeTags") => Array.isArray(props.config[key]) ? (props.config[key] as string[]).join(", ") : "";
  const setTags = (key: "addTags" | "removeTags", value: string) => props.onChange({ ...props.config, [key]: value.split(",").map((item) => item.trim()).filter(Boolean) });
  return <div className="mt-3 space-y-3">
    <div className="grid gap-3 md:grid-cols-2">
      <Field label={text("Assign owner", "Atribuir responsável")}><Select value={String(props.config.ownerMembershipId ?? "")} onChange={(event) => props.onChange({ ...props.config, ownerMembershipId: event.target.value || undefined })}><option value="">{text("Keep current", "Manter atual")}</option>{props.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</Select></Field>
      <Field label={text("Source", "Origem")}><Input value={String(props.config.source ?? "")} onChange={(event) => props.onChange({ ...props.config, source: event.target.value })} /></Field>
      <Field label={text("Add tags (comma-separated)", "Adicionar tags (separadas por vírgula)")}><Input value={tags("addTags")} onChange={(event) => setTags("addTags", event.target.value)} /></Field>
      <Field label={text("Remove tags", "Remover tags")}><Input value={tags("removeTags")} onChange={(event) => setTags("removeTags", event.target.value)} /></Field>
      <Field label={text("Description", "Descrição")}><Textarea rows={2} value={String(props.config.description ?? "")} onChange={(event) => props.onChange({ ...props.config, description: event.target.value })} /></Field>
    </div>
    <div>
      <p className="text-xs font-medium text-text-primary">{text("Custom fields", "Campos customizados")}</p>
      <div className="mt-2 space-y-2">{fields.map((field, index) => <div className="grid gap-2 md:grid-cols-[1fr_1fr_auto]" key={index}><Input placeholder={text("Field key", "Chave do campo")} value={field.key} onChange={(event) => setFields(fields.map((item, position) => position === index ? { ...item, key: event.target.value } : item))} /><Input placeholder={text("Value", "Valor")} value={field.value} onChange={(event) => setFields(fields.map((item, position) => position === index ? { ...item, value: event.target.value } : item))} /><Button onClick={() => setFields(fields.filter((_, position) => position !== index))} size="sm">{text("Remove", "Remover")}</Button></div>)}</div>
      <Button className="mt-2" onClick={() => setFields([...fields, { key: "", value: "" }])} size="sm">+ {text("Add custom field", "Adicionar campo")}</Button>
    </div>
  </div>;
}

function CanvasBuilder(props: { children: ReactNode; connectFrom: string | null; definition: WorkflowDefinition; onAdd: () => void; onConnectNode: (id: string) => void; onRemove: (id: string) => void; onSelect: (id: string) => void; positions: Record<string, Position>; selectedStepId: string | null; setPositions: (updater: (current: Record<string, Position>) => Record<string, Position>) => void }) {
  const drag = useRef<{ id: string; startX: number; startY: number; x: number; y: number } | null>(null);
  const nodes = useMemo(() => [{ id: "trigger", label: triggerTypeLabel(props.definition.trigger.type), index: -1 }, ...props.definition.steps.map((step, index) => ({ id: step.id, label: `${index + 1}. ${stepTypeLabel(step.type)}`, index }))], [props.definition]);
  function pointerDown(event: ReactPointerEvent<HTMLDivElement>, id: string) {
    const position = props.positions[id] ?? { x: 24, y: 128 };
    drag.current = { id, startX: event.clientX, startY: event.clientY, x: position.x, y: position.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const current = drag.current;
    const x = Math.max(0, current.x + event.clientX - current.startX);
    const y = Math.max(0, current.y + event.clientY - current.startY);
    props.setPositions((positions) => ({ ...positions, [current.id]: { x, y } }));
  }
  const widths = Math.max(900, 320 + props.definition.steps.length * 240);
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-text-muted">{text("Drag nodes to organize. Click a step to edit it below.", "Arraste os nós para organizar. Clique em um passo para editá-lo abaixo.")}</p><Button onClick={props.onAdd} size="sm">+ {text("Add step", "Adicionar passo")}</Button></div>
    <div className="relative overflow-auto rounded-2xl border border-surface-border bg-surface-canvas" style={{ minHeight: 360 }}>
      <div className="relative" style={{ width: widths, height: 360 }}>
        <svg className="pointer-events-none absolute inset-0" height={360} width={widths}>
          {nodes.slice(1).map((node, index) => {
            const from = props.positions[nodes[index]!.id] ?? { x: 24 + index * 240, y: 128 };
            const to = props.positions[node.id] ?? { x: 300 + index * 240, y: 128 };
            return <path d={`M ${from.x + 200} ${from.y + 44} C ${from.x + 250} ${from.y + 44}, ${to.x - 30} ${to.y + 44}, ${to.x} ${to.y + 44}`} fill="none" key={node.id} stroke="currentColor" strokeWidth="2" />;
          })}
        </svg>
        {nodes.map((node) => {
          const position = props.positions[node.id] ?? { x: node.index < 0 ? 24 : 300 + node.index * 240, y: 128 };
          const selected = props.selectedStepId === node.id;
          return <div className={`absolute w-[200px] cursor-grab rounded-xl border bg-surface-panel p-3 shadow-sm ${selected ? "border-brand ring-2 ring-brand/30" : "border-surface-border"}`} key={node.id} style={{ left: position.x, top: position.y }} onPointerDown={(event) => pointerDown(event, node.id)} onPointerMove={pointerMove} onPointerUp={() => { drag.current = null; }}>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{node.index < 0 ? text("Trigger", "Gatilho") : text("Step", "Passo")}</p>
            <div className="mt-1 flex items-center justify-between gap-2" onPointerDown={(event) => event.stopPropagation()}>
              <button className="min-w-0 truncate text-left text-xs font-semibold" type="button" onClick={() => { if (node.index >= 0) props.onSelect(node.id); }}>{node.label}</button>
              {node.index >= 0 ? <button className="text-[11px] text-danger" type="button" onClick={() => props.onRemove(node.id)}>×</button> : null}
            </div>
          </div>;
        })}
      </div>
    </div>
    {props.children}
  </section>;
}









