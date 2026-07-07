# Frontend App Architecture

## Overview

O Scalyns Workspace Platform separa o frontend em dois níveis:

1. **Platform Portal** (`apps/platform-web`) — Shell de entrada com login, workspace selector e app launcher
2. **Apps** (`apps/crm-web`, `apps/erp-web`, futuros) — Produtos independentes com layout, rotas e UX próprios

---

## Doctrine

> O **Platform Portal** gerencia **acesso**. Os **Apps** entregam **funcionalidade**.

O Platform Portal NÃO contém telas operacionais de CRM (ou qualquer outro app).

O CRM App pode ser lançado sozinho, mesmo antes de outros apps existirem.

---

## Architecture Map

```txt
┌─────────────────────────────────────────────┐
│           Platform Portal (platform-web)     │
│                                             │
│  Login / Register Owner                    │
│  Workspace Selector                        │
│  App Launcher ──┬── CRM App                │
│  Account Menu   ├── ERP App                │
│  Global Settings└── Projects App (futuro)  │
└─────────────────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────┐
│              CRM App (crm-web)              │
│                                             │
│  ┌──────────┬──────────────────────────┐   │
│  │ Sidebar  │ Content Area             │   │
│  │ ├ Dash   │                          │   │
│  │ ├ Contac │  (contacts, pipeline,    │   │
│  │ ├ Pipeli │   activities, etc.)      │   │
│  │ ├ Activi │                          │   │
│  │ └ Settin │                          │   │
│  └──────────┴──────────────────────────┘   │
└─────────────────────────────────────────────┘
```

---

## `apps/platform-web` — Platform Portal

### Responsabilidades

| Funcionalidade | Status |
|---|---|
| Login | Implementado |
| Register Owner | Implementado |
| Workspace Selector | Implementado |
| App Launcher | Estrutural (mostra CRM como único app) |
| Account Menu (logout) | Implementado |
| Debug Page (temporária) | Implementado |
| Global Settings | Futuro |
| Billing / Entitlements | Futuro |

### O que NÃO deve conter

- ❌ Contacts
- ❌ Pipeline
- ❌ Activities
- ❌ Dashboard do CRM
- ❌ Settings do CRM
- ❌ Qualquer tela operacional de app

### Rotas esperadas

```
/                       → Login / Register
/workspaces             → Workspace selector + app launcher
/debug                  → Debug page (temporária)
/access-denied          → Access denied page
/settings               → Global settings (futuro)
/billing                → Billing (futuro)
```

### Layout

Estrutura simples com navegação superior + área de conteúdo:

```txt
┌─────────────────────────────────────────────┐
│ Topbar (Scalyns logo, workspace, user menu) │
├─────────────────────────────────────────────┤
│ Content Area (login, workspace selector,    │
│               app launcher, etc.)            │
└─────────────────────────────────────────────┘
```

---

## `apps/crm-web` — CRM App

### Responsabilidades

| Funcionalidade | Status |
|---|---|
| Contacts (CRUD, search) | Implementado no `crm-web` |
| Organizations (CRUD) | Implementado no `crm-web` |
| Custom Fields | Implementado para contatos, organizações e leads |
| Pipeline (gestão, Kanban, lista) | Implementado no `crm-web` |
| Lead Card Modal | Implementado com 3 colunas, edição inline de campos e gestão de inputs |
| Activities (lista, calendário) | Implementado no `crm-web` |
| Dashboard CRM | Implementado com widgets/analytics |
| Automations | Implementado com builder visual inicial |
| Connectors | Implementado no `crm-web` |
| People | Implementado no `crm-web` |
| CRM Settings | Planejado |

### O que NÃO deve conter

- ❌ Login / Register (usa portal)
- ❌ Workspace Selector (usa portal)
- ❌ App Launcher (usa portal)
- ❌ Settings de outros apps

### Rotas esperadas

O CRM App atual usa uma rota SPA única com query string para a página ativa:

```txt
/?page=dashboard      → CRM Dashboard
/?page=contacts       → Contacts / Organizations
/?page=pipeline       → Pipeline
/?page=activities     → Activities
/?page=automations    → Automations
/?page=connectors     → Connectors
/?page=settings       → CRM Settings placeholder
```

Páginas novas devem seguir esse padrão até haver roteador dedicado.

### Layout — CRMLayout

O CRM App possui layout próprio com sidebar:

```txt
┌─────────────────────────────────────────────┐
│ Topbar (CRM breadcrumb, search, quick add)  │
├──────────┬──────────────────────────────────┤
│ Sidebar  │ Content Area                     │
│ ├ Dash   │                                  │
│ ├ Contac │  (active route content)          │
│ ├ Pipeli │                                  │
│ ├ Activi │                                  │
│ ├ Automa │                                  │
│ ├ Connec │                                  │
│ └ Settin │                                  │
└──────────┴──────────────────────────────────┘
```

### Sidebar CRM

```
CRM
  ├── Dashboard
  ├── Contacts
  ├── Pipeline
  ├── Activities
  ├── Automations
  ├── Connectors
  └── Settings
        ├── General
        ├── Users & Teams
        ├── Pipeline Stages
        ├── Custom Fields
        └── Tags
```

---

## Cross-App Communication

### Como o Platform Portal abre o CRM App

