# Settings Spec

## Objective

Implementar a área de configurações do Scalyns Workspace Platform e do Scalyns CRM.

O módulo deve permitir que administradores configurem usuários, times, roles, permissões, pipelines, campos customizados, integrações, branding e preferências globais.

---

## Scope

Inclui:

- configurações gerais do workspace
- usuários
- convites
- times
- roles
- permissões
- pipelines
- estágios
- campos customizados
- configurações de e-mail
- configurações de automação
- integrações
- branding básico

---

## Users and Permissions

Permissões principais:

- settings.read
- settings.manage_workspace
- settings.manage_branding
- settings.manage_integrations
- settings.manage_custom_fields
- users.invite
- users.update
- teams.create
- teams.update
- roles.create
- roles.update
- pipelines.update
- pipelines.manage_stages

---

## Entities

- workspaces
- users
- workspace_memberships
- teams
- roles
- permissions
- pipelines
- pipeline_stages
- field_definitions
- mailboxes
- integrations
- audit_logs

---

## Settings Sections

### General

Inclui:

- nome do workspace
- slug
- timezone
- moeda padrão
- idioma futuro
- status

---

### Users

Inclui:

- lista de usuários
- convites
- roles
- status do usuário
- desativação
- reenvio de convite

---

### Teams

Inclui:

- criar time
- editar time
- adicionar membros
- remover membros
- definir manager

---

### Roles and Permissions

Inclui:

- roles iniciais
- matriz de permissões
- custom roles futuras
- visualização de permissões

---

### Pipelines

Inclui:

- criar pipeline
- editar pipeline
- arquivar pipeline
- criar estágio
- editar estágio
- reordenar estágio
- proteger estágios terminais

---

### Custom Fields

Inclui:

- criar campo
- editar campo
- arquivar campo
- definir entidade
- definir tipo
- definir obrigatoriedade
- definir opções

---

### Email (Pós-MVP)

Planejado para pós-MVP:

- conectar mailbox
- listar mailboxes
- configurar assinatura futura
- templates

---

### Automations (Pós-MVP)

Planejado para pós-MVP:

- preferências de automação
- status de flows
- limites futuros

---

### Integrations (Pós-MVP)

Planejado para pós-MVP:

- Google Analytics futuro
- Google Ads futuro
- Meta Ads futuro
- CSV/JSON futuro
- external database futuro

---

### Branding

Inclui:

- logo
- cor principal
- tema claro/escuro futuro
- nome exibido

---

## Business Rules

1. Apenas usuários autorizados podem acessar settings.
2. Owner sempre possui acesso total.
3. Admin possui acesso operacional amplo.
4. Member não pode acessar settings administrativas.
5. Viewer não pode alterar configurações.
6. Alterações críticas devem gerar audit log.
7. Campos core não podem ser removidos.
8. Estágios terminais não podem ser removidos.
9. Workspace deve sempre possuir pelo menos um owner ativo.
10. Configurações devem respeitar workspace atual.

---

## Main Flows

### Update Workspace Settings

Usuário autorizado altera dados gerais do workspace.

---

### Invite User

Usuário autorizado envia convite.

---

### Manage Team

Usuário autorizado cria ou edita time.

---

### Manage Role

Usuário autorizado cria ou altera role.

---

### Manage Pipeline Settings

Usuário autorizado configura pipeline e estágios.

---

### Manage Custom Fields

Usuário autorizado cria campo customizado.

---

### Configure Branding

Usuário autorizado altera logo ou cor principal.

---

## Required APIs

- GET /settings
- PATCH /settings/workspace
- GET /settings/users
- POST /workspaces/:id/invitations
- PATCH /memberships/:id
- GET /teams
- POST /teams
- PATCH /teams/:id
- DELETE /teams/:id
- GET /roles
- POST /roles
- PATCH /roles/:id
- DELETE /roles/:id
- GET /pipelines
- POST /pipelines
- PATCH /pipelines/:id
- DELETE /pipelines/:id
- GET /fields
- POST /fields
- PATCH /fields/:id
- DELETE /fields/:id
- GET /integrations (pós-MVP)
- POST /integrations (pós-MVP)
- PATCH /integrations/:id (pós-MVP)

---

## UI Requirements

Telas/componentes necessários:

- Settings Layout
- General Settings
- Users Settings
- Invite User Modal
- Teams Settings
- Roles Settings
- Permissions Matrix
- Pipeline Settings
- Custom Fields Settings
- Email Settings (pós-MVP)
- Integrations Settings (pós-MVP)
- Branding Settings
- Audit Log View futura

---

## UI States

Prever:

- loading
- acesso negado
- formulário salvo
- erro ao salvar
- lista vazia
- convite enviado
- convite expirado
- campo protegido
- estágio protegido
- último owner ativo

---

## Events

Eventos emitidos:

- workspace.updated
- user.invited
- membership.updated
- team.created
- team.updated
- role.updated
- pipeline.updated
- field.created
- field.updated
- integration.connected
- branding.updated

---

## Acceptance Criteria

- Owner acessa settings.
- Admin acessa settings permitidas.
- Member não acessa settings administrativas.
- Usuário autorizado convida membro.
- Usuário autorizado cria time.
- Usuário autorizado altera role.
- Usuário autorizado configura pipeline.
- Usuário autorizado cria campo customizado.
- Sistema impede remoção de campo core.
- Sistema impede remoção de estágio terminal.
- Audit log é criado para mudanças críticas.

---

## Test Cases

- Atualizar nome do workspace.
- Convidar usuário.
- Reenviar convite.
- Alterar role.
- Criar time.
- Adicionar membro ao time.
- Criar campo customizado.
- Tentar remover campo core.
- Criar pipeline.
- Tentar remover estágio terminal.
- Bloquear Member em settings.
- Validar audit log.

---

## Out of Scope

Na v1 não inclui:

- billing
- subscription management
- SSO
- MFA
- advanced audit viewer
- custom permission builder avançado
- marketplace settings
- plugin settings

---

## Related Documents

- docs/specs/00-auth-users-teams.spec.md
- docs/specs/02-pipeline.spec.md
- docs/decisions/ADR-004-custom-fields-model.md
- docs/platform/03-branding-and-app-shell.md
