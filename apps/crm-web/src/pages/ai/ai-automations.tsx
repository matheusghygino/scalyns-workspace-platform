import type { AiBudget, AiRule, AiRuleConfig, AiRuleInput, AiSettings } from "@scalyns/sdk";
import { Alert, Badge, Button, Card, Field, Input, Overlay, Select, Textarea } from "@scalyns/ui";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { crmText as text } from "../../use-crm-locale";
import { aiError, aiRequest } from "./ai-client";

const modeLabel = (mode: string) =>
  mode === "summary"
    ? text("Summary only", "Somente resumo")
    : mode === "automatic"
      ? text("Limited automatic", "Automático limitado")
      : text("Human review", "Revisão humana");
const reconciliationOutcomes = [
  "new_lead",
  "qualified",
  "quote_sent",
  "follow_up",
  "schedule_cleaning",
  "job_completed",
  "won",
  "lost",
] as const;
function stagesForOutcome(
  outcome: (typeof reconciliationOutcomes)[number],
  stages: AiSettings["stages"],
) {
  if (outcome === "won" || outcome === "lost")
    return stages.filter((stage) => stage.type === outcome);
  return stages.filter((stage) => stage.type === "open");
}
const defaultScanWindow: NonNullable<AiRuleConfig["reconciliation"]["window"]> = {
  mode: "yesterday_today",
  days: 2,
  from: null,
  to: null,
};
function scanWindowFor(config: AiRuleConfig) {
  return config.reconciliation.window ?? defaultScanWindow;
}
function calendarDateInTimezone(timezone: string, offsetDays = 0) {
  let value: string;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      day: "2-digit",
      month: "2-digit",
      timeZone: timezone,
      year: "numeric",
    }).formatToParts(new Date());
    const date = Object.fromEntries(
      parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]),
    );
    value = `${date.year}-${date.month}-${date.day}`;
  } catch {
    value = new Date().toLocaleDateString("en-CA");
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}
function defaultScanDates(config: AiRuleConfig) {
  const window = scanWindowFor(config);
  const timezone = config.reconciliation.timezone;
  if (window.mode === "custom" && window.from && window.to)
    return { from: window.from, to: window.to };
  if (window.mode === "last_days")
    return {
      from: calendarDateInTimezone(timezone, -(Math.max(1, window.days) - 1)),
      to: calendarDateInTimezone(timezone),
    };
  return { from: calendarDateInTimezone(timezone, -1), to: calendarDateInTimezone(timezone) };
}
function scanWindowLabel(config: AiRuleConfig) {
  const window = scanWindowFor(config);
  if (window.mode === "custom" && window.from && window.to)
    return `${window.from} → ${window.to}`;
  if (window.mode === "last_days")
    return text(`Last ${window.days} days`, `Últimos ${window.days} dias`);
  return text("Yesterday + today", "Ontem + hoje");
}
function modelsForProvider(data: AiSettings, connectionId: string) {
  const provider = data.connections.find((connection) => connection.id === connectionId)?.provider;
  if (provider === "deepseek") return data.models.filter((model) => model.id.startsWith("deepseek-"));
  if (provider === "groq")
    return data.models.filter((model) =>
      ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"].includes(model.id),
    );
  if (provider === "openrouter")
    return data.models.filter((model) => model.id === "openai/gpt-oss-20b:free");
  return data.models.filter((model) => model.id.startsWith("gpt-"));
}
function ruleInput(rule: AiRule): AiRuleInput {
  const { name, connectionId, sourceConnectionId, pipelineId, enabled, scheduleEnabled, config } =
    rule;
  return {
    name,
    connectionId,
    sourceConnectionId,
    pipelineId,
    enabled,
    scheduleEnabled,
    config: {
      ...config,
      planner: config.planner ?? { activities: false, workRequests: false, workRequestBoardId: null, autoCreateActivities: false, autoApplyConfidence: 0.9 },
      reconciliation: config.reconciliation
        ? {
            ...config.reconciliation,
            dailyWindow: config.reconciliation.dailyWindow ?? "yesterday_today",
            window: scanWindowFor(config),
          }
        : {
            enabled: false,
            runAt: "02:00",
            timezone: "America/New_York",
            dailyWindow: "yesterday_today",
            window: defaultScanWindow,
            createMissingLeads: true,
            autoApplyConfidence: 0.9,
            reviewConfidence: 0.6,
            stageMappings: [],
          },
    },
  };
}

function duplicateRuleInput(rule: AiRule): AiRuleInput {
  const input = ruleInput(rule);
  return {
    ...input, name: `${rule.name} (${text("copy", "cópia")})`.slice(0, 120), enabled: false, scheduleEnabled: false,
    config: { ...input.config,
      reconciliation: { ...input.config.reconciliation, enabled: false, activatedAt: null },
      reporting: { runAt: "07:00", timezone: input.config.reconciliation.timezone, channelRoles: [], ...input.config.reporting, enabled: false },
    },
  };
}

