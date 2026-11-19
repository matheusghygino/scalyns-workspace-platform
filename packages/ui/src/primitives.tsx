import { useId } from "react";
import type { ButtonHTMLAttributes, ComponentPropsWithRef, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

type Tone = "danger" | "info" | "neutral" | "success" | "warning";

function cx(...classes: Array<false | null | string | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  size?: "md" | "sm";
  variant?: "danger" | "dangerSecondary" | "ghost" | "primary" | "secondary";
}

export function Button({ className, size = "md", type = "button", variant = "secondary", ...props }: ButtonProps) {
  const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
    danger: "border-danger bg-danger text-white hover:bg-red-700",
    dangerSecondary: "border-danger-border bg-surface-panel text-danger-foreground hover:bg-danger-soft",
    ghost: "border-transparent bg-transparent text-text-muted hover:bg-surface-panel-muted hover:text-text-primary",
    primary: "border-transparent bg-action text-white hover:bg-action-hover",
    secondary: "border-surface-border bg-surface-panel text-text-primary hover:bg-surface-canvas",
  };
  return (
    <button
      className={cx(
        "inline-flex items-center justify-center rounded-lg border font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "gap-1.5 px-3 py-2 text-xs" : "gap-2 px-4 py-2.5 text-sm",
        variants[variant],
        className,
      )}
      type={type}
      {...props}
    />
  );
}

export interface FieldProps {
  children: ReactNode;
  className?: string;
  description?: ReactNode;
  error?: ReactNode;
  label: ReactNode;
}

export function Field({ children, className, description, error, label }: FieldProps) {
  return (
    <label className={cx("block text-sm", className)}>
      <span className="font-medium text-text-primary">{label}</span>
      {description ? <span className="mt-1 block text-xs leading-5 text-text-muted">{description}</span> : null}
      <span className="mt-1 block">{children}</span>
      {error ? <span className="mt-1 block text-xs font-medium text-danger">{error}</span> : null}
    </label>
  );
}

const controlClass =
  "w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary outline-none transition placeholder:text-text-subtle focus:border-surface-border-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:bg-surface-canvas disabled:text-text-subtle";

export function Input({ className, ...props }: ComponentPropsWithRef<"input">) {
  return <input className={cx(controlClass, className)} {...props} />;
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx(controlClass, className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(controlClass, "min-h-24 resize-y", className)} {...props} />;
}

export interface CardProps {
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  description?: ReactNode;
  title?: ReactNode;
}

