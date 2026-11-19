export type SmsLibraryCategory = "welcome" | "promo" | "reminder" | "winback" | "followup" | "seasonal";

export const smsLibraryCategories: Array<{ id: SmsLibraryCategory; label: [string, string] }> = [
  { id: "welcome", label: ["Welcome", "Boas-vindas"] },
  { id: "promo", label: ["Promotions", "Promoções"] },
  { id: "reminder", label: ["Reminders", "Lembretes"] },
  { id: "winback", label: ["Customer win-back", "Recuperação de clientes"] },
  { id: "followup", label: ["Follow-up", "Follow-up"] },
  { id: "seasonal", label: ["Seasonal", "Sazonais"] },
];

export interface SmsLibraryTemplate {
  body: [string, string];
  category: SmsLibraryCategory;
  key: string;
  name: [string, string];
}

export function smsLibraryTemplates(): SmsLibraryTemplate[] {
  return [
    {
      body: [
        "Hi {{contact.firstName}}! Welcome to Scalyns. Reply STOP to opt out.",
        "Olá {{contact.firstName}}! Bem-vindo(a) à Scalyns. Responda SAIR para descadastrar.",
      ],
      category: "welcome",
      key: "welcome",
      name: ["Welcome message", "Mensagem de boas-vindas"],
    },
    {
      body: [
        "{{contact.firstName}}, exclusive offer this week: 15% off any service. Book now: https://scalyns.com Reply STOP to opt out.",
        "{{contact.firstName}}, oferta exclusiva desta semana: 15% de desconto em qualquer serviço. Agende: https://scalyns.com Responda SAIR para descadastrar.",
      ],
      category: "promo",
      key: "promo",
      name: ["Promotion", "Promoção"],
    },
    {
      body: [
        "Reminder: your appointment is tomorrow. Reply CONFIRM to confirm or call us to reschedule. Reply STOP to opt out.",
        "Lembrete: seu agendamento é amanhã. Responda CONFIRMAR para confirmar ou ligue para remarcar. Responda SAIR para descadastrar.",
      ],
      category: "reminder",
      key: "reminder",
      name: ["Appointment reminder", "Lembrete de agendamento"],
    },
    {
      body: [
        "We miss you, {{contact.firstName}}! Come back this month and get a special welcome-back price. Reply STOP to opt out.",
        "Sentimos sua falta, {{contact.firstName}}! Volte neste mês e ganhe uma condição especial de retorno. Responda SAIR para descadastrar.",
      ],
      category: "winback",
      key: "winback",
      name: ["Win-back", "Recuperação de clientes"],
    },
    {
      body: [
        "Hi {{contact.firstName}}, just following up on your last request. Can we help you move forward? Reply STOP to opt out.",
        "Olá {{contact.firstName}}, passando para acompanhar sua última solicitação. Podemos ajudar a avançar? Responda SAIR para descadastrar.",
      ],
      category: "followup",
      key: "followup",
      name: ["Follow-up", "Follow-up"],
    },
    {
      body: [
        "Special date coming up! Celebrate with us and enjoy a limited offer. Reply STOP to opt out.",
        "Data especial chegando! Celebre com a gente e aproveite uma oferta limitada. Responda SAIR para descadastrar.",
      ],
      category: "seasonal",
      key: "seasonal",
      name: ["Seasonal campaign", "Campanha sazonal"],
    },
  ];
}
