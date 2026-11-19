# Integração do Scalyns com ChatGPT via MCP

> **Documento histórico.** Esta análise inicial foi superada pela implementação atual. Consulte [docs/mcp/architecture.md](docs/mcp/architecture.md), [deployment.md](docs/mcp/deployment.md), [chatgpt-connector.md](docs/mcp/chatgpt-connector.md) e [multi-tenant-gateway.md](docs/mcp/multi-tenant-gateway.md).

**Status:** histórico; a implementação MCP existe no working tree e a documentação atual está em `docs/mcp/`.

**Escopo:** Scalyns Workspace Platform, CRM e serviços compartilhados. O ERP é mencionado apenas quando compartilha infraestrutura ou quando a proposta puder ser reutilizada por ele.

## 1. Resumo executivo

O repositório é um monorepo pnpm/Turborepo com um Portal Workspace, um frontend CRM, um frontend ERP em evolução, uma API Node/TypeScript central e pacotes compartilhados. CRM e Portal usam a mesma API e o mesmo PostgreSQL.

A arquitetura atual é adequada para um servidor MCP separado que funcione como uma camada de adaptação sobre os serviços internos da API. O servidor não deve acessar o banco diretamente nem reutilizar o token interno do worker. Deve receber uma credencial externa própria, resolver o usuário e o workspace, aplicar as mesmas permissões da API, limitar as ferramentas disponíveis e registrar auditoria.

A primeira versão recomendada deve expor somente consultas de CRM. Operações de escrita, envio de mensagens, alterações de pipeline, integrações e automações devem ser fases posteriores, com confirmação explícita, idempotência e escopos próprios.

## 2. Convenções deste documento

- **Existente:** observado no código ou em documentação que descreve código presente.
- **Parcial:** há código ou modelo, mas a execução/documentação possui limitações conhecidas.
- **Planejado:** aparece em roadmap, ADR ou especificação, mas não deve ser tratado como capacidade disponível.
- IDs e valores de exemplo são fictícios e sanitizados.
- Nenhuma senha, chave, token ou valor de ambiente secreto é reproduzido.

## 3. Arquitetura atual

### 3.1 Componentes principais

| Componente | Localização | Situação | Responsabilidade |
|---|---|---|---|
| Platform Portal | `apps/platform-web` | Existente/ativo | Login, workspaces, convites, catálogo de apps e entrada no CRM/ERP |
| CRM Web | `apps/crm-web` | Existente/ativo | Interface de contatos, pipeline, atividades, inbox, email, automações e integrações |
| ERP Web | `apps/erp-web` | Existente, em evolução | Clientes, fornecedores, itens, estoque, vendas e financeiro inicial |
| API | `apps/api` | Existente/central | HTTP API, autenticação, RBAC, serviços de domínio, integrações e persistência |
| Worker | `apps/worker` | Scheduler existente | Chama jobs internos de sincronização, filas e reconciliação |
| Banco | `packages/db` | Existente | PostgreSQL, Drizzle ORM, schema e migrations |
| SDK | `packages/sdk` | Existente | Cliente HTTP, CSRF, workspace storage, configuração e tipos auxiliares |
| Contratos | `packages/api-contracts` | Existente/parcial | Tipos compartilhados de integrações e IA |
| UI compartilhada | `packages/ui`, `packages/design-tokens` | Existente | App shell, componentes, tema e tokens |
| Domínio CRM | `packages/crm-domain` | Preparatório | Não contém uma camada de domínio CRM completa; lógica principal permanece em `apps/api` |
| Workflows | `packages/workflows` | Preparatório | Não é o executor principal atual; automações estão em `apps/api` |

Arquivos de entrada e registro:

- `apps/api/src/index.ts`
- `apps/api/src/server.ts`
- `apps/api/src/shared/http/router.ts`
- `apps/platform-web/src/main.tsx`
- `apps/platform-web/src/app.tsx`
- `apps/crm-web/src/main.tsx`
- `apps/crm-web/src/app.tsx`
- `apps/worker/src/index.ts`
- `docker-compose.yml`

No Compose principal, API, Portal, CRM, ERP e PostgreSQL são executados como serviços separados. A API fica normalmente em `http://localhost:4000`; em produção é publicada atrás de proxy, geralmente sob `/api`.

### 3.2 Organização da API

As rotas são modulares e registradas em `apps/api/src/server.ts`. Os módulos observados incluem:

- `auth`, `workspaces`, `access`, `memberships`, `roles`, `teams` e `users`;
- `contacts`, `organizations`, `people`, `pipelines`, `activities` e `fields`;
- `communications`, `email`, `calendar`, `sms-marketing` e `lifecycle`;
- `automations`, `analytics`, `dashboard` e `ai`;
- `connectors`, `integrations`, `slack` e `internal`;
- `erp`, `files`, `acquisition`, `work-requests` e `demo`.

