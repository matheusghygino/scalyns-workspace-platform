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
- Email Marketing workspace with overview dashboard (real KPIs/series), campaign table with actions,
  guided creation wizard (audience → content → configuration → review), block-based visual email editor
  (plus HTML/plain-text modes), template gallery with a Scalyns library, per-campaign reports
  (recipients, links, timeline) and sender/domain/tracking/suppression settings. Scheduled campaigns and
  the delivery queue are processed by the worker (`/internal/jobs/email-queue`).
- SMS Marketing workspace with the same structure: overview dashboard (delivery, click and reply KPIs),
  campaign table with status actions, guided wizard (audience → message → review), SMS template gallery
  with a bilingual Scalyns library, per-campaign report with recipient timelines, and settings with Quo
  senders, per-segment limits and opt-out/suppression management. Scheduled SMS campaigns and the queue
  are processed by the worker (`/internal/jobs/sms-queue`); STOP/SAIR replies are recorded as opt-outs
  when campaign replies are synced.
- Social media workspace with multi-client Instagram and Facebook Page accounts, draft/approval workflow,
  scheduling, publishing, unified comments/reviews inbox and per-account health. The worker processes
  `/internal/jobs/social-publish-queue` and `/internal/jobs/social-sync-queue`; setup and Meta App Review
  steps are documented in [social-media.md](social-media.md).
- Dashboard and analytics widgets.
- Dashboards workspace with shared and personal dashboards, templates, edit mode (add/resize/reorder
  widgets), real sales/operations KPIs, verifiable attention points, data drill-down and structured PDF
  and Excel reports generated server-side. Metrics use closing dates for won/lost, group monetary values
  by currency and respect lead/activity access scopes.
- Automations with a visual builder and initial synchronous executor.
- Automations workspace with a guided editor (stage-change trigger → move lead / send email),
  recipe templates, run history, status filters and a built-in guide. Only the stage-change trigger and
  the move-lead/send-email actions are executed by the current engine; conditions, waits, webhooks and
  other triggers are presented as coming soon.
- In-app guides (Automações, Email Marketing, SMS Marketing and Integrações) available from the page
  headers with step-by-step instructions, best practices and current limitations.
- Connectors with registry/config UI, OAuth initiation and sync hooks.
- App Marketplace integrations area: catalog with search, categories, featured cards and per-integration
  detail pages (overview, how-it-works, setup, help with step-by-step tutorials), plus a "My integrations"
  view with connection management. Catalog metadata lives in `apps/crm-web/src/pages/integrations/catalog.ts`
  and is driven by the API connector registry — only implemented capabilities are presented.
- Settings for users, roles, teams, visibility, pipelines and custom fields.

## Architecture Summary

- CRM UI calls the API through `@scalyns/sdk` `fetchJson`.
- API requests are cookie-authenticated.
- Mutations use CSRF tokens.
- Workspace-scoped requests pass `x-workspace-id`.
- Most data is scoped by `workspace_id` and guarded by RBAC permissions.
- Production dedicated deployments serve CRM web at `/` and API at `/api` on the same domain.

## Important Docs

- Functional knowledge base for LLMs (Portuguese): [Scalyns CRM — Base de conhecimento](scalyns-crm-base-de-conhecimento-llm.md)
- Current implementation: `docs/product/05-current-crm-implementation.md`
- Product history and roadmap: `docs/product/crm-history-and-roadmap.md`
- Automation MVP notes: `docs/product/06-automation-mvp-plan.md`
- JSM Slack integration plan: `docs/apps/crm/slack-integration-plan.md`
- Social media module: [social-media.md](social-media.md)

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
