# Navigation Map

## Overview

O Scalyns Workspace Platform tem navegação em dois níveis:

- **Platform Navigation:** login, workspace selector, app launcher
- **App Navigation:** navegação interna de cada app (ex: CRM sidebar)

---

## Navigation Principles

A navegação deve ser:

- clara
- rápida
- previsível
- contextual
- modular
- preparada para múltiplos apps
- permission-aware

---

## Platform Navigation Flow

```txt
Login / Register Owner
  └── Workspace Selector
        └── App Launcher
              ├── CRM App (abre crm-web)
              ├── ERP App (App 2 planejado)
              ├── Projects App (futuro)
              └── Account Menu (logout, perfil)
```

---

## CRM App Navigation (V1)

Dentro do CRM App (`apps/crm-web`):

```txt
CRM App Shell
  ├── Dashboard
  ├── Contacts
  │     ├── Contact List
  │     ├── Contact Detail
  │     └── Organizations
  ├── Pipeline
  │     ├── Kanban View
  │     ├── List View
  │     └── Lead Detail
  ├── Activities
  │     ├── Activity List
  │     └── Calendar View
  ├── Automations
  │     ├── Workflow List
  │     └── Visual Builder
  ├── Email
  ├── People
  ├── Connectors
  │     ├── Connector Catalog
  │     └── Sync Status
  └── Settings
        ├── Workspace Settings
        ├── Users & Teams
        ├── Pipeline Settings
        └── Custom Fields
```

O CRM App atual usa navegação interna controlada por estado e query string (`?page=dashboard`, `?page=contacts`, etc.), não rotas file-based. A sidebar é definida em `apps/crm-web/src/app.tsx`.

People / Gestão de Pessoas entra nesse mesmo shell, como item da sidebar e página `?page=people`, sem criar app ou layout paralelo.

---

## ERP App Navigation (Planejado)

Dentro do ERP App (`apps/erp-web`):

```txt
ERP App Shell
  ├── Dashboard
  ├── Customers
  ├── Vendors
  ├── Products & Services
  ├── Inventory
  ├── Quotes
  ├── Orders
  ├── Invoices
  ├── Payments
  ├── Expenses
  ├── Reports
  └── Settings
```

Portuguese labels must include `Cobranças` for Invoices.

---

## Permission-Aware Navigation

Navegação deve respeitar permissões do usuário:

- itens sem permissão são ocultados
- acesso direto a URLs protegidas resulta em "Access Denied"
- frontend melhora UX, backend é fonte de segurança

---

## Workspace Switcher

Disponível no topo da plataforma:

- dropdown com workspaces do usuário
- switch atualiza `x-workspace-id` e recarrega o contexto
- último workspace usado é salvo na sessão

---

## App Launcher

Disponível após selecionar workspace:

- grade de apps habilitados para o workspace
- cada app abre em sua própria URL
- CRM é o primeiro app implementado
- ERP é o segundo app planejado

---

## Responsive Strategy

Na estratégia atual:

- desktop e notebook são alvos primários
- tablet e mobile devem funcionar desde o início para novos apps
- telas densas devem quebrar layout sem cortar dados essenciais

---

## Documents Relacionados

- [Platform Vision](./00-platform-vision.md)
- [CRM Product Vision](./01-crm-product-vision.md)
- [Branding and App Shell](../platform/03-branding-and-app-shell.md)
- [Frontend App Architecture](../architecture/07-frontend-app-architecture.md)
- [User Roles & Permissions](./03-user-roles-permissions.md)