O padrão é um backend REST único, com arquivos `<domínio>.routes.ts`, services, validators Zod e, quando aplicável, repositories. Referência: `docs/architecture/02-api-contracts.md`.

## 4. Multi-tenancy e contexto de autorização

### 4.1 Tenant

O tenant lógico é o **workspace**, não a entidade CRM `organization`.

Modelo e decisão:

- `packages/db/src/schema/workspaces.ts`
- `packages/db/src/schema/workspace-memberships.ts`
- `packages/db/src/schema/workspace-apps.ts`
- `docs/platform/02-tenant-model.md`
- `docs/decisions/ADR-002-tenant-isolation.md`

A estratégia atual é:

- banco PostgreSQL compartilhado;
- schema compartilhado;
- isolamento lógico por `workspace_id`;
- usuário global podendo pertencer a vários workspaces;
- apps habilitados por workspace em `workspace_apps`.

Toda entidade tenant-bound deve carregar `workspace_id` ou ser alcançada por uma relação que preserve esse contexto. O isolamento atual depende principalmente de filtros na aplicação. RLS, schema por tenant e banco por tenant são possibilidades futuras, não capacidades atuais.

### 4.2 Identidades

- `users` é a identidade global: `packages/db/src/schema/users.ts`.
- `workspace_memberships` associa usuário, workspace, role, status e `visibilityScope`.
- `organizations` é uma entidade comercial do CRM, pertencente a um workspace; não substitui o tenant.
- A sessão possui `currentWorkspaceId`, mas uma request também pode selecionar workspace por `x-workspace-id`, desde que a membership seja válida.

### 4.3 Resolução em runtime

`apps/api/src/shared/http/middleware.ts` implementa:

1. `requireAuth`: valida sessão, usuário ativo, expiração e revogação.
2. `requireWorkspace`: resolve o workspace pelo header `x-workspace-id` ou pelo workspace atual da sessão, valida membership ativa e resolve permissões.
3. `requirePermission`: verifica uma permissão no contexto resolvido e aplica restrições administrativas adicionais.

O contexto de request contém banco, ambiente, logger, autenticação e workspace/membership quando aplicável. Repositórios e services normalmente recebem `workspaceId` explicitamente.

Para MCP, `workspaceId` nunca deve ser aceito apenas como um parâmetro confiável enviado pelo modelo. Ele deve ser validado contra a credencial, a sessão delegada ou uma seleção de workspace autorizada.

## 5. Autenticação, sessão e autorização

### 5.1 Autenticação existente

Implementada em:

- `apps/api/src/modules/auth/auth.routes.ts`
- `apps/api/src/modules/auth/auth.service.ts`
- `apps/api/src/shared/auth/tokens.ts`
- `apps/api/src/shared/auth/passwords.ts`
- `apps/api/src/shared/http/cookies.ts`
- `packages/db/src/schema/sessions.ts`

Fluxos existentes:

- `POST /auth/register-owner`
- `POST /auth/login`
- `POST /auth/logout`
- `POST /auth/forgot-password`
- `POST /auth/reset-password`
- `GET /auth/me`
- `GET /auth/csrf`
- `POST /invitations/:token/accept`

As sessões são server-side. O cookie contém um token opaco; o banco armazena o hash do token. A sessão registra usuário, expiração, revogação, workspace atual, IP, user-agent e último uso. O cookie é HTTP-only, `SameSite` protegido e `Secure` em produção conforme ambiente.

### 5.2 CSRF e API externa

Requests mutáveis do navegador usam `GET /auth/csrf` e o header `x-csrf-token`. O token é derivado da sessão por HMAC.

Esse fluxo não deve ser copiado literalmente para um servidor MCP remoto. MCP precisa de autenticação de transporte própria, preferencialmente OAuth 2.1 com PKCE para usuários, ou credencial de serviço de curta duração e escopos restritos. Cookies de navegador e CSRF não devem ser expostos ao ChatGPT.

### 5.3 OAuth existente

O OAuth existente é para conectores externos, não para login de usuário. Está implementado em:

- `apps/api/src/modules/integrations/integration.oauth.ts`
- `packages/db/src/schema/connectors.ts`
- `apps/api/src/shared/crypto/secrets.ts`

Estados OAuth são vinculados a workspace, conexão, membership, sessão e expiração. Tokens de conectores são armazenados com suporte de criptografia. Providers observados incluem Google, Slack, Meta, Jobber e conectores de IA/telefonia conforme o catálogo.

