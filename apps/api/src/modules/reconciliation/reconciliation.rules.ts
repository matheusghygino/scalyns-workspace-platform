import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { pipelineStages, pipelines, type db } from "@scalyns/db";

import {
  caseFingerprint,
  isLikelySpamOrTest,
  type ReconciliationFinding,
  type ReconciliationRules,
} from "./reconciliation.model.js";
import { findCustomerCardForContact, findOpenLeadForContact, resolveContactIdentity } from "./reconciliation.identity.js";

type Event = {
  workspaceId: string;
  connectorConfigId: string;
  provider: string;
  externalEventId: string;
  eventType: string;
  externalEntityId: string | null;
  occurredAt: Date;
  payload: Record<string, unknown>;
};

type Target = { pipelineId: string; stageId: string };

export async function findingsForEvent(database: typeof db, event: Event, rules: ReconciliationRules): Promise<ReconciliationFinding[]> {
  switch (event.eventType) {
    case "slack.inbound_message":
      return slackFindings(database, event, rules);
    case "quo.conversation_observed":
      return quoFindings(database, event, rules);
    case "jobber.client_observed":
      return jobberClientFindings(database, event);
    case "jobber.job_observed":
      return jobberJobFindings(database, event);
    case "jobber.quote_observed":
      return jobberQuoteFindings(database, event);
    case "jobber.invoice_observed":
      return jobberInvoiceFindings(database, event);
    default:
      return [];
  }
}

