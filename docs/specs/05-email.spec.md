# Email Spec

> **Status:** MVP override approved
> **Spec ID:** CRM-SPEC-05
> **Implementation phase:** MVP, final module before deploy

---

## 1. Objective

Implement functional email inside the Scalyns CRM with two distinct capabilities:

- connected real mailbox for inbox, threading, reading and 1:1 sending
- marketing email engine for campaigns, tracking and automation-driven follow-up

The implementation must use SMTP/IMAP so the platform can connect to an open-source/self-hosted email stack instead of Gmail/Microsoft managed APIs.

---

## 2. Product Scope

### Personal / Operational Email

Users must be able to:

- connect their real primary mailbox through SMTP/IMAP
- view inbox messages
- view email threads
- send 1:1 emails from CRM contacts/leads
- associate messages with contacts, organizations and leads when possible
- sync new inbound messages from IMAP

### Marketing Email

Workspaces must be able to:

- connect a dedicated marketing email account, separate from personal inboxes
- create reusable templates
- create campaigns from CRM contacts/leads
- send campaigns through the marketing sender
- track sent, failed, opened and clicked events
- resend after a delay to recipients who did not open
- use campaign/email events in the automation builder
- enforce unsubscribe/opt-out for campaigns

---

## 3. Provider Strategy

MVP provider strategy:

- SMTP for outbound sending
- IMAP for inbound mailbox sync
- self-hosted/open-source mail engine supported by configuration
- no dependency on Gmail API or Microsoft Graph for MVP

Future provider options:

- Gmail API
- Microsoft Graph
- SES
- SendGrid
- Postmark
- Mailgun

---

## 4. Account Types

Email accounts must be explicitly typed.

### `personal`

Used for:

- inbox
- inbound sync
- direct 1:1 sending
- user-level mailbox access

### `marketing`

Used for:

- bulk/campaign sending
- template-based campaign delivery
- campaign tracking
- automation campaign steps

Rules:

- marketing campaigns must use a `marketing` account
- personal mailboxes must not be used for bulk campaign sending by default
- each workspace can have multiple accounts, but only one default marketing account initially

---

## 5. Core Entities

Planned MVP tables:

- `email_accounts`
- `email_threads`
- `email_messages`
- `email_templates`
- `email_campaigns`
- `email_campaign_recipients`
- `email_events`
- `email_delivery_jobs`
- `contact_email_preferences`

### `email_accounts`

Represents a connected SMTP/IMAP mailbox or marketing sender.

Fields:

- `id`
- `workspace_id`
- `owner_membership_id` nullable
- `type`: `personal`, `marketing`
- `provider`: `smtp_imap`
- `email`
- `display_name`
- `reply_to`
- `status`: `disconnected`, `connected`, `error`
- `smtp_host`, `smtp_port`, `smtp_secure`
- `imap_host`, `imap_port`, `imap_secure`
- encrypted credentials or secret reference
- `last_sync_at`
- `last_error`
- timestamps

### `email_threads`

Represents a grouped conversation.

Fields:

- `id`
- `workspace_id`
- `email_account_id`
- `subject`
- `normalized_subject`
- `participants` JSON
- `contact_id` nullable
- `organization_id` nullable
- `lead_id` nullable
- `last_message_at`
- timestamps

### `email_messages`

Represents an inbound or outbound message.

Fields:

- `id`
- `workspace_id`
- `email_account_id`
- `thread_id`
- `direction`: `inbound`, `outbound`
- `status`: `draft`, `queued`, `sending`, `sent`, `failed`, `received`
- `provider_message_id`
- `message_id_header`
- `in_reply_to`
- `references`
- `from_email`
- `from_name`
- `to_recipients` JSON
- `cc_recipients` JSON
- `bcc_recipients` JSON
- `subject`
- `text_body`
- `html_body`
- `sent_at`
- `received_at`
- `opened_at`
- `clicked_at`
- `failed_at`
- `error`
- linked CRM entity ids
- timestamps

### `email_templates`

Reusable email content.

Fields:

- `id`
- `workspace_id`
- `name`
- `subject`
- `text_body`
- `html_body`
- `variables` JSON
- `status`: `draft`, `active`, `archived`
- timestamps

### `email_campaigns`

Campaign definition and state.

Fields:

- `id`
- `workspace_id`
- `email_account_id`
- `template_id`
- `name`
- `subject`
- `segment_config` JSON
- `status`: `draft`, `scheduled`, `sending`, `sent`, `paused`, `archived`
- `scheduled_at`
- `started_at`
- `completed_at`
- `resend_unopened_after_hours`
- `created_by_membership_id`
- timestamps

### `email_campaign_recipients`

Per-recipient delivery/tracking state.

Fields:

- `id`
- `workspace_id`
- `campaign_id`
- `contact_id` nullable
- `lead_id` nullable
- `email`
- `name`
- `status`: `pending`, `queued`, `sent`, `opened`, `clicked`, `failed`, `unsubscribed`, `skipped`
- `sent_at`
- `opened_at`
- `clicked_at`
- `failed_at`
- `error`
- `resend_of_recipient_id` nullable
- timestamps

### `email_events`

Append-only tracking/event log.

Event types:

