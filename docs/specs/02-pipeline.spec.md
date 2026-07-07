# Pipeline Spec

## Objective

Implementar o módulo de funil comercial do Scalyns CRM.

O Pipeline é o coração operacional do CRM, permitindo gerenciar leads/oportunidades em múltiplos funis, com visão Kanban, visão Lista, cards abertos e campos customizáveis por pipeline/stage.

---

## Scope

Inclui:

- pipeline padrão de vendas
- criação de múltiplos pipelines
- gestão/listagem de pipelines antes de abrir o board
- criação e edição guiada de pipelines
- criação e edição de estágios
- estágios terminais protegidos
- criação de leads/cards
- edição/preenchimento direto dos dados do card aberto
- gestão dos inputs/campos do card aberto
- movimentação de leads via Kanban e modal aberto
- tags visíveis e persistentes nos cards
- busca por título ou contato
- visão Kanban
- visão Lista
- associação com contatos reais
- associação com organizações reais
- campos customizados com visibilidade por pipeline e stage

Fora do escopo atual:

- atividades reais
- dashboard real
- automações
- analytics avançado
- email funcional

---

## Users and Permissions

Permissões principais:

- leads.create
- leads.read.self
- leads.read.team
- leads.read.workspace
- leads.update.self
- leads.update.team
- leads.update.workspace
- leads.move.self
- leads.move.team
- leads.move.workspace
- leads.archive.self *(permissão técnica legada; UI deve exibir Delete)*
- leads.archive.team *(permissão técnica legada; UI deve exibir Delete)*
- leads.archive.workspace *(permissão técnica legada; UI deve exibir Delete)*
- pipelines.read
- pipelines.create
- pipelines.update
- pipelines.archive *(permissão técnica legada; UI deve exibir Delete quando aplicável)*
- pipelines.manage_stages
- settings.manage_custom_fields

---

## Entities

- pipelines
- pipeline_stages
- leads
- lead_contact_links
- lead_tags
- pipeline_tags
- lead_stage_movements
- contacts
- organizations
- field_definitions
- audit_logs

Observação: eventos de leads usam `audit_logs` nesta fase. `domain_events` não deve ser implementado agora.

---

## Default Pipeline

Ao criar um workspace, o sistema cria automaticamente um pipeline padrão:

```txt
Sales
```

Stages padrão:

```txt
New
Contacted
Won
Lost
```

Regras:

- `Won` usa `type = won`.
- `Lost` usa `type = lost`.
- `Won` e `Lost` são protegidos.
- Estágios protegidos podem ter nome/cor/ordem ajustados, mas não podem perder comportamento terminal.
- Pipeline padrão não pode ser deletado pela UI.

---

## Pipeline Management UI

Tela atual em `apps/crm-web/src/pages/pipeline-page.tsx`:

- A página inicial de Pipeline abre a listagem/gestão de pipelines, não um pipeline automaticamente.
- A listagem mostra nome, ícone/cor, quantidade de cards/leads, data de criação e badge default.
- Ações disponíveis: abrir, editar e deletar quando permitido.
- Pipeline aberto é persistido por workspace em `localStorage`.
- Ao recarregar com pipeline aberto, o CRM volta para esse pipeline.
- O botão `All pipelines` limpa a preferência e retorna para a listagem.

---

## Pipeline Create/Edit UI

A tela de criação/edição é guiada por seções:

1. Basic pipeline information
2. Pipeline stages
3. Card fields

Campos básicos:

- nome do pipeline
- descrição curta
- cor
- ícone
- default pipeline

Stages:

- nome do estágio
- ordem no fluxo
- cor do estágio
- probabilidade de fechamento
- tipo do estágio: open, won, lost

Card fields:

- nome do campo
- tipo do campo
- obrigatório/opcional
- visibilidade: todos os estágios ou estágios selecionados

Campos novos usam `field_definitions.visibilityRules`:

```json
{
  "pipelineId": "pipeline-id",
  "stageIds": ["stage-id"]
}
```

Sem `stageIds`, o campo aparece em todos os estágios do pipeline.

---

## Kanban and List Views

Kanban:

