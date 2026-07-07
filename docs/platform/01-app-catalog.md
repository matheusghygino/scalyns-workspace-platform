# App Catalog

## Overview

O Scalyns Workspace Platform é composto por múltiplos apps especializados.

Cada app possui:

- domínio próprio
- regras próprias
- módulos próprios
- interfaces próprias

Todos os apps compartilham o Workspace Core.

---

## Platform Structure

```txt
Workspace Core (shared)
  ├── Auth & Sessions
  ├── Users & Memberships
  ├── Roles & Permissions
  ├── Teams
  │
  └── Apps (per workspace)
        ├── CRM App
        ├── ERP App (App 2 planejado)
        ├── Projects App (futuro)
        └── Personal App (futuro)
```

---

## App Activation Model

Apps são habilitados por workspace via a tabela `workspace_apps`:

```
workspace_apps
  - id
  - workspace_id
  - app_key
  - status (enabled / disabled)
  - enabled_at
  - disabled_at
```

Na V1, billing real fica fora do escopo, mas o modelo de app access control deve existir conceitualmente.

---

## CRM App — Primeiro Produto

O CRM é o primeiro app do ecossistema e será lançado como produto independente.

**App Key:** `"crm"`
**Frontend:** `apps/crm-web`
**Módulos V1:** Contacts, Organizations, Pipeline, Activities, Dashboard básico, Settings básicos

O CRM pode ser o único app ativo no workspace e ainda entregar valor completo.

---

## Apps

| App | App Key | Status |
|---|---|---|
| **CRM** | `"crm"` | App 1 implementado |
| **ERP** | `"erp"` | App 2 planejado |
| **Projects** | `"projects"` | Futuro (gestão de projetos/obras) |
| **Personal** | `"personal"` | Futuro (produtividade pessoal) |

---

## ERP App — Segundo Produto

O ERP será o segundo app independente do ecossistema.

**App Key:** `"erp"`
**Frontend esperado:** `apps/erp-web`
**Módulos V1 planejados:** Dashboard, Customers, Vendors, Products & Services, Inventory, Quotes, Orders, Invoices/Cobranças, Payments, Expenses, Reports, Settings

O ERP deve complementar o CRM no fluxo comercial-operacional: leads e relacionamentos são trabalhados no CRM; clientes, cobranças, estoque e operações financeiras são gerenciados no ERP.

---

## App Independence

Cada app:

- possui seu próprio frontend em `apps/<app>-web`
- possui layout e navegação próprios
- pode ser ativado/desativado por workspace
- compartilha autenticação, sessão e permissões do Core
- pode acessar dados de outros apps via API controlada (ex: ERP vincula clientes a contatos/organizações do CRM)

---

## App Launcher

O Platform Portal (`apps/platform-web`) inclui um **App Launcher** que:

- lista apps habilitados para o workspace atual
- redireciona para o app selecionado
- respeita permissões do usuário

---

## Documents Relacionados

- [Workspace Core](./00-workspace-core.md)
- [Platform Vision](../product/00-platform-vision.md)
- [CRM Product Vision](../product/01-crm-product-vision.md)
- [Frontend App Architecture](../architecture/07-frontend-app-architecture.md)
