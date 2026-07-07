# Analytics Spec

> **Status:** Mixed: Dashboard básico na V1, Analytics avançado pós-MVP
> **Spec ID:** CRM-SPEC-07
> **Implementation phase:** Analytics avançado é pós-MVP; dashboard básico pertence à V1 via `04-dashboard.spec.md`

---

## 1. Objetivo

Descrever a camada analítica planejada para o Scalyns CRM. A V1 inicial inclui apenas dashboard básico com KPIs iniciais. Analytics avançado, datasets customizados, widgets configuráveis, builder visual, conectores e BI interativo ficam para pós-MVP.

Na etapa atual do monorepo, não implementar analytics funcional.

---

## 2. V1 vs Pós-MVP

| Capacidade | Status |
|---|---|
| Dashboard básico com KPIs fixos | V1, ver `04-dashboard.spec.md` |
| Dashboard builder | Pós-MVP |
| Datasets customizados | Pós-MVP |
| Camada semântica completa | Pós-MVP |
| Conectores externos | Pós-MVP |
| Fórmulas customizadas | Pós-MVP |
| AI insights | Pós-MVP |

---

## 3. Future Scope

No pós-MVP, poderá incluir:

- dashboards customizados
- widgets configuráveis
- métricas e dimensões controladas
- datasets semânticos
- filtros compartilhados
- relatórios
- visualizações gráficas
- integração futura com fontes externas

---

## 4. Planned Datasets (Pós-MVP)

- sales_overview
- pipeline_performance
- lead_sources
- activities_summary
- email_performance
- automation_performance

---

## 5. Planned Metrics (Pós-MVP)

- total_leads
- active_leads
- won_leads
- lost_leads
- conversion_rate
- average_ticket
- won_revenue
- pipeline_value
- leads_by_stage
- leads_by_source
- overdue_activities
- completed_activities
- email_open_rate
- email_click_rate

---

## 6. Planned APIs (Pós-MVP)

- GET /analytics/dashboards
- POST /analytics/dashboards
- GET /analytics/dashboards/:id
- PATCH /analytics/dashboards/:id
- DELETE /analytics/dashboards/:id
- GET /analytics/widgets
- POST /analytics/widgets
- GET /analytics/datasets
- GET /analytics/metrics
- GET /analytics/dimensions
- POST /analytics/query

---

## 7. Out of Scope for Current Monorepo Setup and V1 Initial

Não implementar agora:

- SQL editor
- OLAP engine
- data warehouse
- drag-and-drop completo
- formulas customizadas
- AI insights
- predictive analytics
- blending avançado de fontes externas
- query builder analítico
- conectores externos

---

## 8. Current Setup Requirement

- Não criar analytics funcional na etapa atual.
- O dashboard básico da V1 deve ser tratado em `04-dashboard.spec.md`.
- A futura camada semântica pode ser preparada por documentação e contratos, mas sem engine/query builder agora.

---

## 9. Related Documents

- [Dashboard Spec](./04-dashboard.spec.md)
- [ADR-006: Analytics Semantic Layer](../decisions/ADR-006-analytics-semantic-layer.md)
- [Database Model](../architecture/03-database-model.md)
- [Events and Jobs](../architecture/05-events-and-jobs.md)