1. Usuário faz login no platform-web
2. Seleciona workspace
3. App Launcher mostra apps habilitados
4. Clica em "CRM" → redireciona para `crm-web` (ou abre em nova aba)
5. CRM App carrega seu layout e faz fetch dos dados com sessão ativa (cookie + `x-workspace-id`)

### Compartilhamento

Ambos os apps compartilham via `packages/`:

- `@scalyns/ui` — componentes base
- `@scalyns/design-tokens` — CSS tokens
- `@scalyns/sdk` — cliente de API compartilhado
- `@scalyns/api-contracts` — tipos de request/response
- `@scalyns/crm-domain` — tipos de domínio CRM

### Auth Flow

- Cookie HTTP-only (`scalyns.sid`) define a sessão
- `x-workspace-id` header em toda request tenant-bound
- `x-csrf-token` header em toda mutation autenticada
- API valida sessão, workspace membership e permissões em toda request

---

## Enabled Apps Per Workspace

Cada workspace tem apps habilitados via `workspace_apps`:

```
workspace_apps
  - workspace_id
  - app_key ("crm", "erp", "projects")
  - status (enabled / disabled)
```

O App Launcher consulta essa tabela para listar apps disponíveis.

Na V1, todo workspace novo habilita CRM por padrão (`app_key: "crm"`).

---

## Como o CRM é Lançado Primeiro

O CRM App é completamente funcional como primeiro produto:

1. Usuário acessa platform-web
2. Login ou register owner
3. Workspace é criado com CRM habilitado
4. App Launcher mostra o CRM
5. Usuário acessa CRM App — todas as funcionalidades disponíveis

Novos apps serão adicionados da mesma forma: cadastrados em `workspace_apps`, com frontend próprio em `apps/<app>-web`. O próximo app planejado é o ERP em `apps/erp-web`.

---

## `apps/erp-web` — ERP App Planejado

### Responsabilidades

| Funcionalidade | Status |
|---|---|
| ERP Dashboard | Planejado |
| Customers / Vendors | Planejado |
| Products & Services | Planejado |
| Inventory | Planejado para V1 |
| Quotes / Orders | Planejado |
| Invoices / Cobranças | Planejado |
| Payments / Receivables | Planejado |
| Expenses / Payables | Planejado |
| ERP Reports | Planejado |
| ERP Settings | Planejado |

O ERP deve ser responsivo, bilíngue (`en` e `pt-BR`) e seguir inicialmente o padrão visual moderno do CRM para acelerar implementação e manter consistência.

---

## Como Novos Apps Serão Adicionados

1. Criar novo app em `apps/<app>-web`
2. Adicionar layout próprio (ex: `ERPLayout`, `ProjectsLayout`)
3. Registrar `app_key` na tabela `workspace_apps`
4. Adicionar ao App Launcher no platform-web
5. Permissões seguem o mesmo modelo RBAC do Core

---

## Frontend Development Status

| Componente | Localização | Status |
|---|---|---|
| Platform Portal | `platform-web/src/app.tsx` | Login, register, workspace selector e app launcher |
| CRM App próprio | `crm-web/` | Implementado como app independente |
| CRM Layout | `crm-web/src/app.tsx` | Implementado com sidebar própria |
| CRM Sidebar | `crm-web/src/app.tsx` | Implementada |
| Contacts Page | `crm-web/src/app.tsx` | Implementada |
| Pipeline Page | `crm-web/src/pages/pipeline-page.tsx` | Implementada |
| Lead Create Modal | `crm-web/src/pages/lead-create-modal.tsx` | Implementado |
| Lead Detail Modal | `crm-web/src/pages/lead-detail-modal.tsx` | Implementado |
| App Launcher | `platform-web/` | Implementado para abrir o CRM com workspace atual |

---

## Estado Atual das Telas

- `apps/platform-web` é o Platform Portal: autenticação, workspaces e app launcher.
- `apps/crm-web` é o CRM operacional independente.
- Contacts e Organizations estão no CRM App, não no Platform Portal.
- Pipeline abre na listagem/gestão de pipelines quando não há pipeline persistido.
- Ao abrir um pipeline, o CRM persiste o último pipeline aberto por workspace no `localStorage`.
- O botão `All pipelines` limpa essa preferência e volta para a listagem.
- Cards/leads podem ser abertos pelo clique no card inteiro na visão Kanban.
- O lead aberto usa modal central grande com contato/organização, campos do card e fluxo de pipeline.
- A coluna central do lead aberto é preenchível diretamente, sem entrar em modo edição.
- `Edit fields` abre tela/modal de configuração dos inputs do card.

## Próximas Mudanças Planejadas

1. Implementar Dashboard real do CRM.
2. Implementar Activities.
3. Evoluir CRM Settings para centralizar pipelines, fields e tags.
4. Refinar warnings de hooks no lint.
5. Remover componentes antigos mantidos temporariamente durante a transição de UI.

---

## Documents Relacionados

- [Platform Vision](../product/00-platform-vision.md)
- [CRM Product Vision](../product/01-crm-product-vision.md)
- [Navigation Map](../product/04-navigation-map.md)
- [Monorepo Architecture](./00-monorepo.md)
- [System Overview](./01-system-overview.md)
- [Workspace Core](../platform/00-workspace-core.md)
- [App Catalog](../platform/01-app-catalog.md)
- [Branding and App Shell](../platform/03-branding-and-app-shell.md)
