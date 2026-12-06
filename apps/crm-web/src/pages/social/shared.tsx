import { getLocale } from "@scalyns/sdk";
import type { ReactNode } from "react";

import { crmText as text } from "../../use-crm-locale";
import { platformLabel, socialStatusLabel } from "./types";

export function socialApiErrorMessage(payload: unknown) {
  const row = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  if (typeof row.message === "string" && row.message) return row.message;
  if (typeof row.error === "string" && row.error) return row.error;
  return text("Request failed", "Falha na requisição");
}

export function socialFormatDateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function socialFormatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function socialFormatMonthDay(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", {
    day: "2-digit",
    month: "short",
  });
}

export function socialFormatNumber(value: number) {
  return new Intl.NumberFormat(getLocale() === "pt-BR" ? "pt-BR" : "en-US").format(value);
}

export function socialFormatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function toDateTimeLocal(value?: string | null) {
  const date = value ? new Date(value) : new Date(Date.now() + 60 * 60_000);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

export function fromDateTimeLocal(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function SocialStatusBadge({ status }: { status: string }) {
  const [en, pt] = socialStatusLabel(status);
  const label = getLocale() === "pt-BR" ? pt : en;
  const className =
    status === "published" ||
    status === "connected" ||
    status === "approved" ||
    status === "replied" ||
    status === "resolved"
      ? "border-emerald-200 bg-success-soft text-success"
      : status === "failed" || status === "needs_reauth" || status === "partially_published"
        ? "border-red-200 bg-danger-soft text-danger"
        : status === "scheduled" || status === "publishing"
          ? "border-sky-200 bg-info-soft text-info"
          : status === "pending_approval" || status === "unread"
            ? "border-amber-200 bg-warning-soft text-warning"
            : "border-surface-border bg-surface-canvas text-text-muted";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${className}`}
    >
      {label}
    </span>
  );
}

export function SocialPlatformBadge({ platform }: { platform: string }) {
  const [en, pt] = platformLabel(platform);
  const label = getLocale() === "pt-BR" ? pt : en;
  const className =
    platform === "instagram_business"
      ? "border-pink-200 bg-pink-50 text-pink-700"
      : "border-blue-200 bg-blue-50 text-blue-700";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${className}`}
    >
      {label}
    </span>
  );
}

export function SocialKpiCard(props: {
  hint?: string;
  label: string;
  tone?: "brand" | "danger" | "success" | "warning";
  value: string;
}) {
  const tone = props.tone ?? "brand";
  return (
    <div className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
          {props.label}
        </span>
        <span
          aria-hidden="true"
          className={`size-2 rounded-full ${tone === "success" ? "bg-success" : tone === "danger" ? "bg-danger" : tone === "warning" ? "bg-warning" : "bg-brand"}`}
        />
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-text-primary">
        {props.value}
      </div>
      {props.hint ? <div className="mt-1 text-xs text-text-subtle">{props.hint}</div> : null}
    </div>
  );
}

export function SocialAccountAvatar(props: {
  avatarUrl?: string | null;
  name: string;
  size?: "sm" | "md";
}) {
  const size = props.size === "sm" ? "size-8 text-[11px]" : "size-10 text-xs";
  if (props.avatarUrl)
    return (
      <img
        alt=""
        className={`${size} shrink-0 rounded-full border border-surface-border object-cover`}
        src={props.avatarUrl}
      />
    );
  return (
    <span
      className={`${size} inline-flex shrink-0 items-center justify-center rounded-full bg-brand-soft font-semibold text-brand`}
    >
      {initials(props.name)}
    </span>
  );
}

export function initials(value: string) {
  return (
    value
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "S"
  );
}

export function EmptySocialState(props: {
  action?: ReactNode;
  description: string;
  title: string;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-surface-border bg-surface-panel p-8 text-center">
      <h3 className="text-base font-semibold text-text-primary">{props.title}</h3>
      <p className="mx-auto mt-1 max-w-lg text-sm text-text-muted">{props.description}</p>
      {props.action ? <div className="mt-4 flex justify-center">{props.action}</div> : null}
    </div>
  );
}

export function RatingStars({ rating }: { rating: number | null }) {
  if (!rating) return null;
  return (
    <span className="text-warning" title={`${rating}/5`}>
      {"★".repeat(Math.max(0, Math.min(5, rating)))}
      <span className="text-text-subtle">{"★".repeat(Math.max(0, 5 - rating))}</span>
    </span>
  );
}

export function socialStatusText(status: string) {
  const [en, pt] = socialStatusLabel(status);
  return getLocale() === "pt-BR" ? pt : en;
}
