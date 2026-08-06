# API

Node.js + TypeScript HTTP API for the Scalyns Workspace Platform, CRM and early ERP modules.

This API is no longer health-check only. It is the central backend used by the CRM web app, platform portal and ERP scaffold.

## Runtime

- Package: `@scalyns/api`
- Local URL: `http://localhost:4000`
- Production path: `/api` behind Traefik, with the reverse proxy stripping `/api`
- Entrypoint: `src/index.ts`
- Server factory: `src/server.ts`
- Router: `src/shared/http/router.ts`
- Database: PostgreSQL through `@scalyns/db` and Drizzle ORM

## Commands

```bash
pnpm --filter @scalyns/api dev
pnpm --filter @scalyns/api dev:once
pnpm --filter @scalyns/api typecheck
pnpm --filter @scalyns/api build
pnpm --filter @scalyns/api test
pnpm --filter @scalyns/api lint
```

## Request Model

- Auth uses session cookies.
- Mutating browser requests use CSRF via `GET /auth/csrf` and `x-csrf-token`.
- Workspace-scoped requests use `x-workspace-id`.
- The router builds a request context containing `db`, `env`, `logger`, auth/session data and current workspace membership when applicable.
- Production CORS is limited by `TRUSTED_ORIGINS`.
- Security headers are applied in `src/server.ts`.

## Important Environment Variables