async function slackFindings(database: typeof db, event: Event, rules: ReconciliationRules): Promise<ReconciliationFinding[]> {
  const payload = event.payload;
  const text = stringValue(payload.text);
  const contact = objectValue(payload.contact);
  const lead = objectValue(payload.lead);
  const fullName = stringValue(contact.fullName);
  const phone = stringValue(contact.phone);
  const email = stringValue(contact.email);
  const identity = await resolveContactIdentity(database, {
    workspaceId: event.workspaceId,
    connectorConfigId: event.connectorConfigId,
    provider: "slack",
    externalEntityType: "slack_message",
    externalId: stringValue(payload.messageTs) ?? event.externalEntityId,
    phone,
    email,
  });
  const target = await resolveTarget(database, event.workspaceId, stringValue(payload.pipelineId), stringValue(payload.stageId));
  if (!target) return [manualFinding(event, "reconciliation_target_missing", "Pipeline comercial sem est√°gio aberto", "N√£o h√° pipeline/est√°gio comercial dispon√≠vel para propor a oportunidade.", payload)];

  if (isLikelySpamOrTest({ text, name: fullName, phone, email })) {
    return [finding(event, {
      caseType: "spam_review",
      classification: "spam_or_test",
      confidence: 85,
      severity: "warning",
      title: "Mensagem do Slack parece spam ou teste",
      summary: "A mensagem cont√©m sinais de teste/spam e n√£o deve criar um card automaticamente.",
      evidence: [{ type: "slack_message", messageTs: stringValue(payload.messageTs), channelId: stringValue(payload.channelId) }, { type: "heuristic", rule: "spam_or_test" }],
      proposal: { action: "manual_review", reason: "Confirmar se a mensagem √© leg√≠tima antes de criar contato ou oportunidade." },
      entityType: "communication",
      externalEntityId: stringValue(payload.messageTs) ?? event.externalEntityId,
    })];
  }

  if (identity.status === "ambiguous") {
    return [finding(event, {
      caseType: "identity_ambiguity",
      classification: "possible_duplicate",
      confidence: 40,
      severity: "critical",
      title: "Identidade do Slack corresponde a mais de um contato",
      summary: "Telefone ou e-mail normalizado aponta para contatos diferentes. Nenhum v√≠nculo foi aplicado.",
      evidence: identity.evidence,
      conflicts: identity.candidates.map((candidate) => ({ type: "contact_candidate", contactId: candidate.id, name: candidate.name, matchedBy: candidate.matchedBy })),
      proposal: { action: "manual_review", reason: "Escolher o contato correto ou mesclar duplicidades antes de vincular." },
      entityType: "communication",
      externalEntityId: stringValue(payload.messageTs) ?? event.externalEntityId,
    })];
  }
  if (identity.contact) {
    const open = await findOpenLeadForContact(database, event.workspaceId, identity.contact.id);
    const customerCard = await findCustomerCardForContact(database, event.workspaceId, identity.contact.id);
    if (open) {
      return [finding(event, {
        caseType: "conversation_existing_opportunity", classification: "existing_opportunity", confidence: 95, severity: "info", caseClass: "commercial_intent",
        title: "SolicitaÁ„o do Slack pertence a oportunidade existente",
        summary: "O contato j· possui oportunidade aberta. O correto È revisar a solicitaÁ„o sem criar outro card.",
        evidence: [...identity.evidence, { type: "lead", leadId: open.id, stageId: open.stageId }],
        proposal: { action: "create_activity", activity: { title: `Revisar solicitaÁ„o do Slack: ${stringValue(lead.title) || open.title}`, description: text?.slice(0, 4000), type: "task", priority: "high", contactId: identity.contact.id, leadId: open.id, visibility: "workspace" } },
        entityType: "lead", entityId: open.id, contactId: identity.contact.id, leadId: open.id, externalEntityId: stringValue(payload.messageTs) ?? event.externalEntityId,
      })];
    }
    const proposalLead: ReconciliationFinding["proposal"] = {
      action: "create_lead",
      contactId: identity.contact.id,
      lead: {
        title: stringValue(lead.title) || `SolicitaÁ„o Slack ó ${identity.contact.fullName ?? identity.contact.primaryPhone ?? "Contato"}`,
        description: text?.slice(0, 4000),
        pipelineId: target.pipelineId,
        stageId: target.stageId,
        source: "Slack",
        tags: ["source:slack", "reconciliation:assisted"],
        customFields: { slackChannelId: stringValue(payload.channelId), slackMessageTs: stringValue(payload.messageTs), slackTeamId: stringValue(payload.teamId), slackUserId: stringValue(payload.userId) },
      },
    };
    return [finding(event, {
      caseType: customerCard ? "recurring_service_review" : "new_slack_opportunity",
      classification: customerCard ? "existing_customer_new_service" : "new_opportunity",
      confidence: 90, severity: "warning", caseClass: "commercial_intent",
      title: customerCard ? "Cliente recorrente solicitou novo serviÁo pelo Slack" : "Nova solicitaÁ„o comercial pelo Slack",
      summary: customerCard ? "O contato j· È cliente. A proposta cria uma nova oportunidade de serviÁo, sem alterar o histÛrico." : "O contato existe, mas n„o possui oportunidade aberta. A proposta cria apenas a oportunidade.",
      evidence: [...identity.evidence, ...(customerCard ? [{ type: "customer_card", leadId: customerCard.id }] : [])],
      proposal: proposalLead,
      entityType: "communication", externalEntityId: stringValue(payload.messageTs) ?? event.externalEntityId,
      contactId: identity.contact.id, leadId: customerCard?.id ?? null,
    })];
  }
  if (rules.slackRequireParsedFields && !fullName && !phone && !email) {
    return [finding(event, {
      caseType: "slack_incomplete_lead", classification: "incomplete_identity", confidence: 60, severity: "warning",
      title: "Slack n„o informou identidade suficiente para um lead",
      summary: "A mensagem n„o contÈm nome, telefone ou e-mail. Nenhum contato foi criado.",
      evidence: [{ type: "slack_message", messageTs: stringValue(payload.messageTs), channelId: stringValue(payload.channelId) }],
      proposal: { action: "manual_review", reason: "Solicitar ou localizar os dados do cliente antes de criar o card." },
      entityType: "communication", externalEntityId: stringValue(payload.messageTs) ?? event.externalEntityId,
    })];
  }
  const genericName = !fullName || /^(slack lead|lead|cliente|prospect|sem nome)$/i.test(fullName.trim());
  return [finding(event, {
    caseType: "new_slack_opportunity", classification: genericName ? "lead_with_generic_name" : "new_opportunity", confidence: genericName ? 55 : 80, severity: "warning", caseClass: "commercial_intent",
    title: fullName ? `Nova solicitaÁ„o comercial pelo Slack: ${fullName}` : "Nova solicitaÁ„o comercial pelo Slack",
    summary: "N„o foi encontrado contato com os identificadores disponÌveis. A proposta cria contato e oportunidade apÛs revis„o.",
    evidence: [{ type: "slack_message", messageTs: stringValue(payload.messageTs), channelId: stringValue(payload.channelId) }, { type: "identity_lookup", result: "none" }],
    proposal: {
      action: "create_contact_and_lead",
      contact: { fullName, email, phone, source: "Slack", tags: ["source:slack"], customFields: { slackChannelId: stringValue(payload.channelId), slackMessageTs: stringValue(payload.messageTs), slackTeamId: stringValue(payload.teamId), slackUserId: stringValue(payload.userId) } },
      lead: { title: stringValue(lead.title) || fullName || `SolicitaÁ„o Slack ó ${phone ?? email ?? "Sem identificaÁ„o"}`, description: text?.slice(0, 4000), pipelineId: target.pipelineId, stageId: target.stageId, source: "Slack", tags: ["source:slack", "reconciliation:assisted"], customFields: { slackChannelId: stringValue(payload.channelId), slackMessageTs: stringValue(payload.messageTs), slackTeamId: stringValue(payload.teamId), slackUserId: stringValue(payload.userId) } },
    },
    entityType: "communication", externalEntityId: stringValue(payload.messageTs) ?? event.externalEntityId,
  })];
}

