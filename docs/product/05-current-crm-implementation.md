# Current CRM Implementation

> Last updated: 2026-06-27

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
- Settings: placeholder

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
- execução MVP para `lead.moved -> move_lead`
- registro em `automation_runs` e `automation_event_logs`

## Connectors

Funcionalidades atuais:

- catálogo/listagem de conectores
- conexão e sincronização de fontes externas suportadas
- framework de conectores com OAuth e sync
- suporte inicial a Google Analytics e Google Ads em evolução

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
- CRM Settings dedicado ainda não centraliza todas as configurações
