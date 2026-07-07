# Dashboard Spec

## Objective

Implementar o dashboard principal do Scalyns CRM.

O dashboard deve fornecer uma visão rápida e clara da operação comercial do workspace através de KPIs, gráficos e widgets.

---

## Scope

Inclui:

- dashboard inicial padrão
- KPIs principais
- widgets básicos
- gráficos comerciais
- filtros simples
- métricas de pipeline
- métricas de atividades
- métricas de vendas
- visão por usuário
- visão por time

---

## Users and Permissions

Permissões principais:

- analytics.view.self
- analytics.view.team
- analytics.view.workspace
- analytics.create_dashboard
- analytics.edit_dashboard

---

## Entities

- dashboards
- dashboard_widgets
- metrics
- datasets
- leads
- activities
- pipelines
- contacts
- audit_logs

---

## Default Dashboard

Todo workspace deve possuir dashboard inicial com:

- total de leads
- leads ganhos
- leads perdidos
- valor total em aberto
- valor ganho
- ticket médio
- conversão
- leads por estágio
- leads por fonte
- atividades vencidas
- atividades concluídas

---

## Widget Types

Widgets iniciais:

- KPI Card
- Line Chart
- Bar Chart
- Pie Chart
- Table

---

## Dashboard Layout

O dashboard deverá utilizar:

- grid responsiva
- widgets modulares
- cards reutilizáveis
- atualização dinâmica

---

## Filters

Filtros iniciais:

- período
- pipeline
- owner
- team
- lead source
- tags

---

## Business Rules

1. Todo dashboard pertence a um workspace.
2. Usuários devem visualizar apenas dados permitidos pelo scope.
3. Métricas devem respeitar permissions e visibility scope.
4. Widgets devem ser reutilizáveis.
5. Dashboard padrão não pode ser removido na v1.
6. Dashboards customizados poderão ser criados futuramente.
7. Dados devem ser atualizados automaticamente após eventos relevantes.
8. Dashboard deve carregar rapidamente mesmo com muitos leads.

---

## Metrics

### Leads

- total leads
- active leads
- won leads
- lost leads
- leads created
- conversion rate

---

### Revenue

- total pipeline value
- won revenue
- average ticket
- projected revenue

---

### Activities

- overdue activities
- completed activities
- upcoming activities

---

### Pipelines

- leads by stage
- pipeline velocity futura
- stage conversion futura

---

## Main Flows

### View Dashboard

Usuário acessa dashboard principal e visualiza KPIs.

---

### Filter Dashboard

Usuário aplica filtros.

Widgets devem atualizar automaticamente.

---

### Open Related Records

Widgets devem permitir navegação para:

- pipeline
- leads
- atividades
- contatos

---

## Required APIs

- GET /dashboard
- GET /dashboard/widgets
- GET /dashboard/metrics
- GET /dashboard/filters
- GET /analytics/datasets
- GET /analytics/metrics

---

## UI Requirements

Telas/componentes necessários:

- Dashboard Page
- KPI Cards
- Charts
- Dashboard Filters
- Widgets Grid
- Loading Skeletons
- Empty State
- Error State

---

## UI States

Prever:

- loading
- sem dados
- erro de carregamento
- filtros sem resultado
- dashboard vazio
- acesso negado

---

## Performance Requirements

Dashboard deve:

- carregar rapidamente
- evitar queries pesadas síncronas
- suportar cache futuro
- permitir atualização incremental

---

## Events

Eventos relevantes:

- lead.created
- lead.won
- lead.lost
- lead.source
- activity.completed
- activity.overdue

---

## Future Analytics Integration

Na V1, o dashboard básico pode consultar métricas controladas do backend. No pós-MVP, deverá evoluir para consumir:

- datasets semânticos
- métricas agregadas
- filtros compartilhados

---

## Acceptance Criteria

- Workspace novo possui dashboard padrão.
- KPIs principais aparecem corretamente.
- Usuário aplica filtros.
- Dashboard respeita visibility scope.
- Widgets exibem dados corretos.
- Usuário navega do widget para pipeline/leads.
- Dashboard funciona em desktop e tablet.

---

## Test Cases

- Criar workspace e validar dashboard inicial.
- Validar contagem de leads.
- Validar leads ganhos.
- Validar leads perdidos.
- Validar ticket médio.
- Filtrar dashboard por período.
- Filtrar dashboard por pipeline.
- Bloquear visualização sem permissão.
- Abrir lead a partir do widget.
- Validar atividades vencidas.

---

## Out of Scope

Na v1 não inclui:

- drag-and-drop widgets
- dashboards compartilháveis
- dashboards públicos
- builder visual avançado
- custom formulas
- AI insights
- forecasting avançado

---

## Related Documents

- docs/specs/02-pipeline.spec.md
- docs/specs/03-activities.spec.md
- docs/specs/07-analytics.spec.md
- docs/decisions/ADR-006-analytics-semantic-layer.md
