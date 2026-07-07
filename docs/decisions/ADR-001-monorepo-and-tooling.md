# ADR-001 — Monorepo and Tooling Strategy

## Status

Accepted

---

## Context

O Scalyns Workspace Platform será um ecossistema modular composto por:

- Workspace Core
- CRM App
- ERP App
- Projects App
- Personal App
- Analytics App

A plataforma precisará compartilhar:

- design system
- autenticação
- permissões
- contratos de API
- SDK
- componentes
- integrações
- modelos de domínio

---

## Decision

A plataforma utilizará:

- monorepo
- pnpm workspaces
- Turborepo
- TypeScript
- React
- Tailwind CSS
- Node.js
- PostgreSQL

---

## Why

Essa abordagem permite:

- compartilhamento de código
- modularidade
- build unificado
- versionamento centralizado
- reuso de componentes
- reuso de domínio
- desenvolvimento mais rápido
- escalabilidade futura

---

## Repository Structure

```txt
/apps
/packages
/docs