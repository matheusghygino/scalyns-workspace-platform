import type { Guide } from "./components/how-to-guide";

export const automationsGuide: Guide = {
  description: {
    en: "Automations react to CRM events and run actions automatically — no manual follow-up. Below is how the current engine works.",
    pt: "As automações reagem a eventos do CRM e executam ações automaticamente — sem follow-up manual. Veja como o motor atual funciona.",
  },
  limitations: [
    {
      en: "Only the stage-change trigger runs today. New lead, won lead, new contact, API events, conditions, waits and webhooks are marked as coming soon and are not executed.",
      pt: "Hoje apenas o gatilho de mudança de etapa é executado. Novo lead, lead ganho, novo contato, eventos de API, condições, esperas e webhooks estão marcados como em breve e não são executados.",
    },
    {
      en: "Actions run once per matching stage change, in the order shown. There is no automatic retry yet.",
      pt: "As ações rodam uma vez por mudança de etapa correspondente, na ordem exibida. Ainda não há nova tentativa automática.",
    },
  ],
  sections: [
    {
      steps: [
        {
          description: {
            en: "Open Automations and click New automation. Every flow starts with the stage-change trigger.",
            pt: "Abra Automações e clique em Nova automação. Todo fluxo começa com o gatilho de mudança de etapa.",
          },
          title: { en: "Create the flow", pt: "Crie o fluxo" },
        },
        {
          description: {
            en: "Pick the pipeline and, optionally, the stage the lead must reach. Leaving the stage empty matches any move.",
            pt: "Escolha o pipeline e, opcionalmente, a etapa que o lead precisa atingir. Deixar a etapa vazia considera qualquer movimento.",
          },
          title: { en: "Configure the trigger", pt: "Configure o gatilho" },
        },
        {
          description: {
            en: "Add one or more actions: move the lead to another stage and/or send an email. Email actions need a sender account and a template (or subject/body).",
            pt: "Adicione uma ou mais ações: mover o lead para outra etapa e/ou enviar e-mail. Ações de e-mail precisam de uma conta de envio e um template (ou assunto/corpo).",
          },
          title: { en: "Add actions", pt: "Adicione ações" },
        },
        {
          description: {
            en: "Validate and activate. Only active flows run. Use Pause to stop a flow without deleting it.",
            pt: "Valide e ative. Somente fluxos ativos rodam. Use Pausar para interromper sem excluir.",
          },
          title: { en: "Activate", pt: "Ative" },
        },
      ],
      title: { en: "How to build an automation", pt: "Como montar uma automação" },
    },
    {
      bullets: [
        {
          en: "Use View runs to inspect what happened, including errors.",
          pt: "Use Ver execuções para inspecionar o que aconteceu, incluindo erros.",
        },
        {
          en: "Test with a real lead by moving it through the configured stage.",
          pt: "Teste com um lead real movendo-o para a etapa configurada.",
        },
        {
          en: "Email actions use the lead's primary contact email; leads without one are skipped with an error in the run log.",
          pt: "Ações de e-mail usam o e-mail do contato principal do lead; leads sem e-mail são ignorados com erro no log de execução.",
        },
      ],
      title: { en: "Good practices", pt: "Boas práticas" },
    },
  ],
  title: { en: "How automations work", pt: "Como as automações funcionam" },
};

