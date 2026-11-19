import { crmText as text } from "../use-crm-locale";

interface JobberRecord {
  jobberId: string;
  jobberWebUri?: string | null;
  jobberCreatedAt?: string | null;
  jobberUpdatedAt?: string | null;
  syncedAt?: string;
}
interface JobberClient extends JobberRecord { name?: string | null; primaryEmail?: string | null; primaryPhone?: string | null }
interface JobberJob extends JobberRecord { clientName?: string | null; completedAt?: string | null; endAt?: string | null; jobNumber?: string | null; jobStatus?: string | null; jobType?: string | null; startAt?: string | null; title?: string | null; total?: string | null; totalAmount?: string | null; currency?: string | null }
interface JobberVisit extends JobberRecord { clientName?: string | null; completedAt?: string | null; endAt?: string | null; jobNumber?: string | null; startAt?: string | null; title?: string | null; visitStatus?: string | null }
export interface CrmContact { id: string; fullName?: string | null; primaryEmail?: string | null; primaryPhone?: string | null; email?: string | null; phone?: string | null }
export interface CrmLead { id: string; title: string; status: string; source?: string | null }
interface TargetStage { id: string; name: string }

export interface ReconciliationPayload {
  pagination?: { queue: QueueId; page: number; limit: number; total: number; totals: Record<QueueId, number> };
  connected: boolean;
  connector?: { id: string; label: string; lastSyncAt?: string | null; status: string };
  queues: {
    clientsMissingCrmContact: Array<{ candidates?: MatchCandidate[]; jobberClient: JobberClient; reason: string }>;
    jobsMissingCrmLead: Array<{ candidates?: MatchCandidate[]; jobberJob: JobberJob; reason: string }>;
    serviceProgressLeads: Array<{ confidence?: number; crmLead: CrmLead; jobberVisit: JobberVisit; serviceStatus: string; strategy?: string; targetStage: TargetStage }>;
    completedJobsWithOpenCrmLead: Array<{ confidence?: number; crmLead: CrmLead; jobberJob: JobberJob; strategy?: string }>;
    recurringClientSignals: Array<{ avgDays: number | null; crmLead: CrmLead; jobCount: number; lastJobAt: string | null; recurringTag: string; targetStage?: TargetStage }>;
    existingCrmCardsWithJobberActivity: Array<{ confidence?: number; crmLead: CrmLead; jobberJob: JobberJob; strategy?: string; reconciled?: boolean; actionable?: boolean }>;
    reconciledCrmRecords?: Array<{ kind: string; jobberClient?: JobberClient; crmContact?: CrmContact; jobberJob?: JobberJob; crmLead?: CrmLead }>;
  };
  summary?: { clientsImported: number; contactsChecked: number; jobsImported: number; leadsChecked: number };
}

export interface MatchCandidate {
  address?: string;
  contactId?: string;
  email?: string;
  leadId?: string;
  name?: string;
  organizationName?: string;
  phone?: string;
  reason: string;
  score: number;
  status?: string;
  strategy: string;
  title?: string;
}
export interface ReviewCandidate { detail: string; id: string; label: string; reason: string; score: number; strategy: string }
export type ReviewAction = "create-contact" | "create-lead" | "move-stage" | "review-stage" | "apply-recurring" | "link-contact" | "link-lead";
export type QueueId = "contacts" | "leads" | "stages" | "closings" | "recurring" | "linked" | "history";
export interface ReviewItem {
  key: string;
  jobberId: string;
  name: string;
  subtitle: string;
  context: string;
  status: string;
  note: string;
  crmId?: string;
  confidence?: number;
  href?: string | null;
  action?: ReviewAction;
  linkAction?: "link-contact" | "link-lead";
  stageId?: string;
  tag?: string;
  candidates?: ReviewCandidate[];
  date?: string | null;
  dateLabel?: string;
  amount?: string | null;
  currency?: string | null;
  details: Array<{ label: string; value?: string | null }>;
}
export interface ReviewQueue { id: QueueId; label: string; description: string; actionLabel: string; items: ReviewItem[] }

