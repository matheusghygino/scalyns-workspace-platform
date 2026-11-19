import { ChangeEvent, useRef, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import {
  createBlock,
  defaultDesign,
  designPlainText,
  emailVariables,
  newBlockId,
  renderEmailHtml,
  socialNetworks,
  type EmailBlock,
  type EmailDesign,
  type SocialNetwork,
} from "./blocks";
import { EmailPreview } from "./shared";

export interface BuilderContent {
  designJson: EmailDesign | null;
  editorType: "code" | "text" | "visual";
  htmlBody: string;
  textBody: string;
}

const palette: Array<{ label: [string, string]; type: EmailBlock["type"] }> = [
  { label: ["Logo", "Logo"], type: "logo" },
  { label: ["Heading", "Título"], type: "heading" },
  { label: ["Text", "Texto"], type: "text" },
  { label: ["Image", "Imagem"], type: "image" },
  { label: ["Button", "Botão"], type: "button" },
  { label: ["Divider", "Divisor"], type: "divider" },
  { label: ["Spacer", "Espaçamento"], type: "spacer" },
  { label: ["Two columns", "Duas colunas"], type: "columns" },
  { label: ["Social", "Redes sociais"], type: "social" },
  { label: ["Footer", "Rodapé"], type: "footer" },
];

export function EmailBuilder(props: {
  content: BuilderContent;
  locale: "en" | "pt";
  onUploadAsset?: (file: File) => Promise<string>;
  onChange: (content: BuilderContent) => void;
}) {
  const { content } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewWidth, setPreviewWidth] = useState<"desktop" | "mobile">("desktop");
  const history = useRef<EmailDesign[]>([]);
  const future = useRef<EmailDesign[]>([]);

  const design = content.designJson;
  const html = content.editorType === "visual" && design
    ? renderEmailHtml(design, { unsubscribeLabel: props.locale === "pt" ? "Cancelar inscrição" : "Unsubscribe" })
    : content.htmlBody;
  const selected = design?.blocks.find((block) => block.id === selectedId) ?? null;

  function commit(next: EmailDesign) {
    history.current = [...history.current.slice(-39), design ?? defaultDesign()];
    future.current = [];
    props.onChange({ ...content, designJson: next, editorType: "visual", htmlBody: renderEmailHtml(next, { unsubscribeLabel: props.locale === "pt" ? "Cancelar inscrição" : "Unsubscribe" }), textBody: designPlainText(next) });
  }

  function updateBlock(id: string, patch: Partial<EmailBlock>) {
    if (!design) return;
    commit({ ...design, blocks: design.blocks.map((block) => block.id === id ? { ...block, ...patch } as EmailBlock : block) });
  }

  function addBlock(type: EmailBlock["type"]) {
    const base = design ?? defaultDesign();
    const block = createBlock(type, base.theme.brandColor);
    const footerIndex = base.blocks.findIndex((item) => item.type === "footer");
    const blocks = footerIndex >= 0
      ? [...base.blocks.slice(0, footerIndex), block, ...base.blocks.slice(footerIndex)]
      : [...base.blocks, block];
    commit({ ...base, blocks });
    setSelectedId(block.id);
  }

  function removeBlock(id: string) {
    if (!design) return;
    commit({ ...design, blocks: design.blocks.filter((block) => block.id !== id) });
    if (selectedId === id) setSelectedId(null);
  }

  function duplicateBlock(id: string) {
    if (!design) return;
    const index = design.blocks.findIndex((block) => block.id === id);
    if (index < 0) return;
    const clone = { ...design.blocks[index], id: newBlockId() } as EmailBlock;
    const blocks = [...design.blocks];
    blocks.splice(index + 1, 0, clone);
    commit({ ...design, blocks });
    setSelectedId(clone.id);
  }

  function moveBlock(id: string, direction: -1 | 1) {
    if (!design) return;
    const index = design.blocks.findIndex((block) => block.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= design.blocks.length) return;
    const current = design.blocks[index];
    const other = design.blocks[target];
    if (!current || !other) return;
    const blocks = [...design.blocks];
    blocks[index] = other;
    blocks[target] = current;
    commit({ ...design, blocks });
  }

  function undo() {
    const previous = history.current.pop();
    if (!previous || !design) return;
    future.current = [design, ...future.current];
    props.onChange({ ...content, designJson: previous, editorType: "visual", htmlBody: renderEmailHtml(previous), textBody: designPlainText(previous) });
  }

  function redo() {
    const next = future.current.shift();
    if (!next || !design) return;
    history.current = [...history.current, design];
    props.onChange({ ...content, designJson: next, editorType: "visual", htmlBody: renderEmailHtml(next), textBody: designPlainText(next) });
  }

  const variableChips = (
    <div className="flex flex-wrap gap-1.5">
      {emailVariables.map((variable) => (
        <span className="rounded-full border border-surface-border bg-surface-canvas px-2 py-0.5 font-mono text-[10px] text-text-muted" key={variable.token} title={variable.token}>{variable.token}</span>
      ))}
    </div>
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-surface-border bg-surface-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-border px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["visual", "code", "text"] as const).map((mode) => (
            <button
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${content.editorType === mode ? "bg-action text-white" : "text-text-muted hover:text-text-primary"}`}
              key={mode}
              type="button"
              onClick={() => props.onChange({
                ...content,
                editorType: mode,
                designJson: mode === "visual" ? (design ?? defaultDesign()) : design,
                htmlBody: mode === "visual" && !design ? renderEmailHtml(defaultDesign()) : content.htmlBody,
              })}
            >
              {mode === "visual" ? text("Visual editor", "Editor visual") : mode === "code" ? text("HTML", "HTML") : text("Plain text", "Texto simples")}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {content.editorType === "visual" ? (
            <>
              <button className="rounded-lg border border-surface-border px-2.5 py-1.5 text-xs text-text-muted disabled:opacity-40" disabled={!history.current.length} type="button" onClick={undo}>{text("Undo", "Desfazer")}</button>
              <button className="rounded-lg border border-surface-border px-2.5 py-1.5 text-xs text-text-muted disabled:opacity-40" disabled={!future.current.length} type="button" onClick={redo}>{text("Redo", "Refazer")}</button>
              <div className="mx-1 h-5 w-px bg-surface-border" />
            </>
          ) : null}
          <button className={`rounded-lg px-2.5 py-1.5 text-xs ${previewWidth === "desktop" ? "bg-surface-panel-muted font-semibold text-text-primary" : "text-text-muted"}`} type="button" onClick={() => setPreviewWidth("desktop")}>{text("Desktop", "Desktop")}</button>
          <button className={`rounded-lg px-2.5 py-1.5 text-xs ${previewWidth === "mobile" ? "bg-surface-panel-muted font-semibold text-text-primary" : "text-text-muted"}`} type="button" onClick={() => setPreviewWidth("mobile")}>{text("Mobile", "Mobile")}</button>
        </div>
      </div>

      {content.editorType === "visual" && design ? (
        <div className="grid min-h-[520px] lg:grid-cols-[170px_minmax(0,1fr)_290px]">
          <aside className="border-b border-surface-border p-3 lg:border-b-0 lg:border-r">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{text("Blocks", "Blocos")}</div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 lg:grid-cols-1">
              {palette.map((item) => (
                <button
                  className="rounded-lg border border-surface-border bg-surface-canvas px-2.5 py-2 text-left text-xs font-medium text-text-primary transition hover:border-surface-border-strong hover:bg-surface-panel-muted"
                  key={item.type}
                  type="button"
                  onClick={() => addBlock(item.type)}
                >
                  + {props.locale === "pt" ? item.label[1] : item.label[0]}
                </button>
              ))}
            </div>
          </aside>

          <div className="min-w-0 bg-surface-canvas p-4">
            <div className="mx-auto transition-all" style={{ maxWidth: previewWidth === "desktop" ? 660 : 400 }}>
              <EmailPreview height={560} html={html} title={text("Email canvas", "Canvas do e-mail")} />
            </div>
            <div className="mx-auto mt-3 max-w-[660px]">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{text("Structure", "Estrutura")}</div>
              <div className="mt-1.5 space-y-1">
                {design.blocks.map((block, index) => (
                  <div className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs transition ${selectedId === block.id ? "border-brand bg-brand-soft" : "border-surface-border bg-surface-panel hover:bg-surface-panel-muted"}`} key={block.id}>
                    <button className="min-w-0 flex-1 truncate text-left font-medium text-text-primary" type="button" onClick={() => setSelectedId(block.id)}>
                      {blockLabel(block, props.locale)}
                    </button>
                    <button aria-label={text("Move up", "Mover para cima")} className="text-text-subtle disabled:opacity-30" disabled={index === 0} type="button" onClick={() => moveBlock(block.id, -1)}>↑</button>
                    <button aria-label={text("Move down", "Mover para baixo")} className="text-text-subtle disabled:opacity-30" disabled={index === design.blocks.length - 1} type="button" onClick={() => moveBlock(block.id, 1)}>↓</button>
                    <button aria-label={text("Duplicate block", "Duplicar bloco")} className="text-text-subtle" type="button" onClick={() => duplicateBlock(block.id)}>⧉</button>
                    <button aria-label={text("Remove block", "Remover bloco")} className="text-danger" type="button" onClick={() => removeBlock(block.id)}>×</button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <aside className="border-t border-surface-border p-4 lg:border-l lg:border-t-0">
            <BlockProperties
              block={selected}
              design={design}
              locale={props.locale}
              onThemeChange={(theme) => commit({ ...design, theme: { ...design.theme, ...theme } })}
              onUpdate={(patch) => selected && updateBlock(selected.id, patch)}
              onUploadAsset={props.onUploadAsset}
              variables={variableChips}
            />
          </aside>
        </div>
      ) : null}

      {content.editorType === "code" ? (
        <div className="grid gap-3 p-4 lg:grid-cols-2">
          <textarea
            className="h-[480px] w-full rounded-xl border border-surface-border bg-surface-canvas p-3 font-mono text-xs text-text-primary outline-none focus:border-brand"
            spellCheck={false}
            value={content.htmlBody}
            onChange={(event) => props.onChange({ ...content, htmlBody: event.target.value })}
          />
          <div>
            <EmailPreview height={480} html={content.htmlBody} />
            <div className="mt-2">{variableChips}</div>
          </div>
        </div>
      ) : null}

      {content.editorType === "text" ? (
        <div className="grid gap-3 p-4 lg:grid-cols-2">
          <textarea
            className="h-[420px] w-full rounded-xl border border-surface-border bg-surface-canvas p-3 font-mono text-xs text-text-primary outline-none focus:border-brand"
            value={content.textBody}
            onChange={(event) => props.onChange({ ...content, textBody: event.target.value })}
          />
          <div className="rounded-xl border border-surface-border bg-surface-canvas p-4">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{text("Plain text preview", "Prévia em texto simples")}</div>
            <pre className="mt-2 whitespace-pre-wrap font-sans text-sm leading-6 text-text-primary">{content.textBody || "—"}</pre>
            <div className="mt-3">{variableChips}</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function BlockProperties(props: {
  block: EmailBlock | null;
  design: EmailDesign;
  locale: "en" | "pt";
  onThemeChange: (theme: Partial<EmailDesign["theme"]>) => void;
  onUpdate: (patch: Partial<EmailBlock>) => void;
  onUploadAsset?: (file: File) => Promise<string>;
  variables: React.ReactNode;
}) {
  const { block } = props;
  const l = (pair: [string, string]) => (props.locale === "pt" ? pair[1] : pair[0]);
  const [uploading, setUploading] = useState(false);

  async function upload(event: ChangeEvent<HTMLInputElement>, apply: (url: string) => void) {
    const file = event.target.files?.[0];
    if (!file || !props.onUploadAsset) return;
    setUploading(true);
    try {
      apply(await props.onUploadAsset(file));
    } finally {
      setUploading(false);
    }
  }

  if (!block) {
    return (
      <div className="space-y-3">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{text("Email settings", "Configurações do e-mail")}</div>
        <ColorField label={l(["Background", "Fundo"])} value={props.design.theme.background} onChange={(value) => props.onThemeChange({ background: value })} />
        <ColorField label={l(["Content background", "Fundo do conteúdo"])} value={props.design.theme.contentBackground} onChange={(value) => props.onThemeChange({ contentBackground: value })} />
        <ColorField label={l(["Brand color", "Cor da marca"])} value={props.design.theme.brandColor} onChange={(value) => props.onThemeChange({ brandColor: value })} />
        <ColorField label={l(["Text color", "Cor do texto"])} value={props.design.theme.textColor} onChange={(value) => props.onThemeChange({ textColor: value })} />
        <label className="block text-xs font-medium text-text-primary">
          {l(["Content width", "Largura do conteúdo"])}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" max={680} min={480} type="number" value={props.design.theme.width} onChange={(event) => props.onThemeChange({ width: Number(event.target.value) || 600 })} />
        </label>
        <p className="text-[11px] leading-5 text-text-muted">{l(["Select a block to edit its content.", "Selecione um bloco para editar o conteúdo."])}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{blockLabel(block, props.locale)}</div>
      {block.type === "logo" || block.type === "image" ? (
        <>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Image URL", "URL da imagem"])}
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={block.url} onChange={(event) => props.onUpdate({ url: event.target.value })} />
          </label>
          {props.onUploadAsset ? (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-surface-border bg-surface-canvas px-3 py-2 text-xs font-medium text-text-primary hover:bg-surface-panel-muted">
              {uploading ? l(["Uploading...", "Enviando..."]) : l(["Upload image", "Enviar imagem"])}
              <input accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" type="file" onChange={(event) => void upload(event, (url) => props.onUpdate({ url }))} />
            </label>
          ) : null}
          <label className="block text-xs font-medium text-text-primary">
            {l(["Alt text", "Texto alternativo"])}
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={block.alt} onChange={(event) => props.onUpdate({ alt: event.target.value })} />
          </label>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Width (px)", "Largura (px)"])}
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" max={600} min={40} type="number" value={block.width} onChange={(event) => props.onUpdate({ width: Number(event.target.value) || 100 })} />
          </label>
          {block.type === "image" ? (
            <label className="block text-xs font-medium text-text-primary">
              {l(["Link (optional)", "Link (opcional)"])}
              <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={block.link} onChange={(event) => props.onUpdate({ link: event.target.value })} />
            </label>
          ) : null}
        </>
      ) : null}

      {block.type === "heading" ? (
        <>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Text", "Texto"])}
            <textarea className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" rows={3} value={block.text} onChange={(event) => props.onUpdate({ text: event.target.value })} />
          </label>
          {props.variables}
          <label className="block text-xs font-medium text-text-primary">
            {l(["Size", "Tamanho"])}
            <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={block.level} onChange={(event) => props.onUpdate({ level: Number(event.target.value) as 1 | 2 | 3 })}>
              <option value={1}>{l(["Large", "Grande"])}</option>
              <option value={2}>{l(["Medium", "Médio"])}</option>
              <option value={3}>{l(["Small", "Pequeno"])}</option>
            </select>
          </label>
          <ColorField label={l(["Color", "Cor"])} value={block.color} onChange={(value) => props.onUpdate({ color: value })} />
        </>
      ) : null}

      {block.type === "text" ? (
        <>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Text", "Texto"])}
            <textarea className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" rows={6} value={block.text} onChange={(event) => props.onUpdate({ text: event.target.value })} />
          </label>
          {props.variables}
          <label className="block text-xs font-medium text-text-primary">
            {l(["Font size", "Tamanho da fonte"])}
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" max={28} min={11} type="number" value={block.fontSize} onChange={(event) => props.onUpdate({ fontSize: Number(event.target.value) || 16 })} />
          </label>
          <ColorField label={l(["Color", "Cor"])} value={block.color} onChange={(value) => props.onUpdate({ color: value })} />
        </>
      ) : null}

      {block.type === "button" ? (
        <>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Label", "Rótulo"])}
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={block.text} onChange={(event) => props.onUpdate({ text: event.target.value })} />
          </label>
          <label className="block text-xs font-medium text-text-primary">
            {l(["URL", "URL"])}
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={block.url} onChange={(event) => props.onUpdate({ url: event.target.value })} />
          </label>
          <ColorField label={l(["Background", "Fundo"])} value={block.background} onChange={(value) => props.onUpdate({ background: value })} />
          <ColorField label={l(["Text color", "Cor do texto"])} value={block.color} onChange={(value) => props.onUpdate({ color: value })} />
          <label className="block text-xs font-medium text-text-primary">
            {l(["Corner radius", "Raio da borda"])}
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" max={32} min={0} type="number" value={block.radius} onChange={(event) => props.onUpdate({ radius: Number(event.target.value) || 0 })} />
          </label>
        </>
      ) : null}

      {block.type === "divider" ? <ColorField label={l(["Color", "Cor"])} value={block.color} onChange={(value) => props.onUpdate({ color: value })} /> : null}

      {block.type === "spacer" ? (
        <label className="block text-xs font-medium text-text-primary">
          {l(["Height (px)", "Altura (px)"])}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" max={96} min={4} type="number" value={block.height} onChange={(event) => props.onUpdate({ height: Number(event.target.value) || 8 })} />
        </label>
      ) : null}

      {block.type === "columns" ? (
        <>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Left title", "Título esquerdo"])}
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={block.leftTitle} onChange={(event) => props.onUpdate({ leftTitle: event.target.value })} />
          </label>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Left text", "Texto esquerdo"])}
            <textarea className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" rows={3} value={block.leftText} onChange={(event) => props.onUpdate({ leftText: event.target.value })} />
          </label>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Right title", "Título direito"])}
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={block.rightTitle} onChange={(event) => props.onUpdate({ rightTitle: event.target.value })} />
          </label>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Right text", "Texto direito"])}
            <textarea className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" rows={3} value={block.rightText} onChange={(event) => props.onUpdate({ rightText: event.target.value })} />
          </label>
        </>
      ) : null}

      {block.type === "social" ? (
        <div className="space-y-2">
          {block.links.map((link, index) => (
            <div className="space-y-1" key={index}>
              <div className="flex gap-1.5">
                <select
                  className="w-28 rounded-lg border border-surface-border bg-surface-panel px-2 py-1.5 text-xs"
                  value={link.network}
                  onChange={(event) => props.onUpdate({ links: block.links.map((item, itemIndex) => itemIndex === index ? { ...item, network: event.target.value as SocialNetwork } : item) })}
                >
                  {socialNetworks.map((network) => <option key={network} value={network}>{network}</option>)}
                </select>
                <input
                  className="min-w-0 flex-1 rounded-lg border border-surface-border bg-surface-panel px-2 py-1.5 text-xs"
                  placeholder="https://"
                  value={link.url}
                  onChange={(event) => props.onUpdate({ links: block.links.map((item, itemIndex) => itemIndex === index ? { ...item, url: event.target.value } : item) })}
                />
                <button className="text-danger" type="button" onClick={() => props.onUpdate({ links: block.links.filter((_, itemIndex) => itemIndex !== index) })}>×</button>
              </div>
            </div>
          ))}
          <button className="rounded-lg border border-surface-border px-2.5 py-1.5 text-xs text-text-primary" type="button" onClick={() => props.onUpdate({ links: [...block.links, { network: "instagram", url: "" }] })}>
            + {l(["Add link", "Adicionar link"])}
          </button>
        </div>
      ) : null}

      {block.type === "footer" ? (
        <>
          <label className="block text-xs font-medium text-text-primary">
            {l(["Footer text", "Texto do rodapé"])}
            <textarea className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" rows={3} value={block.text} onChange={(event) => props.onUpdate({ text: event.target.value })} />
          </label>
          <label className="flex items-start gap-2 text-xs text-text-primary">
            <input checked={block.showUnsubscribe} className="mt-0.5" type="checkbox" onChange={(event) => props.onUpdate({ showUnsubscribe: event.target.checked })} />
            {l(["Include unsubscribe link", "Incluir link de descadastro"])}
          </label>
        </>
      ) : null}

      {block.type === "heading" || block.type === "text" || block.type === "button" ? (
        <label className="block text-xs font-medium text-text-primary">
          {l(["Alignment", "Alinhamento"])}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={block.align} onChange={(event) => props.onUpdate({ align: event.target.value as "center" | "left" | "right" })}>
            <option value="left">{l(["Left", "Esquerda"])}</option>
            <option value="center">{l(["Center", "Centro"])}</option>
            <option value="right">{l(["Right", "Direita"])}</option>
          </select>
        </label>
      ) : null}
    </div>
  );
}

function ColorField(props: { label: string; onChange: (value: string) => void; value: string }) {
  return (
    <label className="block text-xs font-medium text-text-primary">
      {props.label}
      <div className="mt-1 flex items-center gap-2">
        <input className="h-8 w-10 cursor-pointer rounded border border-surface-border bg-transparent p-0" type="color" value={props.value} onChange={(event) => props.onChange(event.target.value)} />
        <input className="min-w-0 flex-1 rounded-lg border border-surface-border bg-surface-panel px-2 py-1.5 font-mono text-xs" value={props.value} onChange={(event) => props.onChange(event.target.value)} />
      </div>
    </label>
  );
}

function blockLabel(block: EmailBlock, locale: "en" | "pt") {
  const l = (pair: [string, string]) => (locale === "pt" ? pair[1] : pair[0]);
  switch (block.type) {
    case "logo": return l(["Logo", "Logo"]);
    case "heading": return `${l(["Heading", "Título"])}: ${block.text.slice(0, 28)}`;
    case "text": return `${l(["Text", "Texto"])}: ${block.text.slice(0, 28)}`;
    case "image": return l(["Image", "Imagem"]);
    case "button": return `${l(["Button", "Botão"])}: ${block.text}`;
    case "divider": return l(["Divider", "Divisor"]);
    case "spacer": return l(["Spacer", "Espaçamento"]);
    case "columns": return l(["Two columns", "Duas colunas"]);
    case "social": return l(["Social links", "Redes sociais"]);
    case "footer": return l(["Footer", "Rodapé"]);
    default: return l(["Block", "Bloco"]);
  }
}