export const emailMarketingGuide: Guide = {
  description: {
    en: "Plan, design, send and measure email campaigns without dealing with deliverability details.",
    pt: "Planeje, crie, envie e mensure campanhas de e-mail sem lidar com detalhes de entregabilidade.",
  },
  limitations: [
    {
      en: "Scheduled sends and the delivery queue are processed by the worker. Without a worker only the first batch of an immediate send is processed.",
      pt: "Envios agendados e a fila de entrega são processados pelo worker. Sem worker, apenas o primeiro lote de um envio imediato é processado.",
    },
    {
      en: "Open and click rates come from tracking pixels/redirects and can be undercounted by privacy tools.",
      pt: "Taxas de abertura e clique vêm de pixels/redirecionamentos e podem ser subestimadas por ferramentas de privacidade.",
    },
  ],
  sections: [
    {
      steps: [
        {
          description: {
            en: "Connect a marketing sender in Settings (or Email Accounts). Without an authorized sender, drafts cannot be created.",
            pt: "Conecte um remetente de marketing em Configurações (ou Contas de e-mail). Sem remetente autorizado, rascunhos não podem ser criados.",
          },
          title: { en: "Set up a sender", pt: "Configure um remetente" },
        },
        {
          description: {
            en: "In New campaign, define the audience: all eligible contacts/leads, specific contacts/leads, tags or pipeline filters. The server calculates eligible and excluded recipients before sending.",
            pt: "Em Nova campanha, defina o público: todos os contatos/leads elegíveis, contatos/leads específicos, tags ou filtros de pipeline. O servidor calcula elegíveis e excluídos antes do envio.",
          },
          title: { en: "Choose the audience", pt: "Escolha o público" },
        },
        {
          description: {
            en: "Start from the Scalyns library, one of your templates or a blank canvas. Edit text, images, buttons and variables in the visual builder (or switch to HTML/plain text).",
            pt: "Comece pela biblioteca Scalyns, por um dos seus templates ou por uma tela em branco. Edite textos, imagens, botões e variáveis no editor visual (ou use HTML/texto simples).",
          },
          title: { en: "Build the email", pt: "Monte o e-mail" },
        },
        {
          description: {
            en: "Set subject, preview text, sender and schedule (or send now). Send test emails to validate. Review blocks sending when required items are missing.",
            pt: "Defina assunto, texto de prévia, remetente e agendamento (ou envie agora). Envie e-mails de teste para validar. A revisão bloqueia o envio quando faltam itens obrigatórios.",
          },
          title: { en: "Configure and review", pt: "Configure e revise" },
        },
        {
          description: {
            en: "Track deliveries, opens, clicks, bounces and unsubscribes per campaign. Use Reports for the aggregate view and the campaign report for recipient timelines.",
            pt: "Acompanhe entregas, aberturas, cliques, bounces e descadastros por campanha. Use Relatórios para a visão agregada e o relatório da campanha para a linha do tempo dos destinatários.",
          },
          title: { en: "Measure results", pt: "Mensure os resultados" },
        },
      ],
      title: { en: "How to run an email campaign", pt: "Como rodar uma campanha de e-mail" },
    },
  ],
  title: { en: "Email Marketing guide", pt: "Guia de Email Marketing" },
};