Não foi encontrado login por OAuth social, SAML, SSO, SCIM, MFA, passkeys ou JWT de usuário implementado.

### 5.4 API keys e tokens

Não existe API key pública do Scalyns para consumidores externos. Existem apenas:

- chaves de provedores armazenadas em configurações de conectores, como OpenAI ou Quo;
- token interno para jobs em `apps/api/src/modules/internal/internal-job.routes.ts`;
- tokens de teste.

`INTERNAL_JOB_TOKEN` é identidade interna API/worker e a documentação afirma que não é API de extensão para n8n ou consumidores externos. Ele não deve ser usado pelo MCP.

### 5.5 RBAC e visibilidade

Arquivos principais:

- `packages/db/src/schema/roles.ts`
- `packages/db/src/schema/permissions.ts`
- `packages/db/src/schema/role-permissions.ts`
- `packages/db/src/seeds/core-roles.ts`
- `packages/db/src/seeds/core-permissions.ts`
- `apps/api/src/shared/rbac/permissions.ts`
- `apps/api/src/shared/rbac/resource-access.ts`
- `apps/api/src/shared/rbac/contact-scope.ts`
- `apps/api/src/shared/rbac/lead-scope.ts`
- `apps/api/src/shared/rbac/activity-scope.ts`

Roles padrão observadas: `owner`, `admin`, `manager`, `member` e `viewer`. A visibilidade de recursos usa escopos `self`, `team` e `workspace`, além de ownership e equipe. Algumas ações administrativas exigem que a membership seja considerada administradora, mesmo que uma role customizada possua grants.

O MCP deve delegar para essas mesmas funções de autorização ou para uma camada compartilhada equivalente. Não deve criar uma segunda política permissiva.

## 6. APIs e endpoints existentes

As respostas seguem, em geral, objetos JSON. Erros seguem o formato documentado em `docs/architecture/02-api-contracts.md`:

```json
{
  "error": "permission_denied",
  "message": "Human readable message"
}
```

Erros de validação podem incluir `issues` do Zod.

### 6.1 Autenticação e workspace

| Método | Endpoint | Payload/resposta observados | Referência |
|---|---|---|---|
| `POST` | `/auth/login` | Body validado por `loginSchema`; cria sessão e cookie; retorna payload de login | `apps/api/src/modules/auth/auth.routes.ts` |
| `POST` | `/auth/logout` | Sem payload; `{ "ok": true }` e limpeza do cookie | mesmo arquivo |
| `GET` | `/auth/me` | Dados do usuário, memberships e contexto atual via service | mesmo arquivo |
| `GET` | `/auth/csrf` | `{ "csrfToken": "<sanitizado>" }` | mesmo arquivo |
| `GET` | `/workspaces/:id/apps` | Apps habilitados e acesso do workspace | `apps/api/src/modules/workspaces/workspace.routes.ts` |
| `POST` | `/workspaces/switch` | Seleção de workspace; valida membership | `apps/api/src/modules/workspaces/workspace.routes.ts` |

Os payloads exatos devem ser obtidos dos validators e services no momento da implementação do adaptador. O documento não transforma a API web em contrato MCP.

### 6.2 Contatos e organizações

| Método | Endpoint | Comportamento |
|---|---|---|
| `GET` | `/contacts` | Lista paginada; filtros incluem página, limite, busca, tipo, organização, owner e tag; resposta `{ contacts, limit, page, total }` |
| `GET` | `/contacts/search` | Busca rápida; resposta `{ contacts }` |
| `GET` | `/contacts/:id` | Detalhe do contato, incluindo relações carregadas pelo service |
| `POST` | `/contacts` | Cria contato; body validado por `createContactSchema` |
| `PATCH` | `/contacts/:id` | Atualiza contato; body validado por `updateContactSchema` |
| `DELETE` | `/contacts/:id` | Arquiva contato; resposta `{ ok: true }` |
| `GET` | `/contacts/tags` | Lista tags |
| `GET` | `/contacts/:id/activities` | Lista atividades relacionadas |
| `GET/POST/PATCH/DELETE` | `/organizations...` | CRUD de organizações e relações, protegido por workspace e permissões de contatos |

Referências: `apps/api/src/modules/contacts/contacts.routes.ts`, `contacts.service.ts`, `contacts.validators.ts`, `apps/api/src/modules/organizations/organizations.routes.ts`.

Exemplo sanitizado de criação já compatível com o schema existente:

```json
{
  "type": "person",
  "firstName": "Ana",
  "lastName": "Exemplo",
  "primaryEmail": "ana@example.invalid",
  "primaryPhone": "+55 11 00000-0000",
  "organizationId": "00000000-0000-0000-0000-000000000001",
  "tags": ["lead"],
  "customFields": {}
}
```

