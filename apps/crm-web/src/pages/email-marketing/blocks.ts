export interface EmailTheme {
  background: string;
  brandColor: string;
  contentBackground: string;
  fontFamily: string;
  mutedColor: string;
  textColor: string;
  width: number;
}

export type EmailBlock =
  | { align: "center" | "left" | "right"; id: string; type: "logo"; alt: string; url: string; width: number }
  | { align: "center" | "left" | "right"; color: string; id: string; level: 1 | 2 | 3; text: string; type: "heading" }
  | { align: "center" | "left" | "right"; color: string; fontSize: number; id: string; text: string; type: "text" }
  | { align: "center" | "left" | "right"; alt: string; id: string; link: string; type: "image"; url: string; width: number }
  | { align: "center" | "left" | "right"; background: string; color: string; id: string; radius: number; text: string; type: "button"; url: string }
  | { color: string; id: string; type: "divider" }
  | { height: number; id: string; type: "spacer" }
  | { id: string; leftText: string; leftTitle: string; rightText: string; rightTitle: string; type: "columns" }
  | { id: string; links: Array<{ network: SocialNetwork; url: string }>; type: "social" }
  | { id: string; showUnsubscribe: boolean; text: string; type: "footer" };

export type SocialNetwork = "instagram" | "facebook" | "linkedin" | "x" | "youtube";

export interface EmailDesign {
  blocks: EmailBlock[];
  theme: EmailTheme;
  version: 1;
}

export const emailVariables = [
  { label: "Primeiro nome", token: "{{contact.firstName}}" },
  { label: "Nome completo", token: "{{contact.fullName}}" },
  { label: "E-mail", token: "{{contact.email}}" },
  { label: "Link de descadastro", token: "{{unsubscribeUrl}}" },
] as const;

export const socialNetworks: SocialNetwork[] = ["instagram", "facebook", "linkedin", "x", "youtube"];

export const defaultEmailTheme: EmailTheme = {
  background: "#f1f5f9",
  brandColor: "#2563eb",
  contentBackground: "#ffffff",
  fontFamily: "Arial, Helvetica, sans-serif",
  mutedColor: "#64748b",
  textColor: "#0f172a",
  width: 600,
};

let blockCounter = 0;
export function newBlockId() {
  blockCounter += 1;
  return `block-${Date.now().toString(36)}-${blockCounter}`;
}

export function createBlock(type: EmailBlock["type"], brandColor = defaultEmailTheme.brandColor): EmailBlock {
  const id = newBlockId();
  switch (type) {
    case "logo":
      return { align: "left", alt: "Logo", id, type, url: "", width: 140 };
    case "heading":
      return { align: "left", color: defaultEmailTheme.textColor, id, level: 1, text: "Seu título aqui", type };
    case "text":
      return { align: "left", color: defaultEmailTheme.textColor, fontSize: 16, id, text: "Escreva seu conteúdo aqui. Use variáveis como {{contact.firstName}} para personalizar.", type };
    case "image":
      return { align: "center", alt: "", id, link: "", type, url: "", width: 560 };
    case "button":
      return { align: "center", background: brandColor, color: "#ffffff", id, radius: 8, text: "Saiba mais", type, url: "https://" };
    case "divider":
      return { color: "#e2e8f0", id, type };
    case "spacer":
      return { height: 24, id, type };
    case "columns":
      return { id, leftText: "Texto da primeira coluna.", leftTitle: "Título", rightText: "Texto da segunda coluna.", rightTitle: "Título", type };
    case "social":
      return { id, links: [{ network: "instagram", url: "" }], type };
    case "footer":
      return { id, showUnsubscribe: true, text: "Você recebeu este e-mail porque se cadastrou em nosso site.", type };
    default:
      return { align: "left", color: defaultEmailTheme.textColor, fontSize: 16, id, text: "", type: "text" };
  }
}

