import { fetchJson, getStoredWorkspaceId, setStoredWorkspaceId, setLocale, getLocale, t } from "@scalyns/sdk";
import { useEffect, useState } from "react";
import { CustomersPage } from "./pages/customers-page";
import { DashboardPage } from "./pages/dashboard-page";
import { ExpensesPage } from "./pages/expenses-page";
import { InventoryPage } from "./pages/inventory-page";
import { InvoicesPage } from "./pages/invoices-page";
import { ItemsPage } from "./pages/items-page";
import { OrdersPage } from "./pages/orders-page";
import { QuotesPage } from "./pages/quotes-page";
import { ReportsPage } from "./pages/reports-page";
import { SettingsPage } from "./pages/settings-page";
import { VendorsPage } from "./pages/vendors-page";

type ErpPage = "dashboard" | "customers" | "vendors" | "items" | "inventory" | "quotes" | "orders" | "invoices" | "payments" | "expenses" | "reports" | "settings";

interface WorkspaceState {
  id: string;
  label: string;
  permissions: string[];
}

export function App() {
  const [workspaceStatus, setWorkspaceStatus] = useState<"loading" | "ready" | "error">("loading");
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [page, setPage] = useState<ErpPage>("dashboard");

  useEffect(() => {
    const stored = getStoredWorkspaceId();
    if (!stored) {
      const params = new URLSearchParams(globalThis.location.search);
      const ws = params.get("workspaceId");
      if (ws) {
        setStoredWorkspaceId(ws);
      }
    }
    void loadMe();
  }, []);

  async function loadMe() {
    try {
      const response = await fetchJson("/auth/me", { workspaceId: getStoredWorkspaceId() });
      if (!response.ok) {
        setWorkspaceStatus("error");
        return;
      }
      const data = await response.json() as { currentWorkspaceId?: string; workspaces?: Array<{ id: string; name: string }>; permissions?: string[] };
      if (data.currentWorkspaceId) {
        setStoredWorkspaceId(data.currentWorkspaceId);
        setWorkspace({
          id: data.currentWorkspaceId,
          label: data.workspaces?.find((w) => w.id === data.currentWorkspaceId)?.name ?? "Workspace",
          permissions: data.permissions ?? [],
        });
        setWorkspaceStatus("ready");
      } else {
        setWorkspaceStatus("error");
      }
    } catch {
      setWorkspaceStatus("error");
    }
  }

  const isDev = import.meta.env.DEV;

  if (workspaceStatus === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      </div>
    );
  }

  if (workspaceStatus === "error") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
        <h1 className="text-2xl font-semibold">{t("state.session_expired")}</h1>
        <p className="text-sm text-slate-500">{t("state.session_expired_description")}</p>
        <a
          className="rounded-xl bg-slate-900 px-6 py-2 text-sm font-medium text-white"
          href={isDev ? "http://localhost:3000" : "/"}
        >
          {t("common.go_to_login")}
        </a>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="flex items-center justify-between border-b border-surface-border bg-white px-6 py-3">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-semibold tracking-tight">Scalyns ERP</h1>
          <span className="text-xs text-slate-400">{workspace?.label}</span>
        </div>
        <div className="flex items-center gap-3">
          <select
            className="rounded-lg border border-surface-border px-2 py-1 text-xs"
            value={getLocale()}
            onChange={(e) => { setLocale(e.target.value as "en" | "pt-BR"); globalThis.location.reload(); }}
          >
            <option value="en">EN</option>
            <option value="pt-BR">PT-BR</option>
          </select>
        </div>
      </header>
      <div className="flex flex-1">
        <nav className="hidden w-56 shrink-0 border-r border-surface-border bg-white p-4 md:block">
          <ul className="space-y-1">
            {sidebarItems.map((item) => (
              <li key={item.key}>
                <button
                  className={`w-full rounded-lg px-3 py-2 text-left text-sm font-medium ${page === item.key ? "bg-slate-100 text-slate-900" : "text-slate-600 hover:bg-slate-50"}`}
                  type="button"
                  onClick={() => setPage(item.key as ErpPage)}
                >
                  {t(item.label)}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <main className="min-w-0 flex-1 overflow-auto p-6">
          {page === "dashboard" ? <DashboardPage workspaceId={workspace!.id} /> : page === "customers" ? <CustomersPage workspaceId={workspace!.id} /> : page === "vendors" ? <VendorsPage workspaceId={workspace!.id} /> : page === "items" ? <ItemsPage workspaceId={workspace!.id} /> : page === "inventory" ? <InventoryPage workspaceId={workspace!.id} /> : page === "quotes" ? <QuotesPage workspaceId={workspace!.id} /> : page === "orders" ? <OrdersPage workspaceId={workspace!.id} /> : page === "invoices" ? <InvoicesPage workspaceId={workspace!.id} /> : page === "expenses" ? <ExpensesPage workspaceId={workspace!.id} /> : page === "reports" ? <ReportsPage workspaceId={workspace!.id} /> : page === "settings" ? <SettingsPage workspaceId={workspace!.id} /> : <PlaceholderPage label={t(`nav.${page}`)} />}
        </main>
      </div>
    </div>
  );
}

const sidebarItems = [
  { key: "dashboard", label: "nav.dashboard" },
  { key: "customers", label: "erp.customers" },
  { key: "vendors", label: "erp.vendors" },
  { key: "items", label: "erp.products_services" },
  { key: "quotes", label: "erp.quotes_list" },
  { key: "orders", label: "erp.orders_list" },
  { key: "invoices", label: "erp.invoices_list" },
  { key: "inventory", label: "erp.inventory" },
  { key: "payments", label: "erp.payments" },
  { key: "expenses", label: "erp.expenses" },
  { key: "reports", label: "erp.reports" },
  { key: "settings", label: "nav.settings" },
];

function PlaceholderPage(props: { label: string }) {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="text-center">
        <h2 className="text-2xl font-semibold text-slate-950">{props.label}</h2>
        <p className="mt-2 text-sm text-slate-500">{t("common.coming_soon")}</p>
      </div>
    </div>
  );
}