async function quoFindings(database: typeof db, event: Event, rules: ReconciliationRules): Promise<ReconciliationFinding[]> {
  const payload = event.payload;
  const text = stringValue(payload.body);
  const commercialIntent = hasCommercialIntent(text);
  const phone = stringValue(payload.phone);
  const email = stringValue(payload.email);
  const contactId = stringValue(payload.contactId);
  const existingLeadId = stringValue(payload.leadId);
  if (existingLeadId) return [];
  const identity = await resolveContactIdentity(database, {
    workspaceId: event.workspaceId, connectorConfigId: event.connectorConfigId, provider: "quo",
    externalEntityType: "conversation", externalId: stringValue(payload.conversationId) ?? event.externalEntityId,
    communicationIdentityId: stringValue(payload.identityId), phone, email,
  });
  const target = await resolveTarget(database, event.workspaceId, stringValue(payload.pipelineId), stringValue(payload.stageId));
  if (!target) return [manualFinding(event, "reconciliation_target_missing", "Pipeline comercial sem est·gio aberto", "N„o h· pipeline/est·gio comercial disponÌvel para propor a oportunidade.", payload)];
  if (isLikelySpamOrTest({ text, phone, email })) {
    return [finding(event, {
      caseType: "spam_review", classification: "spam_or_test", confidence: 80, severity: "warning",
      title: "Conversa Quo parece spam ou teste",
      summary: "A conversa contÈm sinais de teste/spam e n„o deve criar card automaticamente.",
      evidence: [{ type: "quo_conversation", conversationId: stringValue(payload.conversationId), occurredAt: event.occurredAt.toISOString() }, { type: "heuristic", rule: "spam_or_test" }],
      proposal: { action: "manual_review", reason: "Confirmar se a conversa È legÌtima." },
      entityType: "communication", externalEntityId: stringValue(payload.conversationId) ?? event.externalEntityId, contactId: identity.contact?.id ?? null,
    })];
  }
  if (identity.status === "ambiguous") {
    return [finding(event, {
      caseType: "identity_ambiguity", classification: "possible_duplicate", confidence: 40, severity: "critical",
      title: "Identidade da conversa Quo È ambÌgua",
      summary: "Telefone ou e-mail aponta para contatos diferentes. Nenhum card foi criado.",
      evidence: identity.evidence, conflicts: identity.candidates.map((candidate) => ({ type: "contact_candidate", contactId: candidate.id, name: candidate.name, matchedBy: candidate.matchedBy })),
      proposal: { action: "manual_review", reason: "Escolher o contato correto antes de criar ou vincular oportunidade." },
      entityType: "communication", externalEntityId: stringValue(payload.conversationId) ?? event.externalEntityId,
    })];
  }
  if (identity.contact) {
    const open = await findOpenLeadForContact(database, event.workspaceId, identity.contact.id);
    const customerCard = await findCustomerCardForContact(database, event.workspaceId, identity.contact.id);
    if (open) {
      return [finding(event, {
        caseType: "conversation_existing_opportunity", classification: "existing_opportunity", confidence: 90, severity: "info", caseClass: "commercial_intent",
        title: "Conversa Quo pertence a oportunidade existente",
        summary: "O contato j· possui oportunidade aberta; a proposta cria uma atividade de revis„o em vez de outro card.",
        evidence: [...identity.evidence, { type: "lead", leadId: open.id, stageId: open.stageId }],
        proposal: { action: "create_activity", activity: { title: `Revisar conversa Quo: ${open.title}`, description: text?.slice(0, 4000), type: "task", priority: "medium", contactId: identity.contact.id, leadId: open.id, visibility: "workspace" } },
        entityType: "lead", entityId: open.id, contactId: identity.contact.id, leadId: open.id, externalEntityId: stringValue(payload.conversationId) ?? event.externalEntityId,
      })];
    }
    if (!commercialIntent) {
      return [finding(event, {
        caseType: "quo_intent_review", classification: "commercial_intent_unconfirmed", confidence: 60, severity: "info", caseClass: "contact_only",
        title: "Contato do Quo preservado sem oportunidade confirmada",
        summary: "A conversa n„o contÈm evidÍncia comercial suficiente. O contato È preservado para acompanhamento futuro, mas nenhuma oportunidade È criada automaticamente.",
        evidence: [...identity.evidence, { type: "commercial_intent", result: "unconfirmed" }, ...(customerCard ? [{ type: "customer_card", leadId: customerCard.id }] : [])],
        proposal: { action: "manual_review", reason: "Revisar a conversa antes de criar uma oportunidade; n„o criar card apenas pela existÍncia da conversa." },
        entityType: "communication", externalEntityId: stringValue(payload.conversationId) ?? event.externalEntityId, contactId: identity.contact.id, leadId: customerCard?.id ?? null,
      })];
    }
    return [finding(event, {
      caseType: customerCard ? "recurring_service_review" : "new_quo_opportunity",
      classification: customerCard ? "existing_customer_new_service" : "new_opportunity",
      confidence: 85, severity: "warning", caseClass: "commercial_intent", priority: "high",
      title: customerCard ? "Cliente recorrente iniciou conversa no Quo" : "Nova conversa comercial no Quo",
      summary: customerCard ? "O contato j· È cliente e a conversa contÈm evidÍncia comercial; a proposta cria uma nova oportunidade de serviÁo." : "O contato existe e a conversa contÈm evidÍncia comercial; a proposta cria uma oportunidade.",
      evidence: [...identity.evidence, { type: "commercial_intent", result: "confirmed", matchedBy: "conversation_text" }, ...(customerCard ? [{ type: "customer_card", leadId: customerCard.id }] : [])],
      proposal: { action: "create_lead", contactId: identity.contact.id, lead: { title: `SolicitaÁ„o Quo ó ${identity.contact.fullName ?? identity.contact.primaryPhone ?? "Contato"}`, description: text?.slice(0, 4000), pipelineId: target.pipelineId, stageId: target.stageId, source: "Quo", tags: ["source:quo", "reconciliation:assisted"], customFields: { quoConversationId: stringValue(payload.conversationId) } } },
      entityType: "communication", externalEntityId: stringValue(payload.conversationId) ?? event.externalEntityId, contactId: identity.contact.id, leadId: customerCard?.id ?? null,
    })];
  }
  if (!phone && !email) {
    return [finding(event, {
      caseType: "quo_incomplete_identity", classification: "incomplete_identity", confidence: 60, severity: "warning",
      title: "Conversa Quo sem identidade suficiente", summary: "A conversa n„o contÈm telefone ou e-mail; nenhum contato foi criado.",
      evidence: [{ type: "quo_conversation", conversationId: stringValue(payload.conversationId) }],
      proposal: { action: "manual_review", reason: "Localizar os dados do cliente antes de criar o card." },
      entityType: "communication", externalEntityId: stringValue(payload.conversationId) ?? event.externalEntityId,
    })];
  }
  if (!commercialIntent) {
    return [finding(event, {
      caseType: "quo_contact_only", classification: "contact_only", confidence: 70, severity: "info", caseClass: "contact_only",
      title: "Contato do Quo preservado sem oportunidade", summary: "N„o foi encontrado contato correspondente e a conversa n„o contÈm evidÍncia comercial suficiente. A proposta cria apenas o contato; nenhuma oportunidade È criada.",
      evidence: [{ type: "quo_conversation", conversationId: stringValue(payload.conversationId) }, { type: "identity_lookup", result: "none" }, { type: "commercial_intent", result: "unconfirmed" }],
      proposal: { action: "create_contact", contact: { fullName: stringValue(payload.contactName), phone, email, source: "Quo", tags: ["source:quo", "contact-only"], customFields: { quoConversationId: stringValue(payload.conversationId) } } },
      entityType: "communication", externalEntityId: stringValue(payload.conversationId) ?? event.externalEntityId,
    })];
  }
  return [finding(event, {
    caseType: "new_quo_opportunity", classification: "new_opportunity", confidence: 75, severity: "warning", caseClass: "commercial_intent", priority: "high",
    title: "Nova conversa comercial no Quo", summary: "N„o foi encontrado contato correspondente e a conversa contÈm evidÍncia comercial. A proposta cria contato e oportunidade apÛs revis„o.",
    evidence: [{ type: "quo_conversation", conversationId: stringValue(payload.conversationId) }, { type: "identity_lookup", result: "none" }, { type: "commercial_intent", result: "confirmed", matchedBy: "conversation_text" }],
    proposal: { action: "create_contact_and_lead", contact: { fullName: stringValue(payload.contactName), phone, email, source: "Quo", tags: ["source:quo"], customFields: { quoConversationId: stringValue(payload.conversationId) } }, lead: { title: `SolicitaÁ„o Quo ó ${stringValue(payload.contactName) ?? phone ?? email}`, description: text?.slice(0, 4000), pipelineId: target.pipelineId, stageId: target.stageId, source: "Quo", tags: ["source:quo", "reconciliation:assisted"], customFields: { quoConversationId: stringValue(payload.conversationId) } } },
    entityType: "communication", externalEntityId: stringValue(payload.conversationId) ?? event.externalEntityId,
  })];
}
function hasCommercialIntent(text: string | undefined): boolean {
  if (!text) return false;
  const normalized = text.toLowerCase();
  return [
    /\b(or[cÁ]amento|orcamento|quote|estimate|cota[cÁ][a„]o)\b/i,
    /\b(servi[cÁ]o|service|limpeza|cleaning|deep clean|move[ -]?out|reforma|repair|instala[cÁ][a„]o)\b/i,
    /\b(agendar|agendamento|schedule|book|appointment|visita|avalia[cÁ][a„]o)\b/i,
    /\b(pre[cÁ]o|price|cost|quanto custa|how much|valor)\b/i,
    /\b(contratar|hire|solicita[cÁ][a„]o|request service|need service|preciso de)\b/i,
  ].some((pattern) => pattern.test(normalized));
}
async function jobberClientFindings(database: typeof db, event: Event): Promise<ReconciliationFinding[]> {
  const payload = event.payload;
  const identity = await resolveContactIdentity(database, {
    workspaceId: event.workspaceId, connectorConfigId: event.connectorConfigId, provider: "jobber",
    externalEntityType: "client", externalId: stringValue(payload.clientId) ?? event.externalEntityId,
    phone: stringValue(payload.phone), email: stringValue(payload.email),
  });
  if (identity.status === "ambiguous") {
    return [finding(event, {
      caseType: "identity_ambiguity", classification: "possible_duplicate", confidence: 40, severity: "critical",
      title: "Cliente Jobber corresponde a mais de um contato",
      summary: "Telefone ou e-mail do cliente Jobber aponta para contatos diferentes. Nenhum v√≠nculo foi aplicado.",
      evidence: identity.evidence, conflicts: identity.candidates.map((candidate) => ({ type: "contact_candidate", contactId: candidate.id, name: candidate.name, matchedBy: candidate.matchedBy })),
      proposal: { action: "manual_review", reason: "Escolher o contato correto ou mesclar duplicidades antes de vincular o cliente Jobber." },
      entityType: "contact", externalEntityId: stringValue(payload.clientId) ?? event.externalEntityId,
    })];
  }
  if (identity.contact) {
    return [finding(event, {
      caseType: "jobber_identity_link", classification: "existing_contact", confidence: 95, severity: "info",
      title: "Cliente Jobber relacionado a contato existente",
      summary: "A identidade foi resolvida deterministicamente. A confirma√ß√£o registra o v√≠nculo externo sem criar outro contato.",
      evidence: identity.evidence,
      proposal: { action: "link_identity", externalEntityType: "client", externalId: stringValue(payload.clientId) ?? event.externalEntityId!, contactId: identity.contact.id, confidence: 95 },
      entityType: "contact", entityId: identity.contact.id, contactId: identity.contact.id, externalEntityId: stringValue(payload.clientId) ?? event.externalEntityId,
    })];
  }
  const name = stringValue(payload.name);
  if (!name) return [];
  return [finding(event, {
    caseType: "unlinked_jobber_client", classification: "new_client_identity", confidence: 70, severity: "warning",
    title: `Cliente Jobber sem contato no CRM: ${name}`,
    summary: "O cliente existe no Jobber, mas n√£o foi resolvido por ID, telefone ou e-mail. A proposta cria apenas o contato; nenhum card comercial √© criado.",
    evidence: [{ type: "jobber_client", clientId: stringValue(payload.clientId), jobs: Number(payload.jobs ?? 0), completedJobs: Number(payload.completedJobs ?? 0) }, { type: "identity_lookup", result: "none" }],
    proposal: { action: "create_contact", contact: { fullName: name, phone: stringValue(payload.phone), email: stringValue(payload.email), source: "Jobber", tags: ["source:jobber"], customFields: { jobberClientId: stringValue(payload.clientId), jobberConnectionId: event.connectorConfigId } } },
    entityType: "contact", externalEntityId: stringValue(payload.clientId) ?? event.externalEntityId,
  })];
}

