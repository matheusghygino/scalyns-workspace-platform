import * as z from "zod/v4";
import { marketingSequenceGetInput, marketingSequenceListInput, marketingSequenceMetricsInput, marketingSequencePreviewInput } from "./marketing-sequences.js";

export type ProductAppKey = "crm" | "erp";
export interface WorkspaceAccessContext {
  workspaceId: string;
  membershipId: string;
  appKeys: ProductAppKey[];
  isAdmin: boolean;
  roleKey?: string;
  permissions: string[];
  features?: { integrationHub?: boolean };
}

export const assistantScopes = [
  "workspace.memberships.read",   "crm.contacts.read", "crm.leads.read", "crm.pipelines.read", "crm.activities.read", "crm.communications.read",
  "crm.leads.write", "crm.activities.write", "crm.automations.write", "crm.actions.write",
  "crm.reconciliation.read", "crm.reconciliation.write",
  "crm.marketing.read", "crm.marketing.manage", "crm.marketing.send",
  "erp.customers.read", "erp.vendors.read", "erp.items.read", "erp.inventory.read", "erp.quotes.read", "erp.orders.read", "erp.invoices.read", "erp.expenses.read", "erp.financial.read",
  "erp.quotes.write", "erp.orders.write", "erp.invoices.write", "erp.expenses.write",
] as const;
export type AssistantScope = typeof assistantScopes[number];
export const assistantMcpMaxRequestBodyBytes = 65_536;
export const assistantScopeLabels: Record<AssistantScope, string> = {
  "workspace.memberships.read": "Identificar seus workspaces (sem alternar a conexão)",
  "crm.contacts.read": "Consultar contatos autorizados do CRM", "crm.leads.read": "Consultar oportunidades autorizadas do CRM",
  "crm.pipelines.read": "Consultar pipelines e etapas", "crm.activities.read": "Consultar atividades autorizadas", "crm.communications.read": "Consultar evidências Quo autorizadas sem alterar o estado da caixa de entrada",
  "erp.customers.read": "Consultar clientes do ERP", "erp.vendors.read": "Consultar fornecedores do ERP",
  "erp.items.read": "Consultar catálogo do ERP", "erp.inventory.read": "Consultar estoque e valorização autorizados",
  "erp.quotes.read": "Consultar orçamentos", "erp.orders.read": "Consultar pedidos", "erp.invoices.read": "Consultar faturas",
  "erp.expenses.read": "Consultar despesas", "erp.financial.read": "Consultar indicadores e registros financeiros autorizados",
  "crm.leads.write": "Adicionar notas e atualizar oportunidades autorizadas", "crm.activities.write": "Criar, atualizar e concluir atividades autorizadas",
  "crm.automations.write": "Criar automa��es em rascunho",   "crm.actions.write": "Preparar, revisar e aplicar a��es confirmadas do CRM",
  "crm.reconciliation.read": "Consultar casos, evid�ncias, logs e linha do tempo de concilia��o autorizados",
  "crm.reconciliation.write": "Preparar e aplicar corre��es de concilia��o com confirma��o expl�cita",
  "crm.marketing.read": "Consultar sequ�ncias de marketing autorizadas", "crm.marketing.manage": "Criar e editar sequ�ncias de marketing em rascunho", "crm.marketing.send": "Ativar, pausar e inscrever contatos em sequ�ncias autorizadas",
  "erp.quotes.write": "Criar or�amentos em rascunho",
  "erp.orders.write": "Criar pedidos em rascunho", "erp.invoices.write": "Criar faturas em rascunho", "erp.expenses.write": "Criar despesas em rascunho",
};
const id = z.uuid();
const search = z.string().trim().min(2).max(120);
const pagination = { page: z.int().min(1).max(100_000).default(1), limit: z.int().min(1).max(50).default(25) };
const currency = z.string().regex(/^[A-Z]{3}$/);
const day = z.iso.date();
const period = { from: day, to: day };
const validPeriod = (value: { from?: string; to?: string }) => !value.from || !value.to || (value.from <= value.to && Date.parse(value.to) - Date.parse(value.from) <= 365 * 86_400_000);
const visibility = z.enum(["personal", "team", "workspace"]);
const campaignRecipient = { contactIds: z.array(id).max(500).optional(), contactTags: z.array(z.string().max(80)).max(50).optional(), leadIds: z.array(id).max(500).optional(), leadTags: z.array(z.string().max(80)).max(50).optional(), allContacts: z.boolean().optional(), allLeads: z.boolean().optional(), ownerMembershipId: id.optional(), pipelineId: id.optional(), stageId: id.optional() };
const emailSegment = z.strictObject({ ...campaignRecipient, manualRecipients: z.array(z.strictObject({ email: z.string().email(), name: z.string().max(120).optional() })).max(200).optional() });
const smsSegment = z.strictObject({ ...campaignRecipient, country: z.enum(["US", "BR"]).optional(), manualRecipients: z.array(z.strictObject({ phone: z.string().trim().min(3).max(40), name: z.string().max(120).optional() })).max(200).optional() });
const documentKinds = ["quote", "order", "invoice", "expense"] as const;
const documentFilters = z.strictObject({ kind: z.enum(documentKinds), ...pagination, search: search.optional(), status: z.string().min(1).max(30).optional(), customerId: id.optional(), vendorId: id.optional() });
const tool = <S extends z.ZodType>(description: string, input: S, scopes: AssistantScope[], app: "crm" | "erp" | null) => ({ description, input, scopes, app });