export function buildReviewQueues(data: ReconciliationPayload | null): ReviewQueue[] {
  const queues = data?.queues;
  return [
    {
      id: "contacts", label: text("Contacts", "Contatos"), actionLabel: text("Create contacts", "Criar contatos"),
      description: text("Jobber clients without a CRM contact. Create a contact or link an existing one.", "Clientes Jobber sem contato no CRM. Crie um contato ou vincule um existente."),
      items: (queues?.clientsMissingCrmContact ?? []).map(({ candidates, jobberClient: client, reason }) => ({
        key: `contacts:${client.jobberId}`, jobberId: client.jobberId,
        name: client.name || client.primaryPhone || client.primaryEmail || text("Unnamed client", "Cliente sem nome"),
        subtitle: [client.primaryEmail, client.primaryPhone].filter(Boolean).join(" · "),
        context: text("No CRM contact", "Sem contato no CRM"), status: text("Not linked", "Sem vínculo"), note: reason,
        href: client.jobberWebUri, action: "create-contact" as const, linkAction: "link-contact" as const,
        candidates: candidateItems(candidates), date: client.jobberCreatedAt, dateLabel: text("Added to Jobber", "Adicionado no Jobber"), details: recordDetails(client),
      })),
    },
    {
      id: "leads", label: text("Leads", "Leads"), actionLabel: text("Reconcile leads", "Conciliar leads"),
      description: text("Reconcile Jobber services: reuse existing leads, mark completed work as Won and apply recurring customer information.", "Concilie os serviços Jobber: reutilize leads existentes, marque serviços concluídos como Ganho e preencha as informações de recorrência."),
      items: (queues?.jobsMissingCrmLead ?? []).map(({ candidates, jobberJob: job, reason }) => ({
        ...jobItem(job), key: `leads:${job.jobberId}`, context: text("No CRM lead", "Sem lead no CRM"), note: reason,
        action: "create-lead" as const, linkAction: "link-lead" as const, candidates: candidateItems(candidates),
      })),
    },
    {
      id: "stages", label: text("Stages", "Etapas"), actionLabel: text("Move leads", "Mover leads"),
      description: text("Scheduled or completed visits with a CRM stage update to review.", "Visitas agendadas ou concluídas com atualização de etapa para revisar."),
      items: (queues?.serviceProgressLeads ?? []).map(({ jobberVisit: visit, crmLead: lead, targetStage, confidence, serviceStatus }) => ({
        key: `stages:${visit.jobberId}:${lead.id}`, jobberId: visit.jobberId, name: visit.clientName || lead.title,
        subtitle: serviceTitle(visit), context: lead.title, status: serviceStatus === "completed" ? text("Completed", "Concluído") : text("Scheduled", "Agendado"),
        note: `${text("Target stage", "Etapa de destino")}: ${targetStage.name}`, crmId: lead.id, confidence, href: visit.jobberWebUri,
        action: "move-stage" as const, stageId: targetStage.id, date: visit.completedAt || visit.startAt,
        dateLabel: serviceStatus === "completed" ? text("Completed on", "Concluído em") : text("Scheduled for", "Agendado para"),
        details: [...recordDetails(visit), { label: text("Target stage", "Etapa de destino"), value: targetStage.name }],
      })),
    },
    {
      id: "closings", label: text("Closings", "Fechamentos"), actionLabel: text("Mark as won", "Marcar como ganho"),
      description: text("Completed Jobber jobs linked to open CRM leads.", "Serviços concluídos no Jobber vinculados a leads abertos no CRM."),
      items: (queues?.completedJobsWithOpenCrmLead ?? []).map(({ jobberJob: job, crmLead: lead, confidence }) => ({
        ...jobItem(job, lead), key: `closings:${job.jobberId}:${lead.id}`, confidence,
        note: text("Completed job; CRM lead is still open.", "Serviço concluído; o lead ainda está aberto no CRM."), action: "review-stage" as const,
      })),
    },
    {
      id: "recurring", label: text("Recurring", "Recorrência"), actionLabel: text("Apply recurrence", "Aplicar recorrência"),
      description: text("Review recurring service signals, apply the tag and the configured stage.", "Revise sinais de serviço recorrente e aplique a tag e a etapa configurada."),
      items: (queues?.recurringClientSignals ?? []).map(({ crmLead: lead, jobCount, avgDays, lastJobAt, recurringTag, targetStage }) => ({
        key: `recurring:${lead.id}`, jobberId: lead.id, crmId: lead.id, name: lead.title,
        subtitle: `${jobCount} ${text("jobs", "serviços")}${avgDays !== null ? ` · ${text("average interval", "intervalo médio")}: ${avgDays} ${text("days", "dias")}` : ""}`,
        context: targetStage?.name || lead.title, status: text("Recurring signal", "Sinal de recorrência"),
        note: `${text("Tag", "Tag")}: ${recurringTag}${targetStage ? ` · ${text("Target stage", "Etapa de destino")}: ${targetStage.name}` : ""}`,
        action: "apply-recurring" as const, stageId: targetStage?.id, tag: recurringTag, date: lastJobAt, dateLabel: text("Last job", "Último serviço"),
        details: [{ label: text("Recurring tag", "Tag de recorrência"), value: recurringTag }],
      })),
    },
    {
      id: "linked", label: text("Matched", "Correspondências"), actionLabel: text("Reconcile leads", "Conciliar leads"),
      description: text("CRM matches with Jobber information still to reconcile. Resolved items leave this queue.", "Correspondências com informações Jobber ainda a conciliar. Os resolvidos saem desta fila."),
      items: (queues?.existingCrmCardsWithJobberActivity ?? []).filter((item) => !item.reconciled && item.actionable !== false).map(({ jobberJob: job, crmLead: lead, confidence, strategy, reconciled, actionable }) => ({
        ...jobItem(job, lead), key: `linked:${job.jobberId}:${lead.id}`, confidence,
        status: reconciled ? text("Reconciled", "Conciliado") : job.jobStatus || lead.status,
        action: reconciled || actionable === false ? undefined : "create-lead" as const,
        note: strategy === "linked" ? text("Previously linked to this CRM lead.", "Vinculado anteriormente a este lead.") : `${text("Match method", "Método de correspondência")}: ${strategy || "—"}`,
      })),
    },
    {
      id: "history", label: text("Reconciled history", "Histórico conciliado"), actionLabel: "",
      description: text("Resolved records, for reference only. They are excluded from pending counts.", "Registros resolvidos, somente para consulta. Não entram nos contadores de pendências."),
      items: (queues?.reconciledCrmRecords ?? []).flatMap((record): ReviewItem[] => {
        if (record.jobberJob && record.crmLead) return [{ ...jobItem(record.jobberJob, record.crmLead), key: `history:job:${record.jobberJob.jobberId}`, status: text("Reconciled", "Conciliado") }];
        if (!record.jobberClient || !record.crmContact) return [];
        const client = record.jobberClient;
        return [{ key: `history:contact:${client.jobberId}`, jobberId: client.jobberId, name: client.name || record.crmContact.fullName || "—", subtitle: [client.primaryEmail, client.primaryPhone].filter(Boolean).join(" · "), context: record.crmContact.fullName || "", crmId: record.crmContact.id, status: text("Reconciled contact", "Contato conciliado"), note: "", details: recordDetails(client), href: client.jobberWebUri }];
      }),
    },
  ];
}

