# Email MVP Plan

> Created: 2026-06-28
> Status: MVP planning override for `docs/specs/05-email.spec.md`

## Context

Email is the last major module before MVP deploy. The previous spec treated email as post-MVP only. The MVP now needs functional email using SMTP/IMAP because the product will connect to a self-hosted/open-source mail stack, not Gmail/Microsoft APIs.

The CRM already has:

- contacts and organizations with multiple emails
- leads and pipeline stages
- activities
- settings, users, teams, roles and permissions
- connector infrastructure
- automation flows with visual graph stored in `automation_flows.triggerConfig.graph`
- a minimal automation executor for `lead.moved -> move_lead`

Email should reuse these pieces instead of creating a separate product.

## MVP Goal

Implement a practical email module that supports:

- connecting real SMTP/IMAP mailboxes
- reading inbox and threads
- sending direct emails
- creating templates
- sending marketing campaigns through a dedicated marketing account
- tracking sent/opened/clicked/failed/unsubscribed states
- resending to non-openers after a delay
- using email events and actions inside the existing automation builder

## Key Decisions

- SMTP/IMAP is the MVP provider strategy.
- Gmail API and Microsoft Graph are out of scope for MVP.
- Marketing email must use a dedicated `marketing` account.
- Personal mailbox accounts are for inbox and 1:1 sending, not bulk campaign sending.
- Campaign unsubscribe/opt-out is mandatory.
- Campaign delivery uses a simple persisted Postgres job table first.
- A dedicated worker process is not required for the first implementation; API/dev process can drain jobs initially with strict limits.
- Email open tracking is approximate and should be represented as a signal, not guaranteed truth.

## Recommended Open-Source Stack Compatibility

The platform should work with a standard self-hosted mail engine exposing SMTP/IMAP.

Compatible options include:

- Mailcow
- Mailu
- Postal plus Dovecot/IMAP companion where applicable
- Stalwart Mail Server
- Docker Mailserver
- any provider exposing SMTP/IMAP credentials

The CRM should not need provider-specific code for these in MVP.

## Implementation Phases

### Phase 1: Database And Package Foundation

Create schema and migrations for:

- `email_accounts`
- `email_threads`
- `email_messages`
- `email_templates`
- `email_campaigns`
- `email_campaign_recipients`
- `email_events`
- `email_delivery_jobs`
- `contact_email_preferences`

Update `packages/email` from placeholder to a real internal package with:

- SMTP client abstraction
- IMAP sync abstraction
- template rendering helper
- tracking URL helper
- unsubscribe token helper

Suggested dependencies:

- SMTP: `nodemailer`
- IMAP: `imapflow`
- MIME parsing: `mailparser`

### Phase 2: API Module

Create `apps/api/src/modules/email` with:

- `email.routes.ts`
- `email.service.ts`
- `email.repository.ts`
- `email.validators.ts`
- `email.tracking.ts`
- `email.jobs.ts`

Initial endpoints:

- `GET /email/accounts`
- `POST /email/accounts`
- `PATCH /email/accounts/:id`
- `DELETE /email/accounts/:id`
- `POST /email/accounts/:id/test`
- `POST /email/accounts/:id/sync`
- `GET /email/threads`
- `GET /email/threads/:id`
- `POST /email/messages/send`
- `GET /email/templates`
- `POST /email/templates`
- `PATCH /email/templates/:id`
- `DELETE /email/templates/:id`
- `GET /email/campaigns`
- `POST /email/campaigns`
- `GET /email/campaigns/:id`
- `PATCH /email/campaigns/:id`
- `POST /email/campaigns/:id/send`
- `POST /email/campaigns/:id/resend-unopened`
- `GET /email/track/open/:eventId.gif`
- `GET /email/track/click/:eventId`
- `GET /email/unsubscribe/:token`
- `POST /email/unsubscribe/:token`

### Phase 3: Personal Mailbox

Build the minimum useful mailbox:

- connect SMTP/IMAP account
- test connection
- sync last N inbox messages
- create/update threads
- associate inbound messages to contact/organization/lead by email
- view inbox threads
- send 1:1 message from CRM

Thread association priority:

1. Exact contact email match.
2. Exact organization email/domain match.
3. Lead primary contact email match.
4. Leave unlinked but searchable.

### Phase 4: Templates And Campaigns

Build the marketing engine:

- template CRUD
- campaign CRUD
- segment builder using existing CRM data
- recipient materialization into `email_campaign_recipients`
- queued sending via `email_delivery_jobs`
- status counters and recipient list

Initial segment filters:

- contact tags
- lead tags
- pipeline
- stage
- owner membership
- manual selected contact/lead ids

Template variables:

- `{{contact.firstName}}`
- `{{contact.fullName}}`
- `{{contact.email}}`
- `{{organization.name}}`
- `{{lead.title}}`
- `{{workspace.name}}`
- `{{unsubscribeUrl}}`

### Phase 5: Tracking And Opt-Out

Implement:

- tracking pixel injection for campaign emails
- click link rewriting for campaign emails
- event creation for opens/clicks
- recipient status updates
- unsubscribe page and API
- automatic skip for opted-out recipients

Rules:

- every campaign email must include unsubscribe URL
- unsubscribed recipients are skipped before send
- unsubscribe creates `campaign.recipient.unsubscribed` event when linked to a campaign recipient

### Phase 6: Automation Integration

Update automation builder nodes currently marked as future:

- enable `send_email`
- enable `email_opened` condition
- add `wait`
- add campaign triggers/actions

Backend execution additions:

- emit email events into `automation_event_logs`
- add email event dispatcher similar to `runLeadMovedAutomations`
- execute `send_email` action using the configured marketing/personal account
- execute delayed follow-up via `email_delivery_jobs`

First useful automations:

- Lead moved to stage -> send email template.
- Campaign recipient not opened after 48h -> send follow-up.
- Email clicked -> create activity or move lead.

### Phase 7: Frontend

Add `EmailPage` to `apps/crm-web` navigation.

Tabs:

- Inbox
- Compose
- Templates
- Campaigns
- Accounts
- Analytics

Minimum UI:

- account connection form
- inbox/thread list
- compose modal
- template list/create/edit
- campaign list/create/detail
- campaign recipient status table
- resend to non-openers action
- unsubscribe status indicator on contacts/leads where relevant

Settings integration:

- Settings can link to Email > Accounts.
- Settings should not own email workflows.

## Job Execution Strategy

For MVP, use a table-backed job runner that can be invoked by:

- explicit API calls during development
- a simple interval in the API dev server
- future `apps/worker` process without schema change

Guardrails:

- max jobs per tick
- max sends per workspace per hour
- max attempts per job
- exponential retry delay
- stop sending campaign if account enters error state

## Deliverability Guardrails

Required for MVP:

- unsubscribe link
- opt-out table
- skip invalid/missing emails
- skip previously failed recipients for same campaign unless manually retried
- rate limits per workspace/account
- reply-to support
- plain text fallback

Out of MVP:

- DMARC/SPF/DKIM configuration UI
- bounce mailbox processing
- reputation scoring
- warm-up automation
- A/B tests

## Permissions

Add permissions to core seeds:

- `email.accounts.read.workspace`
- `email.accounts.manage.workspace`
- `email.inbox.read.self`
- `email.inbox.read.team`
- `email.inbox.read.workspace`
- `email.messages.send.self`
- `email.messages.send.workspace`
- `email.templates.read.workspace`
- `email.templates.manage.workspace`
- `email.campaigns.read.workspace`
- `email.campaigns.manage.workspace`
- `email.campaigns.send.workspace`
- `email.analytics.read.workspace`

Suggested initial role mapping:

- Owner/Admin: all email permissions
- Manager: read workspace campaigns, send/manage campaigns if approved, read team/self inbox
- Member: self inbox, direct send
- Viewer: no email send permissions

## MVP Implementation Order

1. Update docs/specs and ADR.
2. Add DB schema/migration and permissions.
3. Implement `packages/email` SMTP/IMAP abstractions.
4. Implement email account CRUD and test connection.
5. Implement direct send and message persistence.
6. Implement IMAP sync for inbox.
7. Implement templates.
8. Implement campaigns and recipient materialization.
9. Implement delivery jobs and sending loop.
10. Implement open/click tracking and unsubscribe.
11. Add Email page in CRM web.
12. Add contact/lead quick actions.
13. Integrate email nodes/events with automations.
14. Run full checks and Docker rebuild.

## Risks

- SMTP providers can block campaign sending without proper DNS/reputation.
- IMAP sync can become slow if too much history is pulled at once.
- Open tracking is unreliable due to privacy proxies.
- Self-hosted mail deliverability requires correct SPF/DKIM/DMARC outside CRM.
- Running jobs inside API process is acceptable for MVP but should move to worker after deploy.

## Acceptance Test Checklist

- Connect personal SMTP/IMAP account.
- Test SMTP credentials.
- Test IMAP credentials.
- Sync inbox.
- Send direct email to a contact.
- See sent message in thread.
- Create marketing account.
- Create template.
- Create campaign from tag or pipeline/stage segment.
- Send campaign.
- Track sent/opened/clicked statuses.
- Unsubscribe a recipient.
- Verify unsubscribed recipient is skipped in a later campaign.
- Resend to non-openers.
- Trigger automation from email opened/clicked or non-opened event.
