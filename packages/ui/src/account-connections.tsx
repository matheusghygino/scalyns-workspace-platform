import type { ConnectedAccount } from "@scalyns/api-contracts";
import { useEffect, useState } from "react";
import type { ApiRequest } from "./api-request";
import { Alert, Badge, Button, EmptyState, LoadingState, PageHeader } from "./primitives";

export interface AccountConnectionsProps { locale: "en" | "pt-BR"; request: ApiRequest }
export function AccountConnections({ locale, request }: AccountConnectionsProps) {
  const pt = locale === "pt-BR";
  const [rows, setRows] = useState<ConnectedAccount[] | null>(null); const [error, setError] = useState(""); const [busy, setBusy] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void request("/account/connections", { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("load_failed");
      const payload = await response.json() as { connections: ConnectedAccount[] };
      if (!controller.signal.aborted) setRows(payload.connections);
    }).catch(() => { if (!controller.signal.aborted) setError(pt ? "Não foi possível carregar suas conexões." : "Could not load your connections."); });
    return () => controller.abort();
  }, [pt, request]);
  async function revoke(id: string) {
    if (busy) return;
    setBusy(id); setError("");
    try {
      const response = await request(`/account/connections/${id}`, { method: "DELETE", csrf: true });
      if (!response.ok) throw new Error("revoke_failed");
      setRows((current) => current?.map((row) => row.id === id ? { ...row, revokedAt: new Date().toISOString() } : row) ?? null);
    } catch { setError(pt ? "Não foi possível revogar a conexão." : "Could not revoke the connection."); }
    finally { setBusy(""); }
  }
  return <div className="space-y-5"><PageHeader title={pt ? "Conexões da conta" : "Account connections"} description={pt ? "Controle os aplicativos externos autorizados a consultar e alterar seus dados." : "Manage external applications authorized to query and change your data."} />
    {error ? <Alert tone="danger">{error}</Alert> : null}
    {!rows && !error ? <LoadingState /> : rows?.length === 0 ? <EmptyState title={pt ? "Nenhuma conexão" : "No connections"} description={pt ? "As conexões autorizadas do ChatGPT e outros clientes aparecerão aqui." : "Authorized ChatGPT and other client connections appear here."} /> : rows?.map((row) => <section className="space-y-3 rounded-panel border border-surface-border bg-surface-panel p-5" key={row.id}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">{row.clientName}</h2><p className="text-sm text-text-muted">{row.workspaceName}</p></div><Badge tone={row.revokedAt ? "neutral" : "success"}>{row.revokedAt ? pt ? "Revogada" : "Revoked" : pt ? "Ativa" : "Active"}</Badge></div>
      <div className="flex flex-wrap items-center gap-2"><Badge tone={row.scopes.some((scope) => scope.endsWith(".write")) ? "warning" : "info"}>{row.scopes.some((scope) => scope.endsWith(".write")) ? pt ? "Pode alterar" : "Can change" : pt ? "Somente leitura" : "Read only"}</Badge><ul className="flex flex-wrap gap-2">{row.scopes.map((scope) => <li className="rounded bg-surface-canvas px-2 py-1 text-xs" key={scope}>{scope}</li>)}</ul></div>
      {row.recentAccess.length ? <details className="text-sm"><summary className="cursor-pointer">{pt ? "Acessos recentes" : "Recent access"}</summary><ul className="mt-2 space-y-2 text-text-muted">{row.recentAccess.map((event) => <li key={event.correlationId}>{new Date(event.createdAt).toLocaleString()} · {event.tool} · {event.outcome} · {event.recordCount}</li>)}</ul></details> : null}
      {!row.revokedAt ? <Button disabled={Boolean(busy)} onClick={() => void revoke(row.id)} variant="dangerSecondary">{pt ? "Revogar conexão" : "Revoke connection"}</Button> : null}
    </section>)}
  </div>;
}
