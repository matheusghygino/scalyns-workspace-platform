import { t } from "@scalyns/sdk";

export function DashboardPage(props: { workspaceId: string }) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{t("nav.dashboard")}</h2>
        <p className="mt-2 text-sm text-slate-500">{t("erp.dashboard_description")}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {dashboardCards.map((card) => (
          <div className="rounded-[22px] border border-surface-border bg-white p-5 shadow-sm" key={card.key}>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{card.label}</p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">{card.placeholder}</p>
            <p className="mt-1 text-xs text-slate-400">{t("erp.data_pending")}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

const dashboardCards = [
  { key: "revenue", label: "Revenue", placeholder: "R$ 0,00" },
  { key: "receivables", label: "Open receivables", placeholder: "R$ 0,00" },
  { key: "payables", label: "Open payables", placeholder: "R$ 0,00" },
  { key: "low_stock", label: "Low stock items", placeholder: "0" },
];
