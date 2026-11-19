import { defaultEmailTheme, newBlockId, type EmailBlock, type EmailDesign } from "./blocks";

export type LibraryCategory = "welcome" | "promo" | "newsletter" | "winback" | "followup" | "seasonal";

export const libraryCategories: Array<{ id: LibraryCategory; label: [string, string] }> = [
  { id: "welcome", label: ["Welcome", "Boas-vindas"] },
  { id: "promo", label: ["Promotions", "Promoções"] },
  { id: "newsletter", label: ["Newsletter", "Newsletter"] },
  { id: "winback", label: ["Customer win-back", "Recuperação de clientes"] },
  { id: "followup", label: ["Follow-up", "Follow-up"] },
  { id: "seasonal", label: ["Seasonal", "Sazonais"] },
];

export interface LibraryTemplate {
  category: LibraryCategory;
  description: [string, string];
  design: EmailDesign;
  key: string;
  name: [string, string];
}

export function libraryTemplates(locale: "en" | "pt"): LibraryTemplate[] {
  const pt = locale === "pt";
  return [
    {
      category: "welcome",
      description: ["Welcome new contacts with a friendly introduction.", "Receba novos contatos com uma mensagem de boas-vindas."],
      design: build("#2563eb", [
        heading(pt ? "Bem-vindo(a), {{contact.firstName}}!" : "Welcome, {{contact.firstName}}!"),
        text(pt ? "Que bom ter você por aqui. A partir de agora você vai receber nossas novidades, dicas e ofertas especiais." : "We're glad you're here. From now on you will receive our news, tips and special offers."),
        button(pt ? "Conheça nossos serviços" : "Explore our services", "https://"),
        footer(pt ? "Você está recebendo este e-mail porque se cadastrou em nosso site." : "You are receiving this email because you signed up on our website."),
      ]),
      key: "welcome",
      name: ["Welcome email", "E-mail de boas-vindas"],
    },
    {
      category: "promo",
      description: ["Highlight an offer with an image, short copy and a call to action.", "Destaque uma oferta com imagem, texto curto e botão de ação."],
      design: build("#f59e0b", [
        heading(pt ? "Oferta especial para você" : "A special offer for you"),
        text(pt ? "Aproveite condições exclusivas por tempo limitado. {{contact.firstName}}, essa oferta foi feita para você." : "Take advantage of exclusive conditions for a limited time. {{contact.firstName}}, this offer was made for you."),
        image(),
        button(pt ? "Aproveitar oferta" : "Claim offer", "https://"),
        footer(pt ? "Oferta válida enquanto durar o estoque." : "Offer valid while supplies last."),
      ]),
      key: "promo",
      name: ["Promotion", "Promoção"],
    },
    {
      category: "newsletter",
      description: ["Share news and content in a light format.", "Compartilhe novidades e conteúdos em um formato leve."],
      design: build("#0ea5e9", [
        heading(pt ? "Novidades do mês" : "This month's news"),
        text(pt ? "Confira o que aconteceu de mais importante e o que vem por aí." : "See what mattered most and what is coming next."),
        divider(),
        columns(pt ? "Novo serviço" : "New service", pt ? "Conheça a novidade que preparamos para facilitar o seu dia a dia." : "Discover what we prepared to make your day easier.", pt ? "Dica rápida" : "Quick tip", pt ? "Uma dica prática para aproveitar melhor nossos serviços." : "A practical tip to get more from our services."),
        social(),
        footer(pt ? "Receba nossa newsletter porque você se inscreveu em nossa lista." : "You receive our newsletter because you subscribed to our list."),
      ]),
      key: "newsletter",
      name: ["Newsletter", "Newsletter"],
    },
    {
      category: "winback",
      description: ["Re-engage contacts who have not purchased in a while.", "Reative contatos que não compram há algum tempo."],
      design: build("#7c3aed", [
        heading(pt ? "Sentimos sua falta, {{contact.firstName}}" : "We miss you, {{contact.firstName}}"),
        text(pt ? "Faz um tempo desde a sua última visita. Preparamos uma condição especial para receber você de volta." : "It has been a while since your last visit. We prepared a special offer to welcome you back."),
        button(pt ? "Voltar para a Scalyns" : "Come back to Scalyns", "https://"),
        footer(pt ? "Se não quiser mais receber nossos e-mails, use o link abaixo." : "If you no longer want to receive our emails, use the link below."),
      ]),
      key: "winback",
      name: ["Win-back", "Recuperação de clientes"],
    },
    {
      category: "followup",
      description: ["Follow up after a conversation or proposal.", "Retome a conversa depois de um contato ou proposta."],
      design: build("#059669", [
        heading(pt ? "Vamos continuar a conversa?" : "Shall we continue the conversation?"),
        text(pt ? "Olá, {{contact.firstName}}. Passando para saber se você teve a chance de avaliar nossa proposta. Estou à disposição para esclarecer qualquer dúvida." : "Hi, {{contact.firstName}}. Just checking in to see if you had a chance to review our proposal. I am happy to answer any questions."),
        button(pt ? "Responder agora" : "Reply now", "https://"),
        footer(pt ? "Este é um e-mail de acompanhamento." : "This is a follow-up email."),
      ]),
      key: "followup",
      name: ["Follow-up", "Follow-up"],
    },
    {
      category: "seasonal",
      description: ["Celebrate a special date with your audience.", "Celebre uma data especial com sua audiência."],
      design: build("#dc2626", [
        heading(pt ? "Uma data especial merece ser comemorada" : "A special date deserves a celebration"),
        text(pt ? "{{contact.firstName}}, preparamos algo especial para esta data. Aproveite e compartilhe com quem você gosta." : "{{contact.firstName}}, we prepared something special for this date. Enjoy and share it with the people you care about."),
        image(),
        button(pt ? "Ver novidades" : "See what's new", "https://"),
        footer(pt ? "Você recebe este e-mail porque faz parte da nossa lista." : "You receive this email because you are part of our list."),
      ]),
      key: "seasonal",
      name: ["Seasonal campaign", "Campanha sazonal"],
    },
  ];
}

