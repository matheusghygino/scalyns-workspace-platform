import type { ErpDashboardDetailKind, ErpPeriodMetrics, ErpSnapshotMetrics } from "@scalyns/erp-domain";
import { erpText as text } from "../../erp-text";
import type { DashboardView, PeriodPreset, SectionId } from "./dashboard-model";

export function viewName(view: DashboardView): string {
  return { overview: text("Executive overview", "Visão executiva"), finance: text("Financial", "Financeiro"), sales: text("Sales", "Comercial"), inventory: text("Inventory", "Estoque") }[view];
}
export function presetName(preset: PeriodPreset): string {
  return { month: text("Month to date", "Mês até hoje"), "7d": text("Last 7 days", "Últimos 7 dias"), "30d": text("Last 30 days", "Últimos 30 dias"), quarter: text("Quarter to date", "Trimestre até hoje"), year: text("Year to date", "Ano até hoje"), custom: text("Custom period", "Personalizado") }[preset];
}
export function sectionName(id: SectionId): string {
  return {
    trend: text("Business performance", "Evolução do negócio"), insights: text("Points of attention", "Pontos de atenção"), aging: text("Receivables & payables aging", "Aging de contas a receber e pagar"),
    commitments: text("Next 30 days", "Próximos 30 dias"), pipeline: text("Commercial pipeline", "Esteira comercial"), categories: text("Expense composition", "Composição das despesas"),
    customers: text("Top customers", "Principais clientes"), items: text("Products & services", "Produtos e serviços"), stock: text("Inventory health", "Saúde do estoque"), agenda: text("Financial agenda", "Agenda financeira"),
  }[id];
}
export function statusName(status: string): string {
  return ({ draft: text("Draft", "Rascunho"), sent: text("Sent", "Enviado"), accepted: text("Accepted", "Aceito"), converted: text("Converted", "Convertido"), rejected: text("Rejected", "Rejeitado"), expired: text("Expired", "Expirado"), canceled: text("Canceled", "Cancelado"), confirmed: text("Confirmed", "Confirmado"), in_progress: text("In progress", "Em andamento"), fulfilled: text("Fulfilled", "Concluído"), partially_invoiced: text("Partly invoiced", "Faturado parcialmente"), invoiced: text("Invoiced", "Faturado"), issued: text("Issued", "Emitido"), partially_paid: text("Partly paid", "Pago parcialmente"), overdue: text("Overdue", "Vencido"), paid: text("Paid", "Pago"), open: text("Open", "Aberto"), recorded: text("Recorded", "Registrado"), out_of_stock: text("Out of stock", "Sem estoque"), low_stock: text("Low stock", "Estoque baixo"), healthy: text("Healthy", "Regular") } as Record<string, string>)[status] ?? status;
}
export function agingName(bucket: string): string {
  if (bucket === "current") return text("Not yet due", "A vencer / hoje");
  if (bucket === "undated") return text("No due date", "Sem vencimento");
  return `${bucket} ${text("days overdue", "dias de atraso")}`;
}