async function jobberJobFindings(database: typeof db, event: Event): Promise<ReconciliationFinding[]> {
  const payload = event.payload;
  const identity = await resolveContactIdentity(database, {
    workspaceId: event.workspaceId, connectorConfigId: event.connectorConfigId, provider: "jobber",
    externalEntityType: "client", externalId: stringValue(payload.clientId), phone: stringValue(payload.phone), email: stringValue(payload.email),
  });
  if (identity.contact) {
    const customerCard = await findCustomerCardForContact(database, event.workspaceId, identity.contact.id);
    if (!customerCard) {
      return [finding(event, {
        caseType: "jobber_service_without_customer_card", classification: "service_history_gap", confidence: 80, severity: "warning",
        title: "Servi√ßo Jobber sem card de cliente no CRM",
        summary: "O cliente foi identificado, mas n√£o existe card de cliente. A conclus√£o do job n√£o comprova pagamento nem fechamento comercial.",
        evidence: [...identity.evidence, { type: "jobber_job", jobId: stringValue(payload.jobId), completed: Boolean(payload.completed), completedAt: stringValue(payload.completedAt) }],
        proposal: { action: "manual_review", reason: "Revisar o hist√≥rico do cliente e decidir se um card de portf√≥lio deve ser criado." },
        entityType: "contact", entityId: identity.contact.id, contactId: identity.contact.id, externalEntityId: stringValue(payload.jobId) ?? event.externalEntityId,
      })];
    }
  }
  return [];
}

