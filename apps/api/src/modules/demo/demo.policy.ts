import { ApiError } from "../../shared/http/errors.js";

export type DemoApp = "crm" | "erp";
export type DemoLocale = "en" | "pt-BR";

/** Demo permissions never confer administrative identity or external delivery. */
export function demoPermissions(keys: readonly string[], app: DemoApp): string[] {
  return keys.filter((key) => {
    if (/^(users\.|memberships\.|teams\.|roles\.|settings\.|integrations\.|social\.|audit_logs\.|workspace\.(update|delete)\.)/.test(key)) return false;
    if (key === "erp.manage_settings" || /^(email\.accounts\.manage\.|email\.messages\.send\.|(email|sms)\.campaigns\.send\.)/.test(key)) return false;
    if (key.startsWith("app.access.")) return key === `app.access.${app}.workspace`;
    return app === "erp" ? key.startsWith("erp.") || key === "workspace.read.workspace" : !key.startsWith("erp.");
  });
}

/** Explicit surface area: a sandbox cannot create a permanent workspace or send invitations. */
export function demoRouteAllowed(method: string, path: string, app: DemoApp): boolean {
  if (method === "GET" && ["/demo/config", "/demo/start", "/auth/me", "/auth/csrf", "/workspaces"].includes(path)) return true;
  if (method === "POST" && ["/demo/access", "/auth/logout", "/workspaces/switch", "/internal/jobs/demo-cleanup"].includes(path)) return true;
  if (method === "GET" && /^\/workspaces\/[^/]+\/apps$/.test(path)) return true;
  if (app === "erp") return /^\/(erp(?:\/|$)|v1\/itens\/verificar-sku$)/.test(path) && !/^\/erp\/settings(?:\/|$)/.test(path);

  if (/^\/crm\/(context|directory)$/.test(path)) return method === "GET";
  if (/^\/fields(?:\/|$)/.test(path)) return method === "GET";
  if (/^\/files(?:\/|$)/.test(path)) return true;
  if (/^\/calendar\/(connections|conflicts)(?:\/|$)/.test(path)) return method === "GET";
  if (/^\/email\/(accounts|threads|marketing|reports)(?:\/|$)/.test(path)) return method === "GET";
  if (/^\/email\/(templates|campaigns)(?:\/|$)/.test(path)) return !/\/(send|test|resend-unopened)$/.test(path);
  if (/^\/sms\/marketing(?:\/|$)/.test(path)) return method === "GET";
  if (/^\/sms\/(templates|campaigns|reports|suppressions)(?:\/|$)/.test(path)) return !/\/(send|test|resend-unopened)$/.test(path);
  if (/^\/communications(?:\/|$)/.test(path)) return method === "GET";
  return /^\/(contacts|organizations|leads|lead-notes|pipelines|stages|activities|activity-tags|work-requests|work-request-boards|work-request-checklist|dashboard|dashboards|analytics|automations|automation-runs|people|people-feedbacks)(?:\/|$)/.test(path);
}

export function assertDemoRoute(method: string, path: string, app: DemoApp): void {
  if (!demoRouteAllowed(method, path, app)) throw new ApiError(403, "demo_restricted", "demo_restricted");
}
