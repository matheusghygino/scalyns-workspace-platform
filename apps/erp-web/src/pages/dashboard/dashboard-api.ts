import { fetchJson } from "@scalyns/sdk";
import { erpText as text } from "../../erp-text";

class DashboardRequestError extends Error {
  constructor(readonly status: number) { super("dashboard_request_failed"); }
}
export async function dashboardRequest<T>(path: string, workspaceId: string, signal: AbortSignal): Promise<T> {
  const response = await fetchJson(path, { workspaceId, signal });
  if (!response.ok) throw new DashboardRequestError(response.status);
  return response.json() as Promise<T>;
}
export function dashboardError(error: unknown): string {
  if (error instanceof DashboardRequestError) {
    if (error.status === 401) return text("Your session expired. Reload the ERP and sign in again.", "Sua sessão expirou. Recarregue o ERP e entre novamente.");
    if (error.status === 403) return text("Financial analysis requires the financial reports permission for this company.", "A análise financeira exige a permissão de relatórios financeiros nesta empresa.");
    if (error.status === 404) return text("This dashboard needs API v1.8.0 or newer. Update the API image as well as the ERP.", "Este dashboard precisa da API v1.8.0 ou superior. Atualize também a imagem da API.");
    if (error.status === 400) return text("Check your dates and currency. The maximum period is 366 days.", "Confira as datas e a moeda. O período máximo é de 366 dias.");
  }
  return text("Could not load the analysis. Check your connection and try again.", "Não foi possível carregar a análise. Confira sua conexão e tente novamente.");
}
