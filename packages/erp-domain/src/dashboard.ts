/** Dashboard monetary values remain decimal strings, including aggregate/signed amounts. */
export interface ErpDashboardPeriod { from: string; to: string; }
export interface ErpPeriodMetrics {
  billed: string; received: string; expenses: string; operatingBalance: string; averageInvoice: string;
  invoiceCount: number; paymentCount: number; expenseCount: number; activeCustomers: number;
  ordersConfirmed: string; orderCount: number; quotesCreated: number; quotesAccepted: number; quotesRejected: number; approvalRate: number | null;
}
export interface ErpSnapshotMetrics {
  openReceivables: string; overdueReceivables: string; receivableCount: number; overdueReceivableCount: number;
  openPayables: string; overduePayables: string; payableCount: number; overduePayableCount: number;
  next30Receivables: string; next30Payables: string; unbilledOrders: string; openOrderCount: number;
  pendingQuotes: string; pendingQuoteCount: number; inventoryValue: string; trackedItems: number;
  stockouts: number; lowStockCount: number; unpricedItems: number;
}
export interface ErpRankingRow { id: string | null; label: string; amount: string; count: number; }
export interface ErpItemRanking { id: string | null; label: string; amount: string; quantity: string; }
export interface ErpStockRisk { id: string; label: string; sku: string | null; quantity: number; reorderPoint: number | null; unit: string; costPrice: string | null; }
export interface ErpDueRow { id: string; kind: "receivable" | "payable"; label: string; party: string | null; dueDate: string; amount: string; }
export interface ErpStatusRow { status: string; count: number; amount: string; }
export interface ErpDashboardAnalytics {
  workspaceId: string; generatedAt: string; asOf: string; currency: string; currencies: string[]; period: ErpDashboardPeriod;
  previousPeriod: ErpDashboardPeriod; grain: "day" | "week" | "month";
  current: ErpPeriodMetrics; previous: ErpPeriodMetrics; snapshot: ErpSnapshotMetrics;
  trend: Array<{ date: string; billed: string; received: string; expenses: string }>;
  aging: Array<{ bucket: string; receivables: string; payables: string; receivableCount: number; payableCount: number }>;
  commitments: Array<{ from: string; to: string; receivables: string; payables: string }>;
  quotes: ErpStatusRow[]; orders: ErpStatusRow[];
  topCustomers: ErpRankingRow[]; topItems: ErpItemRanking[]; expenseCategories: ErpRankingRow[];
  stockRisks: ErpStockRisk[]; dueSoon: ErpDueRow[]; movements: Array<{ type: string; count: number }>;
}
export type ErpDashboardDetailKind = "invoices" | "receipts" | "expenses" | "orders" | "receivables" | "payables" | "inventory";
export interface ErpDashboardDetailRow {
  id: string; label: string; party: string | null; status: string; date: string | null; dueDate: string | null;
  amount: string | null; balance: string | null; quantity: number | null;
}
export interface ErpDashboardDetails {
  workspaceId: string; rows: ErpDashboardDetailRow[]; total: number; page: number; limit: number; currency: string;
}
