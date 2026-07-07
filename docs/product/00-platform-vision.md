# Platform Vision

## Overview

O Scalyns Workspace Platform é um ecossistema modular onde o **Portal/Shell** gerencia identidade, sessões e acesso a apps, enquanto **Apps independentes** (começando pelo CRM) entregam as funcionalidades operacionais.

A plataforma NÃO é um app único que faz tudo. Ela é o ponto de entrada compartilhado para múltiplos produtos.

---

## Vision

Criar um ecossistema onde:

- cada workspace ativa os apps que precisa
- o shell da plataforma cuida de login, sessão, navegação global e branding
- cada app é lançável como produto independente
- o CRM é o primeiro app e pode existir sozinho
- novos apps são adicionados sem reescrever o Core, começando pelo ERP como segundo app independente

---

## Core Philosophy

| Camada | Responsabilidade |
|---|---|
| **Portal / Shell** | Login, register, workspace selector, app launcher, account menu, branding global, settings globais, billing futuro |
| **Workspace Core** | Auth, sessões, users, memberships, roles, permissions, teams, audit |
| **Apps** | CRM, ERP, Projects, Personal — cada um com domínio, interface e regras próprias |
| **Shared Infrastructure** | API modular única, worker, design system, SDK, contracts |

---

## Platform Structure

```txt
Scalyns Workspace Platform (Portal/Shell)
  ├── Auth & Session
  ├── Workspace Selector
  ├── App Launcher
  ├── Global Settings
  │
  └── Apps (habilitados por workspace)
        ├── CRM App (App 1 — primeiro produto)
        ├── ERP App (App 2 — próximo produto)
        ├── Projects App (futuro)
        └── Personal App (futuro)
```

---

## Main Problem

Empresas pequenas e médias frequentemente utilizam:

- planilhas
- CRMs limitados
- ferramentas desconectadas
- dashboards separados
- múltiplos logins
- processos manuais

Isso gera:

- perda de leads
- retrabalho
- falta de visibilidade
- baixa produtividade
- decisões sem dados

---

## Main Goals

A plataforma deve:

- centralizar identidade e acesso
- isolar dados por workspace
- permitir ativação modular de apps
- o CRM ser o primeiro produto lançável
- o ERP complementar o CRM como segundo app operacional do workspace
- suportar múltiplos negócios e múltiplos apps
- crescer de forma modular e previsível

---

## Target Audience

Inicialmente:

- construção civil
- facilities
- limpeza
- empresas de serviços
- times comerciais pequenos e médios
- operações de campo

---

## Documents Relacionados

- [CRM Product Vision](./01-crm-product-vision.md)
- [MVP Scope](./02-mvp-scope.md)
- [Workspace Core](../platform/00-workspace-core.md)
- [App Catalog](../platform/01-app-catalog.md)
- [Tenant Model](../platform/02-tenant-model.md)
- [Frontend App Architecture](../architecture/07-frontend-app-architecture.md)
