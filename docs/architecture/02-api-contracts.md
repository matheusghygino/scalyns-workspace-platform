# API Contracts

## Overview

A plataforma utiliza:

- REST
- contratos tipados com Zod
- DTOs compartilhados via `packages/api-contracts`
- validação centralizada
- versionamento consistente

O objetivo é garantir:

- alinhamento frontend/backend
- previsibilidade
- documentação automática
- integração futura
- geração de SDKs

---

## API Style

A API segue padrão REST.

Exemplos:

```txt
GET /contacts
POST /contacts
PATCH /contacts/:id
DELETE /contacts/:id
```

---

## API Structure

A API é um backend único modular (`apps/api`), organizado por domínio:

```
apps/api/src/modules/
  /auth         # Register, login, logout, forgot/reset password, CSRF, debug
  /workspaces   # Create, list, switch workspace, invitations
  /memberships  # List, update memberships
  /roles        # CRUD roles
  /teams        # CRUD teams, team members
  /users        # List workspace users
  /contacts     # CRUD contacts, search, duplicate detection
  /organizations# CRUD organizations
  /pipelines    # Pipelines, stages, leads and pipeline tags
  /activities   # Activities, calendar and activity tags/types
  /dashboard    # Dashboard widgets and analytics queries
  /analytics    # Datasets and metrics
  /automations  # Workflow CRUD, runs and webhook endpoints
  /connectors   # Connector catalog, configs and sync
  /fields       # Custom field definitions
  /audit        # Audit log creation
```

New CRM modules should follow the existing pattern: `<domain>.routes.ts`, `<domain>.service.ts`, optional repository layer, Zod validators, and explicit registration in `apps/api/src/server.ts`.

---

## Shared Contracts

`packages/api-contracts` contém:

- tipos de request/response
- DTOs compartilhados
- contratos de API

---

## Validation

Toda validação usa Zod:

- schemas de entrada (request body, query params)
- schemas de saída (response)
- validação de env
- validação de permissões

---

## Auth

- Sessões server-side via PostgreSQL
- Cookies HTTP-only (`scalyns.sid`)
- CSRF tokens (HMAC por sessão)
- Header `x-workspace-id` para contexto de workspace
- Header `x-csrf-token` para proteção CSRF em mutations
- Header `x-request-id` para tracing

---

## Error Format

Erros seguem formato padrão:

```json
{
  "error": "code_string",
  "message": "Human readable message"
}
```

Erros de validação incluem issues do Zod:

```json
{
  "error": "validation_error",
  "issues": [...]
}
```

---

## CORS

Configurado para desenvolvimento local:

- `access-control-allow-origin`: `http://localhost:3000` (platform-web)
- `access-control-allow-credentials`: `true`
- Métodos: `GET`, `POST`, `PATCH`, `DELETE`, `OPTIONS`
- Headers: `content-type`, `x-workspace-id`, `x-csrf-token`, `x-request-id`

---

## Versioning

Na V1, a API não é versionada por URL. Versionamento será adicionado quando necessário para compatibilidade com SDKs e apps externos.

---

## Documents Relacionados

- [Auth and Session Architecture](./04-auth-and-session.md)
- [System Overview](./01-system-overview.md)
- [Frontend App Architecture](./07-frontend-app-architecture.md)
- [ADR-003 Auth Strategy](../decisions/ADR-003-auth-strategy.md)
