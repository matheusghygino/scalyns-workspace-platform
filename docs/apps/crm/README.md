# Scalyns CRM

CRM product for Scalyns Workspace Platform.

The CRM is the first production app in the platform and is used in dedicated customer deployments. It can run standalone on its own domain or be opened from the Workspace Platform app launcher.

## Location In Workspace

```txt
apps/crm-web/            -> CRM frontend
apps/api/                -> shared API used by CRM, platform and ERP
apps/worker/             -> structural worker package, not yet the primary automation runtime
packages/db/             -> Drizzle schema, migrations and seeds
packages/sdk/            -> browser API helper, i18n and shared utilities
packages/email/          -> email rendering helpers
Dockerfile.crm-web.prod  -> standalone CRM web image
docs/apps/crm/           -> CRM-specific docs
```

## Current Product Areas

- Workspace login/session context.
- Contacts and organizations.
- Pipeline, stages and leads.
- Lead Kanban/list/detail workflows.
- CSV import/export for contacts and leads.
- Activities/tasks with calendar/list views.
- Email accounts, inbox, messages, templates and campaigns.
- Dashboard and analytics widgets.
- Automations with a visual builder and initial synchronous executor.
- Connectors with registry/config UI, OAuth initiation and sync hooks.
- Settings for users, roles, teams, visibility, pipelines and custom fields.

## Architecture Summary

- CRM UI calls the API through `@scalyns/sdk` `fetchJson`.
- API requests are cookie-authenticated.
- Mutations use CSRF tokens.
- Workspace-scoped requests pass `x-workspace-id`.
- Most data is scoped by `workspace_id` and guarded by RBAC permissions.
- Production dedicated deployments serve CRM web at `/` and API at `/api` on the same domain.

## Important Docs

- Current implementation: `docs/product/05-current-crm-implementation.md`
- Product history and roadmap: `docs/product/crm-history-and-roadmap.md`
- Automation MVP notes: `docs/product/06-automation-mvp-plan.md`
- JSM Slack integration plan: `docs/apps/crm/slack-integration-plan.md`

## Standalone Deploy

```bash
docker build -f Dockerfile.crm-web.prod -t scalyns-crm-web .
```

Requires a running Scalyns API instance.

In production, set `VITE_API_URL=/api` for same-domain deployments.

## Development

```bash
pnpm --filter @scalyns/api dev
pnpm --filter @scalyns/crm-web dev
```

Useful validation commands:

```bash
pnpm --filter @scalyns/api typecheck
pnpm --filter @scalyns/crm-web typecheck
pnpm --filter @scalyns/api test
pnpm --filter @scalyns/crm-web build
```

## Notes For Future LLMs

- Do not rely on older README statements saying the CRM/API are placeholders.
- Before implementing new CRM behavior, inspect `apps/crm-web/src/pages`, `apps/api/src/modules` and `packages/db/src/schema`.
- Prefer extending the existing connectors and automations systems for external integrations.
- Slack native integration should be implemented as a connector plus explicit inbound event route(s), not as an unrelated one-off endpoint.

## Related

- [Workspace Platform](https://github.com/matheusghygino/scalyns-workspace-platform)
- [ERP](https://github.com/matheusghygino/scalyns-erp)
