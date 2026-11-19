# CRM Web

React + Vite frontend for the Scalyns CRM application.

This app is no longer a placeholder. It is the operational CRM UI used by current dedicated client deployments. It can run as a standalone CRM product or be opened from the Workspace Platform app launcher with a `workspaceId` query parameter.

## Runtime

- Package: `@scalyns/crm-web`
- Local URL: `http://localhost:3001`
- Production path: `/` on the customer CRM domain
- API base URL: `VITE_API_URL`, defaulting to `/api` through `@scalyns/sdk`
- Workspace selection: URL `workspaceId`, session workspace, then `localStorage`
- Main entry: `src/main.tsx`
- App shell: `src/app.tsx`

## Commands

```bash
pnpm --filter @scalyns/crm-web dev
pnpm --filter @scalyns/crm-web typecheck
pnpm --filter @scalyns/crm-web build
pnpm --filter @scalyns/crm-web lint
```

## Navigation And Pages

The CRM page state is stored in `localStorage` under `scalyns_crm_page` and mirrored to the URL as `?page=`.

Current pages in `src/pages`:

- `dashboard-page.tsx`: analytics dashboard, widgets, filters, refresh.
- `people-page.tsx`: internal people/team management area.
- `pipeline-page.tsx`: pipeline management, Kanban/list views, lead CRUD, CSV import/export, lead detail modal.
- `activities-page.tsx`: activity/task CRUD, calendar/list views, activity types/tags.
- `email-accounts-page.tsx`: SMTP/IMAP accounts, inbox and 1:1 email compose.
- `email-marketing-page.tsx`: templates, campaign builder, audience selection and campaign analytics.
- `automations-page.tsx`: visual automation builder and workflow list.
- `settings-page.tsx`: workspace settings, users, teams, roles, visibility, pipelines, custom fields, integrations pointers.
- `connectors-page.tsx`: connector registry/config UI, OAuth initiation, sync/remove actions.

## Auth And Workspace Context

`src/app.tsx` loads context through `GET /auth/me` and may call `POST /workspaces/switch` when a `workspaceId` is present in the URL.

Important behavior:

- Requests use `fetchJson` from `@scalyns/sdk`.
- Mutating requests pass `csrf: true` so the SDK fetches `GET /auth/csrf` and sends `x-csrf-token`.
- Workspace-scoped requests pass `x-workspace-id` via `fetchJson(..., { workspaceId })`.
- Session cookies are used with `credentials: include`.
- Invitation acceptance is handled directly in the CRM app when the URL contains `?invitation=`.

## CRM Domain Areas

### Contacts And Organizations

The CRM supports people and organizations as separate but related CRM entities. Contacts can have multiple emails, phones, addresses, tags and custom fields. Organizations can also have emails, phones, domain and custom fields.

CSV contact import/export uses JSON requests rather than multipart in the current implementation.

### Pipeline And Leads

Pipelines are workspace-scoped. A pipeline has stages, and leads/cards live inside a pipeline stage.

Important UI behavior:

- The selected pipeline is persisted per workspace in `localStorage`.
- Clicking `All pipelines` clears the persisted open pipeline.
- Kanban drag/drop calls `POST /leads/:id/move`.
- Lead detail is a modal with contact/org quick actions, editable card fields and stage movement controls.
- Lead creation can link existing contacts/orgs or create them inline.

### Activities

Activities can be linked to contacts, organizations and leads. The UI supports filters, calendar/list views, completion/reopen and activity types/tags.

### Email

Email UI is backed by the API email module. It includes email accounts, inbox threads, sending, read state, templates and campaigns. SMTP/IMAP secrets are expected to be encrypted server-side with `SECRETS_ENCRYPTION_KEY`.

### Automations

The UI contains a visual builder with nodes and edges. The current node library includes triggers, actions, conditions and waits, but the backend execution is still narrower than the UI catalog.

Currently backed execution:

- Trigger: `lead.moved`
- Actions implemented server-side: `move_lead`, `send_email`
- UI shows `call_webhook`, but backend execution still needs to be implemented before it is functional.

### Connectors

The connectors UI reads `GET /connectors/registry` and workspace configs from `GET /connectors/configs`.

Current registry includes operational and analytics/data connectors:

- Slack
- Google Analytics
- Google Ads
- Meta Ads
- CSV / JSON Import
- External Database

OAuth exists for Google, Meta and Slack providers. Sync support is implemented for Google Ads, Google Analytics and a placeholder CSV/JSON flow.

Slack uses a custom connected setup panel instead of raw technical input fields:

- Connect Slack first through OAuth.
- Then choose Slack channels, CRM pipeline, initial stage and default owner through dropdowns.
- Enable or disable inbound lead creation and lead-won notifications independently.
- Configure the field labels expected in Slack messages, such as name/phone/address or nome/numero/endereco.
- Send a test notification from the setup panel.

The initial available connector card intentionally avoids asking for IDs before OAuth.

## Settings

`settings-page.tsx` is not a placeholder. It manages:

- Workspace name/slug.
- Users and invitations.
- Membership role/status/visibility.
- Teams and team members.
- Roles and permissions.
- Pipeline list shortcut/management.
- Custom fields for contact, organization and lead.
- Integrations pointers to Connectors and Automations.

## Localization

`@scalyns/sdk` exposes `t`, `getLocale` and `setLocale`. Navigation and many actions are translated, but older internal labels are still gradually being migrated.

## Implementation Notes For Future LLMs

- Prefer extending existing pages/modules before adding parallel systems.
- Keep workspace-scoped requests passing `workspaceId`.
- Keep destructive actions behind confirmations and permission-backed API endpoints.
- Do not treat `AutomationsPage` node availability as proof the executor supports the action. Check `apps/api/src/modules/automations/automation.service.ts`.
- Slack uses `ConnectorsPage`, `connector_configs`, encrypted `oauth_tokens`, `POST /connectors/slack/events` for inbound lead creation, and pipeline lead-won dispatch for outbound notifications.