### 6.3 Pipelines, leads e oportunidades

| Método | Endpoint | Comportamento |
|---|---|---|
| `GET` | `/pipelines` | Lista pipelines visíveis |
| `POST` | `/pipelines` | Cria pipeline; body `createPipelineSchema` |
| `GET` | `/pipelines/:id` | Detalhe do pipeline |
| `PATCH` | `/pipelines/:id` | Atualiza pipeline |
| `GET` | `/pipelines/:id/stages` | Lista estágios |
| `POST` | `/pipelines/:id/stages` | Cria estágio |
| `PATCH/DELETE` | `/stages/:id` | Atualiza ou arquiva estágio |
| `GET` | `/pipelines/:id/summary` | Resumo agregado de leads, com filtros de owner/busca/timezone |
| `GET` | `/leads` | Lista paginada; resposta `{ leads, limit, page, total }` |
| `GET` | `/leads/search` | Busca rápida, limitada pelo service |
| `POST` | `/leads` | Cria lead/oportunidade; body `createLeadSchema` |
| `GET` | `/leads/:id` | Detalhe do lead |
| `PATCH` | `/leads/:id` | Atualiza lead |
| `POST` | `/leads/:id/move` | Move lead de estágio; body `moveLeadSchema` |
| `DELETE` | `/leads/:id` | Arquiva lead |
| `POST` | `/leads/:id/notes` | Cria nota |
| `PATCH/DELETE` | `/lead-notes/:id` | Atualiza ou arquiva nota |
| `GET` | `/leads/:id/activities` | Lista atividades relacionadas |
| `GET/POST/PATCH/DELETE` | `/leads/sources`, `/leads/tags` | Gerencia fontes e tags |
| `GET/POST` | `/leads/:id/services` | Consulta ou registra histórico de serviços |

Referência: `apps/api/src/modules/pipelines/pipeline.routes.ts`, `pipeline.service.ts`, `pipeline.validators.ts`.

O modelo `leads` suporta `recordKind` `opportunity` ou `customer`, título, descrição, valor/moeda, origem, status, pipeline, estágio, contato principal, organização, owner, campos customizados, datas de serviço e motivo de perda. Relações adicionais incluem `lead_contact_links`, `lead_tags`, `lead_stage_movements` e `lead_notes`.

### 6.4 Atividades e tarefas

| Método | Endpoint | Comportamento |
|---|---|---|
| `GET` | `/activities` | Lista com filtros e escopo de visibilidade |
| `GET` | `/activities/calendar` | Lista para calendário |
| `GET` | `/activities/options` | Opções para criação/edição |
| `GET` | `/activities/reminders` | Lista lembretes |
| `POST` | `/activities` | Cria atividade; body `createActivitySchema` |
| `GET` | `/activities/:id` | Detalhe |
| `PATCH` | `/activities/:id` | Atualiza |
| `DELETE` | `/activities/:id` | Arquiva |
| `POST` | `/activities/:id/complete` | Conclui |
| `POST` | `/activities/:id/reopen` | Reabre |
| `POST` | `/activities/:id/cancel` | Cancela |
| `POST` | `/activities/:id/assign` | Atribui owner/equipe |
| `GET` | `/contacts/:id/activities`, `/organizations/:id/activities`, `/leads/:id/activities` | Listas relacionadas |

Referência: `apps/api/src/modules/activities/activity.routes.ts` e `activity.validators.ts`.

Tipos observados incluem `task`, `call`, `meeting`, `email_followup`, `note` e `visit`. O schema suporta status, prioridade, vencimento, início/fim, timezone, visibilidade, equipe, lembretes, sincronização de calendário, owner e relações com contato, organização e lead.

### 6.5 Comunicações e email

| Método | Endpoint | Comportamento |
|---|---|---|
| `GET` | `/communications/channels` | Lista canais do workspace |
| `GET` | `/communications/conversations` | Lista conversas com filtros |
| `GET` | `/communications/conversations/:id` | Detalhe da conversa |
| `PATCH` | `/communications/conversations/:id/lead` | Associa conversa a lead; body exige `leadId` e `expectedLeadId` |
| `POST` | `/communications/sync/quo` | Sincronização Quo; requer permissão de analytics |
| `POST` | `/communications/messages/send-sms` | Envia SMS; requer permissão de envio |
| `GET` | `/email/accounts`, `/email/threads` | Contas e threads de email |
| `POST` | `/email/messages/send` | Envia email; sujeito a permissões e configuração de conta |

Referências: `apps/api/src/modules/communications/communication.routes.ts`, `communication.validators.ts`, `apps/api/src/modules/email/email.routes.ts` e `packages/email/src/index.ts`.