async function jobberQuoteFindings(database: typeof db, event: Event): Promise<ReconciliationFinding[]> {
  const payload = event.payload;
  const status = stringValue(payload.status)?.toLowerCase() ?? "";
  if (!["accepted", "approved", "rejected", "declined"].includes(status)) return [];
  const accepted = ["accepted", "approved"].includes(status);
  const identity = await resolveContactIdentity(database, {
    workspaceId: event.workspaceId, connectorConfigId: event.connectorConfigId, provider: "jobber",
    externalEntityType: "client", externalId: stringValue(payload.clientId), phone: stringValue(payload.phone), email: stringValue(payload.email),
  });
  if (!identity.contact) {
    return [finding(event, {
      caseType: "jobber_quote_unlinked", classification: "identity_unresolved", confidence: 65, severity: "warning",
      title: `Or√ßamento Jobber ${accepted ? "aceito" : "recusado"} sem cliente identificado`,
      summary: "O or√ßamento n√£o p√¥de ser vinculado deterministicamente a um contato. Nenhum est√°gio comercial foi alterado.",
      evidence: [{ type: "jobber_quote", quoteId: stringValue(payload.quoteId), quoteNumber: stringValue(payload.quoteNumber), status, acceptedAt: stringValue(payload.acceptedAt) }, ...identity.evidence],
      proposal: { action: "manual_review", reason: "Identificar o cliente e revisar o or√ßamento antes de atualizar a oportunidade." },
      entityType: "jobber_quote", externalEntityId: stringValue(payload.quoteId) ?? event.externalEntityId,
    })];
  }
  const open = await findOpenLeadForContact(database, event.workspaceId, identity.contact.id);
  if (!open) return [];
  return [finding(event, {
    caseType: accepted ? "quote_accepted_review" : "quote_rejected_review",
    classification: accepted ? "accepted_quote_requires_review" : "rejected_quote_requires_review",
    confidence: 90, severity: accepted ? "warning" : "info",
    title: accepted ? "Or√ßamento aceito no Jobber requer revis√£o comercial" : "Or√ßamento recusado no Jobber requer revis√£o",
    summary: accepted
      ? "O aceite √© evid√™ncia comercial, mas n√£o prova servi√ßo realizado nem pagamento. A proposta cria uma atividade de revis√£o sem mover o card para ganho."
      : "A recusa do or√ßamento √© uma evid√™ncia comercial. A proposta cria uma atividade de revis√£o sem encerrar o card automaticamente.",
    evidence: [...identity.evidence, { type: "jobber_quote", quoteId: stringValue(payload.quoteId), quoteNumber: stringValue(payload.quoteNumber), status, sentAt: stringValue(payload.sentAt), acceptedAt: stringValue(payload.acceptedAt) }, { type: "lead", leadId: open.id, stageId: open.stageId }],
    proposal: { action: "flag_lead_review", leadId: open.id, reason: accepted ? "Revisar o aceite do or√ßamento e decidir o pr√≥ximo passo comercial." : "Revisar a recusa do or√ßamento e decidir se o card deve ser encerrado." },
    entityType: "lead", entityId: open.id, contactId: identity.contact.id, leadId: open.id, externalEntityId: stringValue(payload.quoteId) ?? event.externalEntityId,
  })];
}

