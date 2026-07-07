# Tenant Model

## Overview

O Scalyns Workspace Platform utiliza arquitetura multi-tenant baseada em workspace.

Cada workspace representa:

- empresa
- organização
- cliente
- tenant lógico

Todos os dados organizacionais são isolados por workspace.

---

## Tenant Strategy

A plataforma utiliza:

- shared PostgreSQL database
- shared schema
- isolamento lógico por `workspace_id`

---

## Core Principle

Nenhuma entidade tenant-bound pode existir sem:

```txt
workspace_id
```

---

## Workspace Apps

Cada workspace pode habilitar apps específicos.

A tabela `workspace_apps` controla quais apps estão ativos em cada workspace:

```
workspace_apps
  - id
  - workspace_id
  - app_key ("crm", "erp", "projects", ...)
  - status (enabled / disabled)
  - enabled_at
  - disabled_at
```

Na V1, todo workspace novo habilita o CRM por padrão. O ERP será habilitado por workspace quando o App 2 estiver disponível.

Dados de ERP são tenant-bound e devem sempre carregar `workspace_id`, incluindo customers, vendors, products, inventory movements, quotes, orders, invoices/cobranças, payments, expenses e reports materializados quando existirem.

---

## Multi-Workspace User

Usuários podem pertencer a múltiplos workspaces.

Cada membership define:

- role do usuário naquele workspace
- permissions herdadas
- visibility scope
- acesso a apps habilitados no workspace

---

## Data Isolation

Toda query tenant-bound filtra por `workspace_id`.

O middleware `requireWorkspace` valida:

1. sessão ativa
2. usuário autenticado
3. membership ativa no workspace
4. permissões dentro do workspace

---

## Future Multi-Tenancy

A arquitetura pode evoluir para:

- database-per-tenant
- schema-per-tenant
- RLS (Row Level Security)

Sem alterar a lógica de negócio, pois todo acesso já é filtrado por `workspace_id`.

---

## Documents Relacionados

- [Workspace Core](./00-workspace-core.md)
- [App Catalog](./01-app-catalog.md)
- [Auth and Session Architecture](../architecture/04-auth-and-session.md)
- [Tenant Isolation ADR](../decisions/ADR-002-tenant-isolation.md)
