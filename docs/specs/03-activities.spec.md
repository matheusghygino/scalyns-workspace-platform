# Activities Spec

## Objective

Implementar o módulo de atividades do Scalyns CRM.

O módulo deve permitir organizar tarefas, reuniões, ligações, follow-ups e compromissos operacionais relacionados a leads, contatos, organizações e usuários.

---

## Scope

Inclui:

- criar atividade
- editar atividade
- concluir atividade
- arquivar atividade
- listar atividades
- filtrar atividades
- visualizar por lista
- visualizar por calendário
- associar atividade a lead
- associar atividade a contato
- associar atividade a organização
- definir responsável
- definir prioridade
- definir data e horário

---

## Users and Permissions

Permissões principais:

- activities.create
- activities.read.self
- activities.read.team
- activities.read.workspace
- activities.update.self
- activities.update.team
- activities.update.workspace
- activities.complete.self
- activities.complete.team
- activities.complete.workspace
- activities.delete.self
- activities.delete.team
- activities.delete.workspace

---

## Entities

- activities
- activity_types
- leads
- contacts
- organizations
- workspace_memberships
- teams
- audit_logs
- automation_events
- notifications

---

## Activity Types

Tipos iniciais:

- task
- call
- meeting
- email_follow_up
- note
- visit

---

## Activity Core Fields

Campos principais:

- title
- description
- type
- status
- priority
- due_at
- completed_at
- owner_membership_id
- lead_id
- contact_id
- organization_id
- created_by
- workspace_id

---

## Statuses

Status iniciais:

- pending
- completed
- canceled
- archived

---

## Priorities

Prioridades iniciais:

- low
- medium
- high
- urgent

---

## Business Rules

1. Toda atividade pertence a um workspace.
2. Toda atividade deve possuir título.
3. Toda atividade deve possuir responsável.
4. Atividade pode estar vinculada a lead, contato ou organização.
5. Atividade pode existir sem lead, mas deve possuir contexto operacional.
6. Atividade concluída deve registrar completed_at.
7. Atividade atrasada é toda atividade pending com due_at no passado.
8. Usuário só pode editar atividades conforme scope.
9. Alterações críticas devem gerar audit log.
10. Conclusão de atividade deve emitir evento interno.
11. Atividades devem aparecer na timeline de contatos e leads vinculados.

---

## Views

### List View

Lista principal de atividades com filtros.

Colunas iniciais:

- título
- tipo
- prioridade
- responsável
- data
- status
- lead vinculado
- contato vinculado

---

### Calendar View

Calendário com atividades por data.

Visualizações futuras:

- dia
- semana
- mês

Na v1, semana e mês são suficientes.

---

### Timeline View

Atividades vinculadas devem aparecer em:

- detalhe do contato
- detalhe do lead
- detalhe da organização

---

## Main Flows

### Create Activity

Usuário cria atividade informando:

- título
- tipo
- responsável
- data
- prioridade
- lead/contato/organização opcional

---

### Complete Activity

Usuário marca atividade como concluída.

Sistema registra:

- completed_at
- completed_by
- evento activity.completed

---

### Reschedule Activity

Usuário altera data ou horário da atividade.

---

### Link Activity to Lead

Usuário vincula atividade a lead.

Atividade passa a aparecer na timeline do lead.

---

### View Activities Calendar

Usuário visualiza atividades em calendário.

---

## Required APIs

- GET /activities
- POST /activities
- GET /activities/:id
- PATCH /activities/:id
- DELETE /activities/:id
- POST /activities/:id/complete
- POST /activities/:id/reopen
- GET /activities/calendar
- GET /leads/:id/activities
- GET /contacts/:id/activities
- GET /organizations/:id/activities
- GET /activity-types
- POST /activity-types
- PATCH /activity-types/:id
- DELETE /activity-types/:id

---

## UI Requirements

Telas/componentes necessários:

- Activities List
- Activities Calendar
- Create Activity Modal
- Edit Activity Form
- Activity Detail Drawer
- Activity Type Selector
- Priority Selector
- Owner Selector
- Related Record Selector
- Empty State
- Overdue Badge

---

## UI States

Prever:

- lista vazia
- calendário vazio
- loading
- erro ao salvar
- erro de permissão
- atividade atrasada
- atividade concluída
- atividade arquivada
- filtro sem resultado

---

## Filters

Filtros iniciais:

- type
- status
- priority
- owner
- team
- due date
- overdue
- lead
- contact
- organization

---

## Events

Eventos emitidos:

- activity.created
- activity.updated
- activity.completed
- activity.reopened
- activity.archived
- activity.overdue

---

## Dashboard Metrics

Atividades deverão alimentar:

- atividades vencidas
- atividades concluídas
- atividades por usuário
- atividades por time
- próximas atividades
- follow-ups pendentes

---

## Future Automation Integration

No pós-MVP, atividades poderão ser:

- criadas por automação
- concluídas manualmente
- usadas como condição de automação
- usadas como gatilho de follow-up

---

## Acceptance Criteria

- Usuário autorizado cria atividade.
- Usuário define responsável.
- Usuário define prioridade.
- Usuário define data.
- Usuário vincula atividade a lead.
- Usuário vincula atividade a contato.
- Atividade aparece na lista.
- Atividade aparece no calendário.
- Atividade aparece na timeline do lead ou contato.
- Usuário conclui atividade.
- Atividades atrasadas são destacadas.
- Permissões self/team/workspace são respeitadas.

---

## Test Cases

- Criar atividade simples.
- Criar atividade vinculada a lead.
- Criar atividade vinculada a contato.
- Editar atividade.
- Concluir atividade.
- Reabrir atividade.
- Arquivar atividade.
- Filtrar por responsável.
- Filtrar por prioridade.
- Ver atividade no calendário.
- Bloquear edição sem permissão.
- Verificar evento activity.completed.
- Verificar atividade na timeline do contato.

---

## Out of Scope

Na v1 não inclui:

- sincronização com Google Calendar
- sincronização com Outlook Calendar
- lembretes avançados
- recorrência complexa
- disponibilidade de agenda
- agendamento externo
- video meeting integration

---

## Related Documents

- docs/specs/01-contacts.spec.md
- docs/specs/02-pipeline.spec.md
- docs/specs/04-dashboard.spec.md
- docs/architecture/05-events-and-jobs.md
