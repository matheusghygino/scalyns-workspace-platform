# People Spec

> Current file: `docs/specs/09-people.spec.md`. Some older notes may refer to this as `07-people.spec.md`; `07` is currently Analytics.

> Implementation note for V1: People must be implemented inside the existing CRM App shell (`apps/crm-web`) using the current sidebar/query-string navigation pattern (`?page=people`) and the modular API pattern in `apps/api/src/modules`. Do not create a separate app, route shell, or visual system.

## Objective
Implementar o módulo central de gestão de pessoas do Scalyns CRM.

O módulo deve permitir gerenciar colaboradores, equipes, cargos e departamentos, mantendo relacionamento direto com usuários, contatos, atividades, leads e módulos operacionais futuros.

O objetivo é oferecer uma visão organizada da estrutura interna da empresa, incluindo times como Sales, Drivers, Helpers, Dispatch, Office e demais áreas criadas pelo workspace.

---

## Scope
Inclui:
- criar colaborador
- editar colaborador
- excluir colaborador da lista operacional via `DELETE /people/:id`
- listar, buscar e filtrar colaboradores
- associar colaborador a usuário do sistema
- associar colaborador a contato existente
- criar e editar equipes, departamentos e cargos
- definir supervisor direto
- visualizar organograma
- registrar feedbacks
- registrar avaliações
- registrar presença, faltas e atrasos
- visualizar indicadores básicos por colaborador e equipe
- suportar campos customizados

---

## Users and Permissions
Permissões principais:
- people.create
- people.read.self
- people.read.team
- people.read.workspace
- people.update.self
- people.update.team
- people.update.workspace
- people.archive.self *(mantido como permissão técnica legada para delete/soft delete)*
- people.archive.team *(mantido como permissão técnica legada para delete/soft delete)*
- people.archive.workspace *(mantido como permissão técnica legada para delete/soft delete)*
- people.manage_teams
- people.manage_departments
- people.manage_positions
- people.manage_feedback
- people.manage_reviews
- people.manage_attendance
- people.view_analytics
- settings.manage_people_fields

---

## Entities
- employees
- employee_profiles
- teams
- departments
- positions
- employee_team_links
- employee_feedbacks
- employee_reviews
- employee_review_items
- employee_attendance_records
- employee_score_snapshots
- employee_history_events
- field_definitions
- users
- contacts
- activities
- leads
- audit_logs

---

## Employee Model
O sistema diferencia claramente:

### User
Representa uma conta que acessa o sistema. Nem todo usuário precisa ser um colaborador.

### Employee
Representa um colaborador da empresa. Pode ou não possuir acesso ao sistema.

Exemplos: Sales Representative, Driver, Helper, Dispatcher, Manager, Director e Office Assistant.

Um Employee pode estar vinculado a um User. Essa associação é opcional.

---

## Employee Types
O sistema deve suportar:
- full_time
- part_time
- contractor
- temporary
- intern
- seasonal
- other

---

## Employee Status
O sistema deve suportar:
- active
- inactive
- vacation
- leave
- terminated

---

## Core Employee Fields
Campos protegidos:
- first_name
- last_name
- full_name
- primary_email
- primary_phone
- avatar_url
- employee_type
- employee_status
- hire_date
- termination_date
- department_id
- position_id
- primary_team_id
- supervisor_employee_id
- linked_user_id
- linked_contact_id
- custom_fields

---

## Teams
O sistema deve suportar equipes dinâmicas como Sales, Drivers, Helpers, Dispatch, Office, Marketing, Finance, HR e Operations.

Campos principais:
- name
- description
- manager_employee_id
- department_id
- parent_team_id
- status

Regras:
1. Equipes pertencem a um workspace.
2. Equipes podem possuir gerente responsável.
3. Equipes podem estar vinculadas a departamento.
4. Equipes podem possuir equipe pai.
5. Um colaborador pode participar de múltiplas equipes.
6. Um colaborador deve possuir no máximo uma equipe principal.

---

## Departments and Positions
Departamentos agrupam equipes e colaboradores.

Campos principais de departamento:
- name
- description
- director_employee_id
- status

Cargos devem ser configuráveis por workspace.

Campos principais de cargo:
- title
- description
- department_id
- level
- status

Exemplos de cargos: CEO, Director, Manager, Supervisor, Sales Representative, Driver, Helper e Dispatcher.

---

## Custom Fields
Colaboradores devem suportar custom fields através de:
- field_definitions
- custom_fields JSONB

Campos core não podem ser removidos.

Custom fields devem seguir o modelo definido em `ADR-004-custom-fields-model.md`.

---

## Business Rules
1. Todo colaborador pertence a um workspace.
2. Colaboradores podem existir sem usuário de login.
3. Colaboradores podem existir sem contato associado.
4. Um colaborador pode ser vinculado a um usuário existente.
5. Um colaborador pode ser vinculado a um contato existente.
6. Um usuário não deve estar vinculado a mais de um colaborador ativo no mesmo workspace.
7. Um colaborador pode participar de múltiplas equipes.
8. Um colaborador deve ter no máximo uma equipe principal.
9. Um colaborador pode possuir um supervisor direto.
10. Supervisores devem pertencer ao mesmo workspace.
11. Funcionários desligados usam soft delete no banco, mas a UI deve apresentar a ação como **Delete**, não Archive.
12. Funcionários deletados ou desligados não aparecem nas listas padrão.
13. Alterações relevantes devem gerar audit log.
14. Pesquisa deve respeitar visibility scope.
15. Dados sensíveis devem respeitar permissões específicas.
16. O organograma deve ser gerado a partir de supervisor, equipe, departamento e cargo.
17. Feedbacks privados não devem ser exibidos para usuários sem permissão.
18. Avaliações e attendance devem respeitar escopos self/team/workspace.

---

## Duplicate Handling
Ao criar colaborador com e-mail ou telefone já existente:
- sistema deve avisar possível duplicidade
- usuário pode escolher usar colaborador existente
- usuário autorizado pode seguir com novo registro se permitido

Ao vincular colaborador a usuário existente:
- sistema deve impedir vínculo duplicado com outro colaborador ativo no mesmo workspace
- sistema deve registrar audit log da associação

---

## Main Flows
### Create Employee
Usuário informa nome, e-mail opcional, telefone opcional, departamento, cargo, equipe e supervisor opcional.

Sistema cria colaborador no workspace atual.

### Link Employee to User
Usuário seleciona um usuário existente.

Sistema cria relacionamento entre User e Employee.

### Link Employee to Contact
Usuário seleciona contato existente.

Sistema cria relacionamento entre Contact e Employee.

### Create Team
Usuário cria equipe e pode definir gerente, departamento e equipe pai.

### Assign Employee to Team
Usuário associa colaborador a equipe.

Se a equipe for marcada como principal, sistema atualiza `primary_team_id`.

### Change Supervisor
Usuário altera supervisor direto do colaborador.

Sistema atualiza organograma, gera histórico e cria audit log.

### Employee Detail
Deve exibir dados principais, usuário vinculado, contato vinculado, equipes, departamento, cargo, supervisor, feedbacks, avaliações, attendance e timeline.

### Record Feedback
Usuário autorizado registra feedback para colaborador.

Feedback pode ser positivo, construtivo, reconhecimento, advertência, coaching ou nota interna.

### Create Review
Usuário autorizado cria avaliação de desempenho.

Avaliação pode conter período, notas, comentários, plano de melhoria e próxima data de avaliação.

### Record Attendance
Usuário autorizado registra presença, falta, atraso, férias ou afastamento.

---

## Feedback
Feedbacks devem suportar autor, tipo, título, comentário, rating opcional, visibilidade e anexos futuros.

Tipos:
- positive
- constructive
- recognition
- warning
- coaching
- note

Visibilidade:
- private
- manager_only
- directors
- employee_visible

Feedbacks privados respeitam permissões. Feedbacks do tipo warning devem aparecer no histórico. Alterações relevantes geram audit log.

---

## Reviews
Avaliações de desempenho devem suportar colaborador, avaliador, período, nota geral, status, comentários, plano de desenvolvimento e próxima data de avaliação.

Critérios iniciais:
- communication
- commitment
- punctuality
- organization
- leadership
- teamwork
- productivity
- quality

Status:
- draft
- submitted
- approved
- archived

---