async function jobberInvoiceFindings(database: typeof db, event: Event): Promise<ReconciliationFinding[]> {
  const payload = event.payload;
  if (stringValue(payload.receivedDate)) return [];
  const identity = await resolveContactIdentity(database, {
    workspaceId: event.workspaceId, connectorConfigId: event.connectorConfigId, provider: "jobber",
    externalEntityType: "client", externalId: stringValue(payload.clientId), phone: stringValue(payload.phone), email: stringValue(payload.email),
  });
  if (!identity.contact) return [];
  const open = await findOpenLeadForContact(database, event.workspaceId, identity.contact.id);
  if (!open) return [];
  return [finding(event, {
    caseType: "invoice_not_payment", classification: "financial_evidence_insufficient", confidence: 90, severity: "info",
    title: "Fatura emitida n√£o comprova pagamento",
    summary: "A fatura do Jobber n√£o possui data de recebimento. O card permanece sem altera√ß√£o financeira.",
    evidence: [...identity.evidence, { type: "jobber_invoice", invoiceId: stringValue(payload.invoiceId), status: stringValue(payload.status), issuedDate: stringValue(payload.issuedDate), receivedDate: null }],
    proposal: { action: "manual_review", reason: "Confirmar o recebimento no ERP/Jobber antes de qualquer altera√ß√£o financeira." },
    entityType: "lead", entityId: open.id, contactId: identity.contact.id, leadId: open.id, externalEntityId: stringValue(payload.invoiceId) ?? event.externalEntityId,
  })];
}