export const smsMarketingGuide: Guide = {
  description: {
    en: "Send SMS campaigns through your Quo numbers, track delivery, clicks and replies and keep opt-outs compliant.",
    pt: "Envie campanhas SMS pelos seus números do Quo, acompanhe entregas, cliques e respostas e mantenha os descadastros em conformidade.",
  },
  limitations: [
    {
      en: "SMS sending requires a Quo phone channel connected in Integrations.",
      pt: "O envio de SMS exige um canal de telefone do Quo conectado em Integrações.",
    },
    {
      en: "Opt-out replies (STOP/SAIR/PARAR/CANCELAR/UNSUBSCRIBE) are recorded when a campaign report is opened, which triggers reply sync.",
      pt: "Respostas de descadastro (STOP/SAIR/PARAR/CANCELAR/UNSUBSCRIBE) são registradas quando o relatório da campanha é aberto, o que dispara a sincronização de respostas.",
    },
  ],
  sections: [
    {
      steps: [
        {
          description: {
            en: "Connect Quo in Integrations so its phone numbers become available as SMS channels.",
            pt: "Conecte o Quo em Integrações para que os números de telefone fiquem disponíveis como canais de SMS.",
          },
          title: { en: "Connect Quo", pt: "Conecte o Quo" },
        },
        {
          description: {
            en: "In New campaign, choose contacts/leads individually, by tags or pipeline filters — or paste numbers manually. The estimate shows eligible and opted-out recipients.",
            pt: "Em Nova campanha, escolha contatos/leads individualmente, por tags ou filtros de pipeline — ou cole números manualmente. A estimativa mostra elegíveis e descadastrados.",
          },
          title: { en: "Choose the audience", pt: "Escolha o público" },
        },
        {
          description: {
            en: "Pick a channel and write the message (or start from a template). Messages are split into 160/153-character segments; the preview shows the final text.",
            pt: "Escolha um canal e escreva a mensagem (ou comece por um template). Mensagens são divididas em segmentos de 160/153 caracteres; a prévia mostra o texto final.",
          },
          title: { en: "Write the message", pt: "Escreva a mensagem" },
        },
        {
          description: {
            en: "Send immediately or schedule. The worker dispatches scheduled campaigns and drains the queue. Test sends do not count as campaign sends.",
            pt: "Envie imediatamente ou agende. O worker dispara campanhas agendadas e processa a fila. Envios de teste não contam como envio da campanha.",
          },
          title: { en: "Send or schedule", pt: "Envie ou agende" },
        },
        {
          description: {
            en: "Open the campaign report for delivery, click and reply metrics plus per-recipient event timelines.",
            pt: "Abra o relatório da campanha para métricas de entrega, cliques e respostas, além da linha do tempo por destinatário.",
          },
          title: { en: "Track results", pt: "Acompanhe os resultados" },
        },
      ],
      title: { en: "How to run an SMS campaign", pt: "Como rodar uma campanha SMS" },
    },
  ],
  title: { en: "SMS Marketing guide", pt: "Guia de SMS Marketing" },
};

export const integrationsGuide: Guide = {
  description: {
    en: "The Integrations catalog shows what can be connected today, what is already connected and what is planned.",
    pt: "O catálogo de Integrações mostra o que pode ser conectado hoje, o que já está conectado e o que está planejado.",
  },
  limitations: [
    {
      en: "Only implemented connectors accept connections. Coming soon apps are shown for transparency and cannot be configured.",
      pt: "Apenas conectores implementados aceitam conexão. Apps em breve aparecem por transparência e não podem ser configurados.",
    },
  ],
  sections: [
    {
      bullets: [
        {
          en: "Available: ready to configure. Connected: active for this workspace. Setup pending: configuration started but not finished.",
          pt: "Disponível: pronto para configurar. Conectado: ativo neste workspace. Configuração pendente: configuração iniciada mas não concluída.",
        },
        {
          en: "Needs attention / Connection error: the connection requires action. Open the integration to see details and fix it.",
          pt: "Requer atenção / Erro de conexão: a conexão exige ação. Abra a integração para ver detalhes e corrigir.",
        },
        {
          en: "Coming soon: planned integration, not functional yet.",
          pt: "Em breve: integração planejada, ainda não funcional.",
        },
      ],
      title: { en: "Status meanings", pt: "Significados dos status" },
    },
    {
      steps: [
        {
          description: {
            en: "Search or browse by category, then open the app to see what the integration actually does.",
            pt: "Busque ou navegue por categoria, depois abra o app para ver o que a integração realmente faz.",
          },
          title: { en: "Find an app", pt: "Encontre um app" },
        },
        {
          description: {
            en: "Use the Help tab for a step-by-step tutorial with copyable URLs and common problems. Setup follows the real flow of each provider.",
            pt: "Use a aba Ajuda para um tutorial passo a passo com URLs copiáveis e problemas comuns. A configuração segue o fluxo real de cada provedor.",
          },
          title: { en: "Follow the setup tutorial", pt: "Siga o tutorial de configuração" },
        },
        {
          description: {
            en: "Connections can be tested, synced or disconnected at any time. Disconnecting shows the consequences before confirming.",
            pt: "Conexões podem ser testadas, sincronizadas ou desconectadas a qualquer momento. A desconexão mostra as consequências antes de confirmar.",
          },
          title: { en: "Manage the connection", pt: "Gerencie a conexão" },
        },
      ],
      title: { en: "Connecting an app", pt: "Conectando um app" },
    },
  ],
  title: { en: "Integrations guide", pt: "Guia de Integrações" },
};