## Attendance
Registros de attendance devem suportar colaborador, data, status, horário previsto, horário realizado, horas trabalhadas, horas extras, observações e usuário responsável.

Status:
- present
- late
- absent
- sick_leave
- vacation
- day_off
- holiday

---

## Employee History
O sistema deve manter timeline do colaborador.

Eventos esperados:
- employee.created
- employee.updated
- employee.deleted
- employee.linked_to_user
- employee.linked_to_contact
- employee.team_changed
- employee.department_changed
- employee.position_changed
- employee.supervisor_changed
- employee.feedback_created
- employee.warning_created
- employee.review_created
- employee.attendance_recorded
- employee.terminated

Histórico deve respeitar workspace e permissões.

---

## Employee Score
O sistema pode exibir score resumido do colaborador.

O score pode considerar futuramente avaliações, feedbacks, attendance, pontualidade, metas e advertências.

Na primeira implementação, o score pode ser manual ou calculado de forma simples.

Cálculo avançado fica fora do escopo inicial.

---

## Required APIs
- GET /people
- GET /people/export.csv
- POST /people/import
- POST /people
- GET /people/:id
- PATCH /people/:id
- DELETE /people/:id
- GET /people/search
- GET /people/org-chart
- GET /people/analytics
- GET /teams
- POST /teams
- GET /teams/:id
- PATCH /teams/:id
- DELETE /teams/:id
- GET /teams/:id/people
- GET /departments
- POST /departments
- GET /departments/:id
- PATCH /departments/:id
- DELETE /departments/:id
- GET /positions
- POST /positions
- GET /positions/:id
- PATCH /positions/:id
- DELETE /positions/:id
- GET /people/:id/feedbacks
- POST /people/:id/feedbacks
- PATCH /people-feedbacks/:id
- DELETE /people-feedbacks/:id
- GET /people/:id/reviews
- POST /people/:id/reviews
- PATCH /people-reviews/:id
- DELETE /people-reviews/:id
- GET /people/:id/attendance
- POST /people/:id/attendance
- PATCH /people-attendance/:id
- DELETE /people-attendance/:id

### Initial CRM V1 Cut

The first implementation may ship the following minimum stable subset before the full API list above:

- GET /people
- GET /people/:id
- POST /people
- PATCH /people/:id
- DELETE /people/:id
- GET /people/:id/feedbacks
- POST /people/:id/feedbacks
- GET /teams using the existing Teams module for initial team visualization

Reviews and Attendance may start as read/UI-only sections or as minimal persisted records if the corresponding tables are introduced in the same migration. In either case, data structures must remain compatible with this spec so the module can evolve without a rewrite.

---

## Import/Export
People deve suportar import/export CSV para migração e cadastro operacional.

CSV esperado:

```txt
first_name,last_name,email,phone,employee_type,employee_status,department,position,primary_team,supervisor_email,hire_date,custom_fields
```

Regras:
- `employee_type` deve usar valores suportados pelo sistema.
- `employee_status` deve usar valores suportados pelo sistema.
- `department`, `position` e `primary_team` podem referenciar registros existentes por nome.
- `supervisor_email` pode ser usado para localizar supervisor no workspace.
- `custom_fields` aceita JSON object serializado.
- Import recebe `{ csv: string }` em JSON na V1.
- Export deve retornar `text/csv`.

---

## Implemented CRM UI State
Tela futura deve ficar dentro do CRM App independente, não no Platform Portal.

O módulo People deve ser acessível pela sidebar principal do CRM.

A navegação inicial esperada inclui:
- Dashboard
- People
- Teams
- Org Chart
- Reviews
- Attendance

Fora do escopo atual:
- payroll
- commissions
- time tracking com clock in/out
- integração GPS
- assinatura eletrônica
- gestão avançada de benefícios
- recrutamento/ATS
- onboarding avançado

---

## UI Requirements
Telas/componentes necessários:
- People Dashboard
- Employee List
- Employee Detail
- Create Employee Modal
- Edit Employee Form
- Team List
- Team Detail
- Department List
- Position List
- Org Chart View
- Feedback Timeline
- Review Form
- Attendance Calendar
- People Analytics
- Employee Search Input
- Duplicate Warning
- Custom Fields Renderer

A interface deve seguir o design system existente do CRM.

---