export async function resolveTarget(database: typeof db, workspaceId: string, pipelineId?: string | null, stageId?: string | null): Promise<Target | undefined> {
  if (pipelineId && stageId) {
    const [stage] = await database
      .select({ pipelineId: pipelineStages.pipelineId, stageId: pipelineStages.id })
      .from(pipelineStages)
      .innerJoin(pipelines, and(eq(pipelines.id, pipelineStages.pipelineId), eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt)))
      .where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.id, stageId), eq(pipelineStages.pipelineId, pipelineId), isNull(pipelineStages.archivedAt)))
      .limit(1);
    if (stage) return { pipelineId: stage.pipelineId, stageId: stage.stageId };
  }
  const [pipeline] = await database
    .select()
    .from(pipelines)
    .where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.purpose, "sales"), isNull(pipelines.archivedAt)))
    .orderBy(desc(pipelines.isDefault), asc(pipelines.createdAt))
    .limit(1);
  if (!pipeline) return undefined;
  const [stage] = await database
    .select()
    .from(pipelineStages)
    .where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipeline.id), eq(pipelineStages.type, "open"), isNull(pipelineStages.archivedAt)))
    .orderBy(asc(pipelineStages.order))
    .limit(1);
  return stage ? { pipelineId: pipeline.id, stageId: stage.id } : undefined;
}

function manualFinding(event: Event, caseType: string, title: string, summary: string, payload: Record<string, unknown>): ReconciliationFinding {
  return finding(event, {
    caseType, classification: "manual_review_required", confidence: 50, severity: "warning", title, summary,
    evidence: [{ type: "event", eventId: event.externalEventId, payload }],
    proposal: { action: "manual_review", reason: summary },
    entityType: "system", externalEntityId: event.externalEntityId,
  });
}

function finding(event: Event, input: Omit<ReconciliationFinding, "provider" | "fingerprint">): ReconciliationFinding {
  return {
    ...input,
    provider: event.provider,
    fingerprint: caseFingerprint([event.provider, input.caseType, input.entityType, input.entityId, input.externalEntityId, input.contactId, input.leadId, input.activityId]),
  };
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
