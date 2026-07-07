# Branding and App Shell

## Overview

O Workspace Core é responsável pela experiência visual compartilhada da plataforma.

Todos os apps utilizam:

- design system compartilhado
- branding centralizado
- navegação consistente

---

## Platform Portal vs App Shell

Existem dois níveis de shell:

| Nível | Localização | Responsabilidade |
|---|---|---|
| **Platform Shell** | `apps/platform-web` | Login, register, workspace selector, app launcher, account menu, global settings |
| **App Shell** | `apps/crm-web` (e futuros apps) | Layout interno do app: sidebar do CRM, topbar contextual, área de conteúdo |

O Platform Shell é o ponto de entrada. Cada app tem seu próprio shell interno.

---

## Platform Shell

Responsabilidades do Platform Shell:

- login / register owner
- workspace selector
- app launcher (lista apps habilitados)
- account menu (logout, perfil)
- navegação global mínima
- branding global
- settings globais futuras
- billing / entitlements futuros

O Platform Shell NÃO contém telas operacionais de nenhum app.

---

## App Shell (por app)

Cada app define seu próprio layout interno:

- sidebar com navegação do app
- topbar com breadcrumbs e ações
- área de conteúdo

Exemplo — CRM App Shell:

```txt
┌─────────────────────────────────────────┐
│ Topbar (CRM breadcrumb, ações rápidas)  │
├──────────┬──────────────────────────────┤
│ Sidebar  │ Content Area                 │
│ ├ Dash   │                              │
│ ├ Contac │                              │
│ ├ Pipeli │                              │
│ ├ Activi │                              │
│ └ Settin │                              │
└──────────┴──────────────────────────────┘
```

---

## Design System

O design system é compartilhado via `packages/ui` e `packages/design-tokens`.

Conteúdo:

- tokens de cor, tipografia, espaçamento
- componentes base (botões, inputs, cards, modais)
- layout helpers

Apps podem estender o design system, mas devem manter consistência visual.

---

## Branding

Na V1, branding é global e fixo.

Futuramente, cada workspace poderá customizar:

- logo
- cores primárias
- nome exibido

---

## Layout Structure

Estrutura principal do Platform Shell:

```txt
Topbar (workspace name, account menu)
App Launcher (grid de apps habilitados)
Global Settings (futuro)
```

Estrutura principal do CRM App Shell:

```txt
Topbar (CRM breadcrumb, quick actions)
Sidebar (CRM navigation)
Content Area (contacts, pipeline, etc.)
```

---

## Documents Relacionados

- [Workspace Core](./00-workspace-core.md)
- [App Catalog](./01-app-catalog.md)
- [Navigation Map](../product/04-navigation-map.md)
- [Frontend App Architecture](../architecture/07-frontend-app-architecture.md)
- [Design System](../architecture/06-design-system.md)
