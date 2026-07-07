# ADR-006 — Analytics Semantic Layer

## Status

Accepted

---

## Context

O principal diferencial do Scalyns CRM será a camada de Analytics e Business Intelligence.

O sistema deverá permitir:

- dashboards customizados
- métricas dinâmicas
- integração de múltiplas fontes
- filtros avançados
- visualizações interativas
- análise cross-module

---

## Decision

A plataforma utilizará uma camada semântica de analytics.

Essa camada abstrairá:

- entidades
- métricas
- dimensões
- datasets
- filtros
- agregações

A UI não deverá consultar diretamente tabelas do banco.

---

## Why

Essa abordagem permite:

- desacoplamento entre UI e banco
- métricas padronizadas
- dashboards flexíveis
- integração futura de múltiplas fontes
- consistência analítica

---

## Semantic Layer Responsibilities

A camada semântica será responsável por:

- datasets
- dimensions
- metrics
- filters
- joins
- aggregations
- time grouping

---

## Initial Data Sources

No pós-MVP:

- CRM entities
- activities
- pipeline metrics
- email metrics

Futuramente:

- Google Analytics
- Google Ads
- Meta Ads
- external databases
- CSV
- JSON APIs

---

## Dataset Strategy

Datasets representarão conjuntos lógicos de dados.

Exemplos:

- sales_overview
- pipeline_performance
- lead_sources
- activities_summary
- campaign_performance

---

## Metrics

Exemplos de métricas:

- total_leads
- won_leads
- lost_leads
- conversion_rate
- average_ticket
- pipeline_velocity

---

## Dimensions

Exemplos:

- pipeline
- stage
- owner
- team
- source
- date
- tag

---

## Dashboard Strategy

Dashboards serão compostos por:

- widgets
- charts
- filters
- KPIs
- tables

---

## Widget Types

No pós-MVP:

- KPI card
- line chart
- bar chart
- pie chart
- table

---

## Query Strategy

A UI deverá consumir datasets semânticos.

Não deverá construir SQL diretamente.

---

## Performance Strategy

O sistema deverá prever:

- caching
- pre-aggregation futura
- indexed queries
- async analytics jobs

---

## Permissions

Dashboards e datasets deverão respeitar:

- workspace isolation
- RBAC
- visibility scopes

---

## Event Integration

Eventos importantes deverão atualizar:

- métricas
- dashboards
- analytics datasets

---

## Future Compatibility

Compatível futuramente com:

- drag-and-drop builder
- custom formulas
- AI insights
- predictive analytics
- embedded analytics
- analytics marketplace
- warehouse integration

---

## Non Goals for V1 Initial

Na V1 inicial não existirão:

- OLAP engine
- distributed warehouse
- realtime streaming analytics
- AI-generated dashboards
- SQL editor para usuários finais

---

## Risks

- queries pesadas
- dashboards mal configurados
- excesso de flexibilidade
- complexidade de filtros

---

## Mitigations

- datasets controlados
- caching
- pagination
- limits
- indexed fields

---

## Related Documents

- specs/07-analytics.spec.md
- architecture/03-database-model.md
- architecture/05-events-and-jobs.md