export function defaultDesign(brandColor = defaultEmailTheme.brandColor): EmailDesign {
  return {
    blocks: [
      { align: "left", alt: "Logo", id: newBlockId(), type: "logo", url: "", width: 140 },
      { align: "left", color: defaultEmailTheme.textColor, id: newBlockId(), level: 1, text: "{{contact.firstName}}, temos novidades para você", type: "heading" },
      { align: "left", color: defaultEmailTheme.textColor, fontSize: 16, id: newBlockId(), text: "Escreva aqui a mensagem principal da sua campanha. Você pode inserir variáveis como {{contact.fullName}} nos campos de conteúdo.", type: "text" },
      { align: "center", background: brandColor, color: "#ffffff", id: newBlockId(), radius: 8, text: "Saiba mais", type: "button", url: "https://" },
      { id: newBlockId(), showUnsubscribe: true, text: "Você recebeu este e-mail porque se cadastrou em nosso site.", type: "footer" },
    ],
    theme: { ...defaultEmailTheme, brandColor },
    version: 1,
  };
}

export function isEmailDesign(value: unknown): value is EmailDesign {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { version?: unknown; blocks?: unknown; theme?: unknown };
  return candidate.version === 1 && Array.isArray(candidate.blocks) && Boolean(candidate.theme && typeof candidate.theme === "object");
}

export function designFromTemplate(designJson: Record<string, unknown> | null | undefined): EmailDesign | null {
  return isEmailDesign(designJson) ? designJson : null;
}

export function renderEmailHtml(design: EmailDesign, options: { preheader?: string; unsubscribeLabel?: string } = {}) {
  const theme = design.theme;
  const unsubscribeLabel = options.unsubscribeLabel ?? "Unsubscribe";
  const preheader = options.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(options.preheader)}</div>` : "";
  const rows = design.blocks.map((block) => renderBlock(block, theme, unsubscribeLabel)).join("\n");
  return `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:0;background:${theme.background};">
    ${preheader}
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${theme.background};padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:${theme.width}px;background:${theme.contentBackground};border-radius:16px;overflow:hidden;">
            ${rows}
            <tr><td style="height:28px;font-size:0;line-height:0;">&nbsp;</td></tr>
          </table>
          <div style="max-width:${theme.width}px;margin:14px auto 0;text-align:center;color:${theme.mutedColor};font-family:${theme.fontFamily};font-size:11px;">Powered by Scalyns</div>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function renderBlock(block: EmailBlock, theme: EmailTheme, unsubscribeLabel: string) {
  const padding = "0 40px";
  switch (block.type) {
    case "logo":
      return row(`<div style="text-align:${block.align};">${block.url ? `<img src="${escapeAttribute(block.url)}" alt="${escapeAttribute(block.alt)}" width="${block.width}" style="display:inline-block;border:0;max-width:100%;height:auto;" />` : `<div style="display:inline-block;padding:10px 16px;border:1px dashed #cbd5e1;border-radius:8px;color:${theme.mutedColor};font-family:${theme.fontFamily};font-size:12px;">Logo</div>`}</div>`, padding, "28px 40px 8px");
    case "heading": {
      const size = block.level === 1 ? 30 : block.level === 2 ? 24 : 19;
      return row(`<h${block.level} style="margin:0;font-family:${theme.fontFamily};font-size:${size}px;line-height:1.25;color:${block.color};text-align:${block.align};">${formatText(block.text)}</h${block.level}>`, padding);
    }
    case "text":
      return row(`<p style="margin:0;font-family:${theme.fontFamily};font-size:${block.fontSize}px;line-height:1.65;color:${block.color};text-align:${block.align};">${formatText(block.text)}</p>`, padding);
    case "image":
      return row(`<div style="text-align:${block.align};">${block.url ? (block.link ? `<a href="${escapeAttribute(block.link)}" target="_blank"><img src="${escapeAttribute(block.url)}" alt="${escapeAttribute(block.alt)}" width="${block.width}" style="display:inline-block;border:0;max-width:100%;height:auto;border-radius:8px;" /></a>` : `<img src="${escapeAttribute(block.url)}" alt="${escapeAttribute(block.alt)}" width="${block.width}" style="display:inline-block;border:0;max-width:100%;height:auto;border-radius:8px;" />`) : `<div style="padding:36px;border:1px dashed #cbd5e1;border-radius:8px;color:${theme.mutedColor};font-family:${theme.fontFamily};font-size:12px;">Imagem</div>`}</div>`, padding);
    case "button":
      return row(`<div style="text-align:${block.align};"><a href="${escapeAttribute(block.url || "#")}" target="_blank" style="display:inline-block;background:${block.background};color:${block.color};font-family:${theme.fontFamily};font-size:15px;font-weight:bold;text-decoration:none;padding:13px 24px;border-radius:${block.radius}px;">${formatText(block.text)}</a></div>`, padding);
    case "divider":
      return row(`<div style="border-top:1px solid ${block.color};font-size:0;line-height:0;">&nbsp;</div>`, padding);
    case "spacer":
      return `<tr><td style="height:${Math.max(4, block.height)}px;font-size:0;line-height:0;">&nbsp;</td></tr>`;
    case "columns":
      return row(`<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
        <td width="50%" valign="top" style="padding-right:10px;"><div style="font-family:${theme.fontFamily};font-size:16px;font-weight:bold;color:${theme.textColor};">${formatText(block.leftTitle)}</div><p style="margin:6px 0 0;font-family:${theme.fontFamily};font-size:14px;line-height:1.6;color:${theme.mutedColor};">${formatText(block.leftText)}</p></td>
        <td width="50%" valign="top" style="padding-left:10px;"><div style="font-family:${theme.fontFamily};font-size:16px;font-weight:bold;color:${theme.textColor};">${formatText(block.rightTitle)}</div><p style="margin:6px 0 0;font-family:${theme.fontFamily};font-size:14px;line-height:1.6;color:${theme.mutedColor};">${formatText(block.rightText)}</p></td>
      </tr></table>`, padding);
    case "social": {
      const links = block.links.filter((link) => link.url.trim()).map((link) => `<a href="${escapeAttribute(link.url)}" target="_blank" style="display:inline-block;margin:0 6px;color:${theme.brandColor};font-family:${theme.fontFamily};font-size:13px;text-decoration:underline;">${socialLabel(link.network)}</a>`);
      return row(`<div style="text-align:center;">${links.join("") || `<span style="color:${theme.mutedColor};font-family:${theme.fontFamily};font-size:12px;">Redes sociais</span>`}</div>`, padding);
    }
    case "footer":
      return `<tr><td style="padding:24px 40px 28px;border-top:1px solid #e2e8f0;font-family:${theme.fontFamily};font-size:12px;line-height:1.7;color:${theme.mutedColor};">${formatText(block.text)}${block.showUnsubscribe ? `<br /><a href="{{unsubscribeUrl}}" style="color:${theme.mutedColor};">${unsubscribeLabel}</a>` : ""}</td></tr>`;
    default:
      return "";
  }
}

