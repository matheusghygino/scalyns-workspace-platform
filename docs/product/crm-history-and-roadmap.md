# CRM History and Roadmap

## Current State

Scalyns CRM is the first production-ready app in the Scalyns Workspace Platform.

The MVP is live for real client usage with dedicated production deployments and will now evolve based on operational feedback from active customers.

Current production image version:

```text
matheushygino/scalyns-api:v0.2.6
matheushygino/scalyns-crm-web:v0.2.6
```

Current CRM release includes dashboard full-report exports in CSV, HTML, and XLSX formats, plus the Jobber read-only connector V1 for operational comparison.

## Production Deployments

Dedicated deployments currently planned or deployed:

```text
JSM Cleaning Solutions
URL: https://crm.jsmcleaningsolutions.com

FS Construction and Remodeling
URL: https://crm.fsconstructionandremodeling.com
Workspace: FS Construction
Owner: Fernando Silva <fs12construction@gmail.com>

EB Servicos de Limpeza
URL: https://crm.eb-servicos.com
Workspace: Eb Servicos
Owner: Evellyn <contato@eb-servicos.com>

Scalyns Demo
URL: https://demo.scalyns.cloud
Workspace: CRM Scalyns
Owner: Matheus Hygino <matheus.hygino@scalyns.com>
```

## Product Capabilities

### Core CRM

- Standalone CRM login.
- Workspace-based access.
- Owner bootstrap via `register-owner`.
- Email invitations for users.
- Roles and permissions.
- Contacts and organizations.
- Lead pipeline.
- Kanban and list views.
- Pipeline stages with protected system stages.
- Bulk lead move.
- Bulk archive/delete actions with permission checks.
- CSV import for contacts and leads.
- Import deduplication by email, phone, and normalized title.
- Soft-delete behavior for contacts and cards.

### Email

- SMTP/IMAP email accounts.
- Shared/team inbox accounts.
- Personal inbox accounts scoped to the owner user.
- Marketing accounts for campaigns.
- Provider presets for Titan/HostGator, Mailcow, Gmail, Outlook, Zoho, cPanel/Hostinger, Mailgun, SendGrid, Brevo, Amazon SES, and manual providers.
- Inbox-style webmail UI.
- Inbox account selector.
- Folder selector: inbox, sent, spam/junk, all.
- IMAP sync for `INBOX`, `Spam`, `Junk`, and `Junk Email`.
- Read/unread state.
- Reply and forward composer.
- Email templates.
- Campaign sending.
- Basic tracking and unsubscribe support.
- SMTP/IMAP credentials encrypted with `SECRETS_ENCRYPTION_KEY`.

### Automations

- Visual automation builder without React Flow.
- Trigger: `lead.moved`.
- Actions:
  - move lead.
  - send email.
- Email automation action supports account/template selection.

### Connectors And Integrations

- Connector registry and workspace connector configs.
- OAuth framework for Google and Meta connectors.
- Initial Google Analytics and Google Ads sync paths.
- Webhook endpoint records exist for automations.
- Slack native integration is planned next for JSM inbound lead creation and outbound won-lead notifications.

## Important Technical Decisions

- Current production model for clients is dedicated deployment per customer.
- Each customer gets isolated containers and a dedicated Postgres volume.
- The CRM can run standalone without the Platform Portal.
- Production API is served under `/api` on the same domain as CRM web.
- Traefik handles HTTPS and routing.
- Credentials and secrets live in `.env` on the VPS, never in Docker images.
- `SECRETS_ENCRYPTION_KEY` must not change after email accounts are connected.
- Deletions are mostly soft-delete via `archivedAt`.
- Email transacional/platform invitations are sent by `support@scalyns.cloud`.
- Workspace email accounts are separate from the platform invitation SMTP.

## Known Product Gaps

- No billing/plans yet.
- No public self-service signup yet.
- No automated provisioning for new client environments yet.
- No automated offsite backups committed yet.
- No rich email editor yet.
- Reply/forward exists, but advanced threading/references headers are still basic.
- No Gmail/Microsoft OAuth yet; current model is SMTP/IMAP.
- No public demo reset automation yet.
- No mobile-first email UX polish yet.
- No deep analytics/reporting package yet.
- No support/ticketing app yet.

## Operational Feedback Loop

Use this file as the CRM product history and decision log. As clients use the CRM, record feedback here before turning it into implementation tasks.

Feedback template:

```text
Date:
Client:
User:
Area: Pipeline / Contacts / Email / Automations / Settings / Other
Problem:
Expected behavior:
Impact:
Proposed solution:
Priority: Low / Medium / High / Critical
Status: New / Planned / In Progress / Done
```

## Near-term Roadmap

## Mobile Responsiveness Decision

The CRM must work well on mobile, but mobile should not be a squeezed desktop experience.

Product direction:

```text
Desktop: configuration, imports, automations, campaigns, heavy management.
Mobile: daily operations, follow-up, reading/responding, moving leads, contacting customers.
```

Mobile priority areas:

- Global navigation and shell.
- Email inbox and reply flow.
- Pipeline list/card workflow.
- Contacts search and quick actions.
- Dashboard with daily operational summary.

Desktop-preferred areas:

- CSV imports.
- Pipeline/stage configuration.
- Automations builder.
- Campaign setup.
- Advanced settings.
- Bulk destructive actions.

### High Priority

- Build native Slack integration for JSM: create leads from structured Slack messages and notify fixed Slack channels on key CRM events.
- Add automated backups for each dedicated deployment.
- Improve mobile navigation and daily-use flows.
- Improve email inbox polish based on daily usage.
- Add email signatures per account/user.
- Improve reply/forward threading headers.
- Add better empty states and onboarding checklist.
- Add owner/admin workspace setup wizard.
- Add import wizard with preview and mapping.
- Add better activity timeline on lead/contact details.

### Medium Priority

- Add canned responses/snippets for email.
- Add lead/contact quick create from email sender.
- Add task/reminder creation from email.
- Add saved pipeline/list filters.
- Add dashboard widgets for sales activity and email metrics.
- Add audit view for admin actions.
- Add global search.

### Later

- Gmail and Microsoft OAuth integrations.
- Stripe billing.
- Self-service trial creation.
- Multi-tenant shared SaaS deployment.
- Customer portal.
- Support desk.
- AI-assisted email replies and summaries.
