# Scalyns Workspace Platform

Modular business operating platform for small and medium-sized companies.

## Repositories

- **Workspace Platform** — this repo. Platform Portal, API, shared packages, deployment orchestration.
- [scalyns-crm](https://github.com/matheusghygino/scalyns-crm) — CRM product (standalone or inside workspace).
- [scalyns-erp](https://github.com/matheusghygino/scalyns-erp) — ERP product (standalone or inside workspace).

## Apps

| App | Location | Status |
|-----|----------|--------|
| Platform Portal | `apps/platform-web` | Active |
| CRM | `apps/crm-web` | Active |
| ERP | `apps/erp-web` | Scaffold |

## Stack

- pnpm workspaces + Turborepo
- TypeScript + React + Tailwind CSS
- Node.js + PostgreSQL + Drizzle ORM
- Docker Compose

## Development

```bash
docker compose up -d --build
```

- Portal: http://localhost:3000
- CRM: http://localhost:3001
- ERP: http://localhost:3002
- API: http://localhost:4000

## Production

See [`docs/deploy/multi-client-production.md`](docs/deploy/multi-client-production.md).