export const dashboardGuide: Guide = {
  description: {
    en: "Dashboards turn CRM data into decision-making: sales conversion, operations and acquisition visibility, with explainable metrics and exportable reports.",
    pt: "Os painéis transformam os dados do CRM em decisão: conversão de vendas, operação e aquisição, com métricas explicáveis e relatórios exportáveis.",
  },
  limitations: [
    {
      en: "Indicators follow your access scope (self, team or workspace). Values in different currencies are shown separately and never summed.",
      pt: "Os indicadores respeitam seu escopo de acesso (próprio, equipe ou workspace). Valores em moedas diferentes aparecem separados e nunca são somados.",
    },
    {
      en: "Open pipeline and overdue activities are current stock (not period-scoped). Revenue means commercial value of won deals, not invoiced or received money.",
      pt: "Pipeline aberto e atividades em atraso são saldo atual (sem recorte de período). Receita significa valor comercial dos negócios ganhos, não faturamento ou valor recebido.",
    },
  ],
  sections: [
    {
      steps: [
        {
          description: {
            en: "Choose a dashboard at the top or create a new one from a template: sales, operations or minimal.",
            pt: "Escolha um painel no topo ou crie um novo a partir de um modelo: vendas, operação ou mínimo.",
          },
          title: { en: "Pick or create a dashboard", pt: "Escolha ou crie um painel" },
        },
        {
          description: {
            en: "Set the period, pipeline, owner, source and tag filters. The same filters apply to widgets, insights and reports.",
            pt: "Defina período, pipeline, responsável, origem e tags. Os mesmos filtros valem para widgets, pontos de atenção e relatórios.",
          },
          title: { en: "Apply filters", pt: "Aplique filtros" },
        },
        {
          description: {
            en: "Use Customize to add widgets, resize cards and drag them to reorder. Personal dashboards are private; workspace dashboards follow the dashboard permission.",
            pt: "Use Personalizar para adicionar widgets, redimensionar cards e arrastar para reordenar. Painéis pessoais são privados; painéis do workspace seguem a permissão de dashboard.",
          },
          title: { en: "Customize the layout", pt: "Personalize o layout" },
        },
        {
          description: {
            en: "Click a KPI to inspect the underlying data. Generate report exports the current view as PDF (presentation) or Excel (detailed analysis).",
            pt: "Clique em um KPI para conferir os dados de origem. Gerar relatório exporta a visão atual em PDF (apresentação) ou Excel (análise detalhada).",
          },
          title: { en: "Inspect and export", pt: "Confira e exporte" },
        },
      ],
      title: { en: "How to use the dashboard", pt: "Como usar o dashboard" },
    },
    {
      bullets: [
        { en: "Win rate = won deals ÷ all deals closed in the period.", pt: "Taxa de ganho = negócios ganhos ÷ todos os negócios encerrados no período." },
        { en: "Conversion of created leads follows the cohort created in the period.", pt: "Conversão de leads criados acompanha a coorte criada no período." },
        { en: "Average sales cycle uses the closing date minus the creation date of won deals.", pt: "O ciclo médio de vendas usa a data de fechamento menos a data de criação dos negócios ganhos." },
        { en: "Points of attention use verifiable rules such as stale leads, overdue activities and win-rate changes.", pt: "Pontos de atenção usam regras verificáveis como leads parados, atividades em atraso e variação da taxa de ganho." },
      ],
      title: { en: "Metric definitions", pt: "Definições das métricas" },
    },
  ],
  title: { en: "Dashboard guide", pt: "Guia do Dashboard" },
};