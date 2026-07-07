# Automation Spec

> **Status:** Planned / Pós-MVP
> **Spec ID:** CRM-SPEC-06
> **Implementation phase:** Pós-MVP, não implementar na etapa atual nem na V1 inicial

> **MVP override:** ver `docs/product/06-automation-mvp-plan.md` para o recorte urgente aprovado para pipeline automations, API events e webhooks.

---

## 1. Objetivo

Descrever a visão futura do motor de workflows e automações. Este spec prepara a arquitetura, mas não autoriza implementação funcional na etapa atual.

Na etapa atual, `packages/workflows` e `packages/events` devem existir apenas como estruturas preparatórias vazias, sem engine, triggers, conditions, actions, builder visual ou execução assíncrona.

---

## 2. Future Scope

Quando implementado no pós-MVP, poderá incluir:

- criação de fluxos
- edição de fluxos
- ativação/desativação de fluxos
- triggers
- conditions
- actions
- delays
- histórico de execução
- automações baseadas em leads
- automações baseadas em atividades
- automações baseadas em e-mail

---

## 3. Entidades Planejadas

- automation_flows
- automation_nodes
- automation_edges
- automation_runs
- automation_run_steps
- leads
- contacts
- activities
- email_messages
- audit_logs
- automation_events

---

## 4. Eventos Planejados

Eventos consumidos no pós-MVP:

- lead.created
- lead.updated
- lead.moved
- lead.won
- lead.lost
- activity.created
- activity.completed
- email.sent
- email.opened
- email.clicked
- email.received

Eventos emitidos no pós-MVP:

- automation.created
- automation.published
- automation.paused
- automation.run.started
- automation.run.completed
- automation.run.failed

---

## 5. Planned APIs (Pós-MVP)

- GET /automations
- POST /automations
- GET /automations/:id
- PATCH /automations/:id
- DELETE /automations/:id
- POST /automations/:id/publish
- POST /automations/:id/pause
- GET /automations/:id/runs
- GET /automation-runs/:id

---

## 6. Out of Scope for Current Monorepo Setup and V1 Initial

Não implementar agora:

- engine de automação
- builder visual
- trigger runner
- condition evaluator
- action executor
- scheduler/delays
- worker funcional de automação
- APIs de automação
- webhooks externos

---

## 7. Current Setup Requirement

- Criar apenas `packages/workflows` como package preparatório.
- Criar apenas `packages/events` como package preparatório.
- Não adicionar engine, fila, scheduler, canvas ou lógica de execução.
- Não criar APIs de automação na etapa atual.

---

## 8. Related Documents

- [Events and Jobs Architecture](../architecture/05-events-and-jobs.md)
- [ADR-005: Email Ingestion](../decisions/ADR-005-email-ingestion.md)
- [Pipeline Spec](./02-pipeline.spec.md)
- [Email Spec](./05-email.spec.md)
