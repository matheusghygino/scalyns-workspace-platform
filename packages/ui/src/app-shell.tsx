import type { ReactNode } from "react";
import { useEffect, useId, useState } from "react";
import { AppIcon } from "./app-icon";
import { Overlay } from "./overlay";

export interface AppShellNavItem<T extends string = string> {
  page: T;
  label: string;
  icon: string;
}

export interface AppShellNavGroup<T extends string = string> {
  id: string;
  label: string;
  items: AppShellNavItem<T>[];
}

export interface AppShellProps<T extends string = string> {
  appName: string;
  activePage: T;
  children: ReactNode;
  contextResolved?: boolean;
  description?: string;
  embedded?: boolean;
  footer?: (collapsed: boolean) => ReactNode;
  banner?: ReactNode;
  assistant?: ReactNode;
  groups: AppShellNavGroup<T>[];
  labels: {
    close: string;
    collapse: string;
    expand: string;
    menu: string;
    navigation: string;
    quickNavigation: string;
    skipToContent: string;
  };
  logoSrc?: string;
  mainId?: string;
  mobilePages?: T[];
  onNavigate: (page: T) => void;
  sidebarStorageKey?: string;
  workspaceId?: string;
  workspaceName?: string;
}

/** Product-neutral version of the CRM shell. Navigation and business rules stay in each app. */
export function AppShell<T extends string>({
  activePage, appName, assistant, banner, children, contextResolved = true, description, embedded = false,
  footer, groups, labels, logoSrc, mainId = "scalyns-main", mobilePages = [], onNavigate,
  sidebarStorageKey = "scalyns.sidebar.collapsed", workspaceId, workspaceName,
}: AppShellProps<T>) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(sidebarStorageKey) === "true"; } catch { return false; }
  });
  const [openGroupId, setOpenGroupId] = useState<string | null | undefined>(undefined);
  const visibleGroups = contextResolved ? groups : [];
  const items = visibleGroups.flatMap((group) => group.items);
  const activeGroupId = visibleGroups.find((group) => group.items.some((item) => item.page === activePage))?.id;
  const openGroup = openGroupId === undefined ? activeGroupId ?? visibleGroups[0]?.id : openGroupId;
  const mobileItems = mobilePages.flatMap((page) => items.filter((item) => item.page === page));
  const activeLabel = items.find((item) => item.page === activePage)?.label ?? appName;

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const close = () => { if (media.matches) setMobileMenuOpen(false); };
    media.addEventListener("change", close);
    return () => media.removeEventListener("change", close);
  }, []);

  useEffect(() => {
    setOpenGroupId(activeGroupId);
    setMobileMenuOpen(false);
  }, [activeGroupId, workspaceId]);

  function navigate(page: T) {
    onNavigate(page);
    setMobileMenuOpen(false);
  }

  function toggleCollapsed() {
    setCollapsed((current) => {
      try { localStorage.setItem(sidebarStorageKey, String(!current)); } catch { /* Optional preference. */ }
      return !current;
    });
  }

  function navigation(isCollapsed: boolean) {
    return visibleGroups.map((group) => (
      <SidebarGroup activePage={activePage} collapsed={isCollapsed} group={group} key={group.id} onNavigate={navigate}
        onToggle={() => setOpenGroupId(openGroup === group.id ? null : group.id)} open={isCollapsed || openGroup === group.id} />
    ));
  }

  const mark = logoSrc
    ? <img alt="Scalyns" className="h-10 w-10 rounded-xl object-contain" src={logoSrc} />
    : <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-action text-white"><AppIcon className="h-5 w-5" name="apps" /></span>;

  const content = (
    <>
      <a className="sr-only rounded-lg bg-surface-panel p-3 focus:not-sr-only focus:absolute focus:left-4 focus:top-4" href={`#${mainId}`} style={{ zIndex: "var(--scalyns-layer-tooltip)" }}>{labels.skipToContent}</a>
      <aside aria-label={`Scalyns ${appName}`} className={`hidden h-full min-h-0 shrink-0 flex-col border-r border-surface-border bg-surface-panel p-3 lg:flex ${collapsed ? "w-20" : "w-64"}`}>
        <div className="shrink-0 px-1 pt-1">
          <div className={`flex items-center gap-3 ${collapsed ? "justify-center" : ""}`}>
            {mark}
            <div className={collapsed ? "sr-only" : "min-w-0"}>
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns</div>
              <div className="truncate text-lg font-semibold">{appName}</div>
            </div>
          </div>
          {workspaceName && !collapsed ? <div className="mt-1 truncate text-xs text-text-muted" title={workspaceName}>{workspaceName}</div> : null}
        </div>
        <button aria-label={collapsed ? labels.expand : labels.collapse} aria-expanded={!collapsed} className="mt-4 shrink-0 rounded-lg border border-surface-border px-2 py-2 text-xs font-medium text-text-muted hover:bg-surface-canvas" onClick={toggleCollapsed} title={collapsed ? labels.expand : labels.collapse} type="button">
          {collapsed ? ">" : labels.collapse}
        </button>
        <nav aria-label={labels.navigation} aria-busy={!contextResolved} className="my-3 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pb-2">{navigation(collapsed)}</nav>
        {footer ? <div className="shrink-0 space-y-2 border-t border-surface-border pt-3">{footer(collapsed)}</div> : null}
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {banner}
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-surface-border bg-surface-panel px-3 lg:hidden">
          <button aria-expanded={mobileMenuOpen} aria-haspopup="dialog" className="rounded-xl border border-surface-border px-3 py-2 text-sm font-semibold text-text-primary disabled:opacity-50" disabled={!contextResolved} onClick={() => setMobileMenuOpen(true)} type="button">{labels.menu}</button>
          <div className="min-w-0 text-center">
            <div className="truncate text-sm font-semibold text-text-primary">{activeLabel}</div>
            {workspaceName || description ? <div className="truncate text-xs text-text-muted">{workspaceName ?? description}</div> : null}
          </div>
          {mark}
        </header>
        <Overlay closeLabel={labels.close} description={workspaceName} footer={footer?.(false)} onClose={() => setMobileMenuOpen(false)} open={mobileMenuOpen && contextResolved} placement="left" size="sm" title={`Scalyns ${appName}`}>
          <nav aria-label={labels.navigation} className="space-y-2">{navigation(false)}</nav>
        </Overlay>
        <main className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain focus:outline-none" id={mainId} tabIndex={-1}>
          <section className="p-3 sm:p-5 lg:p-8">{children}</section>
        </main>
        {contextResolved ? assistant : null}
        {contextResolved && mobileItems.length > 0 ? (
          <nav aria-label={labels.quickNavigation} className="grid shrink-0 gap-1 border-t border-surface-border bg-surface-panel px-2 pt-2 lg:hidden" style={{ gridTemplateColumns: `repeat(${mobileItems.length}, minmax(0, 1fr))`, paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}>
            {mobileItems.map((item) => <button aria-current={activePage === item.page ? "page" : undefined} className={`rounded-xl px-2 py-2 text-xs font-medium ${activePage === item.page ? "bg-action text-white" : "text-text-muted"}`} key={item.page} onClick={() => navigate(item.page)} type="button">{item.label}</button>)}
          </nav>
        ) : null}
      </div>
    </>
  );
  return embedded ? content : <div className="scalyns-app-shell flex h-dvh overflow-hidden bg-surface-canvas text-text-primary">{content}</div>;
}

