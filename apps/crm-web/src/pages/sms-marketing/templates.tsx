import { t } from "@scalyns/sdk";
import { Overlay } from "@scalyns/ui";
import { useMemo, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { smsApi } from "./api";
import { smsLibraryCategories } from "./library";
import { smsLibraryTemplates, type SmsLibraryTemplate } from "./library";
import { ConfirmDialog, EmptyPanel, formatNumber } from "../email-marketing/shared";
import type { SmsTemplate } from "./types";
import type { SmsWizardLaunch } from "./wizard";

const MINE_FILTER = "__mine__";
const LIBRARY_FILTER = "__library__";

interface TemplateDraft {
  body: string;
  name: string;
  status: string;
  templateId?: string;
}

export function SmsTemplates(props: {
  canManage: boolean;
  onCreateCampaign: (template: SmsTemplate | null, launch?: Partial<SmsWizardLaunch>) => void;
  onTemplatesChanged: () => Promise<void>;
  templates: SmsTemplate[];
  workspaceId: string;
}) {
  const [filter, setFilter] = useState("all");
  const [draft, setDraft] = useState<TemplateDraft | null>(null);
  const [preview, setPreview] = useState<SmsLibraryTemplate | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<SmsTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locale: "en" | "pt" = typeof document !== "undefined" && document.documentElement.lang === "pt-BR" ? "pt" : "en";
  const library = useMemo(() => smsLibraryTemplates(), []);

  const filters: Array<{ key: string; label: string }> = [
    { key: "all", label: text("All", "Todos") },
    { key: MINE_FILTER, label: text("My templates", "Meus templates") },
    { key: LIBRARY_FILTER, label: text("Scalyns library", "Biblioteca Scalyns") },
    ...smsLibraryCategories.map((category) => ({ key: category.id, label: locale === "pt" ? category.label[1] : category.label[0] })),
  ];

  const visibleTemplates = useMemo(() => {
    if (filter === LIBRARY_FILTER || smsLibraryCategories.some((category) => category.id === filter)) return [];
    return props.templates;
  }, [filter, props.templates]);

  const visibleLibrary = useMemo(() => {
    if (filter === MINE_FILTER) return [];
    if (filter === "all" || filter === LIBRARY_FILTER) return library;
    return library.filter((item) => item.category === filter);
  }, [filter, library]);

  function startNew() {
    setDraft({ body: "", name: "", status: "active" });
  }

  function startEdit(template: SmsTemplate) {
    setDraft({ body: template.body, name: template.name, status: template.status, templateId: template.id });
  }

  async function saveDraft() {
    if (!draft) return;
    if (!draft.name.trim() || !draft.body.trim()) {
      setError(text("Template name and message are required.", "Nome e mensagem do template são obrigatórios."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const payload = { body: draft.body.trim(), name: draft.name.trim(), status: draft.status };
      if (draft.templateId) await smsApi.updateTemplate(props.workspaceId, draft.templateId, payload);
      else await smsApi.createTemplate(props.workspaceId, payload);
      setDraft(null);
      await props.onTemplatesChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function duplicateTemplate(template: SmsTemplate) {
    setBusy(true);
    try {
      await smsApi.createTemplate(props.workspaceId, { body: template.body, name: `${template.name} (${text("copy", "cópia")})`, status: "active" });
      await props.onTemplatesChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function duplicateLibrary(preset: SmsLibraryTemplate) {
    setBusy(true);
    try {
      await smsApi.createTemplate(props.workspaceId, { body: locale === "pt" ? preset.body[1] : preset.body[0], name: `${locale === "pt" ? preset.name[1] : preset.name[0]}`, status: "active" });
      await props.onTemplatesChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function archiveTemplate() {
    if (!archiveTarget) return;
    setBusy(true);
    try {
      await smsApi.deleteTemplate(props.workspaceId, archiveTarget.id);
      setArchiveTarget(null);
      await props.onTemplatesChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {filters.map((item) => (
            <button
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${filter === item.key ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`}
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {props.canManage ? <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="button" onClick={startNew}>+ {text("Create template", "Criar template")}</button> : null}
      </div>

      {error ? <div className="rounded-xl border border-red-200 bg-danger-soft p-3 text-sm text-danger">{error}</div> : null}

      {visibleTemplates.length === 0 && visibleLibrary.length === 0 ? (
        <EmptyPanel description={text("Create a template or copy one from the Scalyns library.", "Crie um template ou copie um da biblioteca Scalyns.")} title={text("No templates yet", "Nenhum template ainda")} />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {visibleTemplates.map((template) => (
          <SmsTemplateCard
            actions={props.canManage ? (
              <div className="flex flex-wrap gap-1.5 pt-3">
                <button className="flex-1 rounded-lg bg-action px-3 py-2 text-xs font-semibold text-white" type="button" onClick={() => props.onCreateCampaign(template)}>{text("Use template", "Usar template")}</button>
                <button className="rounded-lg border border-surface-border px-3 py-2 text-xs text-text-primary" type="button" onClick={() => startEdit(template)}>{text("Edit", "Editar")}</button>
                <button className="rounded-lg border border-surface-border px-3 py-2 text-xs text-text-primary" type="button" onClick={() => void duplicateTemplate(template)}>{text("Copy", "Copiar")}</button>
                <button className="rounded-lg border border-danger px-3 py-2 text-xs text-danger" type="button" onClick={() => setArchiveTarget(template)}>{text("Archive", "Arquivar")}</button>
              </div>
            ) : null}
            body={template.body}
            key={template.id}
            label={template.name}
            meta={text("My templates", "Meus templates")}
          />
        ))}
        {visibleLibrary.map((preset) => (
          <SmsTemplateCard
            actions={(
              <div className="flex flex-wrap gap-1.5 pt-3">
                <button className="flex-1 rounded-lg bg-action px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" disabled={!props.canManage} type="button" onClick={() => props.onCreateCampaign(null, { presetKey: preset.key })}>{text("Use in campaign", "Usar na campanha")}</button>
                <button className="rounded-lg border border-surface-border px-3 py-2 text-xs text-text-primary" type="button" onClick={() => setPreview(preset)}>{text("Preview", "Visualizar")}</button>
                <button className="rounded-lg border border-surface-border px-3 py-2 text-xs text-text-primary disabled:opacity-50" disabled={!props.canManage} type="button" onClick={() => void duplicateLibrary(preset)}>{text("Copy", "Copiar")}</button>
              </div>
            )}
            body={locale === "pt" ? preset.body[1] : preset.body[0]}
            key={preset.key}
            label={locale === "pt" ? preset.name[1] : preset.name[0]}
            library
            meta={text("Scalyns library", "Biblioteca Scalyns")}
          />
        ))}
      </div>

      <Overlay footer={null} onClose={() => setPreview(null)} open={Boolean(preview)} size="sm" title={preview ? (locale === "pt" ? preview.name[1] : preview.name[0]) : ""}>
        {preview ? (
          <div className="space-y-3">
            <SmsBubble body={locale === "pt" ? preview.body[1] : preview.body[0]} />
            <div className="flex justify-end gap-2">
              <button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-text-primary" disabled={!props.canManage} type="button" onClick={() => { const preset = preview; setPreview(null); void duplicateLibrary(preset); }}>{text("Add to my templates", "Adicionar aos meus templates")}</button>
              <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="button" onClick={() => { const preset = preview; setPreview(null); props.onCreateCampaign(null, { presetKey: preset.key }); }}>{text("Use in campaign", "Usar na campanha")}</button>
            </div>
          </div>
        ) : null}
      </Overlay>

      <Overlay footer={null} onClose={() => setDraft(null)} open={Boolean(draft)} size="md" title={draft?.templateId ? text("Edit template", "Editar template") : text("New SMS template", "Novo template SMS")}>
        {draft ? (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-[1fr_auto]">
              <label className="block text-xs font-medium text-text-primary">
                {text("Name", "Nome")} *
                <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
              </label>
              <label className="block text-xs font-medium text-text-primary">
                {text("Status", "Status")}
                <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}>
                  <option value="active">{text("Active", "Ativo")}</option>
                  <option value="draft">{text("Draft", "Rascunho")}</option>
                </select>
              </label>
            </div>
            <label className="block text-xs font-medium text-text-primary">
              {text("Message", "Mensagem")} *
              <textarea className="mt-1 h-32 w-full rounded-lg border border-surface-border bg-surface-panel p-3 text-sm" maxLength={1600} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
              <span>{formatNumber(draft.body.length)} {text("characters", "caracteres")} · {smsSegmentCount(draft.body)} {text("segment(s)", "segmento(s)")}</span>
              <div className="flex flex-wrap gap-1.5">
                {["{{contact.firstName}}", "{{contact.fullName}}", "{{contact.phone}}"].map((token) => (
                  <button className="rounded-full border border-surface-border bg-surface-canvas px-2 py-0.5 font-mono text-[10px]" key={token} type="button" onClick={() => setDraft({ ...draft, body: `${draft.body}${token}` })}>{token}</button>
                ))}
              </div>
            </div>
            <SmsBubble body={draft.body || text("Your message preview appears here.", "A prévia da mensagem aparece aqui.")} />
            <div className="flex justify-end gap-2">
              <button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-text-primary" disabled={busy} type="button" onClick={() => setDraft(null)}>{text("Cancel", "Cancelar")}</button>
              <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} type="button" onClick={() => void saveDraft()}>{busy ? text("Saving...", "Salvando...") : text("Save template", "Salvar template")}</button>
            </div>
          </div>
        ) : null}
      </Overlay>

      <ConfirmDialog
        busy={busy}
        confirmLabel={text("Archive template", "Arquivar template")}
        description={text("Archived templates stop appearing in the gallery but campaigns that already use them keep their content.", "Templates arquivados deixam de aparecer na galeria, mas campanhas que já os usam mantêm o conteúdo.")}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => void archiveTemplate()}
        open={Boolean(archiveTarget)}
        title={text("Archive template?", "Arquivar template?")}
        tone="danger"
      />
    </div>
  );
}

export function SmsBubble(props: { body: string }) {
  return (
    <div className="rounded-2xl border border-surface-border bg-surface-canvas p-4">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{text("SMS preview", "Prévia do SMS")}</div>
      <div className="mt-2 flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-action px-4 py-2.5 text-sm leading-6 text-white">{smsPreview(props.body)}</div>
      </div>
      <div className="mt-2 text-right text-[10px] text-text-subtle">{smsSegmentCount(props.body)} {text("segment(s)", "segmento(s)")} · {props.body.length} {text("characters", "caracteres")}</div>
    </div>
  );
}

function SmsTemplateCard(props: { actions: React.ReactNode; body: string; label: string; library?: boolean; meta: string }) {
  return (
    <div className="flex flex-col rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm transition hover:shadow-panel">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-text-primary">{props.label}</div>
          <div className="flex items-center gap-1.5 text-[11px] text-text-subtle">
            {props.library ? <span className="rounded-full border border-surface-border bg-surface-canvas px-1.5 py-0.5 text-[9px] uppercase tracking-wide">{text("Library", "Biblioteca")}</span> : null}
            {props.meta}
          </div>
        </div>
      </div>
      <div className="mt-3 flex-1">
        <div className="flex justify-end">
          <div className="max-w-[92%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-action px-3 py-2 text-xs leading-5 text-white">{smsPreview(props.body)}</div>
        </div>
      </div>
      {props.actions}
    </div>
  );
}

function smsPreview(body: string) {
  return body
    .replace(/{{\s*contact\.firstName\s*}}/g, "Maria")
    .replace(/{{\s*contact\.fullName\s*}}/g, "Maria Silva")
    .replace(/{{\s*contact\.phone\s*}}/g, "+1 555 123 4567");
}

function smsSegmentCount(body: string) {
  return body.length <= 160 ? 1 : Math.max(1, Math.ceil(body.length / 153));
}
