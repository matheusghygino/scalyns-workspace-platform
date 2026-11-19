import type { ConnectorDefinition } from "./connector.types.js";

export const connectorRegistry: ConnectorDefinition[] = [
  { key: "gemini", label: "Gemini", description: "Workspace assistant with authorized CRM and ERP queries using your own Gemini API key.", icon: "AI", provider: "gemini", supports: ["assistant_chat"], oauthRequired: false, configFields: [], status: "available" },
  {
    key: "openai",
    label: "OpenAI",
    description:
      "Power the read-only workspace assistant in CRM and ERP with your own API key. Communication AI recipes remain a CRM feature.",
    icon: "AI",
    provider: "openai",
    supports: ["communication_analysis", "evidence", "lead_review"],
    oauthRequired: false,
    configFields: [],
    status: "available",
  },
  {
    key: "deepseek",
    label: "DeepSeek",
    description:
      "Power the read-only workspace assistant in CRM and ERP with a lower-cost API provider. Communication AI recipes remain a CRM feature.",
    icon: "DS",
    provider: "deepseek",
    supports: ["communication_analysis", "evidence", "lead_review"],
    oauthRequired: false,
    configFields: [],
    status: "available",
  },
  {
    key: "groq",
    label: "Groq",
    description:
      "Power the read-only workspace assistant in CRM and ERP with Groq's fast OpenAI-compatible API using your own key.",
    icon: "G",
    provider: "groq",
    supports: ["communication_analysis", "evidence", "lead_review"],
    oauthRequired: false,
    configFields: [],
    status: "available",
  },
  {
    key: "openrouter",
    label: "OpenRouter",
    description:
      "Connect OpenRouter models, including free-tier models, for the read-only workspace assistant in CRM and ERP.",
    icon: "OR",
    provider: "openrouter",
    supports: ["communication_analysis", "evidence", "lead_review"],
    oauthRequired: false,
    configFields: [],
    status: "available",
  },
  {
    key: "jobber",
    label: "Jobber",
    description:
      "Sync Jobber clients, requests, jobs, visits and invoices as read-only operational data for CRM comparison and reporting.",
    icon: "J",
    provider: "jobber",
    supports: ["clients", "requests", "jobs", "visits", "invoices", "crm_comparison"],
    oauthRequired: true,
    configFields: [],
    status: "available",
  },
  {
    key: "slack",
    label: "Slack",
    description:
      "Create CRM leads from structured Slack messages and send CRM event notifications to fixed Slack channels.",
    icon: "#",
    provider: "slack",
    supports: ["lead_creation", "lead_won_notifications", "crm_events"],
    oauthRequired: true,
    configFields: [],
    status: "available",
  },
  {
    key: "quo",
    label: "Quo",
    description:
      "Bring SMS conversations and call history into the CRM Inbox, with optional 1:1 SMS replies when carrier registration allows sending.",
    icon: "Q",
    provider: "quo",
    supports: ["inbox", "sms", "calls", "customer_communications"],
    oauthRequired: false,
    configFields: [],
    status: "available",
  },
  {
    key: "google_calendar",
    label: "Google Calendar",
    description:
      "Two-way synchronization of CRM activities with each user's Google Calendar, including activity reminders on mobile devices.",
    icon: "📅",
    provider: "google_calendar",
    supports: ["activities", "calendar_sync", "mobile_reminders"],
    oauthRequired: false,
    configFields: [
      { key: "clientId", label: "OAuth Client ID", type: "text", required: true },
      { key: "clientSecret", label: "OAuth Client Secret", type: "password", required: true },
      {
        key: "redirectUri",
        label: "Redirect URI (optional — derived from the public URL)",
        type: "text",
        required: false,
      },
      {
        key: "publicUrl",
        label: "CRM Public URL (optional — e.g. https://crm.example.com)",
        type: "text",
        required: false,
      },
      {
        key: "webhookUrl",
        label: "Webhook URL (optional — enables push notifications)",
        type: "text",
        required: false,
      },
    ],
    status: "available",
  },
  {
    key: "google_analytics",
    label: "Google Analytics",
    description:
      "Import website traffic, sessions, conversions and user behavior data from Google Analytics 4.",
    icon: "📊",
    provider: "google",
    supports: ["sessions", "pageviews", "conversions", "traffic_source", "user_behavior"],
    oauthRequired: true,
    configFields: [
      { key: "propertyId", label: "GA4 Property ID", type: "text", required: true },
      { key: "viewId", label: "View ID (optional)", type: "text", required: false },
    ],
    status: "coming_soon",
  },
  {
    key: "google_ads",
    label: "Google Ads",
    description:
      "Import campaign performance, ad spend, clicks, impressions and conversions from Google Ads.",
    icon: "🎯",
    provider: "google",
    supports: ["campaigns", "ad_groups", "spend", "clicks", "impressions", "conversions"],
    oauthRequired: true,
    configFields: [
      { key: "customerId", label: "Customer ID", type: "text", required: true },
      { key: "managerId", label: "Manager Account ID (optional)", type: "text", required: false },
    ],
    status: "available",
  },
  {
    key: "google_local_services",
    label: "Google Local Services",
    description:
      "Import leads from Google Local Services Ads, compare how many arrived versus closed in the CRM, and recover leads that never reached Quo, Jobber or the CRM.",
    icon: "📍",
    provider: "google",
    supports: ["leads", "acquisition", "crm_comparison"],
    oauthRequired: true,
    configFields: [
      { key: "managerId", label: "Google Ads Manager (MCC) ID", type: "text", required: true },
      { key: "customerId", label: "Local Services customer account ID", type: "text", required: true },
    ],
    status: "available",
  },
  {
    key: "meta_ads",
    label: "Meta Ads",
    description:
      "Import campaign performance, ad spend, reach, impressions and conversions from Meta Ads.",
    icon: "📱",
    provider: "meta",
    supports: ["campaigns", "ad_sets", "spend", "reach", "impressions", "conversions"],
    oauthRequired: true,
    configFields: [
      { key: "adAccountId", label: "Ad Account ID", type: "text", required: true },
      { key: "businessId", label: "Business ID (optional)", type: "text", required: false },
    ],
    status: "coming_soon",
  },
  {
    key: "csv_json",
    label: "CSV / JSON Import",
    description: "Upload CSV or JSON files to use as custom data sources in your dashboards.",
    icon: "📁",
    provider: "csv_json",
    supports: ["custom_data", "file_upload"],
    oauthRequired: false,
    configFields: [
      {
        key: "format",
        label: "File format",
        type: "select",
        required: true,
        options: ["csv", "json"],
      },
      { key: "datasetId", label: "Target dataset ID", type: "text", required: true },
    ],
    status: "coming_soon",
  },
  {
    key: "external_database",
    label: "External Database",
    description: "Connect directly to external PostgreSQL, MySQL or SQL Server databases.",
    icon: "🗄️",
    provider: "external_database",
    supports: ["sql_queries", "tables", "views"],
    oauthRequired: false,
    configFields: [
      { key: "connectionString", label: "Connection string", type: "text", required: true },
      { key: "tables", label: "Tables to import (comma-separated)", type: "text", required: false },
    ],
    status: "coming_soon",
  },
];

export function findConnector(key: string) {
  return connectorRegistry.find((c) => c.key === key);
}
