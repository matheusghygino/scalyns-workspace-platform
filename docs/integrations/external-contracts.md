# Contratos externos e homologação

Consulta pública realizada em **28/10/2026**, durante a auditoria. Documentação consultada não comprova concessão de acesso, plano ou funcionamento em uma conta específica. Antes de ampliar um conector, conferir novamente a versão fixada e registrar o resultado do teste autorizado.

## Quo

- Índice oficial: <https://www.quo.com/docs/llms.txt>
- Versão por data: <https://www.quo.com/docs/2026-03-30/versioning.md>
- Chamada: <https://www.quo.com/docs/2026-03-30/calls/get-a-call-by-id.md>
- Assinatura: <https://www.quo.com/docs/2026-03-30/webhooks-signature-validation.md>
- API legada: <https://www.quo.com/docs/mdx/api-reference/authentication.md>

O conector usa `/v1`, com chave no header `Authorization`. A documentação informa que v1 permanece suportada. A geração `2026-03-30` usa rotas sem `/v1` e header obrigatório `Quo-Api-Version`. Não misturar payloads, paginação ou assinaturas de gerações diferentes.

O contrato novo descreve `answeredBy`, `initiatedBy`, `forwardedFrom`, `forwardedTo`, `aiHandled` e `callRoute`. `phone-menu` identifica passagem por menu, **não a tecla nem Sales**. Webhooks novos: `webhook-id`, `webhook-timestamp`, `webhook-signature`; HMAC-SHA256 dos bytes brutos com identificador e timestamp, chave `whsec_` em base64. Acesso a transcrição/resumo/gravação depende de capacidades reais e autorização.

Pendente: amostras anonimizadas da conta, seleção/encaminhamento de menu, desfecho de chamadas e capabilities de cada número. Nenhuma chamada ou mensagem real foi enviada.

## Jobber

- <https://developer.getjobber.com/docs/>
- <https://developer.getjobber.com/docs/changelog/>
- <https://developer.getjobber.com/docs/using_jobbers_api/setting_up_webhooks/>
- <https://developer.getjobber.com/docs/building_your_app/app_authorization/>
- <https://developer.getjobber.com/docs/building_your_app/refresh_token_rotation/>

Código atual fixa GraphQL `2025-04-16`, listado como ativo na página consultada. OAuth authorization-code e tokens de acesso com validade documentada de 60 minutos; renovação exige rotação correta. Scopes são definidos no app e limitam dados/webhooks.

API em `POST https://api.getjobber.com/api/graphql`, headers Bearer e `X-JOBBER-GRAPHQL-VERSION`. Limite documentado por custo de consulta e requisições; usar os dados `extensions.cost` da resposta.

Webhooks: ACK em até um segundo, entrega pelo menos uma vez, assinatura `X-Jobber-Hmac-SHA256` com segredo OAuth sobre o corpo bruto. Payload contém conta, item, tópico e ocorrência; não traz o objeto completo. Apps antigos podem usar `occuredAt` e content-type diferente. Tópicos exatos dependem de `WebHookTopicEnum` da versão. `APP_DISCONNECT` é requisito para apps publicados.

Quote possui campos documentados como status, `sentAt`, `transitionedAt`, valores, cliente, propriedade, request e jobs. Ainda é necessária introspecção/consulta autorizada na versão fixada para enums, moeda e datas de decisão. Um orçamento criado não comprova envio.

Integrações privadas: documentação consultada informa revisão ao conectar mais de cinco contas pagantes. Não contornar aprovação/distribuição.

## Google Ads / Local Services Ads

- <https://developers.google.com/google-ads/api/docs/campaigns/local-service-campaigns>
- <https://developers.google.com/google-ads/api/docs/sunset-dates>
- <https://developers.google.com/google-ads/api/fields/v26/local_services_lead>
- <https://developers.google.com/google-ads/api/fields/v26/local_services_lead_conversation>
- Protos oficiais: <https://github.com/googleapis/googleapis/tree/master/google/ads/googleads/v26/resources>