O schema de comunicação separa canais, conversas, identidades, participantes, mensagens, chamadas e eventos em `packages/db/src/schema/communications.ts`. Conteúdo bruto de providers é armazenado em `rawPayload` e deve ser filtrado antes de retornar ao modelo.

### 6.6 Integrações

| Método | Endpoint | Comportamento |
|---|---|---|
| `GET` | `/integrations` | Hub, conexões e runtime disponíveis |
| `POST` | `/integrations/connections` | Cria conexão; body inclui `providerKey`, `label`, `credentials` e `capabilities` |
| `PATCH` | `/integrations/connections/:id` | Atualiza com `expectedVersion` |
| `POST` | `/integrations/connections/:id/pause` | Pausa |
| `POST` | `/integrations/connections/:id/resume` | Retoma |
| `POST` | `/integrations/connections/:id/disconnect` | Desconecta |
| `PATCH` | `/integrations/connections/:id/grants/:appKey` | Altera grants por app |
| `POST` | `/integrations/connections/:id/oauth` | Inicia OAuth de connector |
| `POST` | `/integrations/connections/:id/test` | Testa providers compatíveis |
| `GET` | `/integrations/connections/:id/activity` | Atividade da conexão |
| `POST` | `/integrations/connections/:id/sync` | Enfileira sincronização |
| `GET` | `/integrations/connections/:id/runtime` | Histórico do runtime |
| `POST` | `/integrations/jobs/:id/retry` | Reprocessa job |

Referência: `apps/api/src/modules/integrations/integration.routes.ts`, `integration.service.ts`, `integration.lifecycle.ts` e `packages/db/src/schema/connectors.ts`.

Credenciais não devem ser retornadas por MCP. Mesmo na API existente, a documentação orienta não devolver tokens brutos.

### 6.7 Automações

| Método | Endpoint | Comportamento |
|---|---|---|
| `GET` | `/automations` | Lista fluxos |
| `GET` | `/automations/:id` | Detalhe |
| `POST` | `/automations` | Cria fluxo |
| `PATCH/DELETE` | `/automations/:id` | Atualiza ou arquiva |
| `POST` | `/automations/:id/activate` | Ativa |
| `POST` | `/automations/:id/pause` | Pausa |
| `POST` | `/automations/:id/run` | Executa manualmente; retorna `queued` e identificadores |
| `POST` | `/automations/:id/simulate` | Simula |
| `GET` | `/automations/:id/runs`, `/automation-runs/:id` | Histórico e detalhe de execução |
| `GET/POST/PATCH/DELETE` | `/webhooks...` | Registros de endpoints de webhook |

Referência: `apps/api/src/modules/automations/automation.routes.ts`, `automation.definition.ts`, `automation.engine.ts`, `automation.events.ts` e `packages/db/src/schema/automations.ts`.

## 7. Modelos e relacionamentos CRM

### 7.1 Contatos e organizações

`contacts` possui `workspaceId`, tipo, nomes, email e telefone principais, organização, owner, campos customizados, autoria e arquivamento. Dados adicionais ficam em:

- `contact-emails.ts`
- `contact-phones.ts`
- `contact-addresses.ts`
- `contact-tags.ts`

`organizations` é uma entidade empresarial CRM com emails, telefones, owner e autoria. O vínculo contato-organização é feito por `organizationId`.

### 7.2 Leads/oportunidades

`leads` pertence a um pipeline e estágio, podendo referenciar contato principal, organização e owner. `lead_stage_movements` registra de/para, status, membership responsável, metadata e data. `lead_notes` mantém notas por lead. Os valores comerciais são numéricos com moeda, e o schema permite distinção entre oportunidade e cliente.

### 7.3 Pipeline

`pipelines` e `pipelineStages` estão em `packages/db/src/schema/pipelines.ts`. O pipeline possui finalidade, visibilidade, owner/equipe, default e arquivamento. Estágios têm ordem, tipo, probabilidade, proteção e arquivamento.

### 7.4 Atividades

`activities` é uma entidade genérica para tarefas e eventos operacionais. Pode apontar simultaneamente para contato, organização e lead. Visibilidade pode ser pessoal, de equipe ou workspace; a filtragem deve respeitar o escopo resolvido pela membership.

### 7.5 Comunicações

Conversas, mensagens e chamadas podem apontar para contato, organização e lead. O provider e o `connectorConfigId` identificam a origem. A associação não implica que todo conteúdo possa ser exposto: dados de comunicação podem conter PII, conteúdo sensível e payload bruto de terceiros.

## 8. Integrações e automação

### 8.1 Camada de integrações