export interface DetailTarget { kind: ErpDashboardDetailKind; title: string; overdue?: boolean; recordId?: string; stockRisk?: "all" | "low" | "out"; }
export interface DashboardKpi {
  key: keyof ErpPeriodMetrics | keyof ErpSnapshotMetrics; label: string; definition: string; icon: string;
  scope: "period" | "snapshot"; format: "money" | "count" | "percent"; direction?: "up" | "down"; target?: DetailTarget;
}
export function dashboardKpis(view: DashboardView): DashboardKpi[] {
  const item = (key: DashboardKpi["key"], label: string, definition: string, scope: DashboardKpi["scope"] = "period", format: DashboardKpi["format"] = "money", kind?: ErpDashboardDetailKind, icon = "erp", direction?: DashboardKpi["direction"]): DashboardKpi => ({ key, label, definition, scope, format, icon, direction, ...(kind ? { target: { kind, title: label } } : {}) });
  const billed = item("billed", text("Billed", "Faturamento"), text("Valid issued invoices, by issue date. Drafts and void invoices are excluded.", "Cobranças emitidas válidas, pela data de emissão. Exclui rascunhos e anulações."), "period", "money", "invoices", "erp", "up");
  const received = item("received", text("Received", "Recebimentos"), text("Valid receipt records by payment date, including receipts for older invoices. Reversed receipts are excluded.", "Recebimentos válidos pela data do pagamento, inclusive de cobranças antigas. Exclui estornos."), "period", "money", "receipts", "activity", "up");
  const expenses = item("expenses", text("Issued expenses", "Despesas emitidas"), text("Valid obligations by issue date, whether paid or unpaid. This is not cash outflow.", "Obrigações válidas pela data de emissão, pagas ou em aberto. Não representa saída de caixa."), "period", "money", "expenses", "requests", "down");
  const operating = item("operatingBalance", text("Billed − expenses", "Faturamento − despesas"), text("Billed less issued expenses. Excludes cost of goods sold and other unrecorded adjustments: not net profit or bank balance.", "Faturamento menos despesas emitidas. Sem CMV e ajustes não registrados: não é lucro líquido nem saldo bancário."), "period", "money", undefined, "activity", "up");
  const receivables = item("openReceivables", text("Accounts receivable", "Contas a receber"), text("Current unpaid balance of all valid invoices, regardless of the selected period.", "Saldo atual não recebido de todas as cobranças válidas, independente do período selecionado."), "snapshot", "money", "receivables", "inbox");
  const payables = item("openPayables", text("Accounts payable", "Contas a pagar"), text("Current unpaid balance of all valid expenses, regardless of the selected period.", "Saldo atual não pago de todas as despesas válidas, independente do período selecionado."), "snapshot", "money", "payables", "requests");
  const inventory = item("inventoryValue", text("Inventory at catalog cost", "Estoque ao custo cadastrado"), text("Active tracked products: current quantity × current catalog cost. Items with no cost are excluded; this is not historical valuation.", "Produtos ativos controlados: quantidade atual × custo atual do catálogo. Itens sem custo ficam de fora; não é valorização histórica."), "snapshot", "money", "inventory", "apps");
  const unbilled = item("unbilledOrders", text("Orders to invoice", "Pedidos a faturar"), text("Open confirmed orders less valid linked invoices in this currency, floored at zero per order.", "Pedidos confirmados em aberto menos cobranças válidas vinculadas nesta moeda, limitado a zero por pedido."), "snapshot", "money", undefined, "inbox");
  if (view === "inventory") return [inventory,
    item("trackedItems", text("Tracked products", "Produtos controlados"), text("Active inventory-tracked products in this currency.", "Produtos ativos com controle de estoque nesta moeda."), "snapshot", "count", "inventory", "apps"),
    { ...item("stockouts", text("Out of stock", "Produtos sem estoque"), text("Products with quantity zero or negative.", "Produtos com quantidade zero ou negativa."), "snapshot", "count", "inventory", "apps"), target: { kind: "inventory", title: text("Out of stock", "Produtos sem estoque"), stockRisk: "out" } },
    { ...item("lowStockCount", text("At or below reorder point", "No ponto de reposição"), text("Products at or below their configured reorder point. Can overlap with out of stock.", "Produtos no ponto de reposição ou abaixo dele. Pode incluir produtos sem estoque."), "snapshot", "count", "inventory", "apps"), target: { kind: "inventory", title: text("Low stock", "Estoque baixo"), stockRisk: "low" } }];
  if (view === "finance") return [billed, received, expenses, operating, receivables, payables,
    { ...item("overdueReceivables", text("Overdue receivables", "Recebíveis vencidos"), text("Current balance with due date before today (UTC); today's due dates are not overdue.", "Saldo atual com vencimento anterior a hoje (UTC); vencimentos de hoje não estão atrasados."), "snapshot", "money", "receivables", "activity"), target: { kind: "receivables", title: text("Overdue receivables", "Recebíveis vencidos"), overdue: true } },
    { ...item("overduePayables", text("Overdue payables", "Pagáveis vencidos"), text("Current overdue obligations; excludes drafts, canceled obligations and paid balances.", "Obrigações vencidas atuais; exclui rascunhos, cancelamentos e saldos pagos."), "snapshot", "money", "payables", "activity"), target: { kind: "payables", title: text("Overdue payables", "Pagáveis vencidos"), overdue: true } }];
  if (view === "sales") return [billed,
    item("ordersConfirmed", text("Confirmed orders", "Pedidos confirmados"), text("Non-canceled, non-draft orders by confirmation date, falling back to creation date for old records.", "Pedidos válidos pela confirmação; criação é usada como fallback em registros antigos."), "period", "money", "orders", "inbox", "up"),
    item("averageInvoice", text("Average invoice", "Ticket médio faturado"), text("Billed amount divided by the number of valid invoices in the period.", "Faturamento dividido pela quantidade de cobranças válidas no período."), "period", "money", "invoices", "erp", "up"),
    item("approvalRate", text("Quote acceptance", "Aceite de orçamentos"), text("Accepted ÷ (accepted + rejected) decisions dated in the period. Drafts, pending and canceled quotes are excluded; not a cohort conversion rate.", "Aceitos ÷ (aceitos + rejeitados) com decisão no período. Exclui pendentes, rascunhos e cancelados; não é conversão de coorte."), "period", "percent", undefined, "pipeline", "up"),
    item("activeCustomers", text("Customers billed", "Clientes faturados"), text("Distinct customers with valid invoices in the period.", "Clientes distintos com cobranças válidas no período."), "period", "count", "invoices", "contacts", "up"),
    item("quotesCreated", text("Quotes created", "Orçamentos criados"), text("Quotes created in the period, including drafts. Their current states appear in the commercial pipeline.", "Orçamentos criados no período, incluindo rascunhos. Estados atuais aparecem na esteira comercial."), "period", "count", undefined, "requests"),
    unbilled, item("pendingQuotes", text("Quotes awaiting response", "Propostas aguardando resposta"), text("Current value of sent quotes, independent of the period. Not confirmed revenue.", "Valor atual dos orçamentos enviados, independente do período. Não é receita confirmada."), "snapshot", "money", undefined, "pipeline")];
  return [billed, received, expenses, operating, receivables, payables, inventory, unbilled];
}
