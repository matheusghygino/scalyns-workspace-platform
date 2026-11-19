import { t } from "@scalyns/sdk";
import { Alert, Badge, Button, Card, Overlay, Pagination } from "@scalyns/ui";
import { useRef, useState } from "react";
import { erpErrorKind, erpErrorText } from "../erp-api";
import { erpText as text } from "../erp-text";

export function RecordsSummary({ metrics, pending }: { metrics: Array<{ label: string; value: number }>; pending: boolean }) {
  return <div className="grid gap-4 sm:grid-cols-3">{metrics.map((metric) => <Card key={metric.label}><p className="text-xs font-semibold uppercase tracking-wide text-text-muted">{metric.label}</p><p className="mt-2 text-3xl font-semibold tracking-tight">{pending ? "—" : metric.value}</p></Card>)}</div>;
}

export function RecordsPagination({ page, limit, total, onChange }: { page: number; limit: number; total: number; onChange: (page: number) => void }) {
  return <Pagination firstItem={(page - 1) * limit + 1} lastItem={Math.min(page * limit, total)} labels={{ showing: text("Showing {first}-{last} of {total}", "Mostrando {first}-{last} de {total}"), rows: text("Rows", "Linhas"), previous: text("Previous", "Anterior"), next: text("Next", "Próxima") }} onPageChange={onChange} page={page} pageSize={limit} totalItems={total} totalPages={Math.max(1, Math.ceil(total / limit))} />;
}

export function RecordActions({ onView, onEdit, onArchive }: { onView: () => void; onEdit?: () => void; onArchive?: () => void }) {
  return <div className="flex justify-end gap-1"><Button onClick={onView} size="sm" variant="ghost">{t("common.view")}</Button>{onEdit ? <Button onClick={onEdit} size="sm" variant="ghost">{t("common.edit")}</Button> : null}{onArchive ? <Button onClick={onArchive} size="sm" variant="dangerSecondary">{t("common.archive")}</Button> : null}</div>;
}

export function RecordStatus({ status, prefix }: { status: "active" | "inactive" | "archived"; prefix: string }) {
  return <Badge tone={status === "active" ? "success" : status === "archived" ? "danger" : "neutral"}>{t(`${prefix}.${status}`)}</Badge>;
}

export function RecordArchiveDialog({ name, title, description, onClose, onConfirm, errorMessage }: { name: string; title: string; description: string; onClose: () => void; onConfirm: () => Promise<void>; errorMessage?: (error: unknown) => string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const lock = useRef(false);
  async function confirm() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try { await onConfirm(); } catch (failure) { setError(failure); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Overlay closeLabel={t("common.close")} description={description} footer={<div className="flex justify-end gap-2"><Button disabled={busy} onClick={onClose}>{t("common.cancel")}</Button><Button disabled={busy} onClick={() => void confirm()} variant="danger">{t(busy ? "common.saving" : "common.archive")}</Button></div>} onClose={() => { if (!busy) onClose(); }} open size="sm" title={title}>
    <p className="break-words font-semibold">{name}</p>{error ? <Alert className="mt-4" tone="danger">{errorMessage ? errorMessage(error) : erpErrorText(erpErrorKind(error))}</Alert> : null}
  </Overlay>;
}