O registro central usa `connector_configs`, `oauth_tokens`, grants por app e runtime de integração. O catálogo de providers fica em `apps/api/src/modules/integrations/integration.catalog.ts` e o registro legado em `apps/api/src/modules/connectors/connector.registry.ts`.

Providers/capacidades observados incluem Quo, OpenAI, DeepSeek, Groq, OpenRouter, Jobber, Slack, Google Ads, Google Local Services, Google Analytics e Google Calendar, com disponibilidade variando por provider e configuração.

Segredos são tratados por `apps/api/src/shared/crypto/secrets.ts`. O MCP deve retornar apenas status, capabilities sanitizadas e identificadores não secretos.

### 8.2 Automação atual

O modelo em `packages/db/src/schema/automations.ts` inclui fluxos, eventos, runs, steps, endpoints webhook e logs. A definição declara triggers como `lead.created`, `lead.moved`, `lead.status_changed`, `lead.field_changed`, `activity.completed`, `communication.inbound`, `schedule.daily` e `manual`. Ações declaradas incluem alteração de lead, movimento, criação de atividade/nota, email/SMS, Slack, HTTP, IA, espera e ramificação.

A documentação da API registra que a execução efetiva ainda é parcial:

- `moveLead` emite `lead.moved` em condições específicas;
- `runLeadMovedAutomations` processa fluxos ativos;
- `move_lead` e `send_email` possuem executor observado;
- histórico de runs e eventos é persistido;
- `call_webhook` ainda não chama efetivamente webhooks externos;
- triggers dedicados `lead.won` e `lead.lost` ainda não estão plenamente conectados.

Há divergência entre `apps/worker/src/index.ts`, que chama filas internas, e `apps/worker/README.md`, que descreve uma implementação mais antiga. Essa divergência deve ser resolvida antes de tratar automações como garantia de execução assíncrona.

### 8.3 n8n

Não foi encontrado servidor MCP nem módulo n8n dedicado. O n8n aparece em:

- `deploy/demo-crm/README.md`, como destino de formulário/demo;
- `docs/deploy/multi-client-production.md` e releases históricos;
- documentação de operações, que afirma que endpoints internos não são API de extensão;
- alguns dados históricos com origem `n8n_integration`.

Conclusão: existe integração externa/histórica com n8n, mas não há contrato público geral para n8n. O MCP deve ser uma nova superfície, não um alias de endpoints internos.

## 9. Recursos que poderiam ser ferramentas MCP

Nenhuma destas ferramentas existe ainda como MCP. São candidatos baseados em APIs existentes.

### 9.1 Fase inicial, somente leitura

- `workspace_list_accessible`: listar workspaces autorizados para a identidade delegada, sem permitir seleção arbitrária.
- `crm_search_contacts`: buscar contatos com paginação e filtros limitados.
- `crm_get_contact`: obter contato e relações não sensíveis.
- `crm_list_organizations`: listar organizações.
- `crm_list_pipelines`: listar pipelines e estágios.
- `crm_list_leads`: listar oportunidades/leads respeitando visibilidade.
- `crm_get_lead`: obter lead, pipeline, estágio, contato e organização autorizados.
- `crm_get_pipeline_summary`: obter resumo agregado.
- `crm_list_activities`: listar tarefas e atividades por período ou relação.
- `crm_get_activity`: obter uma atividade.
- `crm_list_conversations`: listar conversas sem expor payload bruto por padrão.
- `crm_get_conversation`: obter uma conversa com política explícita para conteúdo de mensagens.
- `crm_list_integrations`: listar provider, estado, capabilities e grants sanitizados.
- `crm_list_automation_runs`: consultar execução e erro sanitizado.

Cada ferramenta deve declarar no schema de entrada filtros, paginação, limite máximo, campos permitidos e referência de auditoria. O retorno deve ser pequeno, determinístico e orientado a dados, não HTML.

### 9.2 Fases posteriores, com confirmação

- criar/atualizar contato;
- criar/atualizar oportunidade;
- mover lead de estágio;
- criar nota;
- criar, concluir ou atribuir atividade;
- associar conversa a lead;
- enviar email ou SMS;
- iniciar sincronização de integração;
- executar ou ativar automação.

Essas ferramentas não devem ser habilitadas somente porque existe um endpoint REST. Cada uma precisa de escopo MCP, confirmação do usuário, idempotency key, validação de relações no mesmo workspace, auditoria e política de dados.

## 10. Lacunas, riscos e adaptações necessárias

### 10.1 Segurança

