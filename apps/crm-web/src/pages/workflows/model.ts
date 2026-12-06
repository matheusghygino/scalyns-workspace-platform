import { crmText as text } from "../../use-crm-locale";

export type WorkflowTriggerType = "lead.created" | "lead.moved" | "lead.stage_dwell" | "lead.status_changed" | "lead.field_changed" | "activity.completed" | "communication.inbound" | "schedule.daily" | "manual";
export type WorkflowStepType = "update_lead" | "move_stage" | "create_activity" | "create_note" | "send_email" | "send_sms" | "notify_slack" | "http_request" | "run_ai_analysis" | "enroll_in_sequence" | "cancel_sequence_enrollment" | "stop" | "wait" | "branch";
export type WorkflowActionStepType = Exclude<WorkflowStepType, "wait" | "branch">;
export type ConditionOperator = "equals" | "not_equals" | "contains" | "not_contains" | "exists" | "not_exists" | "gt" | "gte" | "lt" | "lte" | "in" | "not_in";

export interface WorkflowTrigger {
  type: WorkflowTriggerType;
  pipelineId?: string;
  stageId?: string;
  fromStageId?: string;
  days?: number;
  status?: "won" | "lost";
  activityType?: string;
  channelId?: string;
  time?: string;
  timezone?: string;
}
export interface WorkflowRule { field: string; operator: ConditionOperator; value?: string | number | boolean }
export interface WorkflowConditions { match: "all" | "any"; rules: WorkflowRule[] }
export interface WorkflowStep { id: string; type: WorkflowStepType; config: Record<string, unknown> }
export interface WorkflowDefinition { limits?: { dailyRuns: number }; version: 2; trigger: WorkflowTrigger; conditions?: WorkflowConditions; steps: WorkflowStep[] }
export interface WorkflowTemplate { id: string; name: string; description: string; definition: WorkflowDefinition }

export const triggerTypes: WorkflowTriggerType[] = ["lead.created", "lead.moved", "lead.stage_dwell", "lead.status_changed", "lead.field_changed", "activity.completed", "communication.inbound", "schedule.daily", "manual"];
export const stepTypes: WorkflowStepType[] = ["update_lead", "move_stage", "create_activity", "create_note", "send_email", "send_sms", "notify_slack", "http_request", "run_ai_analysis", "enroll_in_sequence", "cancel_sequence_enrollment", "wait", "branch", "stop"];
export const actionStepTypes: WorkflowActionStepType[] = ["update_lead", "move_stage", "create_activity", "create_note", "send_email", "send_sms", "notify_slack", "http_request", "run_ai_analysis", "enroll_in_sequence", "cancel_sequence_enrollment", "stop"];

export function triggerTypeLabel(type: WorkflowTriggerType) {
  const labels: Record<WorkflowTriggerType, [string, string]> = {
    "lead.created": ["When a lead is created", "Quando um lead é criado"],
    "lead.moved": ["When a lead changes stage", "Quando um lead muda de etapa"],
    "lead.stage_dwell": ["After a lead stays in a stage", "Depois que um lead permanece em uma etapa"],
    "lead.status_changed": ["When a lead is won or lost", "Quando um lead é ganho ou perdido"],
    "lead.field_changed": ["When a lead field changes", "Quando um campo do lead muda"],
    "activity.completed": ["When an activity is completed", "Quando uma atividade é concluída"],
    "communication.inbound": ["When an SMS is received", "Quando um SMS é recebido"],
    "schedule.daily": ["On a daily schedule", "Em um agendamento diário"],
    manual: ["Only when run manually", "Somente quando executado manualmente"],
  };
  return text(...labels[type]);
}

export function stepTypeLabel(type: WorkflowStepType) {
  const labels: Record<WorkflowStepType, [string, string]> = {
    update_lead: ["Update lead", "Atualizar lead"],
    move_stage: ["Move stage", "Mover etapa"],
    create_activity: ["Create activity", "Criar atividade"],
    create_note: ["Add note", "Adicionar nota"],
    send_email: ["Send email", "Enviar e-mail"],
    send_sms: ["Send SMS", "Enviar SMS"],
    notify_slack: ["Notify Slack", "Notificar Slack"],
    http_request: ["Call webhook", "Chamar webhook"],
    run_ai_analysis: ["Run AI analysis", "Executar análise de IA"],
    enroll_in_sequence: ["Enroll in marketing sequence", "Inscrever em sequência de marketing"],
    cancel_sequence_enrollment: ["Cancel marketing sequence", "Cancelar sequência de marketing"],
    stop: ["Stop workflow", "Encerrar workflow"],
    wait: ["Wait / delay", "Esperar / atrasar"],
    branch: ["If / else branch", "Ramificação se / senão"],
  };
  return text(...labels[type]);
}