export function Card({ actions, children, className, description, title }: CardProps) {
  return (
    <section className={cx("rounded-panel border border-surface-border bg-surface-panel shadow-sm", className)}>
      {title || description || actions ? (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-surface-border px-5 py-4">
          <div className="min-w-0">
            {title ? <h3 className="text-base font-semibold tracking-tight text-text-primary">{title}</h3> : null}
            {description ? <p className="mt-1 text-sm leading-5 text-text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className="p-5">{children}</div>
    </section>
  );
}

export interface BadgeProps {
  children: ReactNode;
  className?: string;
  tone?: Tone;
}

export function Badge({ children, className, tone = "neutral" }: BadgeProps) {
  const tones: Record<Tone, string> = {
    danger: "border-danger-border bg-danger-soft text-danger-foreground",
    info: "border-info-border bg-info-soft text-info-foreground",
    neutral: "border-surface-border bg-surface-canvas text-text-muted",
    success: "border-success-border bg-success-soft text-success-foreground",
    warning: "border-warning-border bg-warning-soft text-warning-foreground",
  };
  return (
    <span className={cx("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold", tones[tone], className)}>
      {children}
    </span>
  );
}

export interface AlertProps {
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  tone?: Tone;
}

export function Alert({ children, className, title, tone = "neutral" }: AlertProps) {
  const tones: Record<Tone, string> = {
    danger: "border-danger-border bg-danger-soft text-danger-foreground",
    info: "border-info-border bg-info-soft text-info-foreground",
    neutral: "border-surface-border bg-surface-canvas text-text-primary",
    success: "border-success-border bg-success-soft text-success-foreground",
    warning: "border-warning-border bg-warning-soft text-warning-foreground",
  };
  return (
    <div className={cx("rounded-lg border px-4 py-3 text-sm", tones[tone], className)} role={tone === "danger" ? "alert" : "status"}>
      {title ? <div className="font-semibold">{title}</div> : null}
      <div className={title ? "mt-1" : undefined}>{children}</div>
    </div>
  );
}

export interface EmptyStateProps {
  action?: ReactNode;
  className?: string;
  description?: ReactNode;
  title: ReactNode;
}

export function EmptyState({ action, className, description, title }: EmptyStateProps) {
  return (
    <section className={cx("rounded-panel border border-dashed border-surface-border bg-surface-panel p-8 text-center", className)}>
      <h3 className="text-base font-semibold text-text-primary">{title}</h3>
      {description ? <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-text-muted">{description}</p> : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </section>
  );
}

export function LoadingState({ className, label = "Loading..." }: { className?: string; label?: ReactNode }) {
  return <div className={cx("rounded-lg border border-surface-border bg-surface-panel px-4 py-3 text-sm text-text-muted", className)}>{label}</div>;
}

export interface PageHeaderProps {
  actions?: ReactNode;
  className?: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  title: ReactNode;
  variant?: "default" | "dark";
}

export function PageHeader({ actions, className, description, eyebrow, title, variant = "default" }: PageHeaderProps) {
  const dark = variant === "dark";
  return (
    <header className={cx("rounded-panel border px-5 py-4", dark ? "border-slate-800 bg-action text-white" : "border-surface-border bg-surface-panel text-text-primary", className)}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {eyebrow ? <p className={cx("text-xs font-semibold uppercase tracking-[0.18em]", dark ? "text-text-subtle" : "text-text-muted")}>{eyebrow}</p> : null}
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{title}</h1>
          {description ? <p className={cx("mt-2 max-w-3xl text-sm leading-6", dark ? "text-text-subtle" : "text-text-muted")}>{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

export interface TabsProps<T extends string> {
  items: Array<{ label: ReactNode; value: T }>;
  onChange: (value: T) => void;
  value: T;
}

export function Tabs<T extends string>({ items, onChange, value }: TabsProps<T>) {
  return (
    <div className="inline-flex max-w-full flex-wrap rounded-lg border border-surface-border bg-surface-panel p-1 text-sm shadow-sm" role="tablist">
      {items.map((item, index) => (
        <button
          aria-selected={item.value === value}
          className={cx("rounded-md px-3 py-2 font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus", item.value === value ? "bg-action text-white" : "text-text-muted hover:bg-surface-canvas hover:text-text-primary")}
          key={item.value}
          role="tab"
          tabIndex={item.value === value ? 0 : -1}
          type="button"
          onClick={() => onChange(item.value)}
          onKeyDown={(event) => {
            const next = event.key === "ArrowRight" ? (index + 1) % items.length
              : event.key === "ArrowLeft" ? (index + items.length - 1) % items.length
                : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : null;
            if (next === null) return;
            event.preventDefault();
            onChange(items[next]!.value);
            event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export interface PaginationProps {
  className?: string;
  labels?: { showing: string; rows: string; previous: string; next: string };
  firstItem: number;
  lastItem: number;
  page: number;
  pageSize: number;
  pageSizeOptions?: number[];
  totalItems: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
}

export function Pagination({
  className,
  labels = { showing: "Showing {first}-{last} of {total}", rows: "Rows", previous: "Prev", next: "Next" },
  firstItem,
  lastItem,
  page,
  pageSize,
  pageSizeOptions = [10, 20, 50, 100],
  totalItems,
  totalPages,
  onPageChange,
  onPageSizeChange,
}: PaginationProps) {
  const pageSizeId = useId();
  return (
    <div className={cx("flex flex-wrap items-center justify-between gap-3 rounded-panel border border-surface-border bg-surface-panel px-4 py-3 text-sm shadow-sm", className)}>
      <span className="text-text-muted">
        {labels.showing.replace("{first}", String(firstItem)).replace("{last}", String(lastItem)).replace("{total}", String(totalItems))}
      </span>
      <div className="flex items-center gap-2">
        {onPageSizeChange ? (
          <>
            <label className="text-xs text-text-muted" htmlFor={pageSizeId}>{labels.rows}</label>
            <select
              className="rounded-md border border-surface-border bg-surface-panel px-2 py-1 text-xs text-text-primary"
              id={pageSizeId}
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
            >
              {pageSizeOptions.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </>
        ) : null}
        <Button size="sm" disabled={page <= 1} onClick={() => onPageChange(Math.max(1, page - 1))}>{labels.previous}</Button>
        <span className="text-xs text-text-muted">{page}/{totalPages}</span>
        <Button size="sm" disabled={page >= totalPages} onClick={() => onPageChange(Math.min(totalPages, page + 1))}>{labels.next}</Button>
      </div>
    </div>
  );
}