function candidateItems(candidates?: MatchCandidate[]): ReviewCandidate[] | undefined {
  return candidates?.map((candidate) => ({
    detail: [candidate.phone, candidate.email, candidate.status].filter(Boolean).join(" · "),
    id: candidate.contactId ?? candidate.leadId ?? "",
    label: candidate.name ?? candidate.title ?? text("Unnamed record", "Registro sem nome"),
    reason: candidate.reason,
    score: candidate.score,
    strategy: candidate.strategy,
  })).filter((candidate) => candidate.id);
}

function jobItem(job: JobberJob, lead?: CrmLead): Omit<ReviewItem, "key"> {
  return {
    jobberId: job.jobberId, name: job.clientName || lead?.title || job.title || serviceTitle(job), subtitle: serviceTitle(job),
    context: lead ? `${lead.title} · CRM: ${lead.status === "won" ? text("Won", "Ganho") : lead.status === "open" ? text("Open", "Aberto") : lead.status}` : "", status: job.jobStatus || (lead ? lead.status : text("Not linked", "Sem vínculo")), note: "",
    crmId: lead?.id, href: job.jobberWebUri, date: job.completedAt || job.startAt || job.jobberCreatedAt,
    dateLabel: job.completedAt ? text("Completed on", "Concluído em") : job.startAt ? text("Service date", "Data do serviço") : text("Added to Jobber", "Adicionado no Jobber"),
    amount: job.totalAmount ?? job.total, currency: job.currency,
    details: [...recordDetails(job), { label: text("Service type", "Tipo de serviço"), value: job.jobType }, { label: text("Service end", "Fim do serviço"), value: formatJobberDate(job.endAt) }],
  };
}

function recordDetails(record: JobberRecord) {
  return [
    { label: text("Jobber ID", "ID Jobber"), value: record.jobberId },
    { label: text("Added to Jobber", "Adicionado no Jobber"), value: formatJobberDate(record.jobberCreatedAt) },
    { label: text("Updated in Jobber", "Atualizado no Jobber"), value: formatJobberDate(record.jobberUpdatedAt) },
    { label: text("Imported on", "Importado em"), value: formatJobberDate(record.syncedAt) },
  ];
}

function serviceTitle(item: { jobNumber?: string | null; title?: string | null }) {
  return [item.jobNumber ? `#${item.jobNumber}` : "", item.title].filter(Boolean).join(" · ") || text("Untitled service", "Serviço sem título");
}

export function actionLabel(action: ReviewAction) {
  return {
    "create-contact": text("Create contact", "Criar contato"), "create-lead": text("Reconcile lead", "Conciliar lead"),
    "move-stage": text("Move lead", "Mover lead"), "review-stage": text("Mark as won", "Marcar como ganho"),
    "apply-recurring": text("Apply recurrence", "Aplicar recorrência"), "link-contact": text("Link contact", "Vincular contato"), "link-lead": text("Link lead", "Vincular lead"),
  }[action];
}

export function actionBody(item: ReviewItem, action: ReviewAction, linkedCrmId?: string) {
  switch (action) {
    case "create-contact": return { jobberClientId: item.jobberId };
    case "link-contact": return { jobberClientId: item.jobberId, contactId: linkedCrmId };
    case "create-lead": return { jobberJobId: item.jobberId };
    case "link-lead": return { jobberJobId: item.jobberId, leadId: linkedCrmId };
    case "move-stage": return { jobberVisitId: item.jobberId, leadId: item.crmId, stageId: item.stageId };
    case "apply-recurring": return { leadId: item.crmId, stageId: item.stageId, tag: item.tag };
    case "review-stage": return { jobberJobId: item.jobberId, leadId: item.crmId };
  }
}

export function formatJobberDate(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(text("en-US", "pt-BR"), { dateStyle: "short", timeStyle: "short" });
}

export function formatJobberAmount(item: ReviewItem) {
  if (item.amount === null || item.amount === undefined || !item.amount.trim()) return "";
  const amount = Number(item.amount);
  if (!Number.isFinite(amount)) return item.amount;
  const locale = text("en-US", "pt-BR");
  return item.currency && /^[A-Z]{3}$/.test(item.currency)
    ? amount.toLocaleString(locale, { style: "currency", currency: item.currency })
    : amount.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function searchText(value: string) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); }

export function crmRecordLabel(record: CrmContact | CrmLead) {
  if ("title" in record) return `${record.title}${record.source ? ` · ${record.source}` : ""}`;
  return [record.fullName || text("Unnamed contact", "Contato sem nome"), record.primaryEmail || record.email, record.primaryPhone || record.phone].filter(Boolean).join(" · ");
}