function base(brandColor: string): EmailThemeLite {
  return { ...defaultEmailTheme, brandColor };
}

type EmailThemeLite = typeof defaultEmailTheme;

function build(brandColor: string, blocks: Array<EmailBlock | EmailBlock[]>): EmailDesign {
  const theme = base(brandColor);
  return {
    blocks: [
      { align: "left", alt: "Logo", id: newBlockId(), type: "logo", url: "", width: 130 },
      ...blocks.flat().map((block) => block.type === "button" && block.background === "{{brandColor}}" ? { ...block, background: theme.brandColor } : block),
    ],
    theme,
    version: 1,
  };
}

function heading(text: string): EmailBlock {
  return { align: "left", color: defaultEmailTheme.textColor, id: newBlockId(), level: 1, text, type: "heading" };
}

function text(value: string): EmailBlock {
  return { align: "left", color: defaultEmailTheme.textColor, fontSize: 16, id: newBlockId(), text: value, type: "text" };
}

function image(): EmailBlock {
  return { align: "center", alt: "", id: newBlockId(), link: "", type: "image", url: "", width: 520 };
}

function button(label: string, url: string): EmailBlock {
  return { align: "center", background: "{{brandColor}}", color: "#ffffff", id: newBlockId(), radius: 8, text: label, type: "button", url };
}

function divider(): EmailBlock {
  return { color: "#e2e8f0", id: newBlockId(), type: "divider" };
}

function columns(leftTitle: string, leftText: string, rightTitle: string, rightText: string): EmailBlock {
  return { id: newBlockId(), leftText, leftTitle, rightText, rightTitle, type: "columns" };
}

function social(): EmailBlock {
  return { id: newBlockId(), links: [{ network: "instagram", url: "" }, { network: "facebook", url: "" }], type: "social" };
}

function footer(value: string): EmailBlock {
  return { id: newBlockId(), showUnsubscribe: true, text: value, type: "footer" };
}
