# ADR-003 — Auth Strategy

## Status

Accepted

---

## Context

O Scalyns Workspace Platform precisa de autenticação segura para um ambiente multi-tenant, multiusuário e modular.

A autenticação deve suportar:

- login
- logout
- recuperação de senha
- sessões seguras
- múltiplos workspaces por usuário
- convites
- roles
- permissões
- proteção de rotas
- futura expansão para mobile apps, API pública e integrações externas

---

## Decision

A plataforma utilizará autenticação baseada em:

- sessão server-side para o web app
- cookie HTTP-only seguro
- CSRF protection
- refresh controlado no backend
- JWT apenas para casos específicos futuros, como API pública, mobile app ou integrações externas

Na v1, o app web não dependerá de JWT armazenado no frontend.

---

## Why

Essa decisão reduz riscos como:

- roubo de token via XSS
- armazenamento inseguro no browser
- inconsistência entre frontend e backend
- dificuldade para invalidar sessões

Sessões server-side permitem:

- logout real
- invalidação imediata
- controle por dispositivo
- auditoria
- revogação ao alterar senha ou remover usuário

---

## Auth Flow

### Register Owner

O primeiro usuário cria:

- conta de usuário
- workspace inicial
- membership como Owner
- sessão autenticada

---

### Login

O usuário informa:

- e-mail
- senha

O backend valida as credenciais e cria uma sessão.

A resposta define um cookie seguro com a referência da sessão.

---

### Logout

O backend invalida a sessão atual.

O cookie é limpo no cliente.

---

### Forgot Password

O usuário solicita recuperação de senha.

O sistema gera token temporário com expiração.

---

### Reset Password

O usuário define nova senha.

Após sucesso:

- tokens antigos são invalidados
- sessões antigas são encerradas
- nova autenticação é exigida

---

## Session Model

A entidade `sessions` deve armazenar:

- id
- user_id
- created_at
- expires_at
- revoked_at
- ip_address
- user_agent
- last_used_at

Sessões devem ser revogáveis individualmente.

---

## Cookie Policy

Cookies de sessão devem ser:

- HTTP-only
- Secure em produção
- SameSite=Lax ou Strict
- com expiração controlada
- não acessíveis via JavaScript

---

## Current Workspace

Após login, o usuário poderá selecionar ou continuar no último workspace ativo.

O backend sempre validará:

- usuário autenticado
- membership ativo
- workspace atual
- permissões no workspace

---

## Authorization

Autenticação responde:

> Quem é o usuário?

Autorização responde:

> O que esse usuário pode fazer neste workspace?

A autorização será baseada em:

- workspace_membership
- role
- permissions
- visibility scope
- ownership
- team

---

## Frontend Guards

O frontend deverá ter:

- protected routes
- permission guards
- role-aware navigation
- conditional rendering
- access denied pages

O frontend melhora UX, mas não é fonte de segurança.

---

## Backend Guards

Toda rota protegida deverá validar:

1. sessão ativa
2. usuário ativo
3. workspace atual
4. membership ativo
5. permissão necessária
6. escopo de visibilidade

---

## Public Routes

Rotas públicas:

- login
- signup/register-owner
- forgot-password
- reset-password
- accept-invitation

---

## Private Routes

Rotas privadas exigem sessão válida.

Exemplos:

- dashboard
- contacts
- pipeline
- activities
- email
- automations
- analytics
- settings

---

## Invitation Auth

Convites terão token único com expiração.

Ao aceitar convite:

- usuário existente pode entrar no workspace
- novo usuário define senha
- membership é ativado
- convite é marcado como usado

---

## Password Rules

Na v1:

- mínimo de 8 caracteres
- hash seguro no backend
- nunca armazenar senha em texto puro
- reset token com expiração
- invalidar sessões após troca de senha

---

## Future Compatibility

A arquitetura deve permitir futuramente:

- MFA
- SSO/SAML
- OAuth social login
- API tokens
- mobile auth
- device management
- enterprise security policies

---

## Out of Scope

Na v1 não serão implementados:

- MFA
- SSO
- SAML
- SCIM
- social login
- passkeys
- API tokens públicos
- impersonation
- billing-based auth restrictions

---

## Consequences

### Positivas

- maior segurança para web app
- invalidação simples de sessão
- menor exposição a XSS
- controle centralizado
- boa base para RBAC

### Negativas

- exige armazenamento de sessões
- exige proteção CSRF
- menos simples que JWT puro
- mobile exigirá estratégia própria futura

---

## Related Documents

- docs/decisions/ADR-002-tenant-isolation.md
- docs/platform/02-tenant-model.md
- docs/architecture/04-auth-and-session.md
- docs/specs/00-auth-users-teams.spec.md

---

## Pending Decisions

- duração padrão da sessão
- lembrar dispositivo
- limite de sessões simultâneas
- estratégia final de CSRF
- uso de Redis ou PostgreSQL para session store