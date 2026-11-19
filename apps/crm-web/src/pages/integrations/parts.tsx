import { Badge } from "@scalyns/ui";
import { getLocale } from "@scalyns/sdk";
import { ReactNode, useState } from "react";

import { crmText as text, useCrmLocale } from "../../use-crm-locale";
import type { IntegrationEntry, IntegrationGlyph, IntegrationUrlToken, Localized, TutorialStep } from "./catalog";

export interface RegistryDefinition {
  configFields: Array<{ key: string; label: string; options?: string[]; required: boolean; type: string }>;
  description: string;
  icon: string;
  key: string;
  label: string;
  oauthRequired: boolean;
  provider: string;
  status: string;
  supports: string[];
}

export interface ConnectorInstance {
  config: Record<string, unknown>;
  connectorKey: string;
  createdAt: string;
  enabled: boolean;
  pausedAt?: string | null;
  disconnectedAt?: string | null;
  id: string;
  label: string;
  lastError: string | null;
  lastSyncAt: string | null;
  status: string;
  updatedAt: string;
  workspaceId: string;
}

export type ConnectionState = "attention" | "coming_soon" | "connected" | "error" | "incomplete" | "not_connected" | "paused";

export function useLocalized() {
  useCrmLocale();
  return (value: Localized) => (getLocale() === "pt-BR" ? value.pt : value.en);
}

export function resolveConnectionState(definition: RegistryDefinition, configs: ConnectorInstance[]): ConnectionState {
  if (definition.status === "coming_soon") return "coming_soon";
  const matching = configs.filter((config) => config.connectorKey === definition.key);
  if (!matching.length) return "not_connected";
  if (matching.every((config) => Boolean(config.disconnectedAt))) return "not_connected";
  if (matching.some((config) => config.pausedAt && !config.disconnectedAt)) return "paused";
  if (matching.some((config) => config.status === "error")) return "error";
  if (matching.some((config) => config.status === "connected")) {
    if (matching.some((config) => config.status === "connected" && config.lastError)) return "attention";
    return "connected";
  }
  return "incomplete";
}

export function connectionStateLabel(state: ConnectionState): string {
  switch (state) {
    case "paused":
      return text("Paused", "Pausada");
    case "connected":
      return text("Connected", "Conectado");
    case "error":
      return text("Connection error", "Erro de conexão");
    case "attention":
      return text("Needs attention", "Requer atenção");
    case "incomplete":
      return text("Setup pending", "Configuração pendente");
    case "coming_soon":
      return text("Coming soon", "Em breve");
    default:
      return text("Available", "Disponível");
  }
}

export function primaryActionLabel(state: ConnectionState): string {
  switch (state) {
    case "paused":
      return text("Manage paused connection", "Gerenciar conexão pausada");
    case "connected":
      return text("Manage connection", "Gerenciar conexão");
    case "error":
      return text("Fix problem", "Resolver problema");
    case "attention":
      return text("Review setup", "Revisar configuração");
    case "incomplete":
      return text("Continue setup", "Continuar configuração");
    case "coming_soon":
      return text("Not available yet", "Ainda não disponível");
    default:
      return text("Connect", "Conectar");
  }
}

export function StatusPill(props: { className?: string; state: ConnectionState }) {
  const tone = props.state === "connected" ? "success" : props.state === "error" ? "danger" : props.state === "attention" ? "warning" : props.state === "not_connected" ? "info" : "neutral";
  const dot = props.state === "connected" ? "bg-success" : props.state === "error" ? "bg-danger" : props.state === "attention" || props.state === "incomplete" ? "bg-warning" : props.state === "not_connected" ? "bg-info" : "bg-text-subtle";
  return (
    <Badge className={props.className} tone={tone as "danger" | "info" | "neutral" | "success" | "warning"}>
      <span className="flex items-center gap-1.5">
        <span className={`inline-block size-1.5 rounded-full ${dot}`} aria-hidden="true" />
        {connectionStateLabel(props.state)}
      </span>
    </Badge>
  );
}

const logoSizeClasses = {
  sm: "size-9 rounded-lg [&_svg]:size-[18px]",
  md: "size-12 rounded-xl [&_svg]:size-6",
  lg: "size-16 rounded-2xl [&_svg]:size-8",
  xl: "size-20 rounded-[20px] [&_svg]:size-10",
} as const;

export function IntegrationLogo(props: { className?: string; entry: Pick<IntegrationEntry, "brand" | "glyph">; size?: keyof typeof logoSizeClasses }) {
  const size = props.size ?? "md";
  return (
    <div
      className={`flex shrink-0 items-center justify-center border shadow-sm ${logoSizeClasses[size]} ${props.className ?? ""}`}
      style={{ background: `linear-gradient(135deg, ${props.entry.brand}2E, ${props.entry.brand}0F)`, borderColor: `${props.entry.brand}3D`, color: props.entry.brand }}
    >
      <Glyph name={props.entry.glyph} />
    </div>
  );
}