- colunas por stage
- cards arrastáveis
- card inteiro é clicável para abrir o lead
- botão Delete remove o card da lista operacional
- tags aparecem no card fechado

Lista:

- mostra título, contato, organização, tags, estágio, valor, origem e status
- ações: View e Delete

---

## Lead Create Modal

O modal de criação de lead é central e grande.

Ele permite:

- definir título, valor, moeda, source e descrição
- selecionar stage inicial
- selecionar owner via memberships
- buscar contato existente
- criar pessoa real em Contacts
- buscar organização existente
- criar organização inline
- vincular lead a contato/organização reais
- adicionar tags de pipeline persistentes

Leads não devem duplicar entidades CRM. Sempre que possível, devem vincular/reutilizar contacts e organizations reais.

---

## Lead Detail Modal

O card aberto é um modal central grande com 3 colunas:

- esquerda: contato e organização
- centro: dados preenchíveis do card
- direita: pipeline e movimentação de stages

Regras atuais:

- A coluna central é preenchível diretamente, sem clicar em Edit.
- `Save card fields` salva valor, moeda, source, descrição e custom fields visíveis.
- `Edit fields` abre uma tela/modal para configurar os inputs do card.
- A tela de edição de fields permite criar, editar, deletar e escolher visibilidade por stage.
- O lead pode ser movido entre estágios sem fechar o modal.
- Mover para Lost exige `lostReason`.
- Mover para Won exige confirmação.
- Timeline de movimentos usa `lead_stage_movements`/audit trail disponível.
- Tags do card podem ser adicionadas/removidas sem apagar catálogo global de tags do pipeline.

---

## Pipeline Tags

Tags de pipeline são independentes de tags de contacts/person.

Entidades:

- `pipeline_tags`: catálogo persistente
- `lead_tags`: vínculo card-tag

Defaults:

- hot
- warm
- cold

Regras:

- Remover tag do card remove apenas o vínculo.
- Editar/deletar tag atua no catálogo quando permitido.
- Tags padrão não devem ser editáveis/deletáveis.

---

## Delete Language

Embora algumas permissões/tabelas ainda usem termos técnicos como archive para compatibilidade interna, a UI deve usar **Delete** para ações destrutivas de leads/cards, contacts e organizations.

Endpoints atuais continuam usando `DELETE` e podem implementar soft delete internamente.

---

## Required APIs

- GET /pipelines
- POST /pipelines
- PATCH /pipelines/:id
- DELETE /pipelines/:id
- GET /pipelines/:id/stages
- POST /pipelines/:id/stages
- PATCH /stages/:id
- DELETE /stages/:id
- GET /leads
- POST /leads
- GET /leads/:id
- PATCH /leads/:id
- DELETE /leads/:id
- POST /leads/:id/move
- GET /leads/search
- GET /leads/tags
- POST /leads/tags
- PATCH /leads/tags/:id
- DELETE /leads/tags/:id
- GET /pipelines/:id/export.csv
- POST /pipelines/:id/import
- GET /fields?entity=lead
- POST /fields
- PATCH /fields/:id
- DELETE /fields/:id

---

## Import/Export

Pipeline deve suportar import/export CSV para migração de dados vindos de CRMs externos como Krayin.

CSV exportado/esperado:

```txt
title,stage,status,value,currency,source,description,lost_reason,owner,contact_id,contact_name,contact_first_name,contact_last_name,contact_email,contact_phone,organization_id,organization_name,tags,custom_fields,created_at,updated_at,closed_at
```

Regras:

- Import acontece no pipeline aberto.
- `stage` é mapeado pelo nome do estágio/coluna do pipeline atual.
- `column` pode ser usado como alias de `stage` para facilitar importação de outros CRMs.
- Se nenhum stage bater, usa o primeiro stage do pipeline.
- `tags` usa `;` ou `|` como separador.
- `custom_fields` aceita JSON object serializado.
- Se `contact_id` não vier, o import tenta buscar contato existente por `contact_email`.
- Se não encontrar contato existente, cria uma pessoa em Contacts usando `contact_name`, `contact_first_name`, `contact_last_name`, `contact_email` e `contact_phone`.
- Import recebe `{ csv: string }` em JSON na V1.
- Export deve retornar `text/csv`.
