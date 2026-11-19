import { fetchJson, getLocale, integrationRequest, t } from "@scalyns/sdk";
import { Button, IntegrationHub } from "@scalyns/ui";
import { useEffect, useMemo, useState } from "react";

import { crmText as text } from "../use-crm-locale";
import { HowToGuideButton } from "../components/how-to-guide";
import { integrationsGuide } from "../guides";
import { fallbackIntegrationEntry, findCategory, integrationCategories, integrationCatalog, integrationMatchesSearch, type IntegrationCategoryId, type IntegrationEntry } from "./integrations/catalog";
import { IntegrationDetailView } from "./integrations/detail";
import {
  ConnectorInstance,
  ConnectionState,
  IntegrationLogo,
  RegistryDefinition,
  StatusPill,
  resolveConnectionState,
  useLocalized,
} from "./integrations/parts";
import { getApiErrorMessage } from "./integrations/setup-panels";

type CatalogFilter = "all" | "available" | "connected" | "attention" | "coming_soon";
type PageView = "explore" | "mine";
type DetailTab = "overview" | "how" | "setup" | "help";

interface CatalogItem {
  definition: RegistryDefinition;
  entry: IntegrationEntry;
  fallback: boolean;
  state: ConnectionState;
}

export function IntegrationsPage(props: { isAdmin?: boolean; workspaceId: string }) {
  const l = useLocalized();
  const [registry, setRegistry] = useState<RegistryDefinition[]>([]);
  const [configs, setConfigs] = useState<ConnectorInstance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<PageView>("explore");
  const [sharedManagement, setSharedManagement] = useState(() => new URLSearchParams(window.location.search).get("hub") === "1");
  const [hubEnabled, setHubEnabled] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(() => new URLSearchParams(window.location.search).get("integration"));
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<IntegrationCategoryId | "all">("all");
  const [statusFilter, setStatusFilter] = useState<CatalogFilter>("all");

  useEffect(() => { void loadAll(); }, [props.workspaceId]);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [registryResponse, configsResponse] = await Promise.all([
        fetchJson("/connectors/registry", { workspaceId: props.workspaceId }),
        fetchJson("/connectors/configs", { workspaceId: props.workspaceId }),
      ]);
      if (!registryResponse.ok) { setError(getApiErrorMessage(await registryResponse.json())); return; }
      if (!configsResponse.ok) { setError(getApiErrorMessage(await configsResponse.json())); return; }
      const registryPayload = await registryResponse.json() as { connectors: RegistryDefinition[]; integrationHubEnabled?: boolean };
      const configsPayload = await configsResponse.json() as { configs: ConnectorInstance[] };
      setRegistry(registryPayload.connectors ?? []);
      setHubEnabled(registryPayload.integrationHubEnabled === true);
      setConfigs(configsPayload.configs ?? []);
    } catch {
      setError(t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }

  function openDetail(key: string, tab: DetailTab = "overview") {
    setSelectedKey(key);
    setDetailTab(tab);
    setError("");
  }

  function setHubMode(open: boolean) {
    setSharedManagement(open);
    setSelectedKey(null);
    const url = new URL(window.location.href);
    if (open) url.searchParams.set("hub", "1"); else url.searchParams.delete("hub");
    window.history.replaceState(null, "", url);
  }

  function activate(item: CatalogItem) {
    if (item.fallback) setHubMode(true);
    else openDetail(item.definition.key);
  }

  const entries = useMemo(() => {
    const items: CatalogItem[] = [];
    for (const definition of registry) {
      const entry = integrationCatalog[definition.key] ?? fallbackIntegrationEntry(definition);
      items.push({ definition, entry, fallback: !integrationCatalog[definition.key], state: resolveConnectionState(definition, configs) });
    }
    return items.sort((a, b) => a.definition.label.localeCompare(b.definition.label));
  }, [registry, configs]);

  const featured = useMemo(() => entries.filter((item) => item.entry.featured && item.state !== "coming_soon"), [entries]);

  const categoriesWithCounts = useMemo(() => {
    return integrationCategories
      .map((item) => ({ ...item, count: entries.filter((entryItem) => entryItem.entry.category === item.id).length }))
      .filter((item) => item.count > 0);
  }, [entries]);

  const filtered = useMemo(() => {
    return entries.filter((item) => {
      if (category !== "all" && item.entry.category !== category) return false;
      if (statusFilter === "available" && item.state === "coming_soon") return false;
      if (statusFilter === "connected" && item.state !== "connected" && item.state !== "attention") return false;
      if (statusFilter === "attention" && item.state !== "attention" && item.state !== "error" && item.state !== "incomplete") return false;
      if (statusFilter === "coming_soon" && item.state !== "coming_soon") return false;
      return integrationMatchesSearch(item.entry, item.definition, search);
    });
  }, [entries, category, statusFilter, search]);

  const selected = selectedKey ? entries.find((item) => item.definition.key === selectedKey) : undefined;

  if (sharedManagement) return <div className="space-y-5"><Button onClick={() => { setHubMode(false); void loadAll(); }}>{text("Back to CRM integrations", "Voltar às integrações do CRM")}</Button><IntegrationHub key={props.workspaceId} workspaceId={props.workspaceId} locale={getLocale()} canManage={Boolean(props.isAdmin)} request={integrationRequest} returnApp="crm" crmUrl={`${window.location.origin}${window.location.pathname}?workspaceId=${encodeURIComponent(props.workspaceId)}`} /></div>;

  if (loading) {
    return <div className="flex items-center justify-center py-20"><p className="text-sm text-text-muted">{t("common.loading")}</p></div>;
  }

  if (selected) {
    return (
      <div className="space-y-6">
        {hubEnabled ? <Button onClick={() => setHubMode(true)}>{text("Shared connection and execution history", "Conexão compartilhada e histórico de execução")}</Button> : null}
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <IntegrationDetailView
          configs={configs.filter((config) => config.connectorKey === selected.definition.key)}
          definition={selected.definition}
          entry={selected.entry}
          initialTab={detailTab}
          onBack={() => { setSelectedKey(null); setDetailTab("overview"); }}
          onConfigCreated={(config) => setConfigs((current) => [...current, config])}
          onConfigRemoved={() => { void loadAll(); }}
          onConfigUpdated={(config) => setConfigs((current) => current.map((item) => item.id === config.id ? config : item))}
          onError={setError}
          onOpenHub={() => setHubMode(true)}
          state={selected.state}
          workspaceId={props.workspaceId}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-panel border border-surface-border bg-surface-panel px-6 py-8 shadow-sm md:px-8">
        <div className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(120deg, color-mix(in srgb, var(--scalyns-brand) 14%, transparent), transparent 55%)" }} aria-hidden="true" />
        <div className="relative">
          <h2 className="text-3xl font-semibold tracking-tight text-text-primary">{text("Integrations", "Integrações")}</h2>
          <p className="mt-2 text-base text-text-muted">{text("Connect your favorite tools to Scalyns.", "Conecte suas ferramentas favoritas à Scalyns.")}</p>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-text-muted">{text("Discover available integrations to connect your services, automate processes and centralize your operations.", "Descubra integrações disponíveis para conectar seus serviços, automatizar processos e centralizar suas operações.")}</p>
          {hubEnabled ? <Button className="mt-4" onClick={() => setHubMode(true)}>{text("Shared connections and app permissions", "Conexões compartilhadas e permissões de aplicativos")}</Button> : null}
          <div className="mt-6 flex max-w-3xl flex-wrap items-center gap-3">
            <div className="relative min-w-0 flex-1 basis-72">
              <svg className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-text-subtle" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input
                aria-label={text("Search applications", "Buscar aplicativos")}
                className="h-12 w-full rounded-xl border border-surface-border bg-surface-canvas pl-12 pr-4 text-sm text-text-primary shadow-sm outline-none transition placeholder:text-text-subtle focus:border-brand"
                placeholder={text("Search applications or features...", "Buscar aplicativos ou funcionalidades...")}
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <HowToGuideButton guide={integrationsGuide} />
          </div>
        </div>
      </header>

      {error ? <Banner tone="danger">{error}</Banner> : null}

      <div className="flex w-fit items-center gap-1 rounded-xl border border-surface-border bg-surface-panel p-1">
        <ViewTab active={view === "explore"} label={text("Browse apps", "Explorar aplicativos")} onClick={() => setView("explore")} />
        <ViewTab active={view === "mine"} count={configs.length} label={text("My integrations", "Minhas integrações")} onClick={() => setView("mine")} />
      </div>

      {view === "explore" ? (
        <div className="space-y-8">
          {featured.length > 0 && !search && category === "all" && statusFilter === "all" ? (
            <section>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-text-muted">{text("Featured integrations", "Integrações em destaque")}</h3>
              <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {featured.map((item) => (
                  <button className="group overflow-hidden rounded-2xl border border-surface-border bg-surface-panel text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-panel" key={item.definition.key} type="button" onClick={() => activate(item)}>
                    <div className="h-20" style={{ background: `linear-gradient(120deg, ${item.entry.brand}2E, ${item.entry.brand}0A 70%)` }} aria-hidden="true" />
                    <div className="-mt-8 px-5 pb-5">
                      <IntegrationLogo className="ring-4 ring-surface-panel" entry={item.entry} size="lg" />
                      <div className="mt-3 flex items-start justify-between gap-3">
                        <h4 className="text-base font-semibold text-text-primary">{item.definition.label}</h4>
                        <StatusPill state={item.state} />
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-text-muted">{l(item.entry.tagline)}</p>
                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand">
                        {text("View details", "Ver detalhes")}
                        <svg className="size-3.5 transition group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-4-4 4 4-4 4" /></svg>
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <section className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
            <nav aria-label={text("Categories", "Categorias")} className="hidden lg:block">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-text-muted">{text("Browse categories", "Navegar por categorias")}</h3>
              <div className="mt-3 space-y-1">
                <CategoryButton active={category === "all"} count={entries.length} label={text("All", "Todas")} onClick={() => setCategory("all")} />
                {categoriesWithCounts.map((item) => (
                  <CategoryButton active={category === item.id} count={item.count} key={item.id} label={l(item.label)} onClick={() => setCategory(item.id)} />
                ))}
              </div>
            </nav>

            <div className="min-w-0 space-y-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-text-muted">{text("Explore all integrations", "Explorar todas as integrações")}</h3>
                <select
                  aria-label={text("Filter by availability", "Filtrar por disponibilidade")}
                  className="h-9 w-full rounded-lg border border-surface-border bg-surface-panel px-3 text-sm text-text-primary md:w-56"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value as CatalogFilter)}
                >
                  <option value="all">{text("All statuses", "Todos os estados")}</option>
                  <option value="available">{text("Available", "Disponíveis")}</option>
                  <option value="connected">{text("Connected", "Conectados")}</option>
                  <option value="attention">{text("Needs attention", "Requer atenção")}</option>
                  <option value="coming_soon">{text("Coming soon", "Em breve")}</option>
                </select>
              </div>

              <div className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
                <CategoryChip active={category === "all"} label={text("All", "Todas")} onClick={() => setCategory("all")} />
                {categoriesWithCounts.map((item) => (
                  <CategoryChip active={category === item.id} key={item.id} label={l(item.label)} onClick={() => setCategory(item.id)} />
                ))}
              </div>

              {filtered.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-surface-border bg-surface-panel p-10 text-center">
                  <p className="text-sm font-medium text-text-primary">{text("No integrations found", "Nenhuma integração encontrada")}</p>
                  <p className="mt-1 text-sm text-text-muted">{text("Try a different search or category.", "Tente outra busca ou categoria.")}</p>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {filtered.map((item) => {
                    const cat = findCategory(item.entry.category);
                    return (
                      <button className="group flex h-full flex-col rounded-2xl border border-surface-border bg-surface-panel p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-surface-border-strong hover:shadow-panel" key={item.definition.key} type="button" onClick={() => activate(item)}>
                        <div className="flex items-start gap-3">
                          <IntegrationLogo entry={item.entry} size="md" />
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-text-primary">{item.definition.label}</span>
                            <p className="mt-1 line-clamp-2 text-xs leading-5 text-text-muted">{l(item.entry.tagline)}</p>
                            {item.fallback ? <p className="mt-1 text-[11px] font-medium text-brand">{text("Configure in the shared hub", "Configurar na central compartilhada")}</p> : null}
                          </div>
                        </div>
                        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                          <StatusPill state={item.state} />
                          <span className="truncate text-[11px] font-medium text-text-subtle">{cat ? l(cat.label) : ""}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <MyIntegrations configs={configs} entries={entries} onOpen={(key) => openDetail(key, "setup")} />
      )}
    </div>
  );
}

function MyIntegrations(props: { configs: ConnectorInstance[]; entries: CatalogItem[]; onOpen: (key: string) => void }) {
  const l = useLocalized();
  if (props.configs.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-surface-border bg-surface-panel p-10 text-center">
        <p className="text-sm font-medium text-text-primary">{text("No integrations connected yet", "Nenhuma integração conectada ainda")}</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-text-muted">{text("Browse the catalog and connect your first app to see it here.", "Explore o catálogo e conecte seu primeiro aplicativo para vê-lo aqui.")}</p>
      </div>
    );
  }
  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {props.configs.map((config) => {
        const item = props.entries.find((entryItem) => entryItem.definition.key === config.connectorKey);
        const state: ConnectionState = config.status === "connected" ? (config.lastError ? "attention" : "connected") : config.status === "error" ? "error" : "incomplete";
        return (
          <div className="flex h-full flex-col rounded-2xl border border-surface-border bg-surface-panel p-5 shadow-sm" key={config.id}>
            <div className="flex items-start gap-3">
              {item ? <IntegrationLogo entry={item.entry} size="md" /> : null}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-text-primary">{config.label}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <StatusPill state={state} />
                  <span className="text-[11px] text-text-subtle">{item ? l(item.entry.tagline).slice(0, 60) : config.connectorKey}</span>
                </div>
              </div>
            </div>
            <dl className="mt-4 space-y-1.5 text-xs text-text-muted">
              <div className="flex justify-between gap-3"><dt>{text("Connection", "Conexão")}</dt><dd className="font-mono text-[11px] text-text-primary">{config.id.slice(0, 8)}…</dd></div>
              {item?.entry.showsLastSync && config.lastSyncAt ? (
                <div className="flex justify-between gap-3"><dt>{t("connector.last_sync")}</dt><dd className="text-text-primary">{new Date(config.lastSyncAt).toLocaleString()}</dd></div>
              ) : null}
            </dl>
            {config.lastError ? <p className="mt-2 line-clamp-2 text-xs text-danger">{config.lastError}</p> : null}
            <button className="mt-auto pt-4" type="button" onClick={() => props.onOpen(config.connectorKey)}>
              <span className="inline-flex w-full items-center justify-center rounded-lg border border-surface-border bg-surface-canvas px-4 py-2 text-sm font-medium text-text-primary transition hover:bg-surface-panel-muted">
                {text("Manage", "Gerenciar")}
              </span>
            </button>
          </div>
        );
      })}
    </section>
  );
}

function ViewTab(props: { active: boolean; count?: number; label: string; onClick: () => void }) {
  return (
    <button
      className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${props.active ? "bg-action text-white shadow-sm" : "text-text-muted hover:text-text-primary"}`}
      type="button"
      onClick={props.onClick}
    >
      {props.label}
      {typeof props.count === "number" && props.count > 0 ? (
        <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${props.active ? "bg-white/20 text-white" : "bg-surface-panel-muted text-text-muted"}`}>{props.count}</span>
      ) : null}
    </button>
  );
}

function CategoryButton(props: { active: boolean; count: number; label: string; onClick: () => void }) {
  return (
    <button
      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${props.active ? "bg-brand-soft font-semibold text-brand" : "text-text-muted hover:bg-surface-panel-muted hover:text-text-primary"}`}
      type="button"
      onClick={props.onClick}
    >
      <span className="truncate">{props.label}</span>
      <span className={`rounded-full px-1.5 py-0.5 text-[11px] ${props.active ? "bg-brand text-white" : "bg-surface-panel-muted text-text-muted"}`}>{props.count}</span>
    </button>
  );
}

function CategoryChip(props: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${props.active ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`}
      type="button"
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}

function Banner(props: { children: string; tone?: "danger" }) {
  return <div className={`rounded-xl border p-4 text-sm ${props.tone === "danger" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{props.children}</div>;
}
