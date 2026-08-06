# Current CRM Implementation

> Last updated: 2026-07-12

## Overview

O estado atual entrega um CRM operacional inicial separado do Platform Portal.

- Platform Portal: `apps/platform-web`
- CRM App: `apps/crm-web`
- API modular única: `apps/api`
- Banco: PostgreSQL via Drizzle ORM

## Platform Portal

Funciona como shell global da plataforma.

Inclui:

- register owner
- login/logout
- workspace selection
- workspace create/edit/delete
- app launcher
- abertura do CRM com `workspaceId`

Não contém telas operacionais do CRM.

## CRM App

O CRM roda em app independente com layout próprio.

Páginas atuais:

- Dashboard: implementada com widgets e datasets de analytics
- Contacts: implementada
- Pipeline: implementada
- Activities: implementada com lista, calendário, tarefas, filtros e CRUD
- Automations: implementada com lista e builder visual inicial
- Connectors: implementada para gestão de conectores/datasets externos, com framework OAuth e integração inicial Google Analytics/Ads em evolução
- Email: página e estrutura inicial implementadas
- People: página e módulo inicial implementados
- Settings: implementada para workspace, usuários, times, roles, visibilidade, pipelines, campos customizados e ponteiros de integrações

## Contacts

Funcionalidades atuais:

- listar pessoas
- listar organizações
- importar pessoas/contatos via CSV
- exportar pessoas/contatos via CSV
- criar/editar/deletar pessoas
- criar/editar/deletar organizações
- múltiplos emails e telefones
- endereço principal
- tags de contato
- custom fields
- busca/seleção de organização ao criar pessoa
- criação inline de organização

Regras de UI:

- pessoa é exibida por `firstName + lastName`
- `fullName` não deve aparecer como campo separado
- ação destrutiva visível é `Delete`

Formato CSV de contatos:

```txt
type,first_name,last_name,full_name,email,phone,organization_id,tags,street,city,state,country,postal_code,custom_fields
```

Observações:

- Import é enviado como JSON `{ csv }` para evitar multipart nesta fase.
- `tags` usa separador `;` ou `|`.
- `custom_fields` aceita JSON object serializado.

## Pipeline

Funcionalidades atuais:

- listagem/gestão de pipelines como tela inicial
- criar/editar/deletar pipelines
- pipeline padrão protegido contra delete
- pipeline aberto persistido por workspace no `localStorage`
- botão `All pipelines` volta para a gestão e limpa o pipeline persistido
- Kanban
- Lista
- drag-and-drop no Kanban
- abrir card clicando no card inteiro
- delete de card/lead
- importar leads/cards via CSV no pipeline aberto
- exportar pipeline aberto via CSV

Formato CSV de pipeline/leads:

```txt
title,stage,status,value,currency,source,description,lost_reason,owner,contact_id,contact_name,contact_first_name,contact_last_name,contact_email,contact_phone,organization_id,organization_name,tags,custom_fields,created_at,updated_at,closed_at
```

Observações:

- Import faz match de `stage` pelo nome da coluna/stage do pipeline atual.
- Para migrações de outros CRMs, `column` também é aceito como alias de `stage`.
- O import pode buscar/criar contato automaticamente usando email, nome e telefone quando `contact_id` não vier.
- `tags` usa separador `;` ou `|`.
- `custom_fields` aceita JSON object serializado.

## Pipeline Create/Edit

Tela guiada por seções:

- informações básicas
- estágios
- campos do card

Permite configurar:

- nome, descrição, cor, ícone e default
- estágios com nome, ordem, cor, probabilidade e tipo
- campos do card por pipeline/stage

## Activities

Funcionalidades atuais:

- lista de atividades pendentes e concluídas
- visualização mensal/semanal em calendário
- criar/editar/deletar atividades
- concluir e reabrir atividades
- tipos de atividade e prioridades
- filtros por tipo, owner, status, overdue, prioridade, data, contato, organização e lead
- painel lateral de tarefas abertas
- vínculos com contatos, organizações e leads

## Dashboard

Funcionalidades atuais:

- dashboard baseado em widgets
- datasets internos e externos via analytics
- filtros por período, owner, pipeline, estágio, origem e tags
- widgets de KPI, linha, barras, donut e tabela
- adicionar, editar, remover e resetar widgets
- auto-refresh periódico

## Automations

Funcionalidades atuais:

- listagem de workflows
- criar, editar, duplicar, pausar/ativar e deletar workflows
- builder visual com canvas, pan/zoom, nós e conexões
- catálogo inicial de triggers, ações, condições e waits
- inspector com dados reais de pipelines, stages, activity types, memberships e tags
- execução MVP para `lead.moved -> move_lead` e `lead.moved -> send_email`
- registro em `automation_runs` e `automation_event_logs`

Realidade técnica atual:

- Fluxos são salvos em `automation_flows`.
- O builder visual salva o grafo em `triggerConfig.graph`.
- A execução síncrona acontece em `runLeadMovedAutomations`, chamada por `moveLead` em `pipeline.service.ts`.
- O executor percorre os nós conectados a partir do trigger compatível.
- O trigger `lead.moved` só é disparado hoje quando o lead é movido para uma stage cujo status continua `open`.
- A UI já lista `call_webhook`, mas o backend ainda não executa essa ação.
- Triggers `lead.won` e `lead.lost` aparecem no catálogo, mas ainda não possuem dispatcher dedicado no backend.

## Connectors

Funcionalidades atuais:

- catálogo/listagem de conectores
- conexão e sincronização de fontes externas suportadas
- framework de conectores com OAuth e sync
- suporte inicial a Google Analytics e Google Ads em evolução

Realidade técnica atual:

- Definições ficam em `apps/api/src/modules/connectors/connector.registry.ts`.
- Configurações por workspace ficam em `connector_configs`.
- Tokens OAuth ficam em `oauth_tokens`.
- OAuth atual cobre providers `google`, `meta` e `slack`.
- Slack foi adicionado como connector operacional para criar leads inbound e notificar eventos outbound.
- Slack possui painel de setup conectado com dropdowns de canais, pipelines, stages, owner e botao de teste de notificacao.
- Sync atual cobre Google Ads, Google Analytics e um placeholder CSV/JSON.
- Novos conectores com tokens sensíveis devem usar `encryptSecret`/`decryptSecret` de `apps/api/src/shared/crypto/secrets.ts`.

## Settings

Funcionalidades atuais:

- atualizar nome e slug do workspace
- convidar usuários
- listar e atualizar memberships
- alterar role, status e visibilidade de usuários
- criar times e adicionar membros
- listar roles e permissions
- listar pipelines
- criar campos customizados para contact, organization e lead
- informar que conectores e automações ficam em telas dedicadas

## API And Workspace Model

O CRM depende da API modular em `apps/api`.

Padrões importantes:

- Auth por cookies de sessão.
- CSRF em mutations via `GET /auth/csrf` e header `x-csrf-token`.
- Workspace atual por sessão e header `x-workspace-id`.
- Isolamento por `workspaceId` em serviços/repositórios.
- RBAC via `requirePermission` e helpers de escopo para leads, contacts, activities e analytics.
- Validação de payload com Zod validators por módulo.

Rotas centrais usadas pelo CRM:

```txt
Auth: /auth/register-owner, /auth/login, /auth/logout, /auth/me, /auth/csrf
Workspace: /workspaces, /workspaces/switch, /workspaces/:id/invitations
Contacts: /contacts, /contacts/search, /contacts/import, /contacts/export.csv
Organizations: /organizations
Fields: /fields
Pipeline: /pipelines, /pipelines/:id/stages, /leads, /leads/:id/move
Activities: /activities, /activity-types, /activity-tags
Email: /email/accounts, /email/threads, /email/messages/send, /email/templates, /email/campaigns
Dashboard/Analytics: /dashboard, /dashboard/widgets, /analytics/datasets, /analytics/query
Automations: /automations, /automations/:id/activate, /automations/:id/runs, /webhooks
Connectors: /connectors/registry, /connectors/configs, /connectors/oauth/initiate, /connectors/*/callback
```

## Database Map

Drizzle schema lives in `packages/db/src/schema` and migrations live in `packages/db/migrations`.

CRM-relevant schema groups:

- Workspace/auth: users, sessions, workspaces, workspace memberships, apps, invitations, roles, permissions and teams.
- CRM records: contacts, contact emails/phones/addresses/tags, organizations, organization emails/phones, leads and pipelines.
- Operations: activities, activity types, activity tags, email, automations and audit logs.
- Configuration/reporting: field definitions, dashboards, analytics datasets/metrics/dimensions, connectors and OAuth tokens.

## Lead Create

Modal central grande.

Permite:

- criar card/lead
- buscar contato existente
- criar pessoa real em Contacts
- buscar organização existente
- criar organização inline
- selecionar owner
- selecionar stage
- aplicar tags de pipeline persistentes

## Lead Detail

Modal central grande com 3 colunas.

Coluna esquerda:

- contato principal
- organização
- quick actions de phone, WhatsApp, email, copy e website

Coluna central:

- valor
- moeda
- source
- descrição
- campos customizados visíveis no estágio atual
- preenchimento direto sem clicar em edit
- botão `Save card fields`
- botão `Edit fields` para abrir tela de configuração dos inputs

Coluna direita:

- estágio atual
- mover para estágio anterior/próximo
- lista de stages
- lost reason quando necessário

## Card Field Setup

Aberto por `Edit fields` dentro do lead aberto.

Permite:

- criar input do card
- editar nome do input
- editar tipo do input
- editar opções de select/multi-select
- deletar input
- definir visibilidade: estágio atual, todos os estágios ou estágios selecionados

## Validation Status

Última validação executada:

- `pnpm --filter @scalyns/api typecheck`: OK
- `pnpm --filter @scalyns/api build`: OK
- `pnpm --filter @scalyns/api test`: OK
- `pnpm --filter @scalyns/crm-web typecheck`: OK em validações recentes
- `pnpm --filter @scalyns/crm-web build`: OK em validações recentes

Observação: este arquivo descreve o estado observado no código. Sempre rode validações novamente antes de release.

## Localization

Estado atual:

- `@scalyns/sdk/src/i18n.ts` suporta `en` e `pt-BR`.
- A escolha de idioma é persistida em `localStorage` via `scalyns.locale`.
- A navegação principal e ações principais do CRM já usam labels traduzíveis.
- Muitas telas internas antigas ainda possuem labels hardcoded em inglês e precisam ser migradas gradualmente para `t(...)`.

Warnings conhecidos:

- dependências de `useEffect` em componentes grandes do CRM
- componentes antigos mantidos temporariamente durante transição visual

## Current Gaps

- People / Gestão de Pessoas ainda precisa maturação funcional
- Email ainda precisa maturação funcional
- Analytics e conectores externos ainda estão em evolução
- Automations ainda não executa todos os nós que a UI exibe
- `call_webhook` aparece na UI mas ainda precisa executor backend
- `lead.won` e `lead.lost` ainda precisam dispatcher de automação dedicado; Slack lead-won tem dispatcher específico inicial
- Conectores OAuth atuais precisam revisão para criptografia consistente de tokens sensíveis
- Slack nativo tem implementação inicial; ainda precisa validação em produção, configuração real da JSM e melhorias de UX para selecionar canais/pipelines sem copiar IDs