export function AiAutomations({ workspaceId }: { workspaceId: string }) {
  const [data, setData] = useState<AiSettings | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<{ rule?: AiRule; input: AiRuleInput } | null>(null);
  const [scan, setScan] = useState<{ rule: AiRule; from: string; to: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const payload = await aiRequest<AiSettings>(workspaceId, "/ai/settings", { signal });
      if (!signal?.aborted) setData(payload);
    },
    [workspaceId],
  );
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    setData(null);
    setError("");
    setEditor(null);
    setScan(null);
    void load(controller.signal).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(aiError(failure));
    });
    return () => controller.abort();
  }, [load]);
  function openScan(rule: AiRule) {
    setScan({ rule, ...defaultScanDates(rule.config) });
  }
  async function disableDailyRun(rule: AiRule) {
    const input = ruleInput(rule);
    await perform(() =>
      aiRequest(workspaceId, `/ai/rules/${rule.id}`, {
        method: "PATCH",
        body: {
          ...input,
          config: {
            ...input.config,
            reconciliation: { ...input.config.reconciliation, enabled: false },
          },
          expectedVersion: rule.version,
        },
      }),
    );
  }
  async function runScan() {
    if (!scan || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await aiRequest(workspaceId, "/ai/reconciliation", {
        method: "POST",
        body: { ruleId: scan.rule.id, from: scan.from, to: scan.to },
      });
      if (lifetime.current?.signal.aborted) return;
      setScan(null);
      setNotice(
        text(
          `Scan queued for ${scan.from} to ${scan.to}. The worker will analyze matching messages and calls.`,
          `Varredura enfileirada de ${scan.from} até ${scan.to}. O worker analisará as mensagens e ligações correspondentes.`,
        ),
      );
    } catch (failure) {
      if (!lifetime.current?.signal.aborted) setError(aiError(failure));
    } finally {
      lock.current = false;
      if (!lifetime.current?.signal.aborted) setBusy(false);
    }
  }
  async function perform(operation: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      if (lifetime.current?.signal.aborted) return;
      await load(lifetime.current?.signal);
      setNotice(
        text(
          "Saved. Connections, manual analysis and scheduled processing remain separate controls.",
          "Salvo. Conexões, análise manual e processamento agendado possuem controles separados.",
        ),
      );
    } catch (failure) {
      if (!lifetime.current?.signal.aborted) setError(aiError(failure));
    } finally {
      lock.current = false;
      if (!lifetime.current?.signal.aborted) setBusy(false);
    }
  }
  function start(template: "summary" | "qualification" | "movement" | "planner") {
    if (!data) return;
    const defaultConnectionId = data.connections.find((item) => ["openai", "deepseek", "groq", "openrouter"].includes(item.provider))?.id ?? "";
    const instructions = template === "planner" ? text(
      "Summarize the conversation and highlight needs, objections, commitments, urgency and missing information with exact evidence. Plan supported follow-up activities and operational work requests; suggest only authorized fields and forward pipeline transitions. Do not invent dates, owners, prices or a sale.",
      "Resuma a conversa e destaque necessidades, objeções, compromissos, urgência e informações ausentes com evidências exatas. Planeje atividades de acompanhamento e solicitações operacionais comprovadas; sugira somente campos e avanços de pipeline autorizados. Não invente datas, responsáveis, preços ou venda.",
    ) : template === "summary"
        ? text(
            "Summarize the customer's needs, commitments, unanswered questions and suggested next step. Cite the exact messages or transcript segments. Do not change the lead.",
            "Resuma as necessidades do cliente, compromissos, dúvidas sem resposta e próximo passo sugerido. Cite mensagens ou trechos exatos da transcrição. Não altere o lead.",
          )
        : template === "qualification"
          ? text(
              "Identify explicit qualification facts for the selected CRM fields. Distinguish customer requests from staff confirmations. Only propose supported field values, with exact evidence; do not invent missing facts.",
              "Identifique fatos explícitos de qualificação para os campos selecionados do CRM. Diferencie pedidos do cliente de confirmações da equipe. Proponha apenas valores sustentados por evidências exatas; não invente fatos ausentes.",
            )
          : text(
              "Evaluate whether the latest communication explicitly supports one of the authorized forward stage transitions. A quote request is not proof of a sent quote or sale. Explain ambiguity and keep unsupported movements for human review.",
              "Avalie se a comunicação mais recente sustenta explicitamente uma das transições de avanço autorizadas. Pedir orçamento não comprova orçamento enviado nem venda. Explique ambiguidades e mantenha movimentações sem comprovação para revisão humana.",
            );
    setEditor({
      input: {
        name: template === "planner" ? text("Conversation action planner", "Planner de ações da conversa") : template === "summary"
            ? text("SMS & call summary", "Resumo de SMS e ligações")
            : template === "qualification"
              ? text("Qualification with evidence", "Qualificação com evidências")
              : text("Suggested lead progress", "Sugestão de avanço do lead"),
        connectionId: defaultConnectionId,
        sourceConnectionId: data.connections.find((item) => item.provider === "quo")?.id ?? "",
        pipelineId: data.pipelines[0]?.id ?? "",
        enabled: false,
        scheduleEnabled: false,
        config: {
          model: modelsForProvider(data, defaultConnectionId)[0]?.id ?? "",
          mode: template === "summary" ? "summary" : "review",
          channelIds: [],
          sources: ["sms", "calls"],
          callContent: "transcript",
          lookbackDays: 14,
          debounceMinutes: 5,
          instructions,
          allowedFields: [],
          allowedContactFields: [],
          transitions: [],
          locale: document.documentElement.lang === "en" ? "en" : "pt-BR",
          planner: { activities: template === "planner", workRequests: template === "planner", workRequestBoardId: data.workRequestBoards?.[0]?.id ?? null, autoCreateActivities: false, autoApplyConfidence: 0.9 },
          reconciliation: {
            enabled: false,
            runAt: "02:00",
            timezone: "America/New_York",
            dailyWindow: "previous_day",
            window: defaultScanWindow,
            createMissingLeads: true,
            autoApplyConfidence: 0.9,
            reviewConfidence: 0.6,
            stageMappings: [],
          },
        },
      },
    });
  }
  return (
    <Card
      title={text(
        "AI recipes and schedules",
        "Receitas e agendamentos de IA",
      )}
      description={text(
        "Choose sources, goals and permitted lead changes. Start with a recipe and customize it visually.",
        "Escolha fontes, objetivos e mudanças permitidas no lead. Comece com um modelo e personalize visualmente.",
      )}
      actions={
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void perform(() => load(lifetime.current?.signal))}
        >
          {text("Refresh AI settings", "Atualizar configurações de IA")}
        </Button>
      }
    >
      <div className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {!data ? (
          <p className="text-sm text-text-muted">
            {text("Loading AI settings⬦", "Carregando configurações de IA⬦")}
          </p>
        ) : (
          <>
            {!data.runtimeEnabled ? (
              <Alert tone="warning">{aiError(new Error("integration_runtime_disabled"))}</Alert>
            ) : null}
            <Alert tone="info">
              {text(
                "Connect and test OpenAI or DeepSeek plus Quo in Integrations. Explicitly authorize AI reading/analysis/application and Quo communication analysis. A ChatGPT subscription is separate. Call content requires authorized completed Quo transcripts/summaries; no raw audio is sent.",
                "Conecte e teste OpenAI ou DeepSeek e o Quo em Integrações. Autorize explicitamente leitura/análise/aplicação de IA e análise das comunicações Quo. A assinatura ChatGPT é separada. Ligações exigem transcrições/resumos Quo concluídos e autorizados; nenhum áudio bruto é enviado.",
              )}{" "}
              <a className="font-semibold text-brand underline" href="?page=connectors&hub=1">
                {text("Open Integration Hub", "Abrir Central de integrações")}
              </a>
            </Alert>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {(["summary", "qualification", "movement", "planner"] as const).map((template) => (
                <div key={template} className="rounded-lg border border-surface-border p-4">
                  <h4 className="text-sm font-semibold">
                    {template === "planner" ? text("Plan activities and requests", "Planejar atividades e solicitações") : template === "summary"
                      ? text("Summarize conversations", "Resumir conversas")
                      : template === "qualification"
                        ? text("Extract qualification fields", "Extrair campos de qualificação")
                        : text("Suggest stage progress", "Sugerir avanço de etapa")}
                  </h4>
                  <p className="my-2 text-xs leading-5 text-text-muted">
                    {template === "planner" ? text("Review evidence-backed activities, work requests, lead fields and pipeline changes together.", "Revise atividades, solicitações, campos do lead e pipeline com evidências.") : template === "summary"
                      ? text(
                          "SMS and available call content, with evidence and next steps.",
                          "SMS e conteúdo disponível de ligações, com evidências e próximos passos.",
                        )
                      : template === "qualification"
                        ? text(
                            "Choose existing CRM fields; approve or edit each proposal.",
                            "Escolha campos existentes do CRM; aprove ou edite cada proposta.",
                          )
                        : text(
                            "Allow specific forward transitions between open stages.",
                            "Autorize transições específicas de avanço entre etapas abertas.",
                          )}
                  </p>
                  <Button
                    disabled={!data.canManage || busy}
                    size="sm"
                    onClick={() => start(template)}
                  >
                    {text("Customize recipe", "Personalizar modelo")}
                  </Button>
                </div>
              ))}
            </div>
            <div className="space-y-3">
              {data.rules.length ? (
                data.rules.map((rule) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-surface-border p-4"
                    key={rule.id}
                  >
                    <div className="min-w-0">
                      <h4 className="break-words font-semibold">{rule.name}</h4>
                      <p className="mt-1 text-xs text-text-muted">
                        {data.pipelines.find((pipeline) => pipeline.id === rule.pipelineId)?.name} ·
                        v{rule.version} · {modeLabel(rule.config.mode)} · {scanWindowLabel(rule.config)}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Badge tone={rule.enabled ? "success" : "neutral"}>
                          {rule.enabled ? text("Enabled", "Habilitada") : text("Paused", "Pausada")}
                        </Badge>
                        {rule.scheduleEnabled ? (
                          <Badge>{text("New imported content", "Novo conteúdo importado")}</Badge>
                        ) : (
                          <Badge>{text("Manual requests", "Solicitações manuais")}</Badge>
                        )}
                        {rule.config.reconciliation.enabled ? (
                          <Badge tone="info">
                            {text(
                              `Daily at ${rule.config.reconciliation.runAt} · ${rule.config.reconciliation.timezone}`,
                              `Diária às ${rule.config.reconciliation.runAt} · ${rule.config.reconciliation.timezone}`,
                            )}
                          </Badge>
                        ) : null}
                        {rule.config.reporting?.enabled ? (
                          <Badge tone="info">
                            {text(
                              `Daily report at ${rule.config.reporting.runAt}`,
                              `Relatório diário às ${rule.config.reporting.runAt}`,
                            )}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={!data.canManage || busy || !data.runtimeEnabled}
                        onClick={() => openScan(rule)}
                      >
                        {text("Run scan now", "Executar varredura agora")}
                      </Button>
                      {rule.config.reconciliation.enabled ? (
                        <Button
                          size="sm"
                          disabled={!data.canManage || busy}
                          onClick={() => void disableDailyRun(rule)}
                        >
                          {text("Disable daily run", "Desativar execução diária")}
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        disabled={!data.canManage || busy}
                        onClick={() => setEditor({ rule, input: ruleInput(rule) })}
                      >
                        {text("Edit recipe", "Editar receita")}
                      </Button>
                      <Button
                        size="sm"
                        disabled={!data.canManage || busy}
                        onClick={() =>
                          setEditor({
                            input: duplicateRuleInput(rule),
                          })
                        }
                      >
                        {text("Duplicate", "Duplicar")}
                      </Button>
                      <Button
                        size="sm"
                        disabled={!data.canManage || busy}
                        onClick={() =>
                          void perform(() =>
                            aiRequest(workspaceId, `/ai/rules/${rule.id}`, {
                              method: "PATCH",
                              body: {
                                ...ruleInput(rule),
                                enabled: !rule.enabled,
                                expectedVersion: rule.version,
                              },
                            }),
                          )
                        }
                      >
                        {rule.enabled
                          ? text("Pause recipe", "Pausar receita")
                          : text("Enable recipe", "Habilitar receita")}
                      </Button>
                    </div>
                  </div>
                ))
              ) : (
                <p className="rounded-lg border border-dashed border-surface-border p-4 text-sm text-text-muted">
                  {text(
                    "No AI recipe yet. Templates are saved paused, with no automatic analyses.",
                    "Nenhuma receita de IA ainda. Os modelos são salvos pausados, sem análises automáticas.",
                  )}
                </p>
              )}
            </div>
            {data.connections
              .filter((connection) =>
                ["openai", "deepseek", "groq", "openrouter"].includes(connection.provider),
              )
              .map((connection) => (
                <BudgetEditor
                  key={connection.id}
                  connection={connection}
                  disabled={!data.canManage || busy}
                  onSave={(budget) =>
                    void perform(() =>
                      aiRequest(workspaceId, `/ai/connections/${connection.id}/budget`, {
                        method: "PATCH",
                        body: { expectedVersion: connection.version, budget },
                      }),
                    )
                  }
                />
              ))}
          </>
        )}
      </div>
      {editor && data ? (
        <Overlay
          open
          title={
            editor.rule
              ? text("Edit AI recipe", "Editar receita de IA")
              : text("Customize AI recipe", "Personalizar receita de IA")
          }
          size="lg"
          onClose={() => {
            if (!busy) setEditor(null);
          }}
        >
          {error ? (
            <Alert className="mb-4" tone="danger">
              {error}
            </Alert>
          ) : null}
          <RecipeEditor
            data={data}
            input={editor.input}
            existing={Boolean(editor.rule)}
            busy={busy}
            onChange={(input) => setEditor({ ...editor, input })}
            onSubmit={(event) => {
              event.preventDefault();
              void perform(async () => {
                await aiRequest(
                  workspaceId,
                  editor.rule ? `/ai/rules/${editor.rule.id}` : "/ai/rules",
                  {
                    method: editor.rule ? "PATCH" : "POST",
                    body: {
                      ...editor.input,
                      ...(editor.rule ? { expectedVersion: editor.rule.version } : {}),
                    },
                  },
                );
                setEditor(null);
              });
            }}
          />
        </Overlay>
      ) : null}
      {scan ? (
        <ScanDialog
          busy={busy}
          from={scan.from}
          rule={scan.rule}
          to={scan.to}
          onChange={(from, to) => setScan({ ...scan, from, to })}
          onClose={() => {
            if (!busy) setScan(null);
          }}
          onRun={() => void runScan()}
        />
      ) : null}
    </Card>
  );
}

function ScanDialog({
  busy,
  from,
  onChange,
  onClose,
  onRun,
  rule,
  to,
}: {
  busy: boolean;
  from: string;
  onChange: (from: string, to: string) => void;
  onClose: () => void;
  onRun: () => void;
  rule: AiRule;
  to: string;
}) {
  const timezone = rule.config.reconciliation.timezone;
  const runAt = rule.config.reconciliation.runAt;
  const days =
    from && to && from <= to
      ? Math.floor((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000) + 1
      : 0;
  const invalid = !from || !to || from > to || days < 1 || days > 30;
  return (
    <Overlay
      open
      closeLabel={text("Close", "Fechar")}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button disabled={busy} onClick={onClose}>
            {text("Cancel", "Cancelar")}
          </Button>
          <Button disabled={busy || invalid} variant="primary" onClick={onRun}>
            {text("Run now", "Executar agora")}
          </Button>
        </div>
      }
      onClose={onClose}
      size="sm"
      title={text("Run scan now", "Executar varredura agora")}
    >
      <div className="space-y-4">
        <p className="text-sm leading-6 text-text-muted">
          {text(
            `This scan is queued immediately after you confirm. The daily time ${runAt} (${timezone}) applies only to the automatic daily run.`,
            `Esta varredura é enfileirada imediatamente após a confirmação. O horário diário ${runAt} (${timezone}) vale somente para a execução automática diária.`,
          )}
        </p>
        <p className="text-xs leading-5 text-text-muted">
          {text(
            "The worker will analyze conversations with SMS or calls inside this period. Dates are inclusive and use the recipe timezone.",
            "O worker analisará conversas com SMS ou ligações dentro deste período. As datas são inclusivas e usam o fuso da receita.",
          )}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={text("From", "De")}>
            <Input
              type="date"
              value={from}
              onChange={(event) => onChange(event.target.value, to)}
            />
          </Field>
          <Field label={text("To", "Até")}>
            <Input
              type="date"
              value={to}
              onChange={(event) => onChange(from, event.target.value)}
            />
          </Field>
        </div>
        <div className="rounded-lg border border-surface-border bg-surface-canvas p-3 text-xs leading-5 text-text-muted">
          <p>
            {text("Timezone", "Fuso horário")}: <strong className="text-text-primary">{timezone}</strong>
          </p>
          <p>
            {text("Days", "Dias")}: <strong className="text-text-primary">{days || "—"}</strong>
          </p>
          {invalid ? (
            <p className="mt-1 text-danger">
              {text(
                "Choose valid dates within a maximum of 30 days.",
                "Escolha datas válidas dentro de no máximo 30 dias.",
              )}
            </p>
          ) : null}
        </div>
        <p className="text-xs text-text-muted">
          {text("Recipe", "Receita")}: {rule.name}
        </p>
      </div>
    </Overlay>
  );
}

function RecipeEditor({
  data,
  input,
  existing,
  busy,
  onChange,
  onSubmit,
}: {
  data: AiSettings;
  input: AiRuleInput;
  existing: boolean;
  busy: boolean;
  onChange: (input: AiRuleInput) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const patch = (value: Partial<AiRuleInput>) => onChange({ ...input, ...value });
  const config = (value: Partial<AiRuleConfig>) => patch({ config: { ...input.config, ...value } });
  const planner = input.config.planner ?? { activities: false, workRequests: false, workRequestBoardId: null, autoCreateActivities: false, autoApplyConfidence: 0.9 };
  const reconciliationWindow = scanWindowFor(input.config);
  const dailyEnabled = input.config.reconciliation.enabled;
  const reporting = input.config.reporting ?? { enabled: false, runAt: "07:00", timezone: input.config.reconciliation.timezone, channelRoles: [] };
  const setReconciliationWindow = (
    value: Partial<NonNullable<AiRuleConfig["reconciliation"]["window"]>>,
  ) =>
    config({
      reconciliation: {
        ...input.config.reconciliation,
        window: { ...reconciliationWindow, ...value },
      },
    });
  const stages = data.stages
    .filter((stage) => stage.pipelineId === input.pipelineId && stage.type === "open")
    .sort((a, b) => a.order - b.order);
  const allStages = data.stages
    .filter((stage) => stage.pipelineId === input.pipelineId)
    .sort((a, b) => a.order - b.order);
  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <fieldset disabled={busy} className="space-y-5">
        <Field label={text("Recipe name", "Nome da receita")}>
          <Input
            required
            maxLength={120}
            value={input.name}
            onChange={(event) => patch({ name: event.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={text("AI provider connection", "Conexão do provedor de IA")}>
            <Select
              required
              disabled={existing}
              value={input.connectionId}
              onChange={(event) => {
                const models = modelsForProvider(data, event.target.value);
                patch({
                  connectionId: event.target.value,
                  config: { ...input.config, model: models[0]?.id ?? input.config.model },
                });
              }}
            >
              <option value="">{text("Select", "Selecione")}</option>
              {data.connections
                .filter((connection) =>
                  ["openai", "deepseek", "groq", "openrouter"].includes(connection.provider),
                )
                .map((connection) => (
                  <option key={connection.id} value={connection.id}>
                    {connection.label}
                    {connection.active && connection.verified
                      ? " ✓"
                      : ` · ${text("test required", "teste necessário")}`}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={text("Quo connection", "Conexão Quo")}>
            <Select
              required
              disabled={existing}
              value={input.sourceConnectionId}
              onChange={(event) =>
                patch({
                  sourceConnectionId: event.target.value,
                  config: { ...input.config, channelIds: [] },
                })
              }
            >
              <option value="">{text("Select", "Selecione")}</option>
              {data.connections
                .filter((connection) => connection.provider === "quo")
                .map((connection) => (
                  <option key={connection.id} value={connection.id}>
                    {connection.label}
                  </option>
                ))}
            </Select>
          </Field>
          <Field
            label={text("Pipeline", "Pipeline")}
            description={
              existing
                ? text(
                    "Duplicate this recipe to use another pipeline or connection.",
                    "Duplique a receita para usar outro pipeline ou conexão.",
                  )
                : undefined
            }
          >
            <Select
              required
              disabled={existing}
              value={input.pipelineId}
              onChange={(event) =>
                patch({
                  pipelineId: event.target.value,
                  config: { ...input.config, transitions: [] },
                })
              }
            >
              <option value="">{text("Select", "Selecione")}</option>
              {data.pipelines.map((pipeline) => (
                <option key={pipeline.id} value={pipeline.id}>
                  {pipeline.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={text("Model snapshot", "Versão do modelo")}>
            <Select
              required
              value={input.config.model}
              onChange={(event) => config({ model: event.target.value })}
            >
              {modelsForProvider(data, input.connectionId).map((model) => (
                <option value={model.id} key={model.id}>
                  {model.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <fieldset className="space-y-2 rounded-lg border border-surface-border p-4">
          <legend className="px-1 text-sm font-semibold">
            {text("Authorized Quo numbers", "Números Quo autorizados")}
          </legend>
          {data.channels
            .filter((channel) => channel.connectionId === input.sourceConnectionId)
            .map((channel) => (
              <label className="flex items-start gap-2 text-sm" key={channel.id}>
                <input
                  className="mt-1 accent-brand"
                  type="checkbox"
                  checked={input.config.channelIds.includes(channel.id)}
                  onChange={(event) =>
                    config({
                      channelIds: event.target.checked
                        ? [...input.config.channelIds, channel.id]
                        : input.config.channelIds.filter((id) => id !== channel.id),
                    })
                  }
                />
                <span>
                  {channel.label} {channel.address}
                </span>
              </label>
            ))}
          {!data.channels.some((channel) => channel.connectionId === input.sourceConnectionId) ? (
            <p className="text-sm text-text-muted">
              {text(
                "Import Quo channels through Integrations/Inbox first.",
                "Importe primeiro os canais Quo por Integrações/Inbox.",
              )}
            </p>
          ) : null}
          <p className="text-xs text-text-muted">
            {text(
              "AI is limited to these channels. Inbox visibility is still workspace-wide; selecting a number does not create a Sales/team ACL.",
              "A IA é limitada a estes canais. A visibilidade do Inbox ainda é por workspace; selecionar um número não cria uma ACL de Sales/time.",
            )}
          </p>
        </fieldset>
        <div className="flex flex-wrap gap-4">
          {(["sms", "calls"] as const).map((source) => (
            <label className="flex items-center gap-2 text-sm" key={source}>
              <input
                type="checkbox"
                checked={input.config.sources.includes(source)}
                onChange={(event) =>
                  config({
                    sources: event.target.checked
                      ? [...input.config.sources, source]
                      : input.config.sources.filter((item) => item !== source),
                  })
                }
              />
              {source === "sms"
                ? "SMS"
                : text("Calls with available content", "Ligações com conteúdo disponível")}
            </label>
          ))}
        </div>
        {input.config.sources.includes("calls") ? (
          <Field
            label={text("Call content", "Conteúdo das ligações")}
            description={text(
              "Business/Scale access depends on Quo. Unavailable or pending content is disclosed and requires review.",
              "O acesso Business/Scale depende do Quo. Conteúdo indisponível ou pendente é informado e exige revisão.",
            )}
          >
            <Select
              value={input.config.callContent}
              onChange={(event) =>
                config({ callContent: event.target.value as AiRuleConfig["callContent"] })
              }
            >
              <option value="transcript">{text("Transcript", "Transcrição")}</option>
              <option value="summary">
                {text("Quo-generated summary", "Resumo gerado pelo Quo")}
              </option>
              <option value="both">
                {text("Transcript and Quo summary", "Transcrição e resumo Quo")}
              </option>
            </Select>
          </Field>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            label={text("Individual analysis context (days)", "Contexto da análise individual (dias)")}
            description={text(
              "Used when you analyze a single conversation from the lead panel. Reconciliation scans use the period chosen in the scan dialog.",
              "Usado ao analisar uma conversa individual no painel do lead. As varreduras de reconciliação usam o período escolhido no diálogo.",
            )}
          >
            <Input
              type="number"
              required
              min={1}
              max={30}
              value={input.config.lookbackDays}
              onChange={(event) => config({ lookbackDays: Number(event.target.value) })}
            />
          </Field>
          <Field
            label={text(
              "Wait after new activity (minutes)",
              "Espera após nova atividade (minutos)",
            )}
          >
            <Input
              type="number"
              required
              min={1}
              max={60}
              value={input.config.debounceMinutes}
              onChange={(event) => config({ debounceMinutes: Number(event.target.value) })}
            />
          </Field>
          <Field label={text("Output language", "Idioma da análise")}>
            <Select
              value={input.config.locale}
              onChange={(event) => config({ locale: event.target.value as AiRuleConfig["locale"] })}
            >
              <option value="pt-BR">Português (Brasil)</option>
              <option value="en">English</option>
            </Select>
          </Field>
        </div>
        <Field
          label={text("What should be analyzed?", "O que deve ser analisado?")}
          description={text(
            "Describe your qualification criteria and what counts as evidence. These instructions cannot grant new fields, transitions or external actions.",
            "Descreva seus critérios de qualificação e o que conta como evidência. Estas instruções não concedem novos campos, transições ou ações externas.",
          )}
        >
          <Textarea
            required
            minLength={10}
            maxLength={4000}
            rows={5}
            value={input.config.instructions}
            onChange={(event) => config({ instructions: event.target.value })}
          />
        </Field>
        <Field label={text("Execution mode", "Modo de execução")}>
          <Select
            value={input.config.mode}
            onChange={(event) => config({ mode: event.target.value as AiRuleConfig["mode"], planner: { ...planner, autoCreateActivities: false } })}
          >
            {["summary", "review", "automatic"].map((mode) => (
              <option value={mode} key={mode}>
                {modeLabel(mode)}
              </option>
            ))}
          </Select>
        </Field>
        {input.config.mode !== "summary" ? <fieldset className="space-y-3 rounded-lg border border-surface-border p-4">
          <legend className="px-1 text-sm font-semibold">{text("Action planner", "Planner de ações")}</legend>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={planner.activities} onChange={(event) => config({ planner: { ...planner, activities: event.target.checked, autoCreateActivities: false } })} />{text("Propose activities with conversation evidence", "Propor atividades com evidências da conversa")}</label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={planner.workRequests} onChange={(event) => config({ planner: { ...planner, workRequests: event.target.checked } })} />{text("Propose work requests (always human review)", "Propor solicitações de trabalho (sempre revisão humana)")}</label>
          {planner.workRequests ? <Field label={text("Destination work request board", "Quadro de destino das solicitações")}><Select aria-label={text("Destination work request board", "Quadro de destino das solicitações")} required value={planner.workRequestBoardId ?? ""} onChange={(event) => config({ planner: { ...planner, workRequestBoardId: event.target.value || null } })}><option value="">{text("Select a board", "Selecione um quadro")}</option>{data.workRequestBoards?.map((board) => <option value={board.id} key={board.id}>{board.name}</option>)}</Select><p className="mt-1 text-xs text-text-muted">{text("Create a board in Work Requests first if the list is empty.", "Se a lista estiver vazia, crie primeiro um quadro em Solicitações de trabalho.")}</p></Field> : null}
          {input.config.mode === "automatic" && planner.activities ? <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={planner.autoCreateActivities} onChange={(event) => config({ planner: { ...planner, autoCreateActivities: event.target.checked } })} />{text("Automatically create call/quote preparation tasks for me, without deadlines or calendar sync. Other activities and all work requests stay for review.", "Criar automaticamente para mim tarefas de ligação/preparação de orçamento, sem prazo nem sincronização com agenda. Outras atividades e todas as solicitações ficam para revisão.")}</label> : null}
          <Field label={text("Minimum automatic confidence", "Confiança mínima para automático")}><Input type="number" min={0.9} max={1} step={0.01} value={planner.autoApplyConfidence} onChange={(event) => config({ planner: { ...planner, autoApplyConfidence: Number(event.target.value) } })} /></Field>
        </fieldset> : null}
        <fieldset className="space-y-2 rounded-lg border border-surface-border p-4">
          <legend className="px-1 text-sm font-semibold">
            {text(
              "Fields allowed for extraction/proposals",
              "Campos permitidos para extração/propostas",
            )}
          </legend>
          {data.fields.map((field) => (
            <label className="flex items-start gap-2 text-sm" key={field.key}>
              <input
                className="mt-1"
                type="checkbox"
                checked={input.config.allowedFields.includes(field.key)}
                onChange={(event) =>
                  config({
                    allowedFields: event.target.checked
                      ? [...input.config.allowedFields, field.key]
                      : input.config.allowedFields.filter((key) => key !== field.key),
                  })
                }
              />
              <span>
                {field.label} <span className="text-xs text-text-muted">({field.dataType})</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2 rounded-lg border border-surface-border p-4">
          <legend className="px-1 text-sm font-semibold">{text("Contact fields allowed", "Campos de contato permitidos")}</legend>
          {data.contactFields.length ? data.contactFields.map((field) => (
            <label className="flex items-start gap-2 text-sm" key={field.key}>
              <input className="mt-1" type="checkbox" checked={(input.config.allowedContactFields ?? []).includes(field.key)} onChange={(event) => config({
                allowedContactFields: event.target.checked
                  ? [...(input.config.allowedContactFields ?? []), field.key]
                  : (input.config.allowedContactFields ?? []).filter((key) => key !== field.key),
              })} />
              <span>{field.label} <span className="text-xs text-text-muted">({field.dataType})</span></span>
            </label>
          )) : <p className="text-xs text-text-muted">{text("Create contact custom fields in Settings first.", "Crie campos personalizados de contato em Configurações primeiro.")}</p>}
        </fieldset>
        {input.config.mode !== "summary" ? (
          <fieldset className="space-y-3 rounded-lg border border-surface-border p-4">
            <legend className="px-1 text-sm font-semibold">
              {text("Allowed forward transitions", "Transições de avanço permitidas")}
            </legend>
            {input.config.transitions.map((transition, index) => (
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" key={index}>
                <Field label={text("From", "De")}>
                  <Select
                    value={transition.fromStageId}
                    onChange={(event) =>
                      config({
                        transitions: input.config.transitions.map((item, position) =>
                          position === index
                            ? { ...item, fromStageId: event.target.value, toStageId: "" }
                            : item,
                        ),
                      })
                    }
                  >
                    {stages.map((stage) => (
                      <option value={stage.id} key={stage.id}>
                        {stage.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={text("To", "Para")}>
                  <Select
                    required
                    value={transition.toStageId}
                    onChange={(event) =>
                      config({
                        transitions: input.config.transitions.map((item, position) =>
                          position === index ? { ...item, toStageId: event.target.value } : item,
                        ),
                      })
                    }
                  >
                    <option value="">{text("Select", "Selecione")}</option>
                    {stages
                      .filter(
                        (stage) =>
                          stage.order >
                          (stages.find((item) => item.id === transition.fromStageId)?.order ??
                            Infinity),
                      )
                      .map((stage) => (
                        <option value={stage.id} key={stage.id}>
                          {stage.name}
                        </option>
                      ))}
                  </Select>
                </Field>
                <Button
                  className="self-end"
                  onClick={() =>
                    config({
                      transitions: input.config.transitions.filter(
                        (_, position) => position !== index,
                      ),
                    })
                  }
                >
                  {text("Remove", "Remover")}
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={stages.length < 2 || input.config.transitions.length >= 30}
                onClick={() =>
                  config({
                    transitions: [
                      ...input.config.transitions,
                      { fromStageId: stages[0]?.id ?? "", toStageId: stages[1]?.id ?? "" },
                    ],
                  })
                }
              >
                {text("Add permitted transition", "Adicionar transição permitida")}
              </Button>
              <Button
                size="sm"
                disabled={stages.length < 2}
                onClick={() =>
                  config({
                    transitions: stages.slice(0, -1).map((stage, index) => ({
                      fromStageId: stage.id,
                      toStageId: stages[index + 1]!.id,
                    })),
                  })
                }
              >
                {text("Use recommended sequence", "Usar sequência recomendada")}
              </Button>
            </div>
          </fieldset>
        ) : null}
        <Alert tone={input.config.mode === "automatic" ? "warning" : "info"}>
          {text(
            "Changes use CRM permissions and an unchanged lead/source snapshot. Automatic mode fills empty non-numeric fields, advances authorized open stages, and may apply mapped won/lost/reactivated stages only with explicit final confirmation, direct evidence, high confidence and no ambiguity. Activity and work-request updates always require human review in this version. No reopening, finance, messages or downstream legacy automations are executed by this flow.",
            "As mudanças usam as permissões do CRM e um snapshot inalterado do lead/fontes. O automático preenche campos vazios não numéricos, avança etapas abertas autorizadas e pode aplicar etapas finais mapeadas de ganho/perda/reativação somente com confirmação explícita, evidência direta, alta confiança e sem ambiguidades. Atualizações de atividades e demandas exigem revisão humana nesta versão. Este fluxo não executa reabertura, financeiro, mensagens ou automações legadas subsequentes.",
          )}
        </Alert>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={input.enabled}
            onChange={(event) => patch({ enabled: event.target.checked })}
          />
          {text(
            "Enable this recipe",
            "Habilitar esta receita",
          )}
        </label>
        <p className="text-xs text-text-muted">{text("Required for manual analysis, scans and reports. Daily schedules have their own controls below.", "Necessário para análises manuais, varreduras e relatórios. Os agendamentos diários têm seus próprios controles abaixo.")}</p>
        <label className="flex items-start gap-2 text-sm">
          <input
            className="mt-1"
            type="checkbox"
            checked={input.scheduleEnabled}
            onChange={(event) => patch({ scheduleEnabled: event.target.checked })}
          />
          <span>
            {text(
              "Also analyze new imported content automatically after activation and the configured wait.",
              "Também analisar novo conteúdo importado automaticamente após a ativação e a espera configurada.",
            )}
          </span>
        </label>
        <fieldset className="space-y-3 rounded-lg border border-brand/30 bg-brand/5 p-4">
          <legend className="px-1 text-sm font-semibold">
            {text("Daily Quo reconciliation", "Reconciliação diária Quo")}
          </legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={input.config.reconciliation.enabled}
              onChange={(event) =>
                config({
                  reconciliation: { ...input.config.reconciliation, enabled: event.target.checked },
                })
              }
            />
            {text(
              "Run once per day for all imported conversations",
              "Executar uma vez por dia para todas as conversas importadas",
            )}
          </label>
          <p className="text-xs leading-5 text-text-muted">
            {text(
              "The time below applies only to this automatic daily run. To test now, use “Run scan now” in the recipe list; manual scans start immediately.",
              "O horário abaixo vale somente para esta execução automática diária. Para testar agora, use “Executar varredura agora” na lista da receita; varreduras manuais começam imediatamente.",
            )}
          </p>
          <Field
            label={text("Daily automation period", "Janela da automação diária")}
            description={text(
              "Used by the daily reconciliation. The manual scan keeps its own from/to dates.",
              "Usada pela reconciliação diária. A varredura manual mantém suas próprias datas De/Até.",
            )}
          >
            <Select
              value={input.config.reconciliation.dailyWindow ?? "yesterday_today"}
              onChange={(event) =>
                config({
                  reconciliation: {
                    ...input.config.reconciliation,
                    dailyWindow: event.target.value as "previous_day" | "yesterday_today",
                  },
                })
              }
            >
              <option value="previous_day">
                {text("Previous day only", "Somente o dia anterior")}
              </option>
              <option value="yesterday_today">
                {text("Yesterday + today", "Ontem + hoje")}
              </option>
            </Select>
          </Field>
          <div className="space-y-3 rounded-lg border border-surface-border bg-surface-panel p-3">
            <div>
              <p className="text-sm font-semibold">
                {text("Default manual scan period", "Período padrão da varredura manual")}
              </p>
              <p className="mt-1 text-xs leading-5 text-text-muted">
                {text(
                  "Used to pre-fill the scan dialog. The daily automatic run uses the daily automation window selected above.",
                  "Usado para preencher o diálogo de varredura. A execução automática diária usa a janela da automação diária selecionada acima.",
                )}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={text("Period", "Período")}>
                <Select
                  value={reconciliationWindow.mode}
                  onChange={(event) =>
                    setReconciliationWindow({
                      mode: event.target.value as NonNullable<
                        AiRuleConfig["reconciliation"]["window"]
                      >["mode"],
                    })
                  }
                >
                  <option value="yesterday_today">
                    {text("Yesterday + today", "Ontem + hoje")}
                  </option>
                  <option value="last_days">{text("Last N days", "Últimos N dias")}</option>
                  <option value="custom">{text("Custom dates", "Datas personalizadas")}</option>
                </Select>
              </Field>
              {reconciliationWindow.mode === "last_days" ? (
                <Field label={text("Days", "Dias")}>
                  <Input
                    type="number"
                    min={1}
                    max={30}
                    required
                    value={reconciliationWindow.days}
                    onChange={(event) =>
                      setReconciliationWindow({ days: Number(event.target.value) })
                    }
                  />
                </Field>
              ) : null}
            </div>
            {reconciliationWindow.mode === "custom" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={text("From", "De")}>
                  <Input
                    type="date"
                    required
                    value={reconciliationWindow.from ?? ""}
                    onChange={(event) => setReconciliationWindow({ from: event.target.value })}
                  />
                </Field>
                <Field label={text("To", "Até")}>
                  <Input
                    type="date"
                    required
                    value={reconciliationWindow.to ?? ""}
                    onChange={(event) => setReconciliationWindow({ to: event.target.value })}
                  />
                </Field>
              </div>
            ) : null}
            <p className="text-xs text-text-muted">
              {text("Timezone", "Fuso horário")}: {input.config.reconciliation.timezone}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              label={text("Daily run time", "Horário da execução diária")}
              description={text(
                "Applies only to the automatic daily reconciliation. Manual scans run immediately.",
                "Vale somente para a reconciliação automática diária. Varreduras manuais executam imediatamente.",
              )}
            >
              <Input
                disabled={!dailyEnabled}
                type="time"
                value={input.config.reconciliation.runAt}
                onChange={(event) =>
                  config({
                    reconciliation: { ...input.config.reconciliation, runAt: event.target.value },
                  })
                }
              />
            </Field>
            <Field label={text("Daily run timezone", "Fuso da execução diária")}>
              <Input
                disabled={!dailyEnabled}
                value={input.config.reconciliation.timezone}
                onChange={(event) =>
                  config({
                    reconciliation: {
                      ...input.config.reconciliation,
                      timezone: event.target.value,
                    },
                  })
                }
              />
            </Field>
            <Field label={text("Auto-apply confidence", "Confiança para aplicar")}>
              <Input
                type="number"
                min={0.5}
                max={1}
                step={0.05}
                value={input.config.reconciliation.autoApplyConfidence}
                onChange={(event) =>
                  config({
                    reconciliation: {
                      ...input.config.reconciliation,
                      autoApplyConfidence: Number(event.target.value),
                    },
                  })
                }
              />
            </Field>
          </div>
          {!dailyEnabled ? (
            <p className="rounded-lg border border-surface-border bg-surface-panel p-3 text-xs leading-5 text-text-muted">
              {text(
                "Daily execution is disabled. To use the time above, enable “Run once per day” first. Manual scans are unaffected.",
                "Execução diária desativada. Para usar o horário acima, habilite primeiro “Executar uma vez por dia”. Varreduras manuais não são afetadas.",
              )}
            </p>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={input.config.reconciliation.createMissingLeads}
              onChange={(event) =>
                config({
                  reconciliation: {
                    ...input.config.reconciliation,
                    createMissingLeads: event.target.checked,
                  },
                })
              }
            />
            {text(
              "Create a contact and lead when no exact phone match exists",
              "Criar contato e lead quando não houver correspondência exata por telefone",
            )}
          </label>
          <div className="space-y-2">
            <p className="text-xs font-semibold">
              {text("Outcome to stage mappings", "Mapeamento de outcome para etapa")}
            </p>
            {reconciliationOutcomes.map((outcome) => {
              const mapping = input.config.reconciliation.stageMappings.find(
                (item) => item.outcome === outcome,
              );
              return (
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr]" key={outcome}>
                  <span className="self-center text-sm">{outcome}</span>
                  <Select
                    value={mapping?.stageId ?? ""}
                    onChange={(event) =>
                      config({
                        reconciliation: {
                          ...input.config.reconciliation,
                          stageMappings: event.target.value
                            ? [
                                ...input.config.reconciliation.stageMappings.filter(
                                  (item) => item.outcome !== outcome,
                                ),
                                { outcome, stageId: event.target.value },
                              ]
                            : input.config.reconciliation.stageMappings.filter(
                                (item) => item.outcome !== outcome,
                              ),
                        },
                      })
                    }
                  >
                    <option value="">
                      {text("No automatic movement", "Sem movimento automático")}
                    </option>
                    {stagesForOutcome(outcome, allStages).map((stage) => (
                      <option value={stage.id} key={stage.id}>
                        {stage.name}
                      </option>
                    ))}
                  </Select>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-text-muted">
            {text(
              "Low-confidence results remain in review. Final stages such as Won and Lost require explicit evidence and will not move backward.",
              "Resultados com baixa confiança ficam em revisão. Etapas finais como Ganho e Perdido exigem evidência explícita e nunca retrocedem.",
            )}
          </p>
        </fieldset>
        <fieldset className="space-y-4 rounded-xl border border-brand/30 bg-brand/5 p-4">
          <legend className="px-1 text-sm font-semibold">{text("Executive daily report", "Relatório diário executivo")}</legend>
          <p className="text-xs leading-5 text-text-muted">{text("Reports analyze the selected Quo numbers, including contacts without CRM leads and existing customers. They consolidate Sales and Operations and use the recipe language. Manual generation is available in Reports.", "Os relatórios analisam os números Quo selecionados, incluindo contatos sem lead e clientes existentes. Consolidam Sales e Operações no idioma da receita. A geração manual está na aba Relatórios.")}</p>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={reporting.enabled} onChange={(event) => config({ reporting: { ...reporting, enabled: event.target.checked } })} />{text("Automatically generate the previous day's report", "Gerar automaticamente o relatório do dia anterior")}</label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={text("Report generation time", "Horário de geração do relatório")}><Input disabled={!reporting.enabled} type="time" value={reporting.runAt} onChange={(event) => config({ reporting: { ...reporting, runAt: event.target.value } })} /></Field>
            <Field label={text("Report timezone", "Fuso dos relatórios")}><Input value={reporting.timezone} onChange={(event) => config({ reporting: { ...reporting, timezone: event.target.value } })} /></Field>
          </div>
          <p className="text-xs text-text-muted">{reporting.enabled ? text(`Every day at ${reporting.runAt} (${reporting.timezone}), covering the previous calendar day.`, `Todos os dias às ${reporting.runAt} (${reporting.timezone}), cobrindo o dia anterior completo.`) : text("Automatic report generation is off. Use Generate report now for a test.", "A geração automática do relatório está desativada. Use Gerar relatório agora para testar.")}</p>
          <div className="space-y-3">
            <h4 className="text-sm font-semibold">{text("Number roles and action owners", "Função dos números e responsáveis pelas ações")}</h4>
            {data.channels.filter((channel) => input.config.channelIds.includes(channel.id)).map((channel) => {
              const role = reporting.channelRoles.find((entry) => entry.channelId === channel.id) ?? { channelId: channel.id, area: "both" as const, ownerMembershipId: null };
              const update = (value: Partial<typeof role>) => config({ reporting: { ...reporting, channelRoles: [...reporting.channelRoles.filter((entry) => entry.channelId !== channel.id && input.config.channelIds.includes(entry.channelId)), { ...role, ...value }] } });
              return <div className="grid gap-2 rounded-lg bg-surface-panel p-3 sm:grid-cols-3" key={channel.id}>
                <p className="self-center break-words text-sm">{channel.label}</p>
                <Field label={text("Area", "Área")}><Select value={role.area} onChange={(event) => update({ area: event.target.value as typeof role.area })}><option value="both">Sales + {text("Operations", "Operações")}</option><option value="sales">Sales</option><option value="operations">{text("Operations", "Operações")}</option></Select></Field>
                <Field label={text("Default action owner", "Responsável padrão das ações")}><Select value={role.ownerMembershipId ?? ""} onChange={(event) => update({ ownerMembershipId: event.target.value || null })}><option value="">{text("Choose when applying", "Escolher ao aplicar")}</option>{data.members?.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</Select></Field>
              </div>;
            })}
          </div>
        </fieldset>
        <Button
          type="submit"
          variant="primary"
          disabled={!input.config.channelIds.length || !input.config.sources.length}
        >
          {busy ? text("Saving⬦", "Salvando⬦") : text("Save AI recipe", "Salvar receita de IA")}
        </Button>
      </fieldset>
    </form>
  );
}

function BudgetEditor({
  connection,
  disabled,
  onSave,
}: {
  connection: AiSettings["connections"][number];
  disabled: boolean;
  onSave: (budget: AiBudget) => void;
}) {
  const [budget, setBudget] = useState<AiBudget>(connection.budget!);
  useEffect(() => setBudget(connection.budget!), [connection]);
  const usage = connection.usage;
  return (
    <details className="rounded-lg border border-surface-border p-4">
      <summary className="cursor-pointer text-sm font-semibold">
        {text("Shared daily limits and usage", "Limites diários e consumo compartilhados")} ·{" "}
        {connection.label}
      </summary>
      <div className="mt-4 space-y-3">
        <p className="text-sm text-text-muted">
          {usage
            ? `${usage.day} UTC · ${usage.requests} ${text("requests", "requisições")} · ${usage.knownTokens.toLocaleString()} ${text("known tokens", "tokens conhecidos")} · ${usage.heldTokens.toLocaleString()} ${text("held tokens (pending/unknown)", "tokens reservados (pendentes/desconhecidos)")}`
            : ""}
        </p>
        {usage?.unknownRequests ? (
          <Alert tone="warning">
            {text(
              "Some usage is unknown. Reservations are retained, and the request is not repeated automatically.",
              "Parte do consumo é desconhecida. As reservas são mantidas e a requisição não é repetida automaticamente.",
            )}
          </Alert>
        ) : null}
        <p className="text-xs text-text-muted">
          {text(
            "Known usage estimate, not an invoice",
            "Estimativa do consumo conhecido, não é fatura",
          )}
          :{" "}
          {new Intl.NumberFormat(undefined, {
            style: "currency",
            currency: "USD",
            maximumFractionDigits: 4,
          }).format((usage?.estimatedCostMicrousd ?? 0) / 1_000_000)}{" "}
          · openai-public-2026-10-28
        </p>
        <form
          className="grid gap-3 sm:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSave(budget);
          }}
        >
          <Field label={text("Daily token limit", "Limite diário de tokens")}>
            <Input
              disabled={disabled}
              required
              type="number"
              min={10_000}
              max={10_000_000}
              value={budget.dailyTokenLimit}
              onChange={(event) =>
                setBudget({ ...budget, dailyTokenLimit: Number(event.target.value) })
              }
            />
          </Field>
          <Field label={text("Daily request limit", "Limite diário de requisições")}>
            <Input
              disabled={disabled}
              required
              type="number"
              min={1}
              max={1000}
              value={budget.dailyRequestLimit}
              onChange={(event) =>
                setBudget({ ...budget, dailyRequestLimit: Number(event.target.value) })
              }
            />
          </Field>
          <Button className="self-end" disabled={disabled} type="submit">
            {text("Save limits", "Salvar limites")}
          </Button>
        </form>
        <p className="text-xs text-text-muted">
          {text(
            "All recipes share this connection's UTC-day limits. Each request reserves a conservative text-token ceiling before dispatch. Changing limits versions the connection and invalidates previous pending proposals.",
            "Todas as receitas compartilham os limites desta conexão por dia UTC. Cada requisição reserva um teto conservador de tokens de texto antes do envio. Alterar limites versiona a conexão e invalida propostas pendentes anteriores.",
          )}
        </p>
      </div>
    </details>
  );
}
