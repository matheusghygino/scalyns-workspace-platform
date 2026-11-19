import { fetchJson, t } from "@scalyns/sdk";
import { Alert, Button, Input } from "@scalyns/ui";
import { useEffect, useState } from "react";
import { erpText as text } from "../erp-text";

export interface CrmLink { id: string; label?: string; }

export function CrmLinkPicker({ kind, label, onChange, selected, workspaceId }: { kind: "organization" | "contact"; label: string; onChange: (link: CrmLink | null) => void; selected: CrmLink | null; workspaceId: string }) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<CrmLink[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setResults([]); setError(false); setLoading(false);
    if (selected || !search.trim()) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      void (async () => {
        try {
          const query = encodeURIComponent(search.trim());
          const response = await fetchJson(kind === "organization" ? `/organizations?search=${query}&limit=5` : `/contacts/search?q=${query}&limit=5`, { signal: controller.signal, workspaceId });
          if (!response.ok) throw new Error("crm_search_failed");
          const payload = await response.json() as { organizations?: Array<{ id: string; name: string }>; contacts?: Array<{ contact: { id: string; fullName: string | null; primaryEmail: string | null } }> };
          if (!controller.signal.aborted) setResults(kind === "organization" ? (payload.organizations ?? []).map((item) => ({ id: item.id, label: item.name })) : (payload.contacts ?? []).map(({ contact }) => ({ id: contact.id, label: contact.fullName ?? contact.primaryEmail ?? contact.id })));
        } catch { if (!controller.signal.aborted) setError(true); }
        finally { if (!controller.signal.aborted) setLoading(false); }
      })();
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [kind, search, selected, workspaceId]);
  return <section className="space-y-2">
    <h3 className="text-sm font-medium">{label}</h3>
    {selected ? <div className="flex items-center justify-between gap-3 rounded-lg border border-surface-border bg-surface-canvas p-3"><span className="min-w-0 break-words text-sm">{selected.label ?? text("Existing CRM link", "Vínculo existente com o CRM")}</span><Button onClick={() => { onChange(null); setSearch(""); }} size="sm" variant="dangerSecondary">{t("common.remove")}</Button></div> : <>
      <Input aria-label={t(kind === "organization" ? "common.search_organizations" : "common.search_contacts")} onChange={(event) => setSearch(event.target.value)} placeholder={t(kind === "organization" ? "common.search_organizations" : "common.search_contacts")} type="search" value={search} />
      {loading ? <p className="text-xs text-text-muted" role="status">{t("common.loading")}</p> : null}
      {error ? <Alert tone="warning">{text("CRM search is unavailable for your access or connection. You can save this record without a new CRM link.", "A busca no CRM está indisponível para seu acesso ou conexão. Você pode salvar o cadastro sem um novo vínculo com o CRM.")}</Alert> : null}
      {results.length ? <ul className="max-h-48 overflow-auto rounded-lg border border-surface-border">{results.map((item) => <li key={item.id}><button className="w-full px-3 py-2 text-left text-sm hover:bg-surface-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus" onClick={() => { onChange(item); setSearch(""); }} type="button">{item.label}</button></li>)}</ul> : null}
      <p className="text-xs leading-5 text-text-muted">{t("common.link_existing")}</p>
    </>}
  </section>;
}
