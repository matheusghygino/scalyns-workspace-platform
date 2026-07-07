# Workspace Core

## Overview

O Workspace Core é a camada central compartilhada do Scalyns Workspace Platform.

Ele é responsável por funcionalidades globais utilizadas por todos os apps da plataforma.

O objetivo é evitar duplicação de lógica entre apps e garantir consistência organizacional, visual e operacional.

---

## Platform Portal vs Workspace Core vs Apps

| Camada | Localização | Responsabilidade |
|---|---|---|
| **Platform Portal** | `apps/platform-web` | Shell de entrada: login, register, workspace selector, app launcher, account menu, global settings |
| **Workspace Core** | `packages/auth`, `packages/permissions`, `packages/db`, `apps/api` | Auth, sessions, users, workspaces, memberships, roles, permissions, teams, audit |
| **Apps** | `apps/crm-web`, futuros `apps/erp-web`, etc. | Produtos independentes com domínio e interface próprios |

---

## Responsibilities

O Workspace Core é responsável por:

- autenticação
- sessões
- usuários
- workspaces
- memberships
- times
- roles
- permissões
- branding compartilhado
- settings globais
- app launcher
- navegação global
- auditoria
- integrações compartilhadas

---

## Core Philosophy

O Core NÃO deve conter regras específicas de negócio de apps individuais.

Exemplos:

- CRM logic
- ERP logic
- Projects logic
- Personal app logic

Essas responsabilidades pertencem aos respectivos apps.

---

## Workspace Model

Workspace representa:

- empresa
- organização
- tenant lógico

Todos os apps operam dentro de um contexto de workspace.

Cada workspace pode habilitar apps específicos conforme necessidade.

---

## User Model

Usuários são entidades globais.

Usuários podem:

- participar de múltiplos workspaces
- possuir roles diferentes por workspace
- acessar múltiplos apps

---

## Membership Model

Membership é a entidade central de autorização.

Ela conecta:

- user
- workspace
- role
- permissions
- visibility scope

---

## Team Model

Times representam agrupamentos organizacionais.

Objetivos:

- segmentação operacional
- visibilidade
- ownership
- organização comercial

---

## Permissions

Permissões são:

- centralizadas
- granulares
- baseadas em RBAC
- workspace-aware

Formato:

```txt
resource.action.scope
```

---

## Apps Habilitados Por Workspace

Cada workspace pode ativar apps específicos via a tabela `workspace_apps`:

- `workspace_id`
- `app_key` (ex: `"crm"`, `"erp"`, `"projects"`)
- `status` (`enabled`, `disabled`)
- `enabled_at`, `disabled_at`

Na V1, billing real fica fora do escopo, mas o conceito de app access control deve existir desde agora.

O CRM (`app_key: "crm"`) é o primeiro app habilitado por padrão em todo workspace novo. O ERP (`app_key: "erp"`) será o segundo app independente e deve usar o mesmo modelo de app access control.

---

## Documents Relacionados

- [Platform Vision](../product/00-platform-vision.md)
- [App Catalog](./01-app-catalog.md)
- [Tenant Model](./02-tenant-model.md)
- [Branding and App Shell](./03-branding-and-app-shell.md)
- [Frontend App Architecture](../architecture/07-frontend-app-architecture.md)
