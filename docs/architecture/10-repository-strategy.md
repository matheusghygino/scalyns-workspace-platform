# Repository Strategy

## Overview

Scalyns Workspace Platform must be structured as a multi-product ecosystem where each major app can live, evolve, deploy and be versioned independently.

The current workspace can be used as the integration/development workspace, but the target architecture is not one inseparable product repository.

## Self-Hosted / Standalone Model

Each app (CRM, ERP) follows the same self-hosted deployment model:

- The app can be deployed standalone on a client's own subdomain.
- The app can also run inside the Workspace Platform as one of the enabled apps.
- Each app has its own Docker image, its own database tables (same Postgres instance or separate), and its own API routes.
- Workspace Platform acts as the integrator/shell: it provides auth, session, workspace selection, app launcher and cross-app navigation.
- A client can buy only CRM, only ERP, or both, and the Workspace Platform ties them together.
- Both standalone and workspace deployments use the same codebase, same images, same migrations.

Deployment targets:

```txt
crm.clientdomain.com        → CRM standalone
erp.clientdomain.com        → ERP standalone
app.clientdomain.com/crm    → CRM inside workspace
app.clientdomain.com/erp    → ERP inside workspace
```

---

## Target Repositories

Recommended GitHub repositories:

```txt
scalyns-workspace-platform
scalyns-crm
scalyns-erp
scalyns-packages
```

Alternative if shared packages remain inside platform temporarily:

```txt
scalyns-workspace-platform
scalyns-crm
scalyns-erp
```

---

## Repository Responsibilities

### `scalyns-workspace-platform`

Owns the platform shell and integration layer.

Responsibilities:

- Platform Portal / Shell
- auth/session/workspace core
- app launcher
- workspace app activation
- shared deployment orchestration
- app catalog
- cross-app routing rules
- global docs and ADRs
- integration contracts between apps

It should not own operational CRM or ERP screens.

### `scalyns-crm`

Owns the CRM product.

Responsibilities:

- CRM frontend
- CRM product docs/specs
- CRM domain logic
- CRM migrations/modules if extracted
- CRM-specific tests
- CRM release/versioning

CRM must be able to run as a standalone product connected to Workspace Core.

### `scalyns-erp`

Owns the ERP product.

Responsibilities:

- ERP frontend
- ERP product docs/specs
- ERP domain logic
- ERP migrations/modules if extracted
- ERP-specific tests
- ERP release/versioning

ERP must be able to run as a standalone product connected to Workspace Core.

### `scalyns-packages` Optional

Owns shared packages if/when extracted.

Examples:

- SDK
- UI components
- design tokens
- API contracts
- auth utilities
- permissions constants
- i18n base

---

## Current Transitional Structure

The current codebase is still a workspace/monorepo-style implementation.

Current locations:

```txt
apps/platform-web
apps/crm-web
apps/api
packages/*
docs/*
```

This is acceptable as an integration workspace while the products are still being shaped.

However, docs and code boundaries must prepare for extraction.

---

## Target Runtime Relationship

```txt
Workspace Platform
  -> authenticates user
  -> validates workspace membership
  -> lists enabled apps
  -> launches CRM or ERP

CRM App
  -> uses Workspace session
  -> calls CRM APIs
  -> links to ERP through controlled handoff

ERP App
  -> uses Workspace session
  -> calls ERP APIs
  -> links to CRM through controlled references
```

---

## Git Boundary Rules

- CRM code should not import ERP internal modules.
- ERP code should not import CRM internal modules.
- Both apps may import shared SDK/contracts/UI packages.
- Cross-app communication must happen through public API contracts or explicit shared types.
- Shared code must live in shared packages, not copied between apps.
- Each app should have its own docs tree.
- Each app should be deployable independently.

---

## Documentation Boundary

Recommended docs layout in the integration workspace:

```txt
docs/
  platform/
  architecture/
  decisions/
  apps/
    crm/
      product/
      specs/
      architecture/
      decisions/
    erp/
      product/
      specs/
      architecture/
      decisions/
```

Existing CRM docs are still in legacy global folders and can be moved later. New ERP docs already use `docs/apps/erp`.

---

## Extraction Path

### Phase 1

Keep implementation in the integration workspace, but enforce boundaries in docs and folder naming.

### Phase 2

Move CRM docs/code into a `scalyns-crm` repo while keeping shared contracts in platform or packages.

### Phase 3

Build ERP in `scalyns-erp` repo from the start or extract it early from `apps/erp-web`.

### Phase 4

Use platform repo to compose deployments through package versions, Docker images or Git submodules/subtrees only if truly needed.

---

## Recommended Decision

Build ERP as a separate product boundary from day one.

Even if development starts inside this workspace for speed, its folder, docs, APIs, permissions and package boundaries must assume future repository extraction.

---

## Related Documents

- [Frontend App Architecture](./07-frontend-app-architecture.md)
- [Cross-App Data Sharing](./09-cross-app-data-sharing.md)
- [ERP Architecture](../apps/erp/architecture/08-erp-architecture.md)