- `DATABASE_URL`: PostgreSQL connection.
- `PUBLIC_APP_URL`: public app URL used by auth/invitations and callbacks.
- `TRUSTED_ORIGINS`: allowed browser origins in production.
- `CSRF_SECRET`: required in production.
- `SECRETS_ENCRYPTION_KEY`: required in production; used to encrypt stored secrets such as email credentials.
- `PLATFORM_SMTP_*`: platform transactional email/invitation sender.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`: connector OAuth.
- `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`: connector OAuth.
- `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI`, `SLACK_SIGNING_SECRET`: Slack connector OAuth and event verification.
- `JOBBER_CLIENT_ID`, `JOBBER_CLIENT_SECRET`, `JOBBER_REDIRECT_URI`: optional managed Jobber OAuth defaults. Workspaces can also save customer-owned Jobber App credentials from the connector UI.
- `GOOGLE_ADS_DEVELOPER_TOKEN`: Google Ads sync.

## Registered Modules

Routes are registered in `src/server.ts`.

- `auth`: register owner, login/logout, password reset, invitations, session context, CSRF.
- `workspaces`: workspace CRUD, app list, session workspace switch, invitations.
- `contacts`: people contacts, tags, CSV import/export, scoped CRUD.
- `organizations`: organization CRUD.
- `fields`: custom fields for contacts, organizations and leads.
- `pipelines`: pipelines, stages, leads, tags, lead move, lead CSV import/export.
- `activities`: activities, activity types, tags, related activity lookups.
- `analytics`: datasets, metrics, dimensions and query execution.
- `dashboard`: dashboard layout and widgets.
- `automations`: automation flows, runs, webhook endpoint records.
- `connectors`: connector registry/configs, OAuth initiation/callbacks, sync.
- `email`: accounts, sync, threads, messages, templates, campaigns, tracking.
- `memberships`: workspace member management.
- `roles`: roles and permissions.
- `teams`: teams and team membership.
- `users`: user profile/update endpoints.
- `people`: internal people/employee records.
- `erp`: early ERP modules for customers, vendors, items, inventory, quotes, orders, invoices and payments.

## CRM-Critical Routes

Common routes used by the CRM app:

```txt
GET    /auth/me
POST   /auth/login
POST   /auth/logout
GET    /auth/csrf
POST   /workspaces/switch
GET    /contacts
POST   /contacts
GET    /organizations
POST   /organizations
GET    /pipelines
GET    /pipelines/:id/stages
GET    /leads
POST   /leads
POST   /leads/:id/move
PATCH  /leads/:id
DELETE /leads/:id
GET    /activities
POST   /activities
GET    /email/accounts
GET    /email/threads
POST   /email/messages/send
GET    /automations
POST   /automations
POST   /automations/:id/activate
GET    /connectors/registry
GET    /connectors/configs
POST   /connectors/configs
POST   /connectors/oauth/initiate
GET    /connectors/slack/callback
POST   /connectors/slack/events
GET    /connectors/slack/configs/:id/channels
POST   /connectors/slack/configs/:id/test-message
```

## Automations Current Reality

The database and CRUD APIs support automation flows and run history. Execution is currently synchronous from pipeline service methods.

Implemented execution path:

- `moveLead` in `modules/pipelines/pipeline.service.ts` emits `lead.moved` only when the destination stage status remains `open`.
- `runLeadMovedAutomations` finds active `lead.moved` flows.
- The graph is read from `automation_flows.triggerConfig.graph`.
- Matching trigger nodes are followed through graph edges to reachable action nodes.
- Implemented action executors: `move_lead`, `send_email`.
- Run history is inserted into `automation_runs`.
- Event history is inserted into `automation_event_logs`.

Known gap:

- The CRM UI exposes `call_webhook`, but the API executor does not yet call external webhooks.
- Lead `won` and `lost` audit actions exist, but automation execution is not yet wired for dedicated `lead.won` or `lead.lost` triggers.

## Connectors Current Reality

Connector configs are stored in `connector_configs`; OAuth tokens are stored in `oauth_tokens`.

Current registry lives in `modules/connectors/connector.registry.ts`. OAuth helper logic currently supports Google, Meta and Slack. Sync logic is implemented in `connector.sync.ts` for analytics/data connectors.

Slack is implemented as the first operational CRM integration connector:

- Slack OAuth is initiated through the generic connector OAuth endpoint.
- Slack callback stores the bot token encrypted in `oauth_tokens`.
- Slack team metadata and channel/pipeline settings are stored in `connector_configs.config`.
- Slack CRM settings are stored under `connector_configs.config.crm` with `inboundLeads` and `leadWonNotification` sections.
- Public Slack Events API endpoint: `POST /connectors/slack/events`.
- Authenticated Slack helper endpoints list channels and send a test message for the connector setup UI.
- The Slack event endpoint verifies `x-slack-signature` and `x-slack-request-timestamp` with `SLACK_SIGNING_SECRET`.
- Structured Slack messages with `nome`, `numero` and `endereco` create CRM leads in the configured Sales pipeline.
- Lead-won pipeline transitions post to the configured Slack won channel when available.

Security note for future integrations:

- `shared/crypto/secrets.ts` already exposes `encryptSecret` and `decryptSecret`.
- New provider tokens, including Slack, should be encrypted before storage.
- Avoid returning raw token values in API responses.

## Database

Schema is in `packages/db/src/schema`. Migrations are in `packages/db/migrations`.

Important CRM tables include:

- Workspace/auth: `users`, `sessions`, `workspaces`, `workspace_memberships`, `workspace_apps`, `invitations`, `roles`, `permissions`, `role_permissions`, `teams`, `team_members`.
- CRM entities: `contacts`, `contact_emails`, `contact_phones`, `contact_addresses`, `contact_tags`, `organizations`, `organization_emails`, `organization_phones`, `leads`, `pipelines`.
- Configuration: `field_definitions`, `dashboards`, `analytics`, `connectors`.
- Operations: `activities`, `activity_types`, `activity_tags`, `email`, `automations`, `audit_logs`.

## Implementation Notes For Future LLMs

- Check the route module, service and repository before changing behavior.
- Preserve workspace isolation by always filtering by `workspaceId`.
- Use existing RBAC helpers in `shared/rbac` and `requirePermission` middleware.
- Use `readJson` validators with Zod schemas for request bodies.
- Add or update Drizzle schema and SQL migrations together for schema changes.
- For Slack inbound events, add a dedicated public callback route with signature verification instead of reusing browser-authenticated routes.
