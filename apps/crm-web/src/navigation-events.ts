import { getStoredWorkspaceId } from "@scalyns/sdk";
import { normalizeCrmPage } from "./navigation";
import type { CrmPage } from "./navigation";

export const CRM_NAVIGATION_EVENT = "scalyns:crm-navigation";
export const crmPageStorageKey = "scalyns_crm_page";

export function getCrmLocationSnapshot() { return window.location.href; }

export function subscribeCrmNavigation(listener: () => void) {
  window.addEventListener("popstate", listener);
  window.addEventListener(CRM_NAVIGATION_EVENT, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(CRM_NAVIGATION_EVENT, listener);
  };
}

export function readCrmLocation(href = window.location.href) {
  const url = new URL(href);
  return {
    page: normalizeCrmPage(url.searchParams.get("page")) ?? (url.searchParams.has("activityId") ? "activities" : url.searchParams.has("leadId") ? "pipeline" : url.searchParams.has("connector") ? "connectors" : readStoredPage()),
    workspaceId: url.searchParams.get("workspaceId") ?? "",
    invitation: url.searchParams.get("invitation"),
    reset: url.searchParams.get("reset"),
  };
}

export function navigateCrmPage(page: CrmPage, options: { replace?: boolean; workspaceId?: string } = {}) {
  const url = new URL(window.location.href);
  rememberBoard(url);
  url.searchParams.set("page", page);
  url.searchParams.delete("leadId");
  url.searchParams.delete("activityId");
  url.searchParams.delete("connector");
  url.searchParams.delete("reportId");
  url.searchParams.delete("aiTab");
  url.searchParams.delete("requestId");
  url.searchParams.delete("workRequestId");
  if (options.workspaceId) url.searchParams.set("workspaceId", options.workspaceId);
  restoreBoard(url, page);
  commitCrmLocation(url, options.replace);
}

/** Shared record deep link for dashboard, calendar, work and CRM lists. */
export function openCrmRecord(kind: "lead" | "activity", id: string, workspaceId?: string) {
  if (!id.trim()) return;
  const url = new URL(window.location.href);
  rememberBoard(url);
  const page = kind === "lead" ? "pipeline" : "activities";
  url.searchParams.set("page", page);
  url.searchParams.delete("leadId");
  url.searchParams.delete("activityId");
  url.searchParams.delete("connector");
  url.searchParams.set(kind === "lead" ? "leadId" : "activityId", id);
  if (workspaceId) url.searchParams.set("workspaceId", workspaceId);
  restoreBoard(url, page);
  commitCrmLocation(url);
}

export function commitCrmLocation(url: URL, replace = false) {
  const page = normalizeCrmPage(url.searchParams.get("page"));
  try { if (page) localStorage.setItem(crmPageStorageKey, page); } catch { /* URL remains canonical. */ }
  if (url.href !== window.location.href) {
    if (replace) window.history.replaceState(window.history.state, "", url);
    else window.history.pushState(null, "", url);
  }
  window.dispatchEvent(new CustomEvent(CRM_NAVIGATION_EVENT, { detail: { href: url.href } }));
}

function readStoredPage(): CrmPage {
  try { return normalizeCrmPage(localStorage.getItem(crmPageStorageKey)) ?? "contacts"; }
  catch { return "contacts"; }
}

function rememberBoard(url: URL) {
  if (normalizeCrmPage(url.searchParams.get("page")) !== "pipeline") return;
  const workspaceId = url.searchParams.get("workspaceId") || getStoredWorkspaceId();
  const boardId = url.searchParams.get("pipelineId") || url.searchParams.get("boardId");
  try { if (workspaceId && boardId) localStorage.setItem(`scalyns.crm.pipeline.${workspaceId}`, boardId); } catch { /* Optional persistence. */ }
}

function restoreBoard(url: URL, page: CrmPage) {
  url.searchParams.delete("boardId");
  url.searchParams.delete("pipelineId");
  if (page !== "pipeline") return;
  const workspaceId = url.searchParams.get("workspaceId") || getStoredWorkspaceId();
  try {
    const boardId = workspaceId ? localStorage.getItem(`scalyns.crm.pipeline.${workspaceId}`) : null;
    if (boardId) url.searchParams.set("pipelineId", boardId);
  } catch { /* The pipeline page can still resolve the record's board. */ }
}
