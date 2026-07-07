# Monorepo Architecture

## Overview

O Scalyns Workspace Platform utiliza arquitetura monorepo modular com pnpm workspaces e Turborepo.

O objetivo é:

- compartilhar código entre apps
- centralizar design system
- reutilizar domínio e contratos
- reduzir duplicação
- facilitar escalabilidade
- simplificar CI/CD
- manter separação clara entre módulos

---

## Main Structure

```txt
/apps
  /platform-web      # Portal/Shell (login, workspace selector, app launcher)
  /crm-web           # CRM App (primeiro produto)
  /api               # Backend único modular
  /worker            # Background jobs (futuro)

/packages
  /auth              # Auth abstractions
  /db                # Drizzle schema, migrations, client
  /permissions       # Permission resolver
  /core-domain       # Core domain models
  /crm-domain        # CRM domain models
  /api-contracts     # Shared API types/DTOs
  /sdk               # Frontend SDK
  /ui                # Shared React components
  /design-tokens     # CSS variables and tokens
  /config-eslint     # ESLint config
  /config-typescript # TypeScript config
  /config-tailwind   # Tailwind preset
  /events            # Event bus (preparatory)
  /email             # Email abstractions (preparatory)
  /workflows         # Automation engine (preparatory)
  /analytics         # Analytics core (preparatory)

/docs
  /architecture      # System architecture docs
  /decisions         # ADRs
  /platform          # Platform concepts
  /product           # Product vision and scope
  /specs             # Feature specifications
```

---

## Apps Role Mapping

| App | Role | Status |
|---|---|---|
| `platform-web` | Portal/Shell — login, workspace selector, app launcher, settings globais | Core Foundation |
| `crm-web` | CRM App — primeiro produto, independente | V1 |
| `api` | Backend único modular | Core Foundation |
| `worker` | Background jobs | Estrutural (funcional pós-MVP) |

---

## Package Dependencies

```
platform-web → ui, design-tokens, config-tailwind, sdk
crm-web      → ui, design-tokens, config-tailwind, sdk, crm-domain
api          → db, auth, permissions, core-domain, crm-domain, api-contracts
worker       → db, events, email (futuro)
```

---

## Monorepo Principles

1. Packages são a fonte de verdade para domínio, contratos e infraestrutura
2. Apps são thin — consomem packages, não duplicam lógica
3. Cada app define seu próprio layout, rotas e UX
4. O API é único na V1, modular internamente
5. Packages preparatórios (`events`, `email`, `workflows`, `analytics`) existem como estrutura vazia para futura implementação

---

## Tooling

| Ferramenta | Uso |
|---|---|
| pnpm | Package manager + workspaces |
| Turborepo | Task runner (build, lint, typecheck, test) |
| TypeScript | Linguagem |
| Vite | Frontend bundler |
| Drizzle ORM | Database access |
| Zod | Validation |
| ESLint + Prettier | Code quality |
| Docker Compose | Dev PostgreSQL |
| tsx | TypeScript executor |

---

## Documents Relacionados

- [System Overview](./01-system-overview.md)
- [Frontend App Architecture](./07-frontend-app-architecture.md)
- [ADR-001 Monorepo and Tooling](../decisions/ADR-001-monorepo-and-tooling.md)
