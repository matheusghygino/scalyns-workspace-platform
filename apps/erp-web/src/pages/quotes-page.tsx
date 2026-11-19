import { getLocale, t } from "@scalyns/sdk";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, LoadingState, Overlay, PageHeader, Select, Textarea } from "@scalyns/ui";
import { useRef, useState } from "react";
import { RecordActions, RecordArchiveDialog, RecordsPagination } from "../components/record-ui";
import { erpErrorText } from "../erp-api";
import { erpText as text } from "../erp-text";
import { financialErrorText, financialRequest } from "../financial-api";
import { useErpRecords } from "../use-erp-records";
import { itemMoney } from "./item-form-model";
import { QuoteEditor, type QuoteRecord } from "./quote-editor";

const statuses = ["draft", "sent", "accepted", "converted", "rejected", "expired", "canceled"];
function statusText(status: string) { return status === "converted" ? text("Converted", "Convertido") : t(`erp.quotes.status_${status}`); }

export function QuotesPage({ permissions, workspaceId }: { permissions: string[]; workspaceId: string }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const list = useErpRecords<QuoteRecord, undefined>({ collection: "quotes", initialCounts: undefined, search, status, workspaceId });
  const [editor, setEditor] = useState<{ quote: QuoteRecord | null } | null>(null);
  const [detail, setDetail] = useState<QuoteRecord | null>(null);
  const [archive, setArchive] = useState<QuoteRecord | null>(null);
  const [saved, setSaved] = useState(false);
  const canCreate = permissions.includes("erp.create_quote");
  const canEdit = permissions.includes("erp.edit_quote");
  const canApprove = permissions.includes("erp.approve_quote");
  function edit(quote: QuoteRecord) { setDetail(null); setEditor({ quote }); }
  function changed() { setDetail(null); setSaved(true); void list.reload(); }

  return <div className="space-y-5">
    <PageHeader actions={canCreate ? <Button onClick={() => setEditor({ quote: null })} variant="primary">{t("erp.quotes.new")}</Button> : undefined} description={t("erp.quotes.list_description")} eyebrow="Scalyns ERP" title={t("erp.quotes.list_title")} />
    {saved ? <Alert tone="success">{text("Quote changes saved.", "Alterações do orçamento salvas.")}</Alert> : null}
    <section className="flex flex-wrap gap-3 rounded-panel border border-surface-border bg-surface-panel p-4">
      <Input aria-label={t("erp.quotes.search_placeholder")} className="sm:max-w-sm" onChange={(event) => { setSearch(event.target.value); list.setPage(1); }} placeholder={t("erp.quotes.search_placeholder")} type="search" value={search} />
      <Select aria-label={t("erp.quotes.status")} className="w-full sm:w-auto" onChange={(event) => { setStatus(event.target.value); list.setPage(1); }} value={status}><option value="all">{t("erp.quotes.filter_all")}</option>{statuses.map((value) => <option key={value} value={value}>{statusText(value)}</option>)}</Select>
    </section>
    {list.loading ? <div role="status"><LoadingState label={t("common.loading")} /></div> : list.error ? <Alert tone="danger"><p>{erpErrorText(list.error)}</p><Button className="mt-3" onClick={() => void list.reload()}>{text("Try again", "Tentar novamente")}</Button></Alert>
      : !list.records.length ? <EmptyState action={canCreate ? <Button onClick={() => setEditor({ quote: null })}>{t("erp.quotes.new")}</Button> : undefined} description={t("erp.quotes.no_quotes_description")} title={t("erp.quotes.no_quotes_title")} />
        : <>
          <div className="hidden overflow-x-auto rounded-panel border border-surface-border bg-surface-panel md:block"><table className="w-full text-left text-sm"><thead className="bg-surface-canvas text-xs uppercase text-text-muted"><tr>{["number", "customer", "total", "status"].map((key) => <th className="px-4 py-3 font-semibold" key={key}>{t(`erp.quotes.${key}`)}</th>)}<th className="px-4 py-3 text-right font-semibold">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-surface-border">{list.records.map((quote) => <tr key={quote.id}><td className="px-4 py-3 font-medium">{quote.number}</td><td className="px-4 py-3 text-text-muted">{quote.customerName || "—"}</td><td className="whitespace-nowrap px-4 py-3 font-semibold">{itemMoney(quote.total, quote.currency, getLocale())}</td><td className="px-4 py-3"><QuoteStatus status={quote.status} /></td><td className="px-4 py-3"><RecordActions onArchive={canEdit && quote.status === "draft" ? () => setArchive(quote) : undefined} onEdit={canEdit && quote.status === "draft" ? () => edit(quote) : undefined} onView={() => setDetail(quote)} /></td></tr>)}</tbody></table></div>
          <div className="space-y-3 md:hidden">{list.records.map((quote) => <Card key={quote.id}><div className="flex justify-between gap-3"><h2 className="font-semibold">{quote.number}</h2><QuoteStatus status={quote.status} /></div><p className="mt-2 text-sm text-text-muted">{quote.customerName}</p><p className="mt-2 font-semibold">{itemMoney(quote.total, quote.currency, getLocale())}</p><Button className="mt-4 w-full" onClick={() => setDetail(quote)} size="sm">{t("common.view")}</Button></Card>)}</div>
          <RecordsPagination limit={list.limit} onChange={list.setPage} page={list.page} total={list.total} />
        </>}
    {editor && (editor.quote ? canEdit : canCreate) ? <QuoteEditor onClose={() => setEditor(null)} onSaved={() => { setEditor(null); changed(); }} quote={editor.quote} workspaceId={workspaceId} /> : null}
    {detail ? <QuoteDetail canApprove={canApprove} canEdit={canEdit} onChanged={changed} onClose={() => setDetail(null)} onEdit={() => edit(detail)} quote={detail} workspaceId={workspaceId} /> : null}
    {archive && canEdit ? <RecordArchiveDialog description={text("Only drafts can be archived.", "Apenas rascunhos podem ser arquivados.")} errorMessage={financialErrorText} name={archive.number} onClose={() => setArchive(null)} onConfirm={async () => { await financialRequest(`/erp/quotes/${encodeURIComponent(archive.id)}`, { method: "DELETE", csrf: true, workspaceId }); setArchive(null); changed(); }} title={text("Archive quote", "Arquivar orçamento")} /> : null}
  </div>;
}

