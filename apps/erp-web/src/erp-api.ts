import { fetchJson } from "@scalyns/sdk";
import { erpText as text } from "./erp-text";

export type ErpErrorKind = "network" | "permission" | "validation" | "missing" | "sku" | "rate_limit" | "server";

export class ErpRequestError extends Error {
  constructor(public readonly kind: ErpErrorKind) { super(kind); }
}

export function erpErrorKind(error: unknown): ErpErrorKind { return error instanceof ErpRequestError ? error.kind : "network"; }

export function erpErrorText(kind: ErpErrorKind): string {
  switch (kind) {
    case "permission": return text("Your access no longer allows this action. Contact your administrator.", "Seu acesso não permite esta ação. Fale com o administrador.");
    case "validation": return text("Check the information entered and try again.", "Confira as informações preenchidas e tente novamente.");
    case "missing": return text("This record is no longer available. Refresh the list.", "Este registro não está mais disponível. Atualize a lista.");
    case "sku": return text("This SKU is already in use. Choose another code and try again.", "Este SKU já está em uso. Escolha outro código e tente novamente.");
    case "rate_limit": return text("Too many attempts. Wait a moment and try again.", "Muitas tentativas. Aguarde um momento e tente novamente.");
    case "server": return text("The server could not complete this request. Try again.", "O servidor não conseguiu concluir a solicitação. Tente novamente.");
    default: return text("Could not reach the server. Check your connection and try again.", "Não foi possível acessar o servidor. Confira sua conexão e tente novamente.");
  }
}

export async function erpRequest<T>(path: string, options: Parameters<typeof fetchJson>[1]): Promise<T> {
  const response = await fetchJson(path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { message?: unknown };
    const skuConflict = typeof body.message === "string" && body.message.startsWith("sku_already_in_use:");
    throw new ErpRequestError(skuConflict ? "sku" : response.status === 401 || response.status === 403 ? "permission" : response.status === 400 ? "validation" : response.status === 404 ? "missing" : response.status === 429 ? "rate_limit" : "server");
  }
  return response.json() as Promise<T>;
}
