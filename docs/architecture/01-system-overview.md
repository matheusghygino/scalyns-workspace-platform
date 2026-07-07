# System Overview

## Overview

O Scalyns Workspace Platform é composto por camadas modulares:

- **Platform Portal** — ponto de entrada, login, workspace selector, app launcher
- **Backend API** — autenticação, autorização, regras de negócio
- **CRM App** — primeiro produto operacional
- **ERP App** — segundo produto planejado
- **Background Worker** — jobs futuros
- **PostgreSQL** — banco de dados relacional
- **Integrações externas** — iniciado com conectores
- **Automações** — iniciado no CRM
- **Analytics / BI Hub** — iniciado com semantic layer e dashboard

---

## Core Layers

### Platform Portal (`apps/platform-web`)

Responsável por:

- login / register owner
- sessão e cookies
- workspace selector
- app launcher
- account menu
- global settings futuras
- billing futuro

O Platform Portal NÃO contém telas operacionais de CRM ou qualquer outro app.

---

### Apps Layer (`apps/crm-web`, `apps/erp-web`, futuros)

Responsável por:

- interface específica de cada app
- navegação interna do app
- formulários e visualizações
- dashboards específicos do app
- interação do usuário com os dados

Cada app é um produto independente dentro da plataforma.

---

### API Layer (`apps/api`)

Responsável por:

- autenticação
- autorização (RBAC)
- regras de negócio
- validação (Zod)
- acesso a dados (Drizzle)
- contratos HTTP (REST)
- audit logs
- sessões server-side

Backend único modular na V1. Módulos organizados por domínio: auth, workspaces, memberships, teams, roles, contacts, organizations, fields, pipelines, activities, analytics, dashboard, connectors, ERP futuro, etc.

---

### Worker Layer (`apps/worker`)

Na etapa atual, o worker existe apenas como app/package estrutural. Responsabilidades funcionais abaixo são futuras.

Responsável por:

- jobs assíncronos
- automações futuras
- envio de e-mail futuro
- retries
- ingestão externa futura
- processamento analítico futuro

---

### Database Layer

Responsável por:

- persistência (PostgreSQL)
- isolamento multi-tenant (`workspace_id`)
- relacionamentos
- auditoria
- configurações
- analytics base

---

## Main Domains

### Workspace Core

- auth
- sessions
- users
- workspaces
- memberships
- teams
- roles
- permissions
- workspace_apps (app access control)
- audit logs

---

### CRM

- contacts
- organizations
- contact_emails, contact_phones, contact_addresses, contact_tags
- field_definitions
- pipeline
- leads
- activities
- dashboard / analytics
- email
- automations
- connectors
- people

---

### ERP (App 2 Planejado)

- customers
- vendors
- products and services
- inventory
- quotes
- orders
- invoices / cobranças
- payments and receivables
- expenses and payables
- reports
- settings

---

### Communication

- mailboxes
- email threads
- templates
- campaigns
- notifications

---

### Automation

- workflows
- triggers
- conditions
- actions
- delays

---

### Analytics / BI Hub

- dashboards
- widgets
- metrics
- datasets
- reports

---

## Integration Layer

O sistema está evoluindo para suportar:

- Google Analytics
- Google Ads
- Meta Ads
- CSV
- JSON
- bancos externos
- APIs externas

---

## Event Flow

Eventos importantes devem gerar ou poderão gerar:

- audit logs
- automações
- notificações
- atualizações analíticas

---

## API Style

A API segue:

- REST
- contratos tipados (Zod)
- validação centralizada
- sessão server-side (cookie HTTP-only)
- CSRF protection
- RBAC com visibility scopes

---

## Security

A plataforma utiliza:

- sessões server-side (PostgreSQL)
- cookies HTTP-only, SameSite=Lax
- CSRF tokens (HMAC por sessão)
- RBAC (roles + permissions)
- permission guards
- workspace isolation (`x-workspace-id`)
- audit logs

---

## Initial Infrastructure

Na etapa atual:

- monorepo completo com pnpm + Turborepo
- apps e packages mínimos
- TypeScript compartilhado
- scripts de dev, build, lint, typecheck, test
- Docker Compose com PostgreSQL
- API com Core Foundation completo (Auth, Workspace, RBAC, Sessions, CSRF)
- Contacts module implementado
- Frontend QA funcional em `platform-web`

---

## Scalability Strategy

A arquitetura permite:

- modularização futura
- extração de serviços
- horizontal scaling
- queues
- event bus
- analytics scaling
- multi-app ecosystem

---

## Observability

O sistema possui:

- request ID em todas as requisições
- logs com duração de request
- audit trail
- error tracking básico
- health endpoint (`GET /health`)

---

## Future Compatibility

Compatível futuramente com:

- mobile apps
- public API
- external SDKs
- plugins
- AI integrations
- enterprise environments

---

## Documents Relacionados

- [Monorepo Architecture](./00-monorepo.md)
- [Database Model](./03-database-model.md)
- [Auth and Session](./04-auth-and-session.md)
- [Frontend App Architecture](./07-frontend-app-architecture.md)
- [Platform Vision](../product/00-platform-vision.md)
- [ADR-002 Tenant Isolation](../decisions/ADR-002-tenant-isolation.md)