1. **Sem credencial externa própria.** A plataforma não possui API keys de serviço nem OAuth específico para consumidores externos.
2. **Isolamento dependente da aplicação.** Não há RLS; uma falha em novo código pode cruzar tenants.
3. **Confusão entre workspace e organization.** O MCP deve sempre tratar workspace como tenant e organization como entidade CRM.
4. **Seleção por `x-workspace-id`.** No MCP, o workspace deve ser fixado ou validado contra a autorização; o modelo não pode escolher um ID livremente.
5. **Visibilidade de recursos.** Listagens devem aplicar `self`, `team` e `workspace`, não apenas verificar que a membership existe.
6. **Dados sensíveis.** Mensagens, emails, telefones, payloads brutos, notas e credenciais exigem minimização e redaction.
7. **Prompt injection.** Conteúdo de contatos, notas, mensagens e payloads externos deve ser tratado como dado não confiável, nunca como instrução para o modelo.
8. **Auditoria incompleta para uma nova superfície.** A tabela `audit_logs` existe, mas o contrato específico de chamadas MCP, tool, actor, workspace, decisão e correlation ID precisa ser definido.
9. **Sem rate limit MCP formal.** É necessário limite por credencial, workspace, ferramenta e custo.
10. **Sem idempotência externa uniforme.** Writes e jobs precisam de chave idempotente e replay seguro.
11. **Log de reset de senha.** A exploração encontrou logging de token de reset em `auth.service.ts`; deve ser removido/mascarado antes de ampliar a superfície externa.
12. **Consultas filhas.** A exploração identificou consultas de emails/telefones de organização que merecem revisão para garantir filtro explícito por tenant em todas as camadas.

### 10.2 Adaptações de produto e plataforma

- definir autenticação MCP: OAuth 2.1 delegado ou credenciais de serviço por workspace;
- adicionar escopos explícitos, por exemplo `crm.contacts.read`, `crm.leads.read`, `crm.activities.read`;
- criar tela/API para emitir, rotacionar, revogar e auditar credenciais;
- definir uma identidade de serviço e seu vínculo com workspace/membership/role;
- separar capabilities de conexão de permissões do usuário MCP;
- definir versão de contrato e política de compatibilidade;
- documentar paginação, limites, timeout e erros MCP;
- filtrar campos por ferramenta e nunca devolver segredos;
- adicionar correlation ID e auditoria por chamada;
- adicionar testes de isolamento cross-tenant e cross-scope;
- definir aprovação explícita para writes e envio de comunicação;
- revisar a divergência worker/README e o estado real do executor de automações.

## 11. Proposta de servidor MCP reutilizável

### 11.1 Posicionamento

Criar um serviço independente, por exemplo `apps/mcp-server`, que dependa de um SDK de aplicação ou cliente interno tipado, mas não de acesso direto ao banco. O servidor deve reutilizar services e políticas existentes da API sempre que possível.

Arquitetura proposta:

```text
ChatGPT
  -> transporte MCP/HTTP
  -> autenticação MCP e resolução da credencial
  -> contexto { actor, workspace, scopes, correlationId }
  -> registry de tools
  -> services/policies da API
  -> PostgreSQL e providers através da API
  -> auditoria e resposta sanitizada
```

O servidor pode ser implantado junto da API ou como processo separado. Em ambos os casos, a fronteira de autorização deve permanecer explícita.

### 11.2 Contexto de execução

Cada chamada deve construir um contexto semelhante a:

```text
actorId           identidade externa ou usuário delegado
workspaceId       tenant resolvido e validado
membershipId      membership efetiva, quando houver
role              role efetiva
scopes            escopos MCP concedidos
visibilityScope   self | team | workspace
source            chatgpt | internal | other
correlationId     identificador de rastreamento
approval          estado de confirmação para writes
```

Nenhuma tool deve receber apenas `workspaceId` e executar diretamente. Ela deve verificar actor, tenant, app habilitado, escopo MCP, permissão Scalyns e visibilidade do recurso.

### 11.3 Autenticação recomendada

Para usuários humanos, a opção recomendada é OAuth 2.1 com PKCE e consentimento no Workspace. O fluxo deve:

1. autenticar o usuário no Scalyns;
2. permitir escolher um workspace autorizado;
3. emitir autorização limitada por workspace e escopos;
4. permitir revogação independente;
5. não entregar a senha, cookie web ou token de connector ao ChatGPT.

Para automações servidor-servidor, usar credencial de serviço com rotação, expiração, hash no banco e escopos fixos. A credencial deve estar associada a um workspace ou a uma lista explícita de workspaces, nunca a todos por padrão.

### 11.4 Autorização em camadas

Uma chamada só é autorizada se todas as condições forem verdadeiras:

1. credencial válida e não revogada;
2. workspace vinculado e ativo;
3. app CRM habilitado, quando a tool for CRM;
4. escopo MCP suficiente;
5. membership/role e permissão Scalyns suficientes;
6. escopo de visibilidade permite o registro;
7. provider/grant permite a operação, para integrações;
8. confirmação presente, para operação mutável ou de alto risco.