A tabela consultada apresenta v26, publicada em 14/10/2026, como mais recente. O código atual fixa v19: atualizar com regressão das métricas, sem presumir compatibilidade. OAuth Ads usa escopo `https://www.googleapis.com/auth/adwords`; developer token, projeto, conta cliente e eventual manager devem estar autorizados. O acesso da JSM não foi consultado.

Recursos de leitura confirmados: `local_services_lead` e `local_services_lead_conversation`. Campos documentados incluem tipo, categoria/serviço, contato disponível, status, data de criação, cobrança e crédito; conversas incluem canal, participante, data e detalhes disponíveis de mensagem/chamada. Datas sem offset estão no fuso da conta anunciante.

Telefone pode ser real **ou de rastreamento**, com extensão necessária. Desde v25 o contrato documenta retirada de e-mail do contato. `WIPED_OUT` pode ter contato nulo; políticas de exclusão precisam remover cópias derivadas conforme exigível. Gravação requer acesso à conta e não deve virar URL pública da Scalyns. Não há webhook LSA verificado nesta auditoria: implementar polling/reconciliação, não scraping.

## Inteligência artificial

- OpenAI: <https://platform.openai.com/docs/guides/structured-outputs> — Responses e JSON Schema estruturado; compatibilidade por modelo, recusa/truncamento tratados separadamente.
- Anthropic: <https://platform.claude.com/docs/en/build-with-claude/structured-outputs> — Messages, `output_config.format`, header de versão; subconjunto de schema próprio.
- Gemini SDK: <https://googleapis.github.io/js-genai/release_docs/index.html> e <https://googleapis.github.io/js-genai/release_docs/interfaces/types.GenerateContentConfig.html> — documentação consultada referencia SDK `2.31.0`, `responseJsonSchema`/`responseMimeType`, limites próprios. Abortar no cliente não garante cancelamento/custo no fornecedor; continuação automática pode fazer mais de uma chamada.

O guia em `ai.google.dev/gemini-api/docs/structured-output` apresentou timeout/erro de transporte; o SDK oficial foi acessível. Fixar versões de SDK compatíveis com Node/TypeScript/Zod do monorepo e homologar modelos por tarefa. Não há preços homologados, adaptadores disponíveis, créditos ou faturamento administrado neste incremento. Credenciais BYOK são contratadas na API do fornecedor; assinatura do chat não comprova cobertura de API.
# Incremento Quo + OpenAI — consulta em 28/10/2026

- Quo v1 (contrato preservado): `GET /v1/call-transcripts/{id}` retorna `data.callId`, `status` (`absent`, `in-progress`, `completed`, `failed`) e `dialogue` nulo ou segmentos com `content`, `start`, `end`, `identifier`, `userId`. `GET /v1/call-summaries/{callId}` retorna `status`, `summary`/`nextSteps` nulos ou arrays de strings. Usar apenas conteúdo `completed`, validar callId; ausente não significa conversa vazia. Ambos dependem de Business/Scale conforme documentação, sem comprovar acesso na conta instalada.
  - https://www.quo.com/docs/mdx/api-reference/calls/get-a-transcription-for-a-call.md
  - https://www.quo.com/docs/mdx/api-reference/calls/get-a-summary-for-a-call.md
- OpenAI Responses: `POST https://api.openai.com/v1/responses`, Bearer BYOK, `store:false`, JSON Schema estrito em `text.format`, sem ferramentas. Snapshot selecionado para contrato local: `gpt-5.4-mini-2026-03-17`, documentado com Responses e structured outputs. Teste de credencial usa `GET /v1/models/{id}` e não gera inferência; não comprova toda a disponibilidade de inferência da conta.
  - https://developers.openai.com/api/docs/models/gpt-5.4-mini
  - https://developers.openai.com/api/reference/resources/responses/methods/create
  - https://developers.openai.com/api/docs/guides/structured-outputs
- Preço público consultado: USD/1M tokens, input 0,75; cached input 0,075; output 4,50. Versão de estimativa `openai-public-2026-10-28`, processamento padrão (sem residência regional/tools). Estimativa não é fatura. Uso ausente/resultado incerto conserva reserva e custo desconhecido; modelos/preços não consultados não são anunciados.
- Esta consulta valida o contrato documental; testes locais usarão transportes sintéticos. Homologação em contas reais continua pendente.