/** One closed contract for the internal assistant and remote MCP. No SQL, URL, actor or tenant arguments. */
export const assistantTools = {
  workspace_list_accessible: tool("List minimal metadata for the authenticated user's active workspaces. The connection remains bound to its consented workspace.", z.strictObject({}), ["workspace.memberships.read"], null),
  workspace_get_runtime_diagnostics: tool("Read safe deployment diagnostics: API and contract versions, build metadata, catalog counts, compatibility and the latest worker heartbeat for the authorized workspace installation.", z.strictObject({}), ["workspace.memberships.read"], null),
  crm_search_contacts: tool("Search visible CRM contacts in the granted workspace, with bounded page pagination.", z.strictObject({ term: search, ...pagination, type: z.enum(["person", "organization"]).optional() }), ["crm.contacts.read"], "crm"),
  crm_get_contact: tool("Read a visible CRM contact. Related organizations require their own visibility authorization.", z.strictObject({ id }), ["crm.contacts.read"], "crm"),
  crm_list_organizations: tool("Search visible CRM organizations by name, domain or sector. Private contact details are omitted.", z.strictObject({ ...pagination, search: search.optional() }), ["crm.contacts.read"], "crm"),
  crm_list_pipelines: tool("List readable pipelines and stages. Counts of leads are not included.", z.strictObject({ ...pagination, visibility: visibility.optional() }), ["crm.pipelines.read"], "crm"),
  crm_list_leads: tool("List visible opportunities. Filters only support pipeline, stage, owner, visibility and search.", z.strictObject({ ...pagination, pipelineId: id.optional(), stageId: id.optional(), ownerMembershipId: id.optional(), visibility: visibility.optional(), search: search.optional() }), ["crm.leads.read"], "crm"),
  crm_get_lead: tool("Read a visible opportunity without notes, provider payloads or arbitrary custom fields.", z.strictObject({ id }), ["crm.leads.read"], "crm"),
  crm_preview_lead_archive_batch: tool("Preview reversible archival for up to 50 explicitly selected opportunities. Returns eligibility and blocking reasons without writing anything.", z.strictObject({ items: z.array(z.strictObject({ leadId: id, expectedUpdatedAt: z.iso.datetime({ offset: true }).optional() })).min(1).max(50) }), ["crm.leads.read"], "crm"),
  crm_get_pipeline_summary: tool("Read existing pipeline KPIs, preserving current visibility. leadsToday uses creation date in the requested timezone; negotiation totals are separated by currency.", z.strictObject({ id, ownerMembershipId: id.optional(), search: search.optional(), timezone: z.string().max(80).refine((value) => { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } }).default("UTC") }), ["crm.pipelines.read", "crm.leads.read"], "crm"),
  crm_list_activities: tool("List visible activities. dueFrom/dueTo filter due date, not calendar start time.", z.strictObject({ ...pagination, status: z.enum(["pending", "completed", "canceled"]).optional(), type: z.enum(["task", "call", "meeting", "email_followup", "note", "visit"]).optional(), priority: z.enum(["low", "medium", "high", "urgent"]).optional(), dueFrom: z.iso.datetime({ offset: true }).optional(), dueTo: z.iso.datetime({ offset: true }).optional(), leadId: id.optional(), ownerMembershipId: id.optional(), search: search.optional() }).refine((value) => !value.dueFrom || !value.dueTo || (value.dueFrom <= value.dueTo && Date.parse(value.dueTo) - Date.parse(value.dueFrom) <= 93 * 86_400_000), "Invalid or excessive due-date range"), ["crm.activities.read"], "crm"),
  crm_get_activity: tool("Read a visible, non-archived activity without calendar connector data.", z.strictObject({ id }), ["crm.activities.read"], "crm"),
  crm_get_quo_conversation_evidence: tool("Read a bounded, persisted Quo SMS evidence excerpt without marking the conversation or messages as read. Phone numbers, provider payloads and read receipts are omitted.", z.strictObject({ conversationId: id, limit: z.int().min(1).max(50).default(25) }), ["crm.communications.read"], "crm"),
  crm_list_automations: tool("List workspace automations and their bounded run status. This never activates, pauses or runs an automation.", z.strictObject({}), ["crm.actions.write"], "crm"),
  crm_get_automation: tool("Read one workspace automation, including its restricted definition. This never activates, pauses or runs it.", z.strictObject({ id }), ["crm.actions.write"], "crm"),
  crm_get_automation_options: tool("List authorized pipelines, stages, email accounts/templates and Quo channels needed to prepare an automation draft. This never creates, activates or sends anything.", z.strictObject({}), ["crm.actions.write"], "crm"),
  crm_list_automation_runs: tool("List recent automation executions and failures for one automation or the workspace. Raw error text and payloads are omitted. This never retries or changes an automation.", z.strictObject({ automationId: id.optional(), limit: z.int().min(1).max(50).default(20) }), ["crm.actions.write"], "crm"),
  crm_get_reconciliation_overview: tool("Read the native reconciliation configuration, case counts, event states and identity-conflict count. This never applies a correction.", z.strictObject({}), ["crm.leads.read"], "crm"),
  crm_get_reconciliation_config: tool("Read reconciliation mode, enabled state, timezone and bounded rule settings. Automatic execution defaults to off.", z.strictObject({}), ["crm.leads.read"], "crm"),
  crm_list_reconciliation_cases: tool("List reconciliation cases with bounded evidence and the proposed correction. Nothing is applied by this read tool.", z.strictObject({ status: z.enum(["open", "prepared", "applied", "dismissed", "resolved", "superseded"]).optional(), caseType: z.string().min(1).max(100).optional(), severity: z.enum(["info", "warning", "critical"]).optional(), provider: z.string().min(1).max(40).optional(), search: search.optional(), ...pagination }), ["crm.leads.read"], "crm"),
  crm_get_reconciliation_case: tool("Read one reconciliation case, its evidence, conflicts, proposal and bounded decision/effect history.", z.strictObject({ id }), ["crm.leads.read"], "crm"),
  crm_list_reconciliation_duplicates: tool("List possible duplicate contact and opportunity cases only. This never merges or archives records.", z.strictObject({ ...pagination }), ["crm.leads.read"], "crm"),
  crm_list_reconciliation_logs: tool("List bounded reconciliation event receipts and failures. Provider payloads and raw error details are omitted.", z.strictObject({ state: z.enum(["pending", "processing", "processed", "ignored", "failed", "dead"]).optional(), ...pagination }), ["crm.leads.read"], "crm"),
  crm_get_contact_operational_timeline: tool("Read a visible contact's unified operational timeline across leads, activities, demands, Quo conversations/messages/calls, services, reconciliation decisions and audit. Private message bodies and provider payloads are omitted.", z.strictObject({ contactId: id, limit: z.int().min(1).max(200).default(100) }), ["crm.contacts.read"], "crm"),
  crm_get_reconciliation_scan: tool("Read the status and counts of a requested full or incremental reconciliation scan. Without runId, return the latest run.", z.strictObject({ runId: id.optional() }), ["crm.leads.read"], "crm"),
  crm_list_reconciliation_scan_runs: tool("List bounded reconciliation scan requests and their outcomes. This never starts a scan.", z.strictObject({ ...pagination }), ["crm.leads.read"], "crm"),
  crm_list_reconciliation_changes: tool("List applied, failed or reverted reconciliation effects with resource identifiers. Raw provider payloads are omitted.", z.strictObject({ caseId: id.optional(), status: z.enum(["pending", "applied", "failed", "reverted"]).optional(), ...pagination }), ["crm.leads.read"], "crm"),
  crm_list_reconciliation_review: tool("List reconciliation cases that still require human review (open or prepared), ordered by severity and age.", z.strictObject({ ...pagination }), ["crm.leads.read"], "crm"),
  crm_preview_reconciliation_batch: tool("Preview up to 50 reconciliation cases side by side, including conflicts and whether each can be applied. Nothing is written.", z.strictObject({ caseIds: z.array(id).min(1).max(50) }), ["crm.leads.read"], "crm"),
  crm_list_work_requests: tool("List visible operational demands with bounded filters. Due-date absence is not treated as overdue.", z.strictObject({ ...pagination, status: z.enum(["new", "todo", "in_progress", "waiting", "done", "archived", "canceled"]).optional(), priority: z.enum(["low", "normal", "high", "urgent"]).optional(), ownerMembershipId: id.optional(), contactId: id.optional(), search: search.optional(), overdue: z.enum(["true", "false"]).optional() }), ["crm.activities.read"], "crm"),
  crm_get_work_request: tool("Read one visible operational demand without raw provider payloads.", z.strictObject({ id }), ["crm.activities.read"], "crm"),
  crm_list_email_campaigns: tool("List email marketing campaigns with aggregate delivery stats. Nothing is sent.", z.strictObject({}), ["crm.actions.write"], "crm"),
  crm_get_email_campaign: tool("Read one email marketing campaign and its bounded recipient list. Nothing is sent.", z.strictObject({ id }), ["crm.actions.write"], "crm"),
  crm_estimate_email_campaign: tool("Estimate the deliverable and opted-out audience for an email campaign segment without creating or sending anything.", z.strictObject({ segmentConfig: emailSegment }), ["crm.actions.write"], "crm"),
  crm_list_sms_campaigns: tool("List SMS marketing campaigns with aggregate delivery stats. Nothing is sent.", z.strictObject({}), ["crm.actions.write"], "crm"),
  crm_get_sms_campaign: tool("Read one SMS marketing campaign and its bounded recipient list. Nothing is sent.", z.strictObject({ id }), ["crm.actions.write"], "crm"),
  crm_estimate_sms_campaign: tool("Estimate the deliverable and opted-out audience for an SMS campaign segment without creating or sending anything.", z.strictObject({ segmentConfig: smsSegment }), ["crm.actions.write"], "crm"),
  erp_get_financial_summary: tool("Read financial metrics for a currency and inclusive UTC business-date period (maximum 366 days). Snapshot balances are current, not historical. Operating balance is invoiced minus recognized expenses, not bank cash or net profit.", z.strictObject({ ...period, currency }).refine(validPeriod, "Invalid or excessive period"), ["erp.financial.read"], "erp"),
  erp_list_financial_records: tool("Read financial evidence. Period required for invoices/receipts/expenses/orders; receivables/payables are current snapshots and reject period filters.", z.strictObject({ kind: z.enum(["invoices", "receipts", "expenses", "orders", "receivables", "payables"]), ...pagination, currency, from: day.optional(), to: day.optional(), overdueOnly: z.boolean().optional(), recordId: id.optional() }).refine((value) => ["receivables", "payables"].includes(value.kind) ? !value.from && !value.to : Boolean(value.from && value.to) && value.overdueOnly === undefined, "Filters incompatible with record kind").refine(validPeriod, "Invalid or excessive period"), ["erp.financial.read"], "erp"),
  erp_search_customers: tool("Search ERP customers; tax identifiers and private contact details are omitted.", z.strictObject({ ...pagination, search: search.optional(), status: z.enum(["active", "inactive"]).optional(), customerType: z.enum(["person", "company"]).optional() }), ["erp.customers.read"], "erp"),
  erp_search_vendors: tool("Search ERP vendors; tax identifiers and private contact details are omitted.", z.strictObject({ ...pagination, search: search.optional(), status: z.enum(["active", "inactive"]).optional(), vendorType: z.enum(["person", "company"]).optional() }), ["erp.vendors.read"], "erp"),
  erp_search_items: tool("Search ERP products/services. Purchase costs and custom fields are omitted; each selling price retains its currency.", z.strictObject({ ...pagination, search: search.optional(), status: z.enum(["active", "inactive"]).optional(), itemType: z.enum(["product", "service"]).optional() }), ["erp.items.read"], "erp"),
  erp_list_inventory: tool("Read current inventory and cost valuation for one currency. Requires financial access. low can include zero stock below reorder point; unknown cost is null, not zero.", z.strictObject({ ...pagination, currency, stockRisk: z.enum(["all", "low", "out"]).default("all"), recordId: id.optional() }), ["erp.inventory.read"], "erp"),
  erp_list_documents: tool("List ERP quotes/orders/invoices/expenses. No period or currency filter; never aggregate different currencies. Scope and allowed status depend on kind.", documentFilters, [], "erp"),
  erp_get_document: tool("Read an ERP document and a bounded set of lines. Private billing details, notes and raw payments are omitted.", z.strictObject({ kind: z.enum(documentKinds), id }), [], "erp"),
  crm_list_marketing_sequences: tool("List workspace marketing sequences and their status. Nothing is sent.", marketingSequenceListInput, ["crm.marketing.read"], "crm"),
  crm_get_marketing_sequence: tool("Read one marketing sequence, its steps and recent enrollments. Nothing is sent.", marketingSequenceGetInput, ["crm.marketing.read"], "crm"),
  crm_get_marketing_sequence_metrics: tool("Read aggregate delivery and exit metrics for one marketing sequence.", marketingSequenceMetricsInput, ["crm.marketing.read"], "crm"),
  crm_preview_marketing_sequence_enrollment: tool("Preview which enrolled contacts are currently eligible or excluded from future sends, with reasons. Nothing is sent.", marketingSequencePreviewInput, ["crm.marketing.read"], "crm"),
} as const;
export type AssistantToolName = keyof typeof assistantTools;
export const assistantToolNames = Object.keys(assistantTools) as AssistantToolName[];
export function isAssistantToolName(name: string): name is AssistantToolName { return Object.hasOwn(assistantTools, name); }
export function requiredAssistantScopes(name: AssistantToolName, input: unknown): AssistantScope[] {
  if (name !== "erp_list_documents" && name !== "erp_get_document") return [...assistantTools[name].scopes];
  const value = z.object({ kind: z.enum(documentKinds) }).parse(input);
  const scope: Record<typeof documentKinds[number], AssistantScope> = { quote: "erp.quotes.read", order: "erp.orders.read", invoice: "erp.invoices.read", expense: "erp.expenses.read" };
  return [scope[value.kind]];
}
export function assistantInputJsonSchema(name: AssistantToolName) { return z.toJSONSchema(assistantTools[name].input, { target: "draft-7" }); }
export const assistantResultSchema = z.strictObject({ data: z.json(), page: z.int().optional(), limit: z.int().optional(), total: z.int().optional(), hasMore: z.boolean().optional(), truncated: z.boolean(), sources: z.array(z.strictObject({ app: z.enum(["crm", "erp", "workspace"]), kind: z.string().max(40), id: z.string().max(100), label: z.string().max(200) })).max(50) });
export type AssistantQueryResult = z.infer<typeof assistantResultSchema>;
export interface AssistantConnection { id: string; label: string; provider: string; models: string[]; apps: Array<"crm" | "erp"> }
export interface AssistantMessage { id: string; role: "user" | "assistant"; text: string; createdAt: string; sources: AssistantQueryResult["sources"]; actions: import("./assistant-actions.js").AssistantPendingAction[] }
export interface AssistantConversation { id: string; title: string; createdAt: string; updatedAt: string }
export type AssistantStreamEvent = { type: "status"; text: string } | { type: "delta"; text: string } | { type: "reset" } | { type: "done"; message: AssistantMessage; conversationId: string };
export interface AssistantAccessEvent { createdAt: string; tool: string; outcome: string; recordCount: number; correlationId: string }
export interface ConnectedAccount { id: string; clientName: string; workspaceId: string; workspaceName: string; scopes: AssistantScope[]; createdAt: string; revokedAt: string | null; recentAccess: AssistantAccessEvent[] }
