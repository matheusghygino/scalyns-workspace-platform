export type Localized = { en: string; pt: string };

export type IntegrationCategoryId = "ai" | "communication" | "calendar" | "marketing" | "data" | "services";

export type IntegrationGlyph = "briefcase" | "hash" | "phone" | "calendar" | "target" | "chart" | "megaphone" | "file" | "database" | "sparkles";

export interface IntegrationCategory {
  id: IntegrationCategoryId;
  glyph: IntegrationGlyph;
  label: Localized;
}

export interface TutorialStep {
  title: Localized;
  body: Localized;
  urlToken?: IntegrationUrlToken;
  code?: string;
}

export type IntegrationUrlToken = "jobber.redirect" | "slack.redirect" | "slack.events" | "calendar.redirect";

export interface IntegrationEntry {
  key: string;
  about: Localized;
  auth: Localized;
  benefits: Localized[];
  brand: string;
  category: IntegrationCategoryId;
  developer: string;
  developerUrl?: string;
  direction: "in" | "both";
  disconnectWarning: Localized;
  docsUrl?: string;
  faq: Array<{ q: Localized; a: Localized }>;
  featured?: boolean;
  glyph: IntegrationGlyph;
  how: {
    affected: Localized;
    dataShared: Localized;
    limitations: Localized;
    realtime: Localized;
    setup: Localized;
    trigger: Localized;
  };
  issues: Localized[];
  showsLastSync: boolean;
  tagline: Localized;
  tutorial: TutorialStep[];
}

export const integrationCategories: IntegrationCategory[] = [
  { id: "ai", glyph: "sparkles", label: { en: "Artificial Intelligence", pt: "Inteligência Artificial" } },
  { id: "communication", glyph: "hash", label: { en: "Communication and Messaging", pt: "Comunicação e Mensageria" } },
  { id: "calendar", glyph: "calendar", label: { en: "Calendars and Scheduling", pt: "Calendários e Agendamentos" } },
  { id: "marketing", glyph: "megaphone", label: { en: "Marketing", pt: "Marketing" } },
  { id: "data", glyph: "chart", label: { en: "Data and Analytics", pt: "Análise de Dados" } },
  { id: "services", glyph: "briefcase", label: { en: "Service Management", pt: "Gestão de Serviços" } },
];

export function findCategory(id: IntegrationCategoryId): IntegrationCategory | undefined {
  return integrationCategories.find((category) => category.id === id);
}

const SUPPORT_URL = "https://scalyns.com/#contato";

