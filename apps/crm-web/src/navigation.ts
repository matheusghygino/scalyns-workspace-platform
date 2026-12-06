import { t } from "@scalyns/sdk";

export type CrmPage =
  | "dashboard"
  | "contacts"
  | "people"
  | "pipeline"
  | "acquisition"
  | "work-requests"
  | "activities"
  | "inbox"
  | "email-accounts"
  | "email-marketing"
  | "sms-marketing"
  | "social"
  | "social-posts"
  | "social-inbox"
  | "social-accounts"
  | "jobber"
  | "reconciliation"
  | "automations"
  | "ai"
  | "settings"
  | "preferences"
  | "connections"
  | "connectors";

export interface SidebarNavItem {
  icon: string;
  label: string;
  page: CrmPage;
}

export interface SidebarNavGroup {
  id: string;
  items: SidebarNavItem[];
  label: string;
}

export const crmPages: CrmPage[] = [
  "dashboard",
  "contacts",
  "people",
  "pipeline",
  "acquisition",
  "work-requests",
  "activities",
  "inbox",
  "email-accounts",
  "email-marketing",
  "sms-marketing",
  "social",
  "social-posts",
  "social-inbox",
  "social-accounts",
  "jobber",
  "reconciliation",
  "automations",
  "ai",
  "settings",
  "preferences",
  "connections",
  "connectors",
];

export function isCrmPage(value: string | null): value is CrmPage {
  return crmPages.includes(value as CrmPage);
}

export function normalizeCrmPage(value: string | null): CrmPage | null {
  if (value === "email") return "email-accounts";
  return isCrmPage(value) ? value : null;
}

export function isAdminCrmPage(page: CrmPage): boolean {
  return page === "settings" || page === "connectors" || page === "reconciliation";
}

export function isDemoRestrictedCrmPage(page: CrmPage): boolean {
  return isAdminCrmPage(page) || page === "email-accounts" || page === "jobber" || page === "connections" || page.startsWith("social");
}

export function getSidebarGroups(input: { isAdmin: boolean; isDemo?: boolean; jobberConnected?: boolean }): SidebarNavGroup[] {
  return [
    { id: "home", label: t("nav.section.home"), items: [{ icon: "home", label: t("nav.dashboard"), page: "dashboard" }] },
    {
      id: "crm",
      label: t("nav.section.crm"),
      items: [
        { icon: "contacts", label: t("nav.contacts"), page: "contacts" },
        { icon: "pipeline", label: t("nav.pipeline"), page: "pipeline" },
        { icon: "chart", label: t("nav.acquisition"), page: "acquisition" },
      ],
    },
    {
      id: "operations",
      label: t("nav.section.operations"),
      items: [
        { icon: "requests", label: t("nav.work_requests"), page: "work-requests" },
        { icon: "activity", label: t("nav.activities"), page: "activities" },
        ...(input.jobberConnected !== false ? [{ icon: "jobber", label: t("nav.jobber_ops"), page: "jobber" as CrmPage }] : []),
      ],
    },
    { id: "team", label: t("nav.section.team"), items: [{ icon: "people", label: t("nav.people"), page: "people" }] },
    {
      id: "communication",
      label: t("nav.section.communication"),
      items: [
        { icon: "inbox", label: t("nav.inbox"), page: "inbox" },
        ...(!input.isDemo ? [{ icon: "email", label: t("nav.email_accounts"), page: "email-accounts" as CrmPage }] : []),
      ],
    },
    ...(!input.isDemo ? [{
      id: "social",
      label: t("nav.section.social"),
      items: [
        { icon: "social", label: t("nav.social_overview"), page: "social" as CrmPage },
        { icon: "marketing", label: t("nav.social_posts"), page: "social-posts" as CrmPage },
        { icon: "inbox", label: t("nav.social_inbox"), page: "social-inbox" as CrmPage },
        { icon: "connectors", label: t("nav.social_accounts"), page: "social-accounts" as CrmPage },
      ],
    }] : []),
    {
      id: "marketing",
      label: t("nav.section.marketing"),
      items: [
        { icon: "marketing", label: t("nav.email_marketing"), page: "email-marketing" },
        { icon: "sms", label: t("nav.sms_marketing"), page: "sms-marketing" },
      ],
    },
    {
      id: "automation",
      label: t("nav.section.automation"),
      items: [
        { icon: "automation", label: t("nav.workflows"), page: "automations" },
        { icon: "ai", label: t("nav.ai_communication"), page: "ai" },
      ],
    },
    {
      id: "personal",
      label: t("nav.section.personal"),
      items: [{ icon: "people", label: t("nav.preferences"), page: "preferences" }, ...(!input.isDemo ? [{ icon: "connectors", label: t("nav.account_connections"), page: "connections" as CrmPage }] : [])],
    },
    ...(input.isAdmin ? [{
      id: "administration",
      label: t("nav.section.administration"),
      items: [
        { icon: "activity", label: t("nav.reconciliation"), page: "reconciliation" as CrmPage },
        { icon: "settings", label: t("nav.settings"), page: "settings" as CrmPage },
        { icon: "connectors", label: t("nav.connectors"), page: "connectors" as CrmPage },
      ],
    }] : []),
  ];
}