- `email.sent`
- `email.received`
- `email.opened`
- `email.clicked`
- `email.replied`
- `email.failed`
- `campaign.recipient.sent`
- `campaign.recipient.opened`
- `campaign.recipient.clicked`
- `campaign.recipient.failed`
- `campaign.recipient.unsubscribed`

### `email_delivery_jobs`

Simple persisted job table for MVP sending and delayed resend.

Fields:

- `id`
- `workspace_id`
- `type`: `send_message`, `send_campaign_recipient`, `resend_unopened`, `sync_inbox`
- `status`: `pending`, `running`, `completed`, `failed`, `cancelled`
- `run_after`
- `attempts`
- `max_attempts`
- `payload` JSON
- `last_error`
- timestamps

### `contact_email_preferences`

Campaign consent/opt-out state.

Fields:

- `id`
- `workspace_id`
- `contact_id` nullable
- `email`
- `marketing_opt_out`
- `opted_out_at`
- `source`
- timestamps

---

## 6. Business Rules

1. Every email account belongs to a workspace.
2. Personal accounts can be scoped to one membership.
3. Marketing campaigns must use a marketing account.
4. Campaign emails must include unsubscribe/opt-out link.
5. Opted-out recipients must be skipped automatically.
6. Failed/bounced recipients must not be retried indefinitely.
7. Opens are approximate because mail clients and privacy proxies can block or prefetch tracking pixels.
8. Click tracking must redirect through the API before sending the user to the final URL.
9. Inbound messages should be associated to contacts/leads by sender/recipient email when possible.
10. Threading should use Message-ID, In-Reply-To, References and normalized subject.
11. Campaign sending must be job-based, not a single blocking HTTP request.
12. Every campaign send, open, click, failure and unsubscribe must create an email event.
13. Critical changes must create audit logs.

---

## 7. API Surface

### Accounts

- `GET /email/accounts`
- `POST /email/accounts`
- `PATCH /email/accounts/:id`
- `DELETE /email/accounts/:id`
- `POST /email/accounts/:id/test`
- `POST /email/accounts/:id/sync`

### Inbox / Threads

- `GET /email/threads`
- `GET /email/threads/:id`
- `GET /email/messages`
- `POST /email/messages/send`

### Templates

- `GET /email/templates`
- `POST /email/templates`
- `PATCH /email/templates/:id`
- `DELETE /email/templates/:id`

### Campaigns

- `GET /email/campaigns`
- `POST /email/campaigns`
- `GET /email/campaigns/:id`
- `PATCH /email/campaigns/:id`
- `POST /email/campaigns/:id/send`
- `POST /email/campaigns/:id/pause`
- `GET /email/campaigns/:id/recipients`
- `POST /email/campaigns/:id/resend-unopened`

### Tracking

- `GET /email/track/open/:eventId.gif`
- `GET /email/track/click/:eventId`
- `GET /email/unsubscribe/:token`
- `POST /email/unsubscribe/:token`

---

## 8. CRM UI

Add an `Email` page in the CRM app shell.

Tabs:

- Inbox
- Compose
- Templates
- Campaigns
- Accounts
- Analytics

Settings page should only expose configuration shortcuts; email management lives in the Email page.

Contacts/leads should expose quick actions:

- send email
- view related email history
- add to campaign

---

## 9. Automation Integration

Email must integrate with the existing `automation_flows.triggerConfig.graph` model.

### Triggers

- `email.sent`
- `email.opened`
- `email.clicked`
- `email.replied`
- `email.failed`
- `campaign.recipient.not_opened`

### Actions

- `send_email`
- `send_campaign_email`
- `add_to_campaign`
- `remove_from_campaign`
- `wait`
- `create_activity`
- `move_lead`

### First Automation Use Cases

- After a lead reaches a stage, send an email template.
- If campaign recipient did not open after X hours, send a follow-up.
- If recipient opens/clicks, create an activity or move lead.

---

## 10. Permissions

Required permissions:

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

---

## 11. MVP Out Of Scope

Not required for the first email implementation:

- Gmail API
- Microsoft Graph
- advanced deliverability scoring
- bounce parsing via webhook provider
- attachments
- DKIM/SPF/DMARC management UI
- advanced drag-and-drop email builder
- full HTML visual editor
- A/B testing
- dedicated worker service
- multi-step campaign journey UI beyond automation builder

---

## 12. Acceptance Criteria

- User can connect a personal SMTP/IMAP mailbox.
- User can sync and view inbox messages.
- User can send a 1:1 email from the CRM.
- Workspace admin can configure a dedicated marketing email account.
- Authorized user can create a template.
- Authorized user can create and send a campaign.
- Campaign recipient statuses show pending/sent/opened/clicked/failed/unsubscribed.
- Open tracking records `email.opened` when tracking pixel is requested.
- Click tracking records `email.clicked` and redirects to final URL.
- Unsubscribe prevents future marketing sends to that email.
- Authorized user can resend to non-openers after a configured delay.
- Email events can trigger automations.

---

## 13. Related Documents

- [ADR-005: Email Ingestion](../decisions/ADR-005-email-ingestion.md)
- [Events and Jobs Architecture](../architecture/05-events-and-jobs.md)
- [Automation Spec](./06-automation.spec.md)
- [Automation MVP Plan](../product/06-automation-mvp-plan.md)
- [Email MVP Plan](../product/07-email-mvp-plan.md)