function QuoteDetail({ canApprove, canEdit, onChanged, onClose, onEdit, quote, workspaceId }: { canApprove: boolean; canEdit: boolean; onChanged: () => void; onClose: () => void; onEdit: () => void; quote: QuoteRecord; workspaceId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [reason, setReason] = useState("");
  const [reasonRequired, setReasonRequired] = useState(false);
  const lock = useRef(false);
  async function action(name: string) {
    if (lock.current) return;
    if (name === "reject" && !reason.trim()) { setReasonRequired(true); return; }
    lock.current = true; setBusy(true); setError(null);
    try { await financialRequest(`/erp/quotes/${encodeURIComponent(quote.id)}/${name}`, { method: "POST", body: name === "reject" ? { reason: reason.trim() } : undefined, csrf: true, workspaceId }); onChanged(); }
    catch (failure) { setError(failure); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Overlay closeLabel={t("common.close")} footer={<div className="flex flex-wrap justify-end gap-2">
    {canEdit && quote.status === "draft" ? <><Button disabled={busy} onClick={onEdit}>{t("common.edit")}</Button><Button disabled={busy} onClick={() => void action("send")} variant="primary">{text("Mark as sent", "Marcar como enviado")}</Button></> : null}
    {canApprove && quote.status === "sent" ? <><Button disabled={busy} onClick={() => void action("reject")} variant="dangerSecondary">{t("erp.quotes.reject")}</Button><Button disabled={busy} onClick={() => void action("accept")} variant="primary">{t("erp.quotes.accept")}</Button></> : null}
    {canEdit && ["draft", "sent", "accepted"].includes(quote.status) ? <Button disabled={busy} onClick={() => void action("cancel")} variant="dangerSecondary">{t("common.cancel")}</Button> : null}
  </div>} onClose={() => { if (!busy) onClose(); }} open placement="right" size="lg" title={quote.number}>
    <div className="space-y-5">
      <div className="flex flex-wrap justify-between gap-3"><p className="text-sm text-text-muted">{quote.customerName}</p><QuoteStatus status={quote.status} /></div>
      <dl className="grid grid-cols-2 gap-4 text-sm"><div><dt className="text-xs font-semibold text-text-muted">{t("erp.quotes.date")}</dt><dd className="mt-1">{quote.createdAt ? new Date(quote.createdAt).toLocaleDateString(getLocale()) : "—"}</dd></div><div><dt className="text-xs font-semibold text-text-muted">{t("erp.quotes.currency")}</dt><dd className="mt-1">{quote.currency}</dd></div></dl>
      {error ? <Alert tone="danger">{financialErrorText(error)}</Alert> : null}
      <div className="overflow-x-auto rounded-lg border border-surface-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-canvas text-xs text-text-muted"><tr>{["line_name", "line_qty", "line_unit_price", "line_discount", "line_total"].map((key) => <th className="whitespace-nowrap px-3 py-2" key={key}>{key === "line_total" ? text("Line total", "Total da linha") : t(`erp.quotes.${key}`)}</th>)}</tr></thead>
          <tbody className="divide-y divide-surface-border">{quote.lines.map((line) => <tr key={line.id}><td className="px-3 py-2">{line.name}</td><td className="px-3 py-2">{line.quantity}</td><td className="whitespace-nowrap px-3 py-2">{itemMoney(line.unitPrice, quote.currency, getLocale())}</td><td className="px-3 py-2">{Number(line.discountPercent) > 0 ? `${line.discountPercent}%` : itemMoney(line.discountAmount, quote.currency, getLocale())}</td><td className="whitespace-nowrap px-3 py-2 font-semibold">{itemMoney(line.total, quote.currency, getLocale())}</td></tr>)}</tbody>
        </table>
      </div>
      <Card title={t("erp.quotes.total")}><p className="text-2xl font-semibold">{itemMoney(quote.total, quote.currency, getLocale())}</p></Card>
      {quote.notes ? <p className="whitespace-pre-wrap text-sm">{quote.notes}</p> : null}{quote.terms ? <p className="whitespace-pre-wrap text-sm text-text-muted">{quote.terms}</p> : null}
      {canApprove && quote.status === "sent" ? <Field error={reasonRequired ? text("Enter a reason to reject the quote.", "Informe um motivo para rejeitar o orçamento.") : undefined} label={text("Rejection reason", "Motivo da rejeição")}><Textarea disabled={busy} onChange={(event) => { setReason(event.target.value); setReasonRequired(false); }} rows={3} value={reason} /></Field> : null}
    </div>
  </Overlay>;
}

function QuoteStatus({ status }: { status: string }) { return <Badge tone={status === "accepted" || status === "converted" ? "success" : status === "rejected" ? "danger" : "neutral"}>{statusText(status)}</Badge>; }