## UI States
Prever:
- empty employees
- empty teams
- empty departments
- empty positions
- empty org chart
- loading list
- loading detail
- no search results
- duplicate warning
- validation error
- access denied
- failed save
- inactive employee
- terminated employee
- private feedback
- draft review
- missing attendance

---

## Filters
Filtros iniciais:
- department
- team
- position
- supervisor
- employee_status
- employee_type
- hire_date
- score_range
- has_pending_review
- attendance_status

---

## Org Chart Requirements
O organograma deve permitir visualizar a estrutura da empresa por hierarquia.

Cada card pode exibir avatar, nome, cargo, equipe, status e score resumido.

A visualização deve suportar múltiplos níveis, expansão/recolhimento, busca por colaborador e abertura do Employee Detail.

---

## Analytics Requirements
People Analytics deve apresentar visão executiva por workspace.

Indicadores iniciais:
- total de colaboradores
- colaboradores ativos
- colaboradores em férias
- colaboradores afastados
- headcount por equipe
- headcount por departamento
- avaliações pendentes
- feedbacks recentes
- faltas e atrasos
- score médio

Analytics devem respeitar permissões self/team/workspace.

---

## Events
Eventos emitidos:
- employee.created
- employee.updated
- employee.deleted
- employee.linked_to_user
- employee.linked_to_contact
- employee.team_changed
- employee.department_changed
- employee.position_changed
- employee.supervisor_changed
- employee.feedback_created
- employee.review_created
- employee.attendance_recorded
- employee.score_updated

Eventos consumidos futuramente:
- lead.assigned
- activity.completed
- job.completed
- deal.won
- deal.lost
- customer.feedback.received
- automation.run.completed

---

## Acceptance Criteria
- Usuário autorizado cria colaborador.
- Usuário autorizado edita colaborador.
- Usuário autorizado remove colaborador da lista operacional.
- Usuário busca colaborador por nome, e-mail ou telefone.
- Usuário filtra colaboradores por equipe, departamento, cargo e status.
- Usuário cria equipe.
- Usuário cria departamento.
- Usuário cria cargo.
- Usuário associa colaborador a equipe.
- Usuário define supervisor direto.
- Usuário visualiza organograma.
- Usuário abre ficha completa do colaborador.
- Usuário registra feedback.
- Usuário cria avaliação.
- Usuário registra presença, falta ou atraso.
- Funcionário desligado deixa de aparecer na lista padrão.
- Campos customizados aparecem no formulário.
- Campos core não podem ser apagados.
- Permissões self/team/workspace são respeitadas.
- Alterações relevantes geram audit log.

---

## Test Cases
- Criar colaborador.
- Criar colaborador sem usuário vinculado.
- Criar colaborador vinculado a usuário.
- Criar colaborador vinculado a contato.
- Editar colaborador.
- Arquivar colaborador.
- Buscar colaborador por e-mail.
- Detectar possível duplicado.
- Criar equipe.
- Editar equipe.
- Criar departamento.
- Criar cargo.
- Associar colaborador a equipe.
- Definir equipe principal.
- Definir supervisor.
- Gerar organograma.
- Registrar feedback.
- Bloquear leitura de feedback privado.
- Criar avaliação.
- Registrar attendance.
- Filtrar por departamento.
- Filtrar por equipe.
- Bloquear acesso fora do workspace.
- Bloquear update sem permissão.
- Renderizar custom field.
- Impedir remoção de campo core.

---

## Out of Scope
Na v1 não inclui:
- payroll
- commissions
- benefits management
- recruiting/ATS
- onboarding avançado
- offboarding avançado
- time tracking com clock in/out
- GPS tracking
- integração com folha externa
- integração com HRIS externo
- assinatura eletrônica
- gestão salarial avançada
- score com machine learning
- avaliação 360 avançada
- field-level permissions

---

## Related Documents
- docs/architecture/03-database-model.md
- docs/architecture/05-events-and-jobs.md
- docs/decisions/ADR-004-custom-fields-model.md
- docs/specs/01-auth-and-permissions.spec.md
- docs/specs/02-pipeline.spec.md
- docs/specs/03-contacts.spec.md
- docs/specs/04-activities.spec.md
- docs/specs/05-email.spec.md
- docs/specs/06-automation.spec.md
