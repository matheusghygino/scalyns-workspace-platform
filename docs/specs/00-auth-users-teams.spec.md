# Auth, Users, Teams and Permissions Spec

## Objective

Implementar a base de autenticação, usuários, workspaces, memberships, times, roles e permissões do Scalyns Workspace Platform.

Este módulo é obrigatório antes de qualquer funcionalidade do CRM.

---

## Scope

Inclui:

- registro do primeiro owner
- login
- logout
- recuperação de senha
- criação de workspace
- convite de usuários
- aceite de convite
- criação de times
- associação de usuários a times
- roles iniciais
- permissões básicas
- visibility scopes
- proteção de rotas

---

## Users and Permissions

Roles iniciais:

- Owner
- Admin
- Manager
- Member
- Viewer

Scopes:

- self
- team
- workspace

---

## Entities

- users
- workspaces
- workspace_memberships
- teams
- team_members
- roles
- permissions
- role_permissions
- invitations
- sessions
- password_reset_tokens
- audit_logs

---

## Core Rules

1. O primeiro usuário criado deve se tornar Owner do primeiro workspace.
2. Um usuário pode pertencer a múltiplos workspaces.
3. Permissões são derivadas da membership, não diretamente do usuário.
4. Toda rota privada exige sessão válida.
5. Toda rota tenant-bound exige workspace atual.
6. Usuários desativados não podem acessar o sistema.
7. Convites devem expirar.
8. Convites devem ser single-use.
9. Owner não pode ser removido se for o único owner ativo.
10. Alterações de role devem gerar audit log.

---

## Auth Flows

### Register Owner

Usuário informa:

- name
- email
- password
- workspace name

Sistema cria:

- user
- workspace
- owner membership
- default roles
- default permissions
- session

---

### Login

Usuário informa:

- email
- password

Sistema retorna:

- sessão
- usuário
- workspaces disponíveis
- workspace atual
- permissões

---

### Logout

Sistema invalida sessão atual.

---

### Forgot Password

Sistema envia token temporário para reset.

---

### Reset Password

Sistema altera senha e invalida sessões antigas.

---

## Invitation Flow

Admin ou Owner cria convite com:

- email
- role
- team opcional
- visibility scope

Convidado aceita convite e:

- cria conta ou usa conta existente
- entra no workspace
- recebe membership ativa

---

## Team Flow

Admin pode:

- criar time
- editar time
- adicionar membros
- remover membros
- definir manager do time

---

## Required APIs

- POST /auth/register-owner
- POST /auth/login
- POST /auth/logout
- POST /auth/forgot-password
- POST /auth/reset-password
- GET /auth/me
- GET /workspaces
- POST /workspaces
- PATCH /workspaces/:id
- POST /workspaces/:id/invitations
- POST /invitations/:token/accept
- GET /teams
- POST /teams
- PATCH /teams/:id
- DELETE /teams/:id
- GET /roles
- POST /roles
- PATCH /roles/:id
- DELETE /roles/:id
- GET /memberships
- PATCH /memberships/:id

---

## UI Requirements

Telas necessárias:

- Login
- Register Owner
- Forgot Password
- Reset Password
- Accept Invitation
- Workspace Selector
- Users Settings
- Teams Settings
- Roles Settings
- Access Denied

---

## UI States

Prever:

- loading
- invalid credentials
- expired invitation
- invalid reset token
- no workspace
- access denied
- empty users list
- empty teams list
- permission denied

---

## Acceptance Criteria

- Usuário consegue criar o primeiro workspace.
- Usuário consegue fazer login e logout.
- Owner consegue convidar usuários.
- Usuário convidado consegue aceitar convite.
- Admin consegue criar times.
- Admin consegue alterar roles.
- Member não consegue acessar settings administrativos.
- Backend bloqueia acesso sem permissão.
- Frontend esconde ações não permitidas.
- Audit logs são criados em ações críticas.

---

## Test Cases

- Criar owner inicial.
- Login válido.
- Login inválido.
- Logout.
- Reset de senha.
- Convite válido.
- Convite expirado.
- Convite já usado.
- Criar time.
- Alterar role.
- Bloquear rota sem permissão.
- Bloquear acesso a outro workspace.

---

## Out of Scope

Na v1 não inclui:

- MFA
- SSO
- SAML
- SCIM
- social login
- billing
- impersonation
- device management

---

## Related Documents

- docs/decisions/ADR-002-tenant-isolation.md
- docs/decisions/ADR-003-auth-strategy.md
- docs/platform/02-tenant-model.md
- docs/architecture/04-auth-and-session.md