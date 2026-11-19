import type { AiDailyReport, AiReportExecutive, AiReportMetrics, AiReportNarrative } from "@scalyns/api-contracts";

const short = (value: string, maxWords: number) => value.replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "").replace(/(?:sms|call|metadata):[^\s]+/gi, "").replace(/\+\d[\d ()-]{8,}\d/g, "").replace(/\s+/g, " ").trim().split(" ").slice(0, maxWords).join(" ");
const unique = (values: string[], max: number) => [...new Set(values.map((value) => short(value, 32)).filter(Boolean))].slice(0, max);

/** Business numbers are supplied by the shared KPI model; narrative never calculates them. */
export function buildExecutiveReport(report: Pick<AiDailyReport, "locale" | "metrics" | "coverage" | "narrative">, revision = 1, customerNames: string[] = []): AiReportExecutive {
  const en = report.locale === "en", t = (english: string, portuguese: string) => en ? english : portuguese;
  const m = report.metrics, b = m?.business;
  const strengths: string[] = [], attention: string[] = [], improve: string[] = [], maintain: string[] = [];
  if (b?.completedServices) strengths.push(t(`${b.completedServices} completed cleanings are confirmed in the period.`, `${b.completedServices} limpezas realizadas estão confirmadas no período.`));
  if (b?.wonLeads) strengths.push(t(`${b.wonLeads} acquisition cycles reached their first completed cleaning.`, `${b.wonLeads} ciclos de aquisição chegaram à primeira limpeza realizada.`));
  if (m?.dialogueContacts) strengths.push(t(`Meaningful conversations were identified with ${m.dialogueContacts} customers.`, `Foram identificadas conversas efetivas com ${m.dialogueContacts} clientes.`));
  if (m?.awaitingTeam) {
    attention.push(t(`${m.awaitingTeam} customers may still need a response from the team.`, `${m.awaitingTeam} clientes podem estar aguardando uma resposta da equipe.`));
    improve.push(t("Prioritize pending team replies and assign an owner to each follow-up.", "Priorizar os retornos pendentes da equipe e definir um responsável para cada acompanhamento."));
  }
  if (m?.missedCalls) {
    attention.push(t(`${m.missedCalls} calls were recorded as missed or unanswered. Check whether they were returned.`, `${m.missedCalls} ligações foram registradas como perdidas ou não atendidas. Conferir se houve retorno.`));
    improve.push(t("Review missed calls in a daily return-call queue, focusing on new inquiries.", "Revisar as chamadas não atendidas em uma fila diária de retorno, priorizando novas solicitações."));
  }
  if (m?.awaitingCustomer) improve.push(t(`Follow up on the ${m.awaitingCustomer} conversations awaiting a customer decision without sending repetitive reminders.`, `Acompanhar as ${m.awaitingCustomer} conversas que aguardam decisão do cliente, evitando lembretes repetitivos.`));
  if (m?.salesOutcomes.customer_issue) {
    attention.push(t("Customer concerns were identified in the communication. Review the operational causes and agreed commitments.", "Foram identificadas questões de clientes nas conversas. Revisar as causas operacionais e os compromissos assumidos."));
    improve.push(t("Address the operational concerns and confirm the resolution with each affected customer.", "Tratar os pontos operacionais e confirmar a resolução com os clientes envolvidos."));
  }
  maintain.push(t("Keep customer details and the next agreed step recorded in the CRM.", "Manter os dados dos clientes e o próximo passo combinado registrados no CRM."));
  if (m?.salesOutcomes.service_booked) maintain.push(t("Maintain clear written confirmations of booked services, including access instructions.", "Manter confirmações claras dos serviços agendados, incluindo as orientações de acesso."));
  if (b?.returningCustomers) maintain.push(t("Maintain the relationship with returning customers and the continuity of their service history.", "Manter o relacionamento com os clientes que retornam e a continuidade do histórico de serviços."));
  const names = customerNames.map((name) => name.trim().toLowerCase()).filter((name) => name.length >= 3 && !/^(customer|cliente|unknown|desconhecido)$/.test(name));
  const aggregateText = (value: string) => !/[\d{}]|(?:sms|call|metadata):/i.test(value) && !names.some((name) => value.toLowerCase().includes(name));
  const editorial = editorialSections(report.narrative, aggregateText);
  const combine = (fallback: string[], generated: string[], max: number) => unique([...generated, ...fallback], max);
  const fallbackOverview = b
    ? t(`The period brought ${b.newLeads} unique acquisition cycles, including ${b.reactivatedLeads} reactivations, and ${b.wonLeads} first cleanings. The team also served ${b.returningCustomers} returning customers. The priorities below consolidate the commercial and service observations.`, `O período teve ${b.newLeads} ciclos únicos de aquisição, incluindo ${b.reactivatedLeads} reativações, e ${b.wonLeads} primeiras limpezas. Também foram atendidos novamente ${b.returningCustomers} clientes. As prioridades abaixo consolidam os principais pontos comerciais e de atendimento.`)
    : t("This overview consolidates the main communication findings. Commercial KPIs require a refreshed business-date snapshot.", "Esta visão consolida os principais pontos das comunicações. Os indicadores comerciais dependem de uma atualização das datas de negócio.");
  const rawOverview = report.narrative?.executiveSummary ?? "";
  const usableOverview = rawOverview && Object.values(editorial).some((points) => points.length) && aggregateText(rawOverview) && !/consolidation could not|consolidação executiva não|No CRM action|nenhuma ação de CRM/i.test(rawOverview);
  const incomplete = !report.coverage.syncComplete || report.coverage.unavailableCalls > 0 || report.coverage.warnings.length > 0;
  return {
    version: 2, revision, generatedAt: new Date().toISOString(), overview: short(usableOverview ? rawOverview : fallbackOverview, 110),
    strengths: combine(strengths, editorial.strengths, 3), attention: combine(attention, editorial.attention, 3),
    improve: combine(improve.length ? improve : [t("Review the suggested action plan and prioritize the highest-impact customer commitments.", "Revisar o plano de ação sugerido e priorizar os compromissos de maior impacto para os clientes.")], editorial.improve, 4),
    maintain: combine(maintain, editorial.maintain, 3),
    coverageNote: incomplete || b?.unknownDates || b?.ambiguousIdentities || b?.undatedServices
      ? short(t("Partial coverage: some communications or historical dates could not be confirmed. The indicators use the available, dated records; bookings and statements in a conversation are not counted as completed cleanings.", "Cobertura parcial: algumas comunicações ou datas históricas não puderam ser confirmadas. Os indicadores usam os registros disponíveis e datados; agendamentos e relatos em conversa não são contados como limpezas realizadas."), 65)
      : null,
  };
}

