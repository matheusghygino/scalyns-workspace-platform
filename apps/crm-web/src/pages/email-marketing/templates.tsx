import { t } from "@scalyns/sdk";
import { Overlay } from "@scalyns/ui";
import { useMemo, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { emailApi, uploadEmailAsset } from "./api";
import { defaultDesign, designFromTemplate, designPlainText, renderEmailHtml, type EmailDesign } from "./blocks";
import { EmailBuilder } from "./builder";
import { libraryTemplates, type LibraryTemplate } from "./library";
import { ActionMenu, ConfirmDialog, EmailPreview, EmptyPanel, getApiErrorMessage, TemplateThumb } from "./shared";
import type { EmailTemplate } from "./types";
import type { WizardLaunch } from "./wizard";

interface TemplateDraft {
  design: EmailDesign | null;
  editorType: "code" | "text" | "visual";
  folderName: string;
  htmlBody: string;
  name: string;
  previewText: string;
  subject: string;
  templateId?: string;
  textBody: string;
}

const LIBRARY_FILTER = "__library__";
const MINE_FILTER = "__mine__";

export function EmailTemplates(props: {
  canManage: boolean;
  onCreateCampaign: (template: EmailTemplate | null, launch?: Partial<WizardLaunch>) => void;
  onTemplatesChanged: () => Promise<void>;
  templates: EmailTemplate[];
  workspaceId: string;
}) {
  const [filter, setFilter] = useState<string>("all");
  const [draft, setDraft] = useState<TemplateDraft | null>(null);
  const [preview, setPreview] = useState<{ html: string; template: EmailTemplate } | null>(null);
  const [previewLibrary, setPreviewLibrary] = useState<LibraryTemplate | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<EmailTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importDraft, setImportDraft] = useState({ folderName: "", htmlBody: "", name: "", subject: "" });
  const locale: "en" | "pt" = typeof document !== "undefined" && document.documentElement.lang === "pt-BR" ? "pt" : "en";
  const library = useMemo(() => libraryTemplates(locale), [locale]);

  const folders = useMemo(() => Array.from(new Set(props.templates.map((template) => template.folderName).filter((value): value is string => Boolean(value)))).sort(), [props.templates]);
  const filters: Array<{ key: string; label: string }> = [
    { key: "all", label: text("All", "Todos") },
    { key: MINE_FILTER, label: text("My templates", "Meus templates") },
    ...folders.map((folder) => ({ key: folder, label: folder })),
    { key: LIBRARY_FILTER, label: text("Scalyns library", "Biblioteca Scalyns") },
  ];

  const visibleWorkspaceTemplates = useMemo(() => {
    if (filter === LIBRARY_FILTER) return [];
    return props.templates.filter((template) => {
      if (filter === "all") return true;
      if (filter === MINE_FILTER) return !template.folderName;
      return template.folderName === filter;
    });
  }, [filter, props.templates]);

  const visibleLibrary = useMemo(() => {
    if (filter === "all" || filter === LIBRARY_FILTER) return library;
    return [];
  }, [filter, library]);

  function startNew() {
    const design = defaultDesign();
    setDraft({
      design,
      editorType: "visual",
      folderName: "",
      htmlBody: renderEmailHtml(design),
      name: "",
      previewText: "",
      subject: "",
      textBody: designPlainText(design),
    });
  }

  function startEdit(template: EmailTemplate) {
    const design = designFromTemplate(template.designJson);
    setDraft({
      design,
      editorType: design ? "visual" : template.editorType === "text" ? "text" : "code",
      folderName: template.folderName ?? "",
      htmlBody: template.htmlBody ?? "",
      name: template.name,
      previewText: template.previewText ?? "",
      subject: template.subject,
      templateId: template.id,
      textBody: template.textBody ?? "",
    });
  }

  async function saveDraft() {
    if (!draft) return;
    if (!draft.name.trim() || !draft.subject.trim()) {
      setError(text("Template name and subject are required.", "Nome e assunto do template são obrigatórios."));
      return;
    }
    if (!draft.htmlBody && !draft.textBody) {
      setError(text("Add content to the template.", "Adicione conteúdo ao template."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const payload = {
        designJson: draft.design ?? undefined,
        editorType: draft.editorType,
        folderName: draft.folderName || undefined,
        htmlBody: draft.htmlBody || undefined,
        name: draft.name.trim(),
        previewText: draft.previewText || undefined,
        status: "active",
        subject: draft.subject.trim(),
        textBody: draft.textBody || undefined,
        variables: ["contact.firstName", "contact.fullName", "contact.email", "unsubscribeUrl"],
      };
      if (draft.templateId) await emailApi.updateTemplate(props.workspaceId, draft.templateId, payload);
      else await emailApi.createTemplate(props.workspaceId, payload);
      setDraft(null);
      await props.onTemplatesChanged();
    } catch (caught) {
      setError(caught instanceof Error ? getApiErrorMessage(caught) : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function duplicateTemplate(template: EmailTemplate) {
    setBusy(true);
    try {
      const design = designFromTemplate(template.designJson);
      await emailApi.createTemplate(props.workspaceId, {
        designJson: template.designJson ?? undefined,
        editorType: template.editorType ?? "visual",
        folderName: template.folderName ?? undefined,
        htmlBody: template.htmlBody ?? (design ? renderEmailHtml(design) : undefined),
        name: `${template.name} (${text("copy", "cópia")})`,
        previewText: template.previewText ?? undefined,
        status: "active",
        subject: template.subject,
        textBody: template.textBody ?? (design ? designPlainText(design) : undefined),
        variables: template.variables ?? [],
      });
      await props.onTemplatesChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function duplicateLibrary(preset: LibraryTemplate) {
    setBusy(true);
    try {
      await emailApi.createTemplate(props.workspaceId, {
        designJson: preset.design,
        editorType: "visual",
        folderName: locale === "pt" ? preset.name[1] : preset.name[0],
        htmlBody: renderEmailHtml(preset.design, { unsubscribeLabel: locale === "pt" ? "Cancelar inscrição" : "Unsubscribe" }),
        name: `${preset.name[0]} (${text("copy", "cópia")})`,
        status: "active",
        subject: preset.name[0],
        textBody: designPlainText(preset.design),
        variables: ["contact.firstName", "contact.fullName", "contact.email", "unsubscribeUrl"],
      });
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
      await emailApi.archiveTemplate(props.workspaceId, archiveTarget.id);
      setArchiveTarget(null);
      await props.onTemplatesChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function importHtml() {
    if (!importDraft.name.trim() || !importDraft.subject.trim() || !importDraft.htmlBody.trim()) {
      setError(text("Name, subject and HTML are required.", "Nome, assunto e HTML são obrigatórios."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await emailApi.createTemplate(props.workspaceId, {
        editorType: "code",
        folderName: importDraft.folderName || undefined,
        htmlBody: importDraft.htmlBody,
        name: importDraft.name.trim(),
        status: "active",
        subject: importDraft.subject.trim(),
        variables: ["contact.firstName", "contact.fullName", "contact.email", "unsubscribeUrl"],
      });
      setImportOpen(false);
      setImportDraft({ folderName: "", htmlBody: "", name: "", subject: "" });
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
        {props.canManage ? (
          <div className="flex flex-wrap gap-2">
            <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary" type="button" onClick={() => setImportOpen(true)}>{text("Import HTML", "Importar HTML")}</button>
            <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="button" onClick={startNew}>+ {text("Create template", "Criar template")}</button>
          </div>
        ) : null}
      </div>

      {error ? <div className="rounded-xl border border-red-200 bg-danger-soft p-3 text-sm text-danger">{error}</div> : null}

      {visibleWorkspaceTemplates.length === 0 && visibleLibrary.length === 0 ? (
        <EmptyPanel description={text("Create a template or import HTML to reuse it across campaigns.", "Crie um template ou importe HTML para reutilizar em campanhas.")} title={text("No templates yet", "Nenhum template ainda")} />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {visibleWorkspaceTemplates.map((template) => {
          const design = designFromTemplate(template.designJson);
          const html = design ? renderEmailHtml(design) : template.htmlBody ?? `<p>${escapeHtml(template.textBody ?? template.name)}</p>`;
          return (
            <div className="flex flex-col rounded-2xl border border-surface-border bg-surface-panel p-3 shadow-sm transition hover:shadow-panel" key={template.id}>
              <button className="text-left" type="button" onClick={() => setPreview({ html, template })}>
                <TemplateThumb html={html} />
              </button>
              <div className="mt-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-text-primary">{template.name}</div>
                  <div className="text-[11px] text-text-subtle">{template.folderName || text("My templates", "Meus templates")}</div>
                </div>
                {props.canManage ? (
                  <ActionMenu
                    actions={[
                      { label: text("Preview", "Visualizar"), onSelect: () => setPreview({ html, template }) },
                      { label: text("Edit", "Editar"), onSelect: () => startEdit(template) },
                      { label: text("Duplicate", "Duplicar"), onSelect: () => void duplicateTemplate(template) },
                      { label: text("Create campaign", "Criar campanha"), onSelect: () => props.onCreateCampaign(template) },
                      { danger: true, label: text("Archive", "Arquivar"), onSelect: () => setArchiveTarget(template) },
                    ]}
                  />
                ) : null}
              </div>
              <div className="mt-auto flex gap-2 pt-3">
                <button className="flex-1 rounded-lg bg-action px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" disabled={!props.canManage} type="button" onClick={() => props.onCreateCampaign(template)}>{text("Use template", "Usar template")}</button>
                <button className="rounded-lg border border-surface-border px-3 py-2 text-xs text-text-muted hover:text-text-primary" type="button" onClick={() => setPreview({ html, template })}>{text("Preview", "Visualizar")}</button>
              </div>
            </div>
          );
        })}
        {visibleLibrary.map((preset) => {
          const html = renderEmailHtml(preset.design);
          return (
            <div className="flex flex-col rounded-2xl border border-surface-border bg-surface-panel p-3 shadow-sm transition hover:shadow-panel" key={preset.key}>
              <button className="text-left" type="button" onClick={() => setPreviewLibrary(preset)}>
                <TemplateThumb html={html} />
              </button>
              <div className="mt-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-text-primary">{locale === "pt" ? preset.name[1] : preset.name[0]}</div>
                  <div className="flex items-center gap-1.5 text-[11px] text-text-subtle">
                    <span className="rounded-full border border-surface-border bg-surface-canvas px-1.5 py-0.5 text-[9px] uppercase tracking-wide">{text("Library", "Biblioteca")}</span>
                    {preset.category}
                  </div>
                </div>
              </div>
              <div className="mt-auto flex gap-2 pt-3">
                <button className="flex-1 rounded-lg bg-action px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" disabled={!props.canManage} type="button" onClick={() => props.onCreateCampaign(null, { presetKey: preset.key })}>{text("Use in campaign", "Usar na campanha")}</button>
                <ActionMenu actions={[
                  { label: text("Preview", "Visualizar"), onSelect: () => setPreviewLibrary(preset) },
                  { label: text("Add to my templates", "Adicionar aos meus templates"), disabled: !props.canManage, onSelect: () => void duplicateLibrary(preset) },
                ]} />
              </div>
            </div>
          );
        })}
      </div>

      <Overlay footer={null} onClose={() => setPreview(null)} open={Boolean(preview)} size="lg" title={preview?.template.name ?? ""}>
        {preview ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
              <span>{text("Subject", "Assunto")}: <span className="text-text-primary">{preview.template.subject}</span></span>
              <span>{text("Category", "Categoria")}: <span className="text-text-primary">{preview.template.folderName || text("My templates", "Meus templates")}</span></span>
            </div>
            <EmailPreview height={480} html={preview.html} />
            <div className="flex flex-wrap justify-end gap-2">
              {props.canManage ? <button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-text-primary" type="button" onClick={() => { setPreview(null); startEdit(preview.template); }}>{text("Edit", "Editar")}</button> : null}
              <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="button" onClick={() => { const template = preview.template; setPreview(null); props.onCreateCampaign(template); }}>{text("Use this template", "Usar este template")}</button>
            </div>
          </div>
        ) : null}
      </Overlay>

      <Overlay footer={null} onClose={() => setPreviewLibrary(null)} open={Boolean(previewLibrary)} size="lg" title={previewLibrary ? (locale === "pt" ? previewLibrary.name[1] : previewLibrary.name[0]) : ""}>
        {previewLibrary ? (
          <div className="space-y-3">
            <p className="text-sm text-text-muted">{locale === "pt" ? previewLibrary.description[1] : previewLibrary.description[0]}</p>
            <EmailPreview height={480} html={renderEmailHtml(previewLibrary.design)} />
            <div className="flex flex-wrap justify-end gap-2">
              <button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-text-primary" disabled={!props.canManage} type="button" onClick={() => { const preset = previewLibrary; setPreviewLibrary(null); void duplicateLibrary(preset); }}>{text("Add to my templates", "Adicionar aos meus templates")}</button>
              <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="button" onClick={() => { const preset = previewLibrary; setPreviewLibrary(null); props.onCreateCampaign(null, { presetKey: preset.key }); }}>{text("Use in campaign", "Usar na campanha")}</button>
            </div>
          </div>
        ) : null}
      </Overlay>

      <Overlay footer={null} onClose={() => setDraft(null)} open={Boolean(draft)} size="lg" title={draft?.templateId ? text("Edit template", "Editar template") : text("New template", "Novo template")}>
        {draft ? (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <label className="block text-xs font-medium text-text-primary">
                {text("Name", "Nome")} *
                <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
              </label>
              <label className="block text-xs font-medium text-text-primary">
                {text("Subject", "Assunto")} *
                <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} />
              </label>
              <label className="block text-xs font-medium text-text-primary">
                {text("Category", "Categoria")}
                <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={draft.folderName} onChange={(event) => setDraft({ ...draft, folderName: event.target.value })} />
              </label>
              <label className="block text-xs font-medium text-text-primary">
                {text("Preview text", "Texto de prévia")}
                <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={draft.previewText} onChange={(event) => setDraft({ ...draft, previewText: event.target.value })} />
              </label>
            </div>
            <EmailBuilder
              content={{ designJson: draft.design, editorType: draft.editorType, htmlBody: draft.htmlBody, textBody: draft.textBody }}
              locale={locale}
              onChange={(next) => setDraft({ ...draft, design: next.designJson, editorType: next.editorType, htmlBody: next.htmlBody, textBody: next.textBody })}
              onUploadAsset={(file) => uploadEmailAsset(file, props.workspaceId)}
            />
            <div className="flex flex-wrap justify-end gap-2">
              <button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-text-primary" disabled={busy} type="button" onClick={() => setDraft(null)}>{text("Cancel", "Cancelar")}</button>
              <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} type="button" onClick={() => void saveDraft()}>{busy ? text("Saving...", "Salvando...") : text("Save template", "Salvar template")}</button>
            </div>
          </div>
        ) : null}
      </Overlay>

      <Overlay footer={null} onClose={() => setImportOpen(false)} open={importOpen} size="md" title={text("Import HTML template", "Importar template HTML")}>
        <div className="space-y-3">
          <div className="grid gap-2 md:grid-cols-3">
            <input className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder={text("Name", "Nome")} value={importDraft.name} onChange={(event) => setImportDraft({ ...importDraft, name: event.target.value })} />
            <input className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder={text("Subject", "Assunto")} value={importDraft.subject} onChange={(event) => setImportDraft({ ...importDraft, subject: event.target.value })} />
            <input className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder={text("Category", "Categoria")} value={importDraft.folderName} onChange={(event) => setImportDraft({ ...importDraft, folderName: event.target.value })} />
          </div>
          <textarea className="h-64 w-full rounded-lg border border-surface-border bg-surface-canvas p-3 font-mono text-xs" placeholder="<html>..." spellCheck={false} value={importDraft.htmlBody} onChange={(event) => setImportDraft({ ...importDraft, htmlBody: event.target.value })} />
          <p className="text-[11px] text-text-subtle">{text("Include the {{unsubscribeUrl}} variable so recipients can opt out.", "Inclua a variável {{unsubscribeUrl}} para que os destinatários possam se descadastrar.")}</p>
          <div className="flex justify-end gap-2">
            <button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-text-primary" type="button" onClick={() => setImportOpen(false)}>{text("Cancel", "Cancelar")}</button>
            <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} type="button" onClick={() => void importHtml()}>{busy ? text("Importing...", "Importando...") : text("Import", "Importar")}</button>
          </div>
        </div>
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

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
