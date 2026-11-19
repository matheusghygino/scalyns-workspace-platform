import { useEffect, useState } from "react";
import type { ApiRequest } from "./api-request";
import { Alert, Badge, Button, Field, LoadingState, Select } from "./primitives";

interface Consent { clientName: string; redirectHost: string; issuer: string; resource: string; scopes: Array<{ key: string; label: string }>; workspaces: Array<{ id: string; name: string; eligible: boolean }> }
export interface OAuthConsentProps { locale: "en" | "pt-BR"; request: ApiRequest }
export function OAuthConsent({ locale, request }: OAuthConsentProps) {
  const pt = locale === "pt-BR";
  const requestId = new URLSearchParams(window.location.search).get("request") ?? "";
  const [consent, setConsent] = useState<Consent | null>(null);
  const [workspaceId, setWorkspaceId] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        if (!/^[A-Za-z0-9_-]{20,200}$/.test(requestId)) throw new Error("invalid_request");
        const response = await request(`/oauth/interaction/${encodeURIComponent(requestId)}`, { signal: controller.signal });
        if (!response.ok) throw new Error("authorization_expired");
        const value = await response.json() as Consent;
        if (!controller.signal.aborted) { setConsent(value); setWorkspaceId(value.workspaces.find((entry) => entry.eligible)?.id ?? ""); }
      } catch { if (!controller.signal.aborted) setError(pt ? "Autorização indisponível ou expirada. Inicie a conexão novamente no cliente." : "Authorization unavailable or expired. Start the connection again in your client."); }
    })();
    return () => controller.abort();
  }, [requestId, pt, request]);
  async function submit(approve: boolean) {
    if (!consent || busy) return;
    setBusy(true); setError("");
    try {
      const response = await request(`/oauth/interaction/${encodeURIComponent(requestId)}/consent`, { method: "POST", csrf: true, body: { workspaceId: workspaceId || consent.workspaces[0]?.id, approve } });
      if (!response.ok) throw new Error("consent_denied");
      const result = await response.json() as { redirectUrl: string };
      if (!result.redirectUrl.startsWith(`${consent.issuer}/authorize/`)) throw new Error("invalid_redirect");
      window.location.assign(result.redirectUrl);
    } catch { setError(pt ? "Não foi possível concluir a autorização. Verifique seu acesso ao workspace." : "Authorization failed. Check your workspace access."); setBusy(false); }
  }
  return <main className="flex min-h-dvh items-center justify-center bg-surface-canvas p-6 text-text-primary"><section className="w-full max-w-xl space-y-5 rounded-panel border border-surface-border bg-surface-panel p-6">
    <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">Scalyns</p>
    <h1 className="text-xl font-semibold">{pt ? "Autorizar conexão" : "Authorize connection"}</h1>
    {error ? <Alert tone="danger">{error}</Alert> : null}
    {!consent && !error ? <LoadingState /> : null}
    {consent ? <>
      <p><strong>{consent.clientName}</strong> {pt ? "solicita acesso aos seus dados autorizados e poderá executar as ações abaixo." : "requests access to your authorized data and may perform the actions below."}</p>
      <Badge tone={consent.scopes.some((scope) => scope.key.endsWith(".write")) ? "warning" : "info"}>{consent.scopes.some((scope) => scope.key.endsWith(".write")) ? pt ? "Pode alterar dados" : "Can change data" : pt ? "Somente leitura" : "Read only"}</Badge>
      <Field label={pt ? "Workspace autorizado" : "Authorized workspace"}><Select disabled={busy} value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}><option value="" disabled>{pt ? "Selecione" : "Select"}</option>{consent.workspaces.map((entry) => <option disabled={!entry.eligible} key={entry.id} value={entry.id}>{entry.name}{entry.eligible ? "" : pt ? " — acesso insuficiente" : " — insufficient access"}</option>)}</Select></Field>
      <ul className="list-disc space-y-2 pl-5 text-sm">{consent.scopes.map((scope) => <li key={scope.key}>{pt ? scope.label : scope.key}</li>)}</ul>
      <p className="break-all text-xs text-text-muted">{pt ? "Destino autorizado" : "Authorized callback"}: {consent.redirectHost}</p>
      <p className="text-sm text-text-muted">{pt ? "A conexão ficará vinculada a este workspace. Você pode revogá-la em Conexões da conta." : "This connection is bound to this workspace. Revoke it from Account connections."}</p>
      <div className="flex justify-end gap-3"><Button disabled={busy || !consent.workspaces.length} onClick={() => void submit(false)}>{pt ? "Cancelar" : "Cancel"}</Button><Button disabled={busy || !workspaceId} onClick={() => void submit(true)} variant="primary">{busy ? pt ? "Autorizando…" : "Authorizing…" : pt ? "Autorizar acesso" : "Authorize access"}</Button></div>
    </> : null}
  </section></main>;
}
