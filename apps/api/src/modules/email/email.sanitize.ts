import sanitizeHtml from "sanitize-html";

const allowedTags = [
  "a", "b", "blockquote", "br", "caption", "div", "em", "h1", "h2", "h3", "h4", "h5", "h6",
  "hr", "i", "img", "li", "ol", "p", "span", "strong", "table", "tbody", "td", "tfoot", "th",
  "thead", "tr", "u", "ul",
];

export function sanitizeEmailHtml(value: string | undefined | null): string | undefined {
  if (value === undefined || value === null) return undefined;
  return sanitizeHtml(value, {
    allowedTags,
    allowedAttributes: {
      "*": ["class", "dir", "lang", "style", "title"],
      a: ["href", "rel", "style", "target", "title"],
      img: ["alt", "height", "src", "style", "title", "width"],
      table: ["align", "bgcolor", "border", "cellpadding", "cellspacing", "style", "width"],
      td: ["align", "bgcolor", "colspan", "rowspan", "style", "valign", "width"],
      th: ["align", "bgcolor", "colspan", "rowspan", "style", "valign", "width"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      a: (_tagName, attribs) => ({
        tagName: "a",
        attribs: {
          ...attribs,
          ...(attribs.target === "_blank" ? { rel: "noopener noreferrer" } : {}),
        },
      }),
    },
  });
}

export function emailTemplateHasUnsubscribe(value: string | undefined | null): boolean {
  return /\{\{\s*unsubscribeUrl\s*\}\}/i.test(value ?? "") || /unsubscribe/i.test(value ?? "");
}