function editorialSections(narrative: AiReportNarrative | null, aggregateText: (value: string) => boolean) {
  const result = { strengths: [] as string[], attention: [] as string[], improve: [] as string[], maintain: [] as string[] };
  for (const section of narrative?.sections ?? []) {
    const title = section.title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const target = /strength|pontos fortes|positive|destaques positivos/.test(title) ? "strengths" : /attention|atencao|pontos ruins|weakness|risco/.test(title) ? "attention" : /improve|melhorar|prioridades|recommend/.test(title) ? "improve" : /maintain|manter/.test(title) ? "maintain" : null;
    if (target) result[target].push(...section.points.map((point) => point.text).filter(aggregateText));
  }
  return result;
}

export function executiveKpis(metrics: AiReportMetrics | null, locale: string) {
  const en = locale === "en", b = metrics?.business;
  return [
    { label: en ? "New leads" : "Novos leads", value: b?.newLeads },
    { label: en ? "Reactivated (included)" : "Reativados (incluídos)", value: b?.reactivatedLeads },
    { label: en ? "First cleanings / wins" : "Primeiras limpezas / ganhos", value: b?.wonLeads },
    { label: en ? "Returning customers served" : "Clientes atendidos novamente", value: b?.returningCustomers },
    { label: en ? "Completed cleanings" : "Limpezas realizadas", value: b?.completedServices },
    { label: en ? "Meaningful conversations" : "Conversas efetivas", value: metrics?.dialogueContacts },
    { label: en ? "Awaiting team" : "Aguardando equipe", value: metrics?.awaitingTeam },
    { label: en ? "Missed calls" : "Ligações não atendidas", value: metrics?.missedCalls },
  ];
}