export function Glyph(props: { name: IntegrationGlyph }) {
  const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, strokeWidth: 1.7, viewBox: "0 0 24 24" };
  switch (props.name) {
    case "briefcase":
      return <svg {...common} className="size-5" aria-hidden="true"><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7m-9 0h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm-2 5h16" /></svg>;
    case "hash":
      return <svg {...common} className="size-5" aria-hidden="true"><path d="M9.5 4 8 20m8-16-1.5 16M5 8.5h14M4.5 15.5h14" /></svg>;
    case "phone":
      return <svg {...common} className="size-5" aria-hidden="true"><path d="M5 4h3l1.5 4L7.7 9.6a12 12 0 0 0 6.7 6.7l1.6-1.8 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 3 6.2 2 2 0 0 1 5 4Z" /></svg>;
    case "calendar":
      return <svg {...common} className="size-5" aria-hidden="true"><rect height="16" rx="2" width="16" x="4" y="5" /><path d="M4 10h16M8 3v4m8-4v4" /></svg>;
    case "target":
      return <svg {...common} className="size-5" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.8" /></svg>;
    case "chart":
      return <svg {...common} className="size-5" aria-hidden="true"><path d="M4 20V4m0 16h16M8 16v-5m4 5V7m4 9v-3" /></svg>;
    case "megaphone":
      return <svg {...common} className="size-5" aria-hidden="true"><path d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1Zm12-2a5 5 0 0 1 0 8" /></svg>;
    case "file":
      return <svg {...common} className="size-5" aria-hidden="true"><path d="M7 3h7l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7 0v4h4M9 13h6m-6 4h6" /></svg>;
    case "database":
      return <svg {...common} className="size-5" aria-hidden="true"><ellipse cx="12" cy="6" rx="7" ry="2.5" /><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" /></svg>;
    case "sparkles":
      return <svg {...common} className="size-5" aria-hidden="true"><path d="M11 3.5 12.6 8 17 9.6 12.6 11.2 11 15.7 9.4 11.2 5 9.6 9.4 8 11 3.5Z" /><path d="m18 14 .9 2.4 2.4.9-2.4.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9.9-2.4Z" /></svg>;
    default:
      return <svg {...common} className="size-5" aria-hidden="true"><path d="M12 8v4l3 3" /><circle cx="12" cy="12" r="8" /></svg>;
  }
}

export function CopyableCode(props: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-surface-border bg-surface-canvas p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-text-primary">{props.label}</div>
        <button
          className="rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1 text-[11px] font-medium text-text-muted transition hover:text-text-primary"
          type="button"
          onClick={() => {
            void copyText(props.value).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            });
          }}
        >
          {copied ? text("Copied", "Copiado") : text("Copy", "Copiar")}
        </button>
      </div>
      <code className="mt-2 block break-all rounded-lg bg-surface-panel px-3 py-2 font-mono text-[11px] text-text-primary">{props.value}</code>
    </div>
  );
}

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const area = document.createElement("textarea");
    area.value = value;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    document.body.removeChild(area);
  }
}

export function SetupGuide(props: { steps: TutorialStep[]; urls: Partial<Record<IntegrationUrlToken, string>> }) {
  const l = useLocalized();
  if (!props.steps.length) {
    return <p className="text-sm text-text-muted">{text("Setup instructions will be published when this integration becomes available.", "As instruções de configuração serão publicadas quando esta integração estiver disponível.")}</p>;
  }
  return (
    <ol className="space-y-4">
      {props.steps.map((step, index) => (
        <li className="flex gap-3" key={`${step.title.en}-${index}`}>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">{index + 1}</span>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-sm font-semibold text-text-primary">{l(step.title)}</div>
            <p className="text-sm leading-6 text-text-muted">{l(step.body)}</p>
            {step.urlToken && props.urls[step.urlToken] ? <CopyableCode label={text("URL to copy", "URL para copiar")} value={props.urls[step.urlToken] ?? ""} /> : null}
            {step.code ? <code className="block break-all rounded-lg border border-surface-border bg-surface-canvas px-3 py-2 font-mono text-[11px] text-text-primary">{step.code}</code> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function DirectionDiagram(props: { appName: string; brand: string; direction: "in" | "both" }) {
  const arrow = (
    <svg className="size-6 text-text-subtle" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12h14m-4-4 4 4-4 4" />
    </svg>
  );
  const backArrow = (
    <svg className="size-6 rotate-180 text-text-subtle" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12h14m-4-4 4 4-4 4" />
    </svg>
  );
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl border border-surface-border bg-surface-canvas px-4 py-5">
      <div className="flex items-center gap-2 rounded-xl border border-surface-border bg-surface-panel px-3 py-2 text-sm font-medium text-text-primary" style={{ borderColor: `${props.brand}3D` }}>
        <span className="size-2 rounded-full" style={{ background: props.brand }} aria-hidden="true" />
        {props.appName}
      </div>
      <div className="flex items-center">
        {props.direction === "both" ? backArrow : null}
        {arrow}
      </div>
      <div className="flex items-center gap-2 rounded-xl border border-surface-border bg-brand-soft px-3 py-2 text-sm font-semibold text-brand" style={{ borderColor: "var(--scalyns-brand)" }}>
        <span className="size-2 rounded-full bg-brand" aria-hidden="true" />
        {text("Scalyns CRM", "Scalyns CRM")}
      </div>
    </div>
  );
}

export function SectionCard(props: { children: ReactNode; className?: string; title?: string }) {
  return (
    <section className={`rounded-2xl border border-surface-border bg-surface-panel p-5 ${props.className ?? ""}`}>
      {props.title ? <h3 className="text-sm font-semibold uppercase tracking-wide text-text-muted">{props.title}</h3> : null}
      <div className={props.title ? "mt-3" : ""}>{props.children}</div>
    </section>
  );
}

export function infoRow(label: string, value: ReactNode) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <span className="text-xs font-medium text-text-muted">{label}</span>
      <span className="text-right text-xs text-text-primary">{value}</span>
    </div>
  );
}

export function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