function SidebarGroup<T extends string>({ activePage, collapsed, group, onNavigate, onToggle, open }: {
  activePage: T; collapsed: boolean; group: AppShellNavGroup<T>; onNavigate: (page: T) => void; onToggle: () => void; open: boolean;
}) {
  const itemsId = useId();
  const active = group.items.some((item) => item.page === activePage);
  const items = group.items.map((item) => (
    <button aria-label={item.label} aria-current={activePage === item.page ? "page" : undefined}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${collapsed ? "justify-center" : ""} ${activePage === item.page ? "bg-action text-white shadow-sm" : "text-text-muted hover:bg-surface-panel-muted hover:text-text-primary"}`}
      key={item.page} onClick={() => onNavigate(item.page)} title={collapsed ? item.label : undefined} type="button">
      <AppIcon name={item.icon} /><span className={collapsed ? "sr-only" : "truncate"}>{item.label}</span>
    </button>
  ));
  if (collapsed) return <section className="space-y-1" title={group.label}>{items}</section>;
  return (
    <section className="rounded-2xl border border-transparent bg-surface-canvas p-1">
      <button aria-controls={itemsId} aria-expanded={open} className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold uppercase tracking-[0.16em] transition ${active ? "bg-surface-panel-muted text-text-primary" : "text-text-subtle hover:bg-surface-canvas hover:text-text-muted"}`} onClick={onToggle} type="button">
        <span className="truncate">{group.label}</span><span aria-hidden="true" className={`text-sm transition-transform ${open ? "rotate-90" : ""}`}>›</span>
      </button>
      {open ? <div className="mt-1 space-y-1" id={itemsId}>{items}</div> : null}
    </section>
  );
}