export const integrationCatalog: Record<string, IntegrationEntry> = {
  openai: {
    key: "openai",
    about: {
      en: "OpenAI provides the language model used by Scalyns communication analysis. This integration uses your own API key (BYOK) to analyze selected Quo SMS and available call transcripts or summaries, returning a summary, structured facts and suggested CRM changes with literal evidence. Nothing is analyzed until you explicitly enable a recipe; a ChatGPT subscription is separate from API billing.",
      pt: "A OpenAI fornece o modelo de linguagem usado pela análise de comunicações da Scalyns. Esta integração usa a sua própria chave de API (BYOK) para analisar SMS selecionados do Quo e transcrições ou resumos de chamadas disponíveis, retornando resumo, fatos estruturados e sugestões de mudança no CRM com evidências literais. Nada é analisado até você habilitar uma receita explicitamente; a assinatura do ChatGPT é separada da cobrança da API.",
    },
    auth: { en: "API key (BYOK)", pt: "Chave de API (BYOK)" },
    benefits: [
      { en: "Summarize selected SMS and available call content with exact source evidence.", pt: "Resumir SMS selecionados e conteúdo disponível de chamadas com evidências exatas da fonte." },
      { en: "Propose CRM field values and authorized forward stage changes for review.", pt: "Propor valores de campos do CRM e avanços de etapa autorizados para revisão." },
      { en: "Choose review-only or limited automatic mode, with daily token and request limits.", pt: "Escolher somente revisão ou modo automático limitado, com limites diários de tokens e requisições." },
      { en: "Keep your own OpenAI project, billing and key under your control.", pt: "Manter seu próprio projeto OpenAI, cobrança e chave sob seu controle." },
    ],
    brand: "#10A37F",
    category: "ai",
    developer: "OpenAI",
    developerUrl: "https://openai.com",
    direction: "in",
    disconnectWarning: {
      en: "Disconnecting removes the stored API key and stops new AI analyses. Existing results, evidence and review history are preserved; scheduled recipes stop producing new analyses.",
      pt: "Desconectar remove a chave de API armazenada e interrompe novas análises de IA. Resultados, evidências e histórico de revisão existentes são preservados; receitas agendadas deixam de produzir novas análises.",
    },
    docsUrl: "https://developers.openai.com/api/docs",
    faq: [
      {
        q: { en: "Does my ChatGPT subscription cover API usage?", pt: "Minha assinatura do ChatGPT cobre o uso da API?" },
        a: { en: "No. API usage is billed by OpenAI to the project that owns the key, separately from ChatGPT plans.", pt: "Não. O uso da API é cobrado pela OpenAI ao projeto dono da chave, separadamente dos planos do ChatGPT." },
      },
      {
        q: { en: "What does the read-only test do?", pt: "O que o teste somente leitura faz?" },
        a: { en: "It checks access to the configured model. It does not send customer content or generate inference.", pt: "Ele verifica o acesso ao modelo configurado. Não envia conteúdo de clientes nem gera inferência." },
      },
      {
        q: { en: "Why is no analysis running?", pt: "Por que nenhuma análise está rodando?" },
        a: { en: "Connecting does not activate recipes. Enable a recipe in CRM Automations, confirm the conversation/lead binding and request an analysis. The API also needs INTEGRATION_RUNTIME_ENABLED=true and an active worker.", pt: "Conectar não ativa receitas. Habilite uma receita em Automações do CRM, confirme o vínculo conversa/lead e solicite uma análise. A API também precisa de INTEGRATION_RUNTIME_ENABLED=true e um worker ativo." },
      },
    ],
    featured: true,
    glyph: "sparkles",
    how: {
      affected: { en: "Communication analysis results in the CRM Inbox and lead card. No contact, lead or financial record is created by the model.", pt: "Resultados da análise de comunicação no Inbox e no card do lead. O modelo não cria contato, lead ou registro financeiro." },
      dataShared: { en: "Selected SMS and available Quo transcripts/summaries, the lead's authorized field values and the recipe goal. Audio, credentials, attachments and unrelated CRM records are not sent.", pt: "SMS selecionados e transcrições/resumos Quo disponíveis, valores dos campos autorizados do lead e o objetivo da receita. Áudio, credenciais, anexos e registros não relacionados do CRM não são enviados." },
      limitations: { en: "Call content depends on the Quo plan/account and completed transcript or summary. Human review is required for ambiguity, missing evidence, final outcomes, money and sensitive changes.", pt: "O conteúdo de chamadas depende do plano/conta Quo e de transcrição ou resumo concluídos. Revisão humana é obrigatória para ambiguidade, evidência ausente, resultados finais, valores e mudanças sensíveis." },
      realtime: { en: "No. Analyses run asynchronously through the native job queue.", pt: "Não. As análises rodam de forma assíncrona pela fila nativa de jobs." },
      setup: { en: "An OpenAI API key with access to the selected model, the AI CRM capabilities, and explicitly authorized Quo numbers in a recipe.", pt: "Uma chave de API OpenAI com acesso ao modelo selecionado, as capacidades de IA no CRM e números Quo autorizados explicitamente em uma receita." },
      trigger: { en: "Manual request from the Inbox or lead card, or an opt-in schedule configured per recipe.", pt: "Solicitação manual pelo Inbox ou card do lead, ou agendamento opt-in configurado por receita." },
    },
    issues: [
      { en: "401/403: the key was revoked or lacks access to the selected model.", pt: "401/403: a chave foi revogada ou não tem acesso ao modelo selecionado." },
      { en: "Daily limit reached: review shared token/request limits and pending reservations.", pt: "Limite diário atingido: confira os limites compartilhados e as reservas pendentes." },
      { en: "Runtime disabled: enable INTEGRATION_RUNTIME_ENABLED and start the worker.", pt: "Runtime desabilitado: habilite INTEGRATION_RUNTIME_ENABLED e inicie o worker." },
    ],
    showsLastSync: false,
    tagline: { en: "Analyze selected SMS and available call content with your own OpenAI key, evidence and CRM review.", pt: "Analise SMS selecionados e conteúdo disponível de chamadas com sua chave OpenAI, evidências e revisão no CRM." },
    tutorial: [
      {
        title: { en: "Open the Integration Hub", pt: "Abra a Central de integrações" },
        body: { en: "In CRM Integrations, open the shared hub. OpenAI is managed there together with Quo and the other providers.", pt: "Em Integrações do CRM, abra a central compartilhada. O OpenAI é gerenciado ali junto do Quo e dos demais provedores." },
      },
      {
        title: { en: "Create an OpenAI API key", pt: "Crie uma chave de API da OpenAI" },
        body: { en: "Create the key in your own OpenAI project. API billing is separate from ChatGPT.", pt: "Crie a chave no seu próprio projeto OpenAI. A cobrança da API é separada do ChatGPT." },
      },
      {
        title: { en: "Save and test the credential", pt: "Salve e teste a credencial" },
        body: { en: "Save the key and run the read-only test. It verifies model access without inference.", pt: "Salve a chave e rode o teste somente leitura. Ele verifica o acesso ao modelo sem inferência." },
      },
      {
        title: { en: "Authorize capabilities explicitly", pt: "Autorize as capacidades explicitamente" },
        body: { en: "Grant AI read/analyze/apply and Quo communication analysis. Importing SMS remains a separate Quo capability.", pt: "Conceda leitura/análise/aplicação de IA e análise de comunicações do Quo. A importação de SMS continua sendo uma capacidade separada do Quo." },
      },
      {
        title: { en: "Enable a recipe and request an analysis", pt: "Habilite uma receita e solicite uma análise" },
        body: { en: "Configure numbers, fields and limits in CRM Automations, confirm the conversation/lead in the Inbox, then request analysis.", pt: "Configure números, campos e limites em Automações do CRM, confirme a conversa/lead no Inbox e solicite a análise." },
      },
    ],
  },

  jobber: {
    key: "jobber",
    about: {
      en: "Jobber is field-service management software for home and commercial service businesses. This integration imports your Jobber operational data — clients, requests, jobs, visits and invoices — as read-only records, so Scalyns can compare Jobber activity with CRM contacts and leads and keep reporting in one place. Optionally, CRM automation can create leads from new Jobber requests and mark a lead as Won when its first job is created.",
      pt: "O Jobber é um software de gestão de serviços de campo. Esta integração importa os dados operacionais do Jobber — clientes, solicitações, trabalhos, visitas e faturas — como registros somente leitura, para que a Scalyns compare a atividade do Jobber com contatos e leads do CRM e centralize os relatórios. Opcionalmente, a automação do CRM pode criar leads a partir de novas solicitações e marcar um lead como Ganho quando o primeiro trabalho dele é criado.",
    },
    auth: { en: "OAuth 2.0", pt: "OAuth 2.0" },
    benefits: [
      { en: "Sync clients, requests, jobs, visits and invoices in read-only mode.", pt: "Sincronizar clientes, solicitações, trabalhos, visitas e faturas em modo somente leitura." },
      { en: "Compare Jobber activity with CRM contacts and leads without changing Jobber.", pt: "Comparar a atividade do Jobber com contatos e leads do CRM sem alterar o Jobber." },
      { en: "Optionally create CRM leads from new Jobber requests.", pt: "Opcionalmente criar leads no CRM a partir de novas solicitações do Jobber." },
      { en: "Optionally mark a lead as Won when its first Jobber job is created.", pt: "Opcionalmente marcar um lead como Ganho quando o primeiro trabalho no Jobber é criado." },
    ],
    brand: "#22B573",
    category: "services",
    developer: "Jobber",
    developerUrl: "https://developer.getjobber.com",
    direction: "in",
    disconnectWarning: {
      en: "Disconnecting stops the Jobber sync and deletes the stored OAuth tokens. Imported read-only records stay until removed, but CRM automations fed by Jobber stop running immediately.",
      pt: "Desconectar interrompe a sincronização e apaga os tokens OAuth armazenados. Os registros importados (somente leitura) permanecem até serem removidos, mas as automações alimentadas pelo Jobber param imediatamente.",
    },
    docsUrl: "https://developer.getjobber.com",
    faq: [
      {
        q: { en: "Does Jobber data change my CRM automatically?", pt: "Os dados do Jobber alteram meu CRM automaticamente?" },
        a: { en: "Only when the CRM automation toggle is enabled. Otherwise everything is read-only and used for comparison and reporting. Jobber never becomes the source of truth for the CRM.", pt: "Somente com a automação do CRM ativada. Caso contrário, tudo é somente leitura e serve para comparação e relatórios. O Jobber nunca se torna a fonte oficial do CRM." },
      },
      {
        q: { en: "The sync paused in the middle. What now?", pt: "A sincronização parou no meio. E agora?" },
        a: { en: "Jobber applies rate limits. Imported records are saved as they arrive — wait about a minute and run Sync again; it continues from the saved cursor.", pt: "O Jobber aplica limites de requisição. Os registros importados são salvos conforme chegam — aguarde cerca de um minuto e rode Sync novamente; a sincronização continua de onde parou." },
      },
      {
        q: { en: "Why does it ask me to reconnect?", pt: "Por que aparece pedido de reconexão?" },
        a: { en: "The Jobber access token was revoked or expired. Use “Conectar com OAuth” again in the Configuration tab — no data is lost.", pt: "O token de acesso do Jobber foi revogado ou expirou. Use “Conectar com OAuth” novamente na aba Configuração — nenhum dado é perdido." },
      },
    ],
    featured: true,
    glyph: "briefcase",
    how: {
      affected: { en: "Contacts, leads and the Jobber reconciliation page; analytics datasets built from Jobber data.", pt: "Contatos, leads e a página de conciliação do Jobber; conjuntos de dados analíticos gerados a partir do Jobber." },
      dataShared: { en: "Clients, requests, jobs, visits, invoices and account information — always read-only.", pt: "Clientes, solicitações, trabalhos, visitas, faturas e informações da conta — sempre somente leitura." },
      limitations: { en: "Scalyns never writes back to Jobber. Lead creation and Won updates depend on the automation toggle and stay inside Scalyns. Ambiguous matches are left for manual review.", pt: "A Scalyns nunca escreve de volta no Jobber. A criação de leads e as atualizações de Ganho dependem da automação ativada e acontecem apenas dentro da Scalyns. Correspondências ambíguas ficam para revisão manual." },
      realtime: { en: "No. Data is refreshed by the scheduled sync and by the manual Sync button.", pt: "Não. Os dados são atualizados pela sincronização agendada e pelo botão Sync manual." },
      setup: { en: "A customer-owned Jobber App (Client ID and Client Secret), OAuth authorization and the redirect URL registered in the Jobber Developer Center.", pt: "Um App próprio no Jobber (Client ID e Client Secret), a autorização OAuth e a URL de redirecionamento cadastrada no Jobber Developer Center." },
      trigger: { en: "Scheduled sync (default every 15 minutes) plus manual Sync.", pt: "Sincronização agendada (padrão a cada 15 minutos) e Sync manual." },
    },
    issues: [
      { en: "“Reconnect required”: the OAuth token was revoked — reconnect in the Configuration tab.", pt: "“Reconexão necessária”: o token OAuth foi revogado — reconecte na aba Configuração." },
      { en: "Partial sync: Jobber rate limit paused a run — wait a minute and sync again.", pt: "Sincronização parcial: o limite do Jobber pausou a execução — aguarde um minuto e sincronize de novo." },
      { en: "Account mismatch: the authorized Jobber account differs from the connected one — reconnect to confirm.", pt: "Conta divergente: a conta autorizada difere da conectada — reconecte para confirmar." },
    ],
    showsLastSync: true,
    tagline: { en: "Sync Jobber clients, requests, jobs, visits and invoices with Scalyns.", pt: "Sincronize clientes, solicitações, trabalhos, visitas e faturas do Jobber com a Scalyns." },
    tutorial: [
      {
        title: { en: "Create a Jobber App", pt: "Crie um App no Jobber" },
        body: { en: "In the Jobber Developer Center, create an app for this CRM installation. It will provide the Client ID and Client Secret used below.", pt: "No Jobber Developer Center, crie um app para esta instalação do CRM. Ele fornecerá o Client ID e o Client Secret usados abaixo." },
      },
      {
        title: { en: "Add the redirect URL", pt: "Adicione a URL de redirecionamento" },
        body: { en: "In the app's OAuth settings, register the redirect URL shown below. It must match exactly.", pt: "Nas configurações OAuth do app, cadastre a URL de redirecionamento mostrada abaixo. Ela precisa ser idêntica." },
        urlToken: "jobber.redirect",
      },
      {
        title: { en: "Save the app credentials", pt: "Salve as credenciais do app" },
        body: { en: "In the Configuration tab, paste the Client ID and Client Secret. The secret is encrypted and never shown again.", pt: "Na aba Configuração, cole o Client ID e o Client Secret. O segredo é criptografado e nunca é exibido novamente." },
      },
      {
        title: { en: "Connect with OAuth", pt: "Conecte com OAuth" },
        body: { en: "Authorize the connection to your Jobber account using the Connect button.", pt: "Autorize a conexão com sua conta Jobber usando o botão Conectar." },
      },
      {
        title: { en: "Optional: configure CRM automation", pt: "Opcional: configure a automação do CRM" },
        body: { en: "Choose the service-progress stages, the Won stage and the default currency. Automation is off by default.", pt: "Escolha as etapas de progresso de serviço, a etapa Ganho e a moeda padrão. A automação fica desligada por padrão." },
      },
      {
        title: { en: "Run the first sync", pt: "Rode a primeira sincronização" },
        body: { en: "Press Sync and review the summary and the imported read-only records.", pt: "Pressione Sync e revise o resumo e os registros importados (somente leitura)." },
      },
    ],
  },

  slack: {
    key: "slack",
    about: {
      en: "Slack is a team messaging platform. This integration turns structured messages posted in a Slack channel into CRM leads, and sends CRM notifications — such as a lead being won — to a fixed channel. Field labels in the message are mapped to contact and lead fields, and every event is verified with the app's signing secret.",
      pt: "O Slack é uma plataforma de mensagens para equipes. Esta integração transforma mensagens estruturadas publicadas em um canal do Slack em leads no CRM e envia notificações do CRM — como um lead ganho — para um canal fixo. Os rótulos de campo da mensagem são mapeados para campos de contato e lead, e cada evento é verificado com o signing secret do app.",
    },
    auth: { en: "OAuth 2.0", pt: "OAuth 2.0" },
    benefits: [
      { en: "Create CRM leads from configurable message fields in a Slack channel.", pt: "Criar leads no CRM a partir de campos configuráveis de mensagens em um canal do Slack." },
      { en: "Map optional labels to contact and lead fields, including custom fields.", pt: "Mapear rótulos opcionais para campos de contato e lead, inclusive campos personalizados." },
      { en: "Notify a fixed channel whenever a lead is moved to a won stage.", pt: "Notificar um canal fixo sempre que um lead for movido para uma etapa ganha." },
      { en: "Send an optional confirmation message back to Slack when a lead is created.", pt: "Enviar uma mensagem de confirmação opcional ao Slack quando um lead é criado." },
    ],
    brand: "#8B5CF6",
    category: "communication",
    developer: "Slack",
    developerUrl: "https://api.slack.com/apps",
    direction: "both",
    disconnectWarning: {
      en: "Disconnecting stops new leads from being created out of Slack and stops won-lead notifications. The Slack app configuration itself is not affected.",
      pt: "Desconectar interrompe a criação de leads a partir do Slack e as notificações de leads ganhos. A configuração do app no Slack em si não é afetada.",
    },
    docsUrl: "https://api.slack.com/apps",
    faq: [
      {
        q: { en: "Slack shows “URL verification failed”. Why?", pt: "O Slack mostra “verificação de URL falhou”. Por quê?" },
        a: { en: "The Event Request URL must point to the exact address shown in the Configuration tab and the Signing Secret must be saved. Slack sends a signed verification request on save.", pt: "A Event Request URL precisa apontar para o endereço exato mostrado na aba Configuração e o Signing Secret precisa estar salvo. O Slack envia uma requisição de verificação assinada ao salvar." },
      },
      {
        q: { en: "Messages are not creating leads.", pt: "As mensagens não estão criando leads." },
        a: { en: "Check that the bot is invited to the monitored channel, the message uses the configured field labels and inbound lead creation is enabled with a pipeline selected.", pt: "Verifique se o bot foi convidado ao canal monitorado, se a mensagem usa os rótulos configurados e se a criação de leads está ativa com um pipeline selecionado." },
      },
      {
        q: { en: "Can I use any channel for notifications?", pt: "Posso usar qualquer canal para notificações?" },
        a: { en: "Yes — pick any channel the bot can see. Use “Testar notificação” to validate before saving your changes.", pt: "Sim — escolha qualquer canal que o bot consiga ver. Use “Testar notificação” para validar antes de salvar." },
      },
    ],
    featured: true,
    glyph: "hash",
    how: {
      affected: { en: "Leads (creation and won notifications), contacts and custom lead fields.", pt: "Leads (criação e notificações de ganho), contatos e campos personalizados de lead." },
      dataShared: { en: "Message text from monitored channels (inbound) and lead details for notifications (outbound).", pt: "Texto das mensagens dos canais monitorados (entrada) e detalhes do lead para as notificações (saída)." },
      limitations: { en: "Only messages posted in the configured channel are read, and the message must follow the configured field labels. Notifications fire only on won-stage moves.", pt: "Somente mensagens publicadas no canal configurado são lidas, e a mensagem precisa seguir os rótulos de campo configurados. As notificações disparam apenas em movimentos para etapa ganha." },
      realtime: { en: "Yes for inbound leads — Slack delivers each message event immediately to the CRM webhook.", pt: "Sim para leads de entrada — o Slack entrega cada evento de mensagem imediatamente ao webhook do CRM." },
      setup: { en: "A customer-owned Slack App with the OAuth Redirect URL, the Event Request URL and three credentials: Client ID, Client Secret and Signing Secret.", pt: "Um App próprio no Slack com a OAuth Redirect URL, a Event Request URL e três credenciais: Client ID, Client Secret e Signing Secret." },
      trigger: { en: "Inbound: message events in real time. Outbound: when a lead moves to a won stage.", pt: "Entrada: eventos de mensagem em tempo real. Saída: quando um lead vai para uma etapa ganha." },
    },
    issues: [
      { en: "Event URL verification fails: check the Event Request URL and the Signing Secret.", pt: "Falha na verificação da Event URL: confira a Event Request URL e o Signing Secret." },
      { en: "Bot cannot post: invite the bot to the channel and review the granted scopes.", pt: "O bot não consegue publicar: convide o bot ao canal e revise os escopos concedidos." },
      { en: "Leads not created: confirm the inbound channel, field labels and pipeline settings.", pt: "Leads não criados: confirme o canal de entrada, os rótulos de campo e o pipeline." },
    ],
    showsLastSync: false,
    tagline: { en: "Create CRM leads from Slack messages and notify channels when a lead is won.", pt: "Crie leads no CRM a partir de mensagens do Slack e notifique canais quando um lead for ganho." },
    tutorial: [
      {
        title: { en: "Create a Slack App", pt: "Crie um App no Slack" },
        body: { en: "Go to api.slack.com/apps, choose “Create New App” and start from scratch with your workspace.", pt: "Acesse api.slack.com/apps, escolha “Create New App” e comece do zero com o seu workspace." },
      },
      {
        title: { en: "Add the OAuth and Event URLs", pt: "Adicione as URLs de OAuth e de Eventos" },
        body: { en: "Copy both URLs below into the app's OAuth and Event Subscriptions settings. They must match exactly.", pt: "Copie as duas URLs abaixo nas configurações de OAuth e Event Subscriptions do app. Elas precisam ser idênticas." },
        urlToken: "slack.redirect",
      },
      {
        title: { en: "Add the bot scopes", pt: "Adicione os escopos do bot" },
        body: { en: "Under OAuth & Permissions > Bot Token Scopes, add the scopes used by Scalyns. They cover sending messages and reading channel history.", pt: "Em OAuth & Permissions > Bot Token Scopes, adicione os escopos usados pela Scalyns. Eles cobrem envio de mensagens e leitura do histórico dos canais." },
        code: "chat:write channels:read groups:read channels:history groups:history",
      },
      {
        title: { en: "Save the credentials", pt: "Salve as credenciais" },
        body: { en: "In the Configuration tab, save the Client ID, Client Secret and Signing Secret. Secrets are encrypted and never shown again.", pt: "Na aba Configuração, salve o Client ID, o Client Secret e o Signing Secret. Os segredos são criptografados e nunca exibidos novamente." },
      },
      {
        title: { en: "Connect and invite the bot", pt: "Conecte e convide o bot" },
        body: { en: "Connect with OAuth, then invite the bot to the channel it should monitor (/invite @your-bot).", pt: "Conecte com OAuth e convide o bot ao canal que ele deve monitorar (/invite @seu-bot)." },
      },
      {
        title: { en: "Configure channels and pipeline", pt: "Configure canais e pipeline" },
        body: { en: "Choose the inbound channel, pipeline/stage, default owner and the won-notification channel. Use Test notification to validate.", pt: "Escolha o canal de entrada, pipeline/etapa, responsável padrão e o canal de notificação de ganho. Use “Testar notificação” para validar." },
      },
    ],
  },

  quo: {
    key: "quo",
    about: {
      en: "Quo (formerly OpenPhone) is a business phone platform for calls and SMS. This integration brings phone numbers, conversations, messages and call history into the CRM Inbox. When automation allows, new Quo customers become Scalyns contacts and can generate leads, and one-to-one SMS replies can be sent from the Inbox when carrier registration permits.",
      pt: "O Quo (antigo OpenPhone) é uma plataforma de telefonia empresarial para chamadas e SMS. Esta integração traz números, conversas, mensagens e histórico de chamadas para o Inbox do CRM. Com a automação ativa, novos clientes do Quo viram contatos na Scalyns e podem gerar leads, e respostas 1:1 por SMS podem ser enviadas pelo Inbox quando o registro de operadora permitir.",
    },
    auth: { en: "API key", pt: "Chave de API" },
    benefits: [
      { en: "Centralize SMS conversations and call history in the CRM Inbox.", pt: "Centralizar conversas de SMS e histórico de chamadas no Inbox do CRM." },
      { en: "Pick a default Quo number for the Inbox.", pt: "Escolher um número Quo padrão para o Inbox." },
      { en: "Optionally create contacts — and leads — from new Quo customers.", pt: "Opcionalmente criar contatos — e leads — a partir de novos clientes do Quo." },
      { en: "Reply to customers with 1:1 SMS directly from the Inbox when allowed.", pt: "Responder clientes por SMS 1:1 direto do Inbox quando permitido." },
    ],
    brand: "#6366F1",
    category: "communication",
    developer: "Quo",
    developerUrl: "https://www.quo.com",
    direction: "both",
    disconnectWarning: {
      en: "Disconnecting stops Inbox synchronization of messages and calls, stops SMS sending from the CRM and removes the stored API key.",
      pt: "Desconectar interrompe a sincronização de mensagens e chamadas no Inbox, impede o envio de SMS pelo CRM e remove a chave de API armazenada.",
    },
    faq: [
      {
        q: { en: "The connection test fails. What should I check?", pt: "O teste de conexão falha. O que verificar?" },
        a: { en: "Generate a new API key in Quo (Workspace settings > API) and paste it again — revoked or wrong keys fail the test immediately.", pt: "Gere uma nova chave de API no Quo (Configurações do workspace > API) e cole novamente — chaves erradas ou revogadas falham no teste na hora." },
      },
      {
        q: { en: "Why can't I send SMS to some numbers?", pt: "Por que não consigo enviar SMS para alguns números?" },
        a: { en: "US carriers require A2P registration in Quo for the sending number. The Inbox will show the error returned by Quo when sending is not allowed.", pt: "Operadoras dos EUA exigem registro A2P no Quo para o número de envio. O Inbox mostra o erro retornado pelo Quo quando o envio não é permitido." },
      },
      {
        q: { en: "No numbers were found after testing.", pt: "Nenhum número foi encontrado após o teste." },
        a: { en: "Make sure the API key belongs to a workspace with at least one active phone number.", pt: "Verifique se a chave de API pertence a um workspace com pelo menos um número ativo." },
      },
    ],
    glyph: "phone",
    how: {
      affected: { en: "Inbox (conversations, messages, calls), contacts and leads when automation is enabled.", pt: "Inbox (conversas, mensagens e chamadas), contatos e leads quando a automação está ativa." },
      dataShared: { en: "Phone numbers, conversations, messages, calls and contact identities.", pt: "Números, conversas, mensagens, chamadas e identidades de contato." },
      limitations: { en: "SMS replies depend on Quo carrier/A2P registration for the sending number. The initial import respects the batch size configured during sync.", pt: "Respostas por SMS dependem do registro A2P da operadora no Quo para o número de envio. A importação inicial respeita o tamanho de lote usado na sincronização." },
      realtime: { en: "No. Conversations are refreshed when you run Sync.", pt: "Não. As conversas são atualizadas quando você roda o Sync." },
      setup: { en: "A Quo API key generated in the Quo workspace settings, plus optional number and CRM automation settings.", pt: "Uma chave de API gerada nas configurações do workspace do Quo, além de número padrão e automação do CRM opcionais." },
      trigger: { en: "Manual Sync from the Configuration tab.", pt: "Sync manual pela aba Configuração." },
    },
    issues: [
      { en: "401/403 errors: the key was revoked or lacks permissions — generate a new key.", pt: "Erros 401/403: a chave foi revogada ou não tem permissões — gere uma nova chave." },
      { en: "SMS not sent: carrier/A2P registration pending for the selected number.", pt: "SMS não enviado: registro A2P da operadora pendente para o número selecionado." },
      { en: "No phone numbers: the Quo workspace has no active numbers.", pt: "Nenhum número: o workspace do Quo não tem números ativos." },
    ],
    showsLastSync: true,
    tagline: { en: "Bring SMS conversations and call history into the CRM Inbox.", pt: "Traga conversas de SMS e histórico de chamadas para o Inbox do CRM." },
    tutorial: [
      {
        title: { en: "Open the Quo API settings", pt: "Abra as configurações de API do Quo" },
        body: { en: "In Quo, go to Workspace settings > API.", pt: "No Quo, acesse Configurações do workspace > API." },
      },
      {
        title: { en: "Generate an API key", pt: "Gere uma chave de API" },
        body: { en: "Create a key with access to your phone numbers and conversations.", pt: "Crie uma chave com acesso aos seus números e conversas." },
      },
      {
        title: { en: "Paste the key here", pt: "Cole a chave aqui" },
        body: { en: "Paste the key in the Configuration tab. It is encrypted and never shown again.", pt: "Cole a chave na aba Configuração. Ela é criptografada e nunca é exibida novamente." },
      },
      {
        title: { en: "Test the connection", pt: "Teste a conexão" },
        body: { en: "Save and run Test connection — your Quo numbers should appear.", pt: "Salve e rode “Testar conexão” — seus números do Quo devem aparecer." },
      },
      {
        title: { en: "Run the Inbox sync", pt: "Rode a sincronização do Inbox" },
        body: { en: "Press Sync to import conversations, messages and calls.", pt: "Pressione Sync para importar conversas, mensagens e chamadas." },
      },
    ],
  },

  google_calendar: {
    key: "google_calendar",
    about: {
      en: "Google Calendar keeps each teammate's schedule. This integration synchronizes CRM activities with each user's personal Google Calendar in both directions, so scheduled visits and tasks appear on phones and desktops, and events created in Google that represent CRM activities come back to Scalyns. Conflicts are shown for manual resolution.",
      pt: "O Google Calendar mantém a agenda de cada pessoa. Esta integração sincroniza as atividades do CRM com a agenda pessoal de cada usuário em ambas as direções: visitas e tarefas agendadas aparecem no celular e no desktop, e eventos criados no Google que representam atividades do CRM voltam para a Scalyns. Conflitos são exibidos para resolução manual.",
    },
    auth: { en: "OAuth 2.0 (Google Cloud)", pt: "OAuth 2.0 (Google Cloud)" },
    benefits: [
      { en: "Two-way sync between CRM activities and each teammate's Google Calendar.", pt: "Sincronização em duas vias entre atividades do CRM e a agenda Google de cada pessoa." },
      { en: "Activity reminders on mobile devices.", pt: "Lembretes de atividades no celular." },
      { en: "Detect and resolve conflicts between CRM and Google changes.", pt: "Detectar e resolver conflitos entre mudanças no CRM e no Google." },
      { en: "Choose the destination calendar per user.", pt: "Escolher a agenda de destino por usuário." },
    ],
    brand: "#4285F4",
    category: "calendar",
    developer: "Google",
    developerUrl: "https://console.cloud.google.com",
    direction: "both",
    disconnectWarning: {
      en: "Disconnecting the workspace credentials disables new calendar connections and syncs. Existing synced events stop updating; each user's own connection is managed in Preferences > My calendar.",
      pt: "Desconectar as credenciais do workspace desativa novas conexões e sincronizações de agenda. Eventos já sincronizados deixam de atualizar; a conexão individual de cada usuário é gerenciada em Preferências > Minha agenda.",
    },
    docsUrl: "https://console.cloud.google.com",
    faq: [
      {
        q: { en: "Where does each user connect their calendar?", pt: "Onde cada usuário conecta a própria agenda?" },
        a: { en: "In Preferences > My calendar. The workspace credentials configured here enable that per-user connection.", pt: "Em Preferências > Minha agenda. As credenciais do workspace configuradas aqui habilitam a conexão individual." },
      },
      {
        q: { en: "A connection shows “Reconnect required”.", pt: "Uma conexão mostra “Reconexão necessária”." },
        a: { en: "The Google authorization was revoked or expired. Use “Reconnect my calendar” in Preferences > My calendar.", pt: "A autorização do Google foi revogada ou expirou. Use “Reconectar minha agenda” em Preferências > Minha agenda." },
      },
      {
        q: { en: "What happens with recurring events?", pt: "O que acontece com eventos recorrentes?" },
        a: { en: "Recurring Google events are rejected explicitly instead of silently flattened — schedule them as individual activities.", pt: "Eventos recorrentes do Google são rejeitados explicitamente em vez de achatados silenciosamente — agende como atividades individuais." },
      },
    ],
    featured: true,
    glyph: "calendar",
    how: {
      affected: { en: "Activities (creation, updates and completions) and the calendar reminders each user sees.", pt: "Atividades (criação, atualizações e conclusões) e os lembretes que cada usuário vê." },
      dataShared: { en: "Activity title, schedule, location and notes flow into the selected calendar; matching Google events flow back.", pt: "Título, horário, local e notas da atividade vão para a agenda selecionada; eventos correspondentes do Google voltam para o CRM." },
      limitations: { en: "Each user must connect their own Google account. Recurring Google events are not imported. Sync requires the workspace credentials to stay valid.", pt: "Cada usuário precisa conectar a própria conta Google. Eventos recorrentes do Google não são importados. A sincronização exige credenciais válidas do workspace." },
      realtime: { en: "Near real time when the optional webhook URL is configured (push notifications); otherwise the scheduled sync runs every few minutes.", pt: "Quase em tempo real quando a URL de webhook opcional está configurada (notificações push); caso contrário, a sincronização agendada roda a cada poucos minutos." },
      setup: { en: "A Google Cloud OAuth client (Web application) with the Calendar API enabled and the redirect URI registered, saved here before users connect.", pt: "Um cliente OAuth no Google Cloud (Web application) com a API do Calendar habilitada e a URI de redirecionamento cadastrada, salvo aqui antes dos usuários conectarem." },
      trigger: { en: "Push notifications when configured, scheduled pulls every few minutes and an optional manual Sync.", pt: "Notificações push quando configuradas, busca agendada a cada poucos minutos e Sync manual opcional." },
    },
    issues: [
      { en: "“Choose a calendar”: the connection is ready — pick the destination calendar in Preferences.", pt: "“Escolha uma agenda”: a conexão está pronta — selecione a agenda de destino em Preferências." },
      { en: "Paused: the connection was disabled — enable it again in Preferences.", pt: "Pausada: a conexão foi desativada — ative novamente em Preferências." },
      { en: "Conflicts: open the Activities page to resolve CRM vs Google changes.", pt: "Conflitos: abra a página de Atividades para resolver as mudanças CRM × Google." },
    ],
    showsLastSync: false,
    tagline: { en: "Two-way sync of CRM activities with each teammate's Google Calendar.", pt: "Sincronização em duas vias das atividades do CRM com a agenda Google de cada pessoa." },
    tutorial: [
      {
        title: { en: "Enable the Calendar API", pt: "Habilite a API do Calendar" },
        body: { en: "In Google Cloud Console, select your project and enable the Google Calendar API.", pt: "No Google Cloud Console, selecione seu projeto e habilite a Google Calendar API." },
      },
      {
        title: { en: "Create an OAuth client", pt: "Crie um cliente OAuth" },
        body: { en: "APIs & Services > Credentials > Create credentials > OAuth client ID, type “Web application”.", pt: "APIs e serviços > Credenciais > Criar credenciais > ID do cliente OAuth, tipo “Aplicativo da Web”." },
      },
      {
        title: { en: "Add the redirect URI", pt: "Adicione a URI de redirecionamento" },
        body: { en: "Register the authorized redirect URI shown below — it is derived from your CRM public URL.", pt: "Cadastre a URI de redirecionamento autorizada mostrada abaixo — ela é derivada da URL pública do CRM." },
        urlToken: "calendar.redirect",
      },
      {
        title: { en: "Save the credentials here", pt: "Salve as credenciais aqui" },
        body: { en: "Paste the Client ID and Client Secret in the Configuration tab. The secret is encrypted.", pt: "Cole o Client ID e o Client Secret na aba Configuração. O segredo é criptografado." },
      },
      {
        title: { en: "Each user connects their calendar", pt: "Cada usuário conecta a própria agenda" },
        body: { en: "Users open Preferences > My calendar and authorize their own Google account, then pick the destination calendar.", pt: "Os usuários abrem Preferências > Minha agenda, autorizam a própria conta Google e escolhem a agenda de destino." },
      },
      {
        title: { en: "Sync activities", pt: "Sincronize as atividades" },
        body: { en: "New and updated CRM activities start syncing automatically; run Sync to pull changes immediately.", pt: "Atividades novas e atualizadas passam a sincronizar automaticamente; rode Sync para buscar mudanças imediatamente." },
      },
    ],
  },

  google_ads: {
    key: "google_ads",
    about: {
      en: "Google Ads manages search, display and video campaigns. This integration imports campaign performance — spend, clicks, impressions and conversions from the last 30 days — into Scalyns analytics datasets, so marketing results can be analyzed next to CRM data. Multiple accounts can be connected, each with its own Customer ID.",
      pt: "O Google Ads gerencia campanhas de pesquisa, display e vídeo. Esta integração importa o desempenho das campanhas — investimento, cliques, impressões e conversões dos últimos 30 dias — para os conjuntos de dados analíticos da Scalyns, permitindo analisar o marketing ao lado dos dados do CRM. Várias contas podem ser conectadas, cada uma com seu Customer ID.",
    },
    auth: { en: "OAuth 2.0 (Google)", pt: "OAuth 2.0 (Google)" },
    benefits: [
      { en: "Import campaign spend, clicks, impressions and conversions.", pt: "Importar investimento, cliques, impressões e conversões das campanhas." },
      { en: "Analyze marketing performance next to CRM data.", pt: "Analisar o desempenho de marketing ao lado dos dados do CRM." },
      { en: "Connect multiple ad accounts, including manager (MCC) accounts.", pt: "Conectar várias contas de anúncios, incluindo contas gerenciadoras (MCC)." },
    ],
    brand: "#F9AB00",
    category: "marketing",
    developer: "Google",
    developerUrl: "https://ads.google.com",
    direction: "in",
    disconnectWarning: {
      en: "Disconnecting stops the import of campaign performance for this account. Analytics datasets already generated stay until removed.",
      pt: "Desconectar interrompe a importação de desempenho desta conta. Os conjuntos de dados já gerados permanecem até serem removidos.",
    },
    docsUrl: "https://ads.google.com",
    faq: [
      {
        q: { en: "The sync asks for a developer token.", pt: "A sincronização pede um developer token." },
        a: { en: "The Google Ads API developer token is configured at the platform level by Scalyns. If the error appears, contact support so the token can be reviewed.", pt: "O developer token da API do Google Ads é configurado no nível da plataforma pela Scalyns. Se o erro aparecer, fale com o suporte para revisarmos o token." },
      },
      {
        q: { en: "Where do I find my Customer ID?", pt: "Onde encontro meu Customer ID?" },
        a: { en: "It is the number in the top bar of Google Ads, in the format 123-456-7890. If you manage accounts through an MCC, also fill the Manager Account ID.", pt: "É o número na barra superior do Google Ads, no formato 123-456-7890. Se você gerencia contas por um MCC, informe também o Manager Account ID." },
      },
      {
        q: { en: "Authorization fails or shows no accounts.", pt: "A autorização falha ou não mostra contas." },
        a: { en: "The Google account used in the OAuth step must have access to the Customer ID informed here.", pt: "A conta Google usada no passo OAuth precisa ter acesso ao Customer ID informado aqui." },
      },
    ],
    glyph: "target",
    how: {
      affected: { en: "Analytics datasets and dashboards that show marketing performance.", pt: "Conjuntos de dados analíticos e dashboards que exibem desempenho de marketing." },
      dataShared: { en: "Campaign-level performance for the last 30 days: date, campaign, spend, clicks, impressions and conversions.", pt: "Desempenho por campanha dos últimos 30 dias: data, campanha, investimento, cliques, impressões e conversões." },
      limitations: { en: "Requires the platform Google Ads developer token and a Google account with access to the Customer ID. Data is refreshed per sync, subject to Google API quotas.", pt: "Exige o developer token do Google Ads da plataforma e uma conta Google com acesso ao Customer ID. Os dados são atualizados a cada sincronização, sujeitos às cotas da API do Google." },
      realtime: { en: "No. Performance is imported when you run Sync.", pt: "Não. O desempenho é importado quando você roda o Sync." },
      setup: { en: "The Customer ID (and optional Manager Account ID) plus a Google OAuth authorization.", pt: "O Customer ID (e o Manager Account ID opcional) além da autorização OAuth do Google." },
      trigger: { en: "Manual Sync from the Configuration tab.", pt: "Sync manual pela aba Configuração." },
    },
    issues: [
      { en: "“Developer token missing”: platform-level configuration — contact support.", pt: "“Developer token ausente”: configuração de plataforma — fale com o suporte." },
      { en: "Wrong Customer ID: the import fails — double-check the number.", pt: "Customer ID incorreto: a importação falha — confira o número." },
      { en: "No permission: the authorized Google account lacks access to the account.", pt: "Sem permissão: a conta Google autorizada não tem acesso à conta informada." },
    ],
    showsLastSync: true,
    tagline: { en: "Import campaign performance, spend, clicks and conversions from Google Ads.", pt: "Importe desempenho de campanhas, investimento, cliques e conversões do Google Ads." },
    tutorial: [
      {
        title: { en: "Find the Customer ID", pt: "Encontre o Customer ID" },
        body: { en: "Open Google Ads and copy the Customer ID from the top bar (format 123-456-7890).", pt: "Abra o Google Ads e copie o Customer ID da barra superior (formato 123-456-7890)." },
      },
      {
        title: { en: "Optional: Manager Account ID", pt: "Opcional: Manager Account ID" },
        body: { en: "If you access this account through a manager (MCC) account, inform its ID as well.", pt: "Se você acessa esta conta por uma conta gerenciadora (MCC), informe o ID dela também." },
      },
      {
        title: { en: "Save the account fields", pt: "Salve os dados da conta" },
        body: { en: "In the Configuration tab, save the Customer ID and the optional Manager Account ID.", pt: "Na aba Configuração, salve o Customer ID e o Manager Account ID opcional." },
      },
      {
        title: { en: "Connect with Google", pt: "Conecte com o Google" },
        body: { en: "Authorize access with the Google account that can view the account.", pt: "Autorize o acesso com a conta Google que consegue visualizar a conta." },
      },
      {
        title: { en: "Run the first import", pt: "Rode a primeira importação" },
        body: { en: "Press Sync to import the last 30 days of campaign performance.", pt: "Pressione Sync para importar os últimos 30 dias de desempenho." },
      },
    ],
  },

  google_local_services: {
    key: "google_local_services",
    about: {
      en: "Google Local Services Ads sends leads straight from the Local Services platform. This integration imports those leads into a generic acquisition funnel and compares how many arrived versus how many closed in the CRM, Quo or Jobber — recovering leads that never entered another system.",
      pt: "O Google Local Services Ads envia leads direto da plataforma Local Services. Esta integração importa esses leads para um funil de aquisição genérico e compara quantos chegaram versus quantos fecharam no CRM, Quo ou Jobber — recuperando leads que nunca entraram em outro sistema.",
    },
    auth: { en: "OAuth 2.0 (Google)", pt: "OAuth 2.0 (Google)" },
    benefits: [
      { en: "Import Local Services leads with their arrival date and contact details.", pt: "Importar leads do Local Services com a data de chegada e dados de contato." },
      { en: "Compare leads arrived versus closed per acquisition source.", pt: "Comparar leads que chegaram versus fecharam por fonte de aquisição." },
      { en: "Recover leads that never reached Quo, Jobber or the CRM.", pt: "Recuperar leads que nunca chegaram ao Quo, Jobber ou CRM." },
    ],
    brand: "#4285F4",
    category: "marketing",
    developer: "Google",
    developerUrl: "https://ads.google.com/local-services-ads/",
    direction: "in",
    disconnectWarning: {
      en: "Disconnecting stops the import of Local Services leads. Already imported leads and the acquisition comparison stay until removed.",
      pt: "Desconectar interrompe a importação dos leads do Local Services. Os leads já importados e a comparação de aquisição permanecem até serem removidos.",
    },
    docsUrl: "https://developers.google.com/localservices/",
    faq: [
      {
        q: { en: "What do the numbers compare?", pt: "O que os números comparam?" },
        a: { en: "Arrived counts the leads imported from Local Services. Closed counts how many mapped to a won CRM opportunity, using phone/email matching.", pt: "Chegaram conta os leads importados do Local Services. Fechados conta quantos corresponderam a uma oportunidade ganha no CRM, usando correspondência por telefone/e-mail." },
      },
      {
        q: { en: "Why do some leads stay unmatched?", pt: "Por que alguns leads ficam sem correspondência?" },
        a: { en: "A lead stays unmatched when no CRM contact shares its phone or email. Those are the recoverable leads that may have gone straight to Local Services.", pt: "Um lead fica sem correspondência quando nenhum contato do CRM compartilha seu telefone ou e-mail. São os leads recuperáveis que podem ter ido direto ao Local Services." },
      },
    ],
    glyph: "target",
    how: {
      affected: { en: "The acquisition funnel dashboard and source comparison. No CRM record is created automatically.", pt: "O dashboard de funil de aquisição e a comparação por fonte. Nenhum registro do CRM é criado automaticamente." },
      dataShared: { en: "Local Services lead reports: arrival time, contact name/phone/email, service type and lead status.", pt: "Relatórios de leads do Local Services: horário de chegada, nome/telefone/e-mail do contato, tipo de serviço e status do lead." },
      limitations: { en: "Requires Local Services Partner API access for the Google account. Data is refreshed per sync, subject to Google API quotas.", pt: "Exige acesso à Partner API do Local Services para a conta Google. Os dados são atualizados a cada sincronização, sujeitos às cotas da API do Google." },
      realtime: { en: "No. Leads are imported when you run Sync.", pt: "Não. Os leads são importados quando você roda o Sync." },
      setup: { en: "A Google OAuth authorization with Local Services access.", pt: "Uma autorização OAuth do Google com acesso ao Local Services." },
      trigger: { en: "Manual Sync from the Configuration tab.", pt: "Sync manual pela aba Configuração." },
    },
    issues: [
      { en: "“Local Services API error”: the authorized account lacks Partner API access.", pt: "“Erro da API Local Services”: a conta autorizada não tem acesso à Partner API." },
      { en: "No leads imported: the date window may have no reports, or the account has no leads.", pt: "Nenhum lead importado: o intervalo pode não ter relatórios, ou a conta não tem leads." },
    ],
    showsLastSync: true,
    tagline: { en: "Compare Local Services leads arrived versus closed and recover leads that never entered the CRM.", pt: "Compare leads do Local Services que chegaram versus fecharam e recupere leads que nunca entraram no CRM." },
    tutorial: [
      {
        title: { en: "Prepare Local Services Partner API access", pt: "Prepare o acesso à Partner API do Local Services" },
        body: { en: "Ensure the Google account has Local Services Partner API access enabled.", pt: "Garanta que a conta Google tenha acesso à Partner API do Local Services habilitado." },
      },
      {
        title: { en: "Connect with Google", pt: "Conecte com o Google" },
        body: { en: "Authorize access with the Google account that owns the Local Services leads.", pt: "Autorize o acesso com a conta Google dona dos leads do Local Services." },
      },
      {
        title: { en: "Run the first import", pt: "Rode a primeira importação" },
        body: { en: "Press Sync to import Local Services leads into the acquisition funnel.", pt: "Pressione Sync para importar os leads do Local Services para o funil de aquisição." },
      },
      {
        title: { en: "Review the comparison", pt: "Revise a comparação" },
        body: { en: "Open the Acquisition funnel dashboard to see arrived versus closed and the recoverable leads.", pt: "Abra o dashboard de funil de aquisição para ver chegados versus fechados e os leads recuperáveis." },
      },
    ],
  },

  google_analytics: {
    key: "google_analytics",
    about: {
      en: "Google Analytics 4 reports website traffic, sessions and conversions. This integration is under final validation and will import GA4 data into Scalyns analytics datasets.",
      pt: "O Google Analytics 4 reporta tráfego, sessões e conversões do site. Esta integração está em validação final e importará dados do GA4 para os conjuntos de dados analíticos da Scalyns.",
    },
    auth: { en: "OAuth 2.0 (Google)", pt: "OAuth 2.0 (Google)" },
    benefits: [
      { en: "Website sessions, pageviews and conversions next to CRM data.", pt: "Sessões, visualizações e conversões do site ao lado dos dados do CRM." },
      { en: "Traffic source and user behavior summaries.", pt: "Resumos de origem de tráfego e comportamento do usuário." },
    ],
    brand: "#E8710A",
    category: "data",
    developer: "Google",
    developerUrl: "https://analytics.google.com",
    direction: "in",
    disconnectWarning: {
      en: "Import will be available when the connector is released.",
      pt: "A importação estará disponível quando o conector for liberado.",
    },
    docsUrl: "https://analytics.google.com",
    faq: [
      {
        q: { en: "When will it be available?", pt: "Quando estará disponível?" },
        a: { en: "The GA4 import is in final validation. Contact support if you want to be notified at release.", pt: "A importação do GA4 está em validação final. Fale com o suporte se quiser ser avisado no lançamento." },
      },
    ],
    glyph: "chart",
    how: {
      affected: { en: "Analytics datasets and dashboards (planned).", pt: "Conjuntos de dados analíticos e dashboards (planejado)." },
      dataShared: { en: "GA4 property metrics such as sessions, pageviews, conversions and traffic source (planned).", pt: "Métricas da propriedade GA4 como sessões, visualizações, conversões e origem de tráfego (planejado)." },
      limitations: { en: "Not yet available for customers.", pt: "Ainda não disponível para clientes." },
      realtime: { en: "Planned: on-demand import.", pt: "Planejado: importação sob demanda." },
      setup: { en: "GA4 Property ID and Google OAuth authorization (planned).", pt: "Property ID do GA4 e autorização OAuth do Google (planejado)." },
      trigger: { en: "Planned: manual Sync.", pt: "Planejado: Sync manual." },
    },
    issues: [{ en: "Under development.", pt: "Em desenvolvimento." }],
    showsLastSync: false,
    tagline: { en: "Import website traffic, sessions and conversions from Google Analytics 4.", pt: "Importe tráfego do site, sessões e conversões do Google Analytics 4." },
    tutorial: [],
  },

  meta_ads: {
    key: "meta_ads",
    about: {
      en: "Meta Ads manages campaigns on Facebook and Instagram. This integration will import campaign performance, spend and reach into Scalyns analytics datasets.",
      pt: "O Meta Ads gerencia campanhas no Facebook e Instagram. Esta integração importará desempenho de campanhas, investimento e alcance para os conjuntos de dados analíticos da Scalyns.",
    },
    auth: { en: "OAuth 2.0 (Meta)", pt: "OAuth 2.0 (Meta)" },
    benefits: [
      { en: "Campaign spend and reach next to CRM data.", pt: "Investimento e alcance de campanhas ao lado dos dados do CRM." },
      { en: "Impressions and conversion summaries.", pt: "Resumos de impressões e conversões." },
    ],
    brand: "#0866FF",
    category: "marketing",
    developer: "Meta",
    developerUrl: "https://developers.facebook.com",
    direction: "in",
    disconnectWarning: {
      en: "Import will be available when the connector is released.",
      pt: "A importação estará disponível quando o conector for liberado.",
    },
    docsUrl: "https://developers.facebook.com",
    faq: [
      {
        q: { en: "When will it be available?", pt: "Quando estará disponível?" },
        a: { en: "The Meta Ads import is planned. Contact support if you want to be notified at release.", pt: "A importação do Meta Ads está planejada. Fale com o suporte se quiser ser avisado no lançamento." },
      },
    ],
    glyph: "megaphone",
    how: {
      affected: { en: "Analytics datasets and dashboards (planned).", pt: "Conjuntos de dados analíticos e dashboards (planejado)." },
      dataShared: { en: "Campaign performance, spend, reach and impressions (planned).", pt: "Desempenho de campanhas, investimento, alcance e impressões (planejado)." },
      limitations: { en: "Not yet available for customers.", pt: "Ainda não disponível para clientes." },
      realtime: { en: "Planned: on-demand import.", pt: "Planejado: importação sob demanda." },
      setup: { en: "Ad Account ID and Meta OAuth authorization (planned).", pt: "Ad Account ID e autorização OAuth da Meta (planejado)." },
      trigger: { en: "Planned: manual Sync.", pt: "Planejado: Sync manual." },
    },
    issues: [{ en: "Under development.", pt: "Em desenvolvimento." }],
    showsLastSync: false,
    tagline: { en: "Import campaign performance, spend and reach from Meta Ads.", pt: "Importe desempenho, investimento e alcance de campanhas do Meta Ads." },
    tutorial: [],
  },

  csv_json: {
    key: "csv_json",
    about: {
      en: "Import CSV or JSON files as custom data sources for dashboards. This connector is planned and not yet available.",
      pt: "Importe arquivos CSV ou JSON como fontes de dados personalizadas para dashboards. Este conector está planejado e ainda não está disponível.",
    },
    auth: { en: "File upload", pt: "Upload de arquivo" },
    benefits: [{ en: "Bring custom spreadsheets into dashboards.", pt: "Trazer planilhas próprias para os dashboards." }],
    brand: "#64748B",
    category: "data",
    developer: "Scalyns",
    direction: "in",
    disconnectWarning: { en: "Planned connector.", pt: "Conector planejado." },
    faq: [
      { q: { en: "When will it be available?", pt: "Quando estará disponível?" }, a: { en: "Planned. Contact support to share your use case.", pt: "Planejado. Fale com o suporte para compartilhar seu caso de uso." } },
    ],
    glyph: "file",
    how: {
      affected: { en: "Dashboards (planned).", pt: "Dashboards (planejado)." },
      dataShared: { en: "Uploaded files (planned).", pt: "Arquivos enviados (planejado)." },
      limitations: { en: "Not yet available.", pt: "Ainda não disponível." },
      realtime: { en: "Planned: on upload.", pt: "Planejado: no upload." },
      setup: { en: "File format and target dataset (planned).", pt: "Formato do arquivo e conjunto de dados de destino (planejado)." },
      trigger: { en: "Planned: manual upload.", pt: "Planejado: upload manual." },
    },
    issues: [{ en: "Under development.", pt: "Em desenvolvimento." }],
    showsLastSync: false,
    tagline: { en: "Upload CSV or JSON files as custom data sources for dashboards.", pt: "Envie arquivos CSV ou JSON como fontes de dados personalizadas para dashboards." },
    tutorial: [],
  },

  external_database: {
    key: "external_database",
    about: {
      en: "Connect directly to external PostgreSQL, MySQL or SQL Server databases to query tables and views. This connector is planned and not yet available.",
      pt: "Conecte diretamente bancos PostgreSQL, MySQL ou SQL Server externos para consultar tabelas e views. Este conector está planejado e ainda não está disponível.",
    },
    auth: { en: "Connection string", pt: "String de conexão" },
    benefits: [{ en: "Query external tables and views in dashboards.", pt: "Consultar tabelas e views externas nos dashboards." }],
    brand: "#475569",
    category: "data",
    developer: "Scalyns",
    direction: "in",
    disconnectWarning: { en: "Planned connector.", pt: "Conector planejado." },
    faq: [
      { q: { en: "When will it be available?", pt: "Quando estará disponível?" }, a: { en: "Planned. Contact support to share your use case.", pt: "Planejado. Fale com o suporte para compartilhar seu caso de uso." } },
    ],
    glyph: "database",
    how: {
      affected: { en: "Dashboards (planned).", pt: "Dashboards (planejado)." },
      dataShared: { en: "Selected tables and views (planned).", pt: "Tabelas e views selecionadas (planejado)." },
      limitations: { en: "Not yet available.", pt: "Ainda não disponível." },
      realtime: { en: "Planned: scheduled queries.", pt: "Planejado: consultas agendadas." },
      setup: { en: "Connection string and tables list (planned).", pt: "String de conexão e lista de tabelas (planejado)." },
      trigger: { en: "Planned: manual or scheduled refresh.", pt: "Planejado: atualização manual ou agendada." },
    },
    issues: [{ en: "Under development.", pt: "Em desenvolvimento." }],
    showsLastSync: false,
    tagline: { en: "Connect directly to external PostgreSQL, MySQL or SQL Server databases.", pt: "Conecte diretamente bancos PostgreSQL, MySQL ou SQL Server externos." },
    tutorial: [],
  },
};