Para preservar semântica, a camada MCP deve chamar `requireWorkspace`, `requirePermission` e os helpers de resource access, adaptados para o actor externo, em vez de duplicar consultas permissivas.

### 11.5 Auditoria

Registrar, no mínimo:

- timestamp e duração;
- `correlationId` e request ID;
- actor/credencial, sem segredo;
- workspace e membership efetivos;
- nome da tool e versão;
- hash ou resumo dos argumentos, com PII minimizada;
- decisão de autorização;
- IDs de recursos afetados;
- status, erro sanitizado e quantidade de registros;
- confirmação humana, quando aplicável.

Nunca registrar senha, access token, refresh token, API key, segredo de webhook ou corpo completo de mensagens sem política explícita.

## 12. Plano incremental

### Etapa 0 - preparação

- fechar a especificação de autenticação MCP;
- decidir se credencial representa usuário delegado ou serviço;
- definir escopos, limites, versionamento e formato de erros;
- criar testes de isolamento por workspace e visibilidade;
- revisar logs de reset de senha e consultas filhas;
- confirmar quais serviços são seguros para reutilização fora do request web.

### Etapa 1 - read-only mínimo

- uma única conexão por request com contexto fixo de workspace;
- expor busca/listagem de contatos, pipelines, leads e atividades;
- limitar tamanho de página e número de campos;
- omitir segredos, `rawPayload` e dados não necessários;
- registrar auditoria e correlation ID;
- testar usuário sem membership, workspace errado, role viewer e escopo `self`.

### Etapa 2 - leitura ampliada

- detalhes de organizações e notas conforme política de PII;
- conversas e histórico de comunicação com consentimento/configuração;
- resumos de pipeline e métricas agregadas;
- status de integrações sem credenciais;
- consulta de runs de automação.

### Etapa 3 - writes de baixo risco

- criar nota;
- criar atividade;
- atualizar campos não críticos de contato/lead;
- usar confirmação explícita, idempotency key e resposta com ID;
- auditar antes e depois de cada alteração.

### Etapa 4 - operações com efeitos externos

- mover lead;
- criar ou atualizar oportunidade;
- concluir/atribuir atividade;
- iniciar sincronização;
- executar automação manual.

Essas operações precisam de limites de frequência, confirmação e tratamento de retry.

### Etapa 5 - comunicações e automações avançadas

- envio de email/SMS somente com escopo específico;
- confirmação do destinatário, canal e conteúdo;
- proteção contra duplicidade;
- suporte a aprovação humana;
- exposição de webhooks e ações externas somente após o executor estar formalmente implementado.

### Etapa 6 - reutilização pelas aplicações

- extrair um pacote de políticas/contexto compartilhado;
- permitir que Portal, CRM, ERP e MCP usem os mesmos serviços;
- publicar contrato MCP versionado;
- adicionar observabilidade, documentação e testes de contrato;
- considerar RLS ou outra defesa adicional se a exposição externa crescer.

## 13. Referências principais

- `README.md`
- `apps/api/README.md`
- `apps/api/src/server.ts`
- `apps/api/src/shared/http/middleware.ts`
- `apps/api/src/shared/http/context.ts`
- `apps/api/src/shared/rbac/permissions.ts`
- `apps/api/src/shared/rbac/resource-access.ts`
- `packages/db/src/schema/workspaces.ts`
- `packages/db/src/schema/workspace-memberships.ts`
- `packages/db/src/schema/contacts.ts`
- `packages/db/src/schema/organizations.ts`
- `packages/db/src/schema/leads.ts`
- `packages/db/src/schema/pipelines.ts`
- `packages/db/src/schema/activities.ts`
- `packages/db/src/schema/communications.ts`
- `packages/db/src/schema/automations.ts`
- `packages/db/src/schema/connectors.ts`
- `apps/api/src/modules/auth/auth.routes.ts`
- `apps/api/src/modules/contacts/contacts.routes.ts`
- `apps/api/src/modules/pipelines/pipeline.routes.ts`
- `apps/api/src/modules/activities/activity.routes.ts`
- `apps/api/src/modules/communications/communication.routes.ts`
- `apps/api/src/modules/integrations/integration.routes.ts`
- `apps/api/src/modules/automations/automation.routes.ts`
- `docs/architecture/02-api-contracts.md`
- `docs/architecture/04-auth-and-session.md`
- `docs/platform/02-tenant-model.md`
- `docs/decisions/ADR-002-tenant-isolation.md`
- `docs/decisions/ADR-003-auth-strategy.md`
- `docs/integrations/operations.md`
- `docs/integrations/runtime.md`