export function triggerLabel(definition: WorkflowDefinition) {
  const base = triggerTypeLabel(definition.trigger.type);
  return definition.trigger.stageId ? `${base} · ${text("specific stage", "etapa específica")}` : base;
}

export function emptyDefinition(): WorkflowDefinition {
  return { version: 2, trigger: { type: "lead.moved" }, steps: [] };
}

export function newStepId() {
  return `step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function newStep(type: WorkflowStepType): WorkflowStep {
  const config: Record<string, unknown> = {};
  if (type === "update_lead") { config.customFields = {}; config.addTags = []; config.removeTags = []; }
  if (type === "create_activity") { config.title = ""; config.activityType = "task"; config.dueInMinutes = 1440; config.priority = "medium"; config.assignToOwner = true; }
  if (type === "create_note") config.body = "";
  if (type === "send_email") { config.accountId = ""; config.templateId = ""; config.subject = ""; config.textBody = ""; }
  if (type === "send_sms") { config.channelId = ""; config.content = ""; }
  if (type === "notify_slack") { config.connectionId = ""; config.channelId = ""; config.text = ""; }
  if (type === "http_request") { config.url = ""; config.method = "POST"; config.body = ""; config.secret = ""; }
  if (type === "run_ai_analysis") config.ruleId = "";
  if (type === "enroll_in_sequence" || type === "cancel_sequence_enrollment") config.sequenceId = "";
  if (type === "wait") { config.minutes = 1440; config.reason = ""; }
  if (type === "branch") { config.conditions = { match: "all", rules: [] }; config.then = []; config.else = []; }
  return { id: newStepId(), type, config };
}

export function validateDefinition(definition: WorkflowDefinition): string[] {
  const errors: string[] = [];
  if (definition.steps.length === 0) errors.push(text("Add at least one step.", "Adicione pelo menos um passo."));
  if (definition.steps.length > 40) errors.push(text("A workflow supports at most 40 steps.", "Um workflow suporta no máximo 40 passos."));
  const validateSteps = (steps: WorkflowStep[], prefix: string) => {
    for (const [index, step] of steps.entries()) {
      const label = `${prefix}${index + 1}. ${stepTypeLabel(step.type)}:`;
      if (step.type === "wait") {
        const minutes = Number(step.config.minutes);
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 43_200) errors.push(`${label} ${text("wait must be between 1 and 43200 minutes.", "a espera deve ficar entre 1 e 43200 minutos.")}`);
      }
      if (step.type === "branch") {
        const thenSteps = Array.isArray(step.config.then) ? step.config.then as WorkflowStep[] : [];
        const elseSteps = Array.isArray(step.config.else) ? step.config.else as WorkflowStep[] : [];
        if (!thenSteps.length && !elseSteps.length) errors.push(`${label} ${text("add steps to the then or else path.", "adicione passos ao caminho então ou senão.")}`);
        validateSteps(thenSteps, `${label} ${text("then", "então")} › `);
        validateSteps(elseSteps, `${label} ${text("else", "senão")} › `);
      }
      if (step.type === "move_stage" && !step.config.stageId) errors.push(`${label} ${text("choose the destination stage.", "escolha a etapa de destino.")}`);
      if (step.type === "create_activity" && !String(step.config.title ?? "").trim()) errors.push(`${label} ${text("title is required.", "o título é obrigatório.")}`);
      if (step.type === "create_note" && !String(step.config.body ?? "").trim()) errors.push(`${label} ${text("note body is required.", "o corpo da nota é obrigatório.")}`);
      if (step.type === "send_email" && !step.config.accountId) errors.push(`${label} ${text("choose the sender account.", "escolha a conta de envio.")}`);
      if (step.type === "send_email" && !step.config.templateId && (!String(step.config.subject ?? "").trim() || !String(step.config.textBody ?? "").trim())) errors.push(`${label} ${text("choose a template or fill subject and body.", "escolha um template ou preencha assunto e corpo.")}`);
      if (step.type === "send_sms" && (!step.config.channelId || !String(step.config.content ?? "").trim())) errors.push(`${label} ${text("choose a channel and write the message.", "escolha um canal e escreva a mensagem.")}`);
      if (step.type === "notify_slack" && (!step.config.channelId || !String(step.config.text ?? "").trim())) errors.push(`${label} ${text("channel and message are required.", "canal e mensagem são obrigatórios.")}`);
      if (step.type === "http_request" && !/^https:\/\//.test(String(step.config.url ?? ""))) errors.push(`${label} ${text("use an HTTPS webhook URL.", "use uma URL de webhook HTTPS.")}`);
      if (step.type === "run_ai_analysis" && !step.config.ruleId) errors.push(`${label} ${text("choose an AI recipe.", "escolha uma receita de IA.")}`);
      if ((step.type === "enroll_in_sequence" || step.type === "cancel_sequence_enrollment") && !step.config.sequenceId) errors.push(`${label} ${text("choose a marketing sequence.", "escolha uma sequência de marketing.")}`);
    }
  };
  validateSteps(definition.steps, "");
  if (definition.trigger.type === "lead.stage_dwell" && (!definition.trigger.pipelineId || !definition.trigger.stageId || definition.trigger.days === undefined)) errors.push(text("Choose a pipeline, a stage and the number of days.", "Escolha um pipeline, uma etapa e a quantidade de dias."));
  if (definition.trigger.type === "schedule.daily" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(definition.trigger.time ?? "")) errors.push(text("Choose a daily time in HH:MM format.", "Escolha um horário diário no formato HH:MM."));
  return errors;
}

export function summarizeSteps(definition: WorkflowDefinition) {
  return definition.steps.map((step) => stepTypeLabel(step.type)).join(" → ");
}

const template = (id: string, name: [string, string], description: [string, string], definition: WorkflowDefinition): WorkflowTemplate => ({ id, name: text(...name), description: text(...description), definition });

export const workflowTemplates: WorkflowTemplate[] = [
  template("new-lead-task", ["New lead follow-up task", "Tarefa de acompanhamento de novo lead"], ["Create a call task for the lead owner and add a note with the source.", "Crie uma tarefa de ligação para o responsável e registre a origem em uma nota."], {
    version: 2, trigger: { type: "lead.created" }, steps: [
      { id: "step-1", type: "create_activity", config: { title: "Call {{contact.name}} about {{lead.title}}", activityType: "call", dueInMinutes: 1440, priority: "high", assignToOwner: true } },
      { id: "step-2", type: "create_note", config: { body: "Lead created from {{lead.source}}." } },
    ],
  }),
  template("new-lead-email", ["Welcome email for new leads", "E-mail de boas-vindas para novos leads"], ["Send a template to the primary contact and create a follow-up task.", "Envie um template ao contato principal e crie uma tarefa de acompanhamento."], {
    version: 2, trigger: { type: "lead.created" }, steps: [
      { id: "step-1", type: "send_email", config: { accountId: "", templateId: "" } },
      { id: "step-2", type: "create_activity", config: { title: "Follow up after the welcome email", activityType: "email_followup", dueInMinutes: 2880, priority: "medium", assignToOwner: true } },
    ],
  }),
  template("stage-note", ["Register stage change", "Registrar mudança de etapa"], ["Add a note documenting the movement and tag the lead.", "Adicione uma nota documentando a movimentação e marque o lead com uma tag."], {
    version: 2, trigger: { type: "lead.moved" }, steps: [
      { id: "step-1", type: "create_note", config: { body: "Workflow: lead moved stage." } },
      { id: "step-2", type: "update_lead", config: { addTags: ["workflow"], removeTags: [], customFields: {} } },
    ],
  }),
  template("advance-qualified", ["Advance qualified leads", "Avançar leads qualificados"], ["Move the lead to another stage and assign a follow-up task.", "Mova o lead para outra etapa e crie uma tarefa de acompanhamento."], {
    version: 2, trigger: { type: "lead.moved" }, steps: [
      { id: "step-1", type: "move_stage", config: { stageId: "" } },
      { id: "step-2", type: "create_activity", config: { title: "Prepare the proposal", activityType: "task", dueInMinutes: 1440, priority: "high", assignToOwner: true } },
    ],
  }),
  template("won-notify", ["Celebrate a won lead", "Celebrar um lead ganho"], ["Notify Slack, add a tag and create an onboarding task.", "Notifique no Slack, adicione uma tag e crie uma tarefa de onboarding."], {
    version: 2, trigger: { type: "lead.status_changed", status: "won" }, steps: [
      { id: "step-1", type: "update_lead", config: { addTags: ["won"], removeTags: [], customFields: {} } },
      { id: "step-2", type: "create_activity", config: { title: "Kick off onboarding for {{lead.title}}", activityType: "task", dueInMinutes: 1440, priority: "high", assignToOwner: true } },
      { id: "step-3", type: "notify_slack", config: { connectionId: "", channelId: "", text: "Lead won: {{lead.title}}" } },
    ],
  }),
  template("lost-review", ["Review a lost lead", "Revisar um lead perdido"], ["Create a review task and record the loss reason.", "Crie uma tarefa de revisão e registre o motivo da perda."], {
    version: 2, trigger: { type: "lead.status_changed", status: "lost" }, steps: [
      { id: "step-1", type: "create_note", config: { body: "Lost. Reason: {{lead.lostReason}}" } },
      { id: "step-2", type: "create_activity", config: { title: "Review lost opportunity", activityType: "task", dueInMinutes: 2880, priority: "medium", assignToOwner: true } },
    ],
  }),
  template("field-sync", ["React to a field change", "Reagir a mudança de campo"], ["Update the lead source and create a task when a specific field changes.", "Atualize a origem do lead e crie uma tarefa quando um campo específico mudar."], {
    version: 2, trigger: { type: "lead.field_changed" }, steps: [
      { id: "step-1", type: "update_lead", config: { addTags: ["field-updated"], removeTags: [], customFields: {} } },
      { id: "step-2", type: "create_activity", config: { title: "Confirm the updated information", activityType: "task", dueInMinutes: 1440, priority: "medium", assignToOwner: true } },
    ],
  }),
  template("activity-followup", ["Follow up after an activity", "Acompanhar após uma atividade"], ["Move the lead and create the next activity when a task is completed.", "Mova o lead e crie a próxima atividade quando uma tarefa for concluída."], {
    version: 2, trigger: { type: "activity.completed" }, steps: [
      { id: "step-1", type: "update_lead", config: { addTags: ["activity-done"], removeTags: [], customFields: {} } },
      { id: "step-2", type: "create_activity", config: { title: "Schedule the next conversation", activityType: "call", dueInMinutes: 2880, priority: "medium", assignToOwner: true } },
    ],
  }),
  template("sms-ai", ["Analyze an incoming SMS", "Analisar um SMS recebido"], ["Run the configured AI recipe when a new SMS arrives.", "Execute a receita de IA configurada quando um novo SMS chegar."], {
    version: 2, trigger: { type: "communication.inbound" }, steps: [
      { id: "step-1", type: "run_ai_analysis", config: { ruleId: "" } },
    ],
  }),
  template("manual-webhook", ["Send lead data to a webhook", "Enviar dados do lead para um webhook"], ["Manually post a signed payload to an external system.", "Envie manualmente um payload assinado para um sistema externo."], {
    version: 2, trigger: { type: "manual" }, steps: [
      { id: "step-1", type: "http_request", config: { url: "https://", method: "POST", body: "{\"leadId\":\"{{lead.id}}\",\"title\":\"{{lead.title}}\"}", secret: "" } },
    ],
  }),
  template("wait-followup", ["Wait before following up", "Esperar antes de acompanhar"], ["Wait one day, then create a follow-up task and a note.", "Espere um dia, depois crie uma tarefa de acompanhamento e uma nota."], {
    version: 2, trigger: { type: "lead.moved" }, steps: [
      { id: "step-1", type: "wait", config: { minutes: 1440, reason: "Wait before the next contact" } },
      { id: "step-2", type: "create_activity", config: { title: "Follow up with {{contact.name}}", activityType: "call", dueInMinutes: 0, priority: "high", assignToOwner: true } },
      { id: "step-3", type: "create_note", config: { body: "Automatic follow-up after a one-day wait." } },
    ],
  }),
  template("branch-qualified", ["Branch by source", "Ramificar por origem"], ["If the lead came from a campaign, create a high-priority task; otherwise add a review note.", "Se o lead veio de uma campanha, crie uma tarefa de alta prioridade; caso contrário, adicione uma nota de revisão."], {
    version: 2, trigger: { type: "lead.created" }, steps: [
      { id: "step-1", type: "branch", config: { conditions: { match: "all", rules: [{ field: "lead.source", operator: "contains", value: "campaign" }] }, then: [
        { id: "then-1", type: "create_activity", config: { title: "Call campaign lead {{contact.name}}", activityType: "call", dueInMinutes: 60, priority: "high", assignToOwner: true } },
      ], else: [
        { id: "else-1", type: "create_note", config: { body: "New lead outside the campaign source." } },
      ] } },
    ],
  }),
  template("daily-review", ["Daily review of open leads", "Revisão diária de leads abertos"], ["Every day at 09:00, create a review task for open leads in the selected pipeline. Keep the daily limit low until validated.", "Todos os dias às 09:00, crie uma tarefa de revisão para leads abertos no pipeline selecionado. Mantenha o limite diário baixo até validar."], {
    version: 2, trigger: { type: "schedule.daily", time: "09:00", timezone: "UTC" }, limits: { dailyRuns: 50 }, steps: [
      { id: "step-1", type: "create_activity", config: { title: "Review open opportunity {{lead.title}}", activityType: "task", dueInMinutes: 0, priority: "medium", assignToOwner: true } },
    ],
  }),
];