export const integrationSupportUrl = SUPPORT_URL;

export function findIntegrationEntry(key: string): IntegrationEntry | undefined {
  return integrationCatalog[key];
}

export function categoryForRegistry(definition: { key: string; supports: string[] }): IntegrationCategoryId {
  const supports = new Set(definition.supports);
  if (supports.has("communication_analysis") || supports.has("ai") || supports.has("lead_review")) return "ai";
  if (supports.has("inbox") || supports.has("sms") || supports.has("calls") || supports.has("customer_communications")) return "communication";
  if (supports.has("calendar_sync") || supports.has("activities") || supports.has("mobile_reminders")) return "calendar";
  if (supports.has("campaigns") || supports.has("ads") || supports.has("conversions") || supports.has("spend")) return "marketing";
  if (supports.has("analytics") || supports.has("sessions") || supports.has("traffic_source") || supports.has("pageviews")) return "data";
  return "services";
}

export function glyphForCategory(category: IntegrationCategoryId): IntegrationGlyph {
  switch (category) {
    case "ai": return "sparkles";
    case "communication": return "hash";
    case "calendar": return "calendar";
    case "marketing": return "megaphone";
    case "data": return "chart";
    default: return "briefcase";
  }
}

/** Last-resort catalog entry so a connector released by the API is never hidden by the CRM. */
export function fallbackIntegrationEntry(definition: { description: string; key: string; label: string; supports: string[] }): IntegrationEntry {
  const category = categoryForRegistry(definition);
  const genericAbout: Localized = {
    en: definition.description || `${definition.label} is available for this workspace. Open the shared hub to configure and authorize it.`,
    pt: definition.description || `${definition.label} está disponível para este workspace. Abra a central compartilhada para configurar e autorizar.`,
  };
  return {
    key: definition.key,
    about: genericAbout,
    auth: { en: "Managed by the Integration Hub", pt: "Gerenciado pela Central de integrações" },
    benefits: [{ en: "Credentials, permissions and lifecycle are managed centrally with the other integrations.", pt: "Credenciais, permissões e ciclo de vida são gerenciados centralmente com as demais integrações." }],
    brand: "#0EA5E9",
    category,
    developer: definition.label,
    direction: "in",
    disconnectWarning: {
      en: "Disconnecting stops new use and removes local credentials while preserving imported history.",
      pt: "Desconectar interrompe o novo uso e remove as credenciais locais, preservando o histórico importado.",
    },
    faq: [],
    glyph: glyphForCategory(category),
    how: {
      affected: { en: "Features configured for this connector in the application.", pt: "Recursos configurados para este conector no aplicativo." },
      dataShared: { en: "Only the data required by the configured operations.", pt: "Somente os dados exigidos pelas operações configuradas." },
      limitations: { en: "Availability and limits are defined by the provider account and the released capabilities.", pt: "Disponibilidade e limites são definidos pela conta do fornecedor e pelas capacidades liberadas." },
      realtime: { en: "Depends on the connector and configured synchronization.", pt: "Depende do conector e da sincronização configurada." },
      setup: { en: "Open the shared hub to add credentials, test the connection and choose capabilities.", pt: "Abra a central compartilhada para adicionar credenciais, testar a conexão e escolher capacidades." },
      trigger: { en: "Health and synchronization status are shown in the shared hub.", pt: "A saúde e o estado da sincronização são exibidos na central compartilhada." },
    },
    issues: [],
    showsLastSync: false,
    tagline: {
      en: definition.description || `Connect ${definition.label} to Scalyns.`,
      pt: definition.description || `Conecte ${definition.label} à Scalyns.`,
    },
    tutorial: [{
      title: { en: "Open the shared hub", pt: "Abra a central compartilhada" },
      body: { en: "Use Shared connections and app permissions to save credentials, test them and choose the capabilities.", pt: "Use Conexões compartilhadas e permissões de aplicativos para salvar credenciais, testá-las e escolher as capacidades." },
    }],
  };
}

export function integrationMatchesSearch(entry: IntegrationEntry, registryDefinition: { description: string; label: string; supports: string[] } | undefined, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    entry.key,
    registryDefinition?.label ?? "",
    registryDefinition?.description ?? "",
    entry.tagline.en,
    entry.tagline.pt,
    entry.about.en,
    entry.about.pt,
    ...entry.benefits.flatMap((item) => [item.en, item.pt]),
    ...entry.tutorial.flatMap((step) => [step.title.en, step.title.pt, step.body.en, step.body.pt]),
    ...(registryDefinition?.supports ?? []),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}
