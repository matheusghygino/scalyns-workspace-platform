import { assistantRequest, assistantStream, getLocale, loadAccountPreferences, saveAccountPreferences, setLocale, t } from "@scalyns/sdk";
import { AppearanceFooterControls, AppShell, AssistantLauncher, DemoBanner, setTheme } from "@scalyns/ui";
import { useEffect, type ReactNode } from "react";
import { CrmPage, getSidebarGroups } from "./navigation";
import { crmText as text, useCrmLocale } from "./use-crm-locale";

interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
}

export function CRMLayout(props: {
  activePage: CrmPage;
  children: ReactNode;
  contextResolved: boolean;
  demoExpiresAt?: string | null;
  isAdmin: boolean;
  onLogout: () => void;
  onNavigate: (page: CrmPage) => void;
  workspace: WorkspaceSummary | null;
  workspaceId: string;
}) {
  useCrmLocale();
  useEffect(() => {
    const controller = new AbortController();
    void loadAccountPreferences(controller.signal).then((preferences) => {
      if (controller.signal.aborted) return;
      if (preferences.theme) setTheme(preferences.theme);
      if (preferences.locale) setLocale(preferences.locale);
    }).catch(() => {});
    return () => controller.abort();
  }, [props.workspaceId]);
  return (
    <AppShell
      activePage={props.activePage}
      appName="CRM"
      assistant={props.demoExpiresAt || !props.contextResolved ? undefined : <AssistantLauncher enabled={props.activePage !== "dashboard"} locale={getLocale()} request={assistantRequest} stream={assistantStream} workspaceId={props.workspaceId} workspaceName={props.workspace?.name} />}
      banner={props.demoExpiresAt ? <DemoBanner expiresAt={props.demoExpiresAt} locale={getLocale()} onEnd={props.onLogout} /> : null}
      contextResolved={props.contextResolved}
      embedded
      footer={(collapsed) => <><AppearanceFooterControls compact={collapsed} labels={{ dark: text("Dark theme", "Tema escuro"), language: t("common.language"), light: text("Light theme", "Tema claro"), switchToDark: text("Switch to dark theme", "Mudar para tema escuro"), switchToLight: text("Switch to light theme", "Mudar para tema claro") }} locale={getLocale()} onLocaleChange={(locale) => { setLocale(locale); void saveAccountPreferences({ locale }).catch(() => {}); }} onThemeChange={(theme) => { void saveAccountPreferences({ theme }).catch(() => {}); }} /><button className="block w-full rounded-lg border border-surface-border px-3 py-2 text-center text-xs text-text-muted hover:bg-surface-panel-muted" type="button" title={t("common.sign_out")} onClick={props.onLogout}>{collapsed ? t("common.sign_out_short") : t("common.sign_out")}</button></>}
      groups={getSidebarGroups({ isAdmin: props.isAdmin, isDemo: Boolean(props.demoExpiresAt), jobberConnected: props.demoExpiresAt ? false : undefined })}
      labels={{
        close: t("common.close"), collapse: t("nav.collapse_sidebar"), expand: t("nav.expand_sidebar"),
        menu: t("common.menu"), navigation: text("Main navigation", "Navegação principal"),
        quickNavigation: text("Quick navigation", "Navegação rápida"), skipToContent: text("Skip to content", "Ir para o conteúdo"),
      }}
      logoSrc="/logo_scalyns.png"
      mainId="crm-main"
      mobilePages={["dashboard", "contacts", "pipeline", "inbox"]}
      onNavigate={props.onNavigate}
      sidebarStorageKey="scalyns.crm.sidebar.collapsed"
      workspaceId={props.workspaceId}
      workspaceName={props.workspace?.name}
    >
      {props.children}
    </AppShell>
  );
}