function row(content: string, padding: string, customPadding?: string) {
  return `<tr><td style="padding:${customPadding ?? padding};" class="email-block-cell">${content}</td></tr>`;
}

function formatText(value: string) {
  return escapeHtml(value).replace(/\n/g, "<br />");
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function escapeAttribute(value: string) {
  return escapeHtml(value);
}

function socialLabel(network: SocialNetwork) {
  switch (network) {
    case "instagram": return "Instagram";
    case "facebook": return "Facebook";
    case "linkedin": return "LinkedIn";
    case "x": return "X";
    case "youtube": return "YouTube";
    default: return network;
  }
}

export function designPlainText(design: EmailDesign) {
  return design.blocks.map((block) => {
    switch (block.type) {
      case "heading":
      case "text":
      case "footer":
        return block.text;
      case "button":
        return `${block.text}: ${block.url}`;
      case "columns":
        return `${block.leftTitle}\n${block.leftText}\n\n${block.rightTitle}\n${block.rightText}`;
      case "logo":
        return block.alt || "";
      case "image":
        return block.alt || "";
      default:
        return "";
    }
  }).filter(Boolean).join("\n\n");
}

export function htmlHasUnsubscribe(html: string | null | undefined, text: string | null | undefined, design: EmailDesign | null) {
  if (design?.blocks.some((block) => block.type === "footer" && block.showUnsubscribe)) return true;
  const haystack = `${html ?? ""}\n${text ?? ""}`;
  return haystack.includes("{{unsubscribeUrl}}") || /unsubscribe|descadastr|descadastr|cancelar inscri/i.test(haystack);
}

export function extractLinks(html: string) {
  const matches = html.matchAll(/href="([^"]+)"/g);
  const links = new Set<string>();
  for (const match of matches) {
    const url = match[1];
    if (!url || url.startsWith("#") || url.includes("unsubscribeUrl") || url.includes("track/click") || url === "mailto:") continue;
    links.add(url);
  }
  return Array.from(links);
}
