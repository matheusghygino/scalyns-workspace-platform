# Scalyns Workspace Vision

## Positioning

Scalyns Workspace is a modular business operating platform for small and medium-sized companies.

The first production app is Scalyns CRM. The long-term vision is to provide a workspace where companies can run sales, marketing, customer communication, operations, people management, analytics, and automations from one integrated platform.

## Current Strategy

Scalyns should grow through two commercial motions:

### Managed Service

For current clients, Scalyns provides a personalized IT, marketing, and CRM implementation service.

Offer structure:

- Setup fee.
- Monthly fee.
- Dedicated deployment.
- Custom configuration.
- Data import/migration.
- Training.
- Ongoing support and improvements.

This is the right short-term model for real clients.

### SaaS

Future model for broader scale.

Offer structure:

- Lower or no setup fee.
- Monthly plans.
- Trial.
- Self-service onboarding.
- Billing automation.
- Usage limits.
- Multi-tenant infrastructure.

This should come after the product is more mature and operational risks are controlled.

## Trial Strategy

Current trial model: manual/assisted trial.

Recommended flow:

1. Website CTA: request demo or request trial access.
2. Lead is captured by Scalyns CRM.
3. Sales reviews the lead.
4. User is invited to `demo.scalyns.cloud` or a dedicated trial workspace.
5. Scalyns guides the trial.

Avoid public open signup for now because the platform still needs:

- Billing.
- Usage limits.
- Abuse prevention.
- Trial expiration.
- Workspace suspension.
- Automated provisioning.
- Better monitoring.
- Automated backups.

## Apps

### App 1: CRM

Status: MVP in production.

Purpose:

- Leads.
- Contacts.
- Pipelines.
- Email communication.
- Campaigns.
- Automations.

### App 2: ERP

Status: planned as the second independent app.

Purpose:

- Customers and vendors.
- Products and services.
- Inventory.
- Quotes and orders.
- Invoices / cobranças.
- Payments, receivables, expenses and payables.
- Operational and financial reports.

The ERP should complement the CRM: sales relationships and leads live in CRM; back-office operations, inventory and billing live in ERP.

### App 3: Email and Communication Hub

Status: partially included inside CRM.

Potential future extraction:

- Unified inbox.
- Team inboxes.
- Personal inboxes.
- Shared email templates.
- Signatures.
- Snippets.
- Conversation assignment.
- Internal comments.
- SLA/follow-up reminders.

### App 4: Marketing

Potential scope:

- Campaigns.
- Forms.
- Landing pages.
- Segments.
- Email marketing.
- SMS/WhatsApp integrations.
- UTM tracking.
- Lead source reporting.

### App 5: Support Desk

Potential scope:

- Tickets.
- Shared support inbox.
- Customer history.
- Assignment.
- Statuses.
- Internal notes.
- SLA.
- Knowledge base links.

### App 6: Projects and Tasks

Potential scope:

- Task boards.
- Client projects.
- Recurring tasks.
- Checklists.
- Time tracking.
- Internal operations.

### App 7: People / HR

Existing early work exists in the codebase.

Potential scope:

- Employees.
- Teams.
- Feedback.
- Performance notes.
- Basic HR records.
- Internal permissions.

### App 8: Client Portal

Potential scope:

- Client login.
- View project/status.
- Upload files.
- Approve work.
- Pay invoices.
- Open support tickets.

### App 9: Billing and Invoices

Potential scope:

- Customer subscriptions.
- One-off invoices.
- Stripe integration.
- Payment status.
- Plan limits.
- Workspace suspension.

### App 10: Analytics

Potential scope:

- Sales dashboards.
- Marketing dashboards.
- Email performance.
- Team activity.
- Revenue metrics.
- Client reports.

### App 11: Connectors

Potential scope:

- Google/Microsoft OAuth.
- Gmail/Outlook sync.
- Meta Ads.
- Google Ads.
- Jobber/Krayin imports.
- Zapier/Make/webhooks.
- WhatsApp providers.

## Architecture Direction

### Current

- Dedicated deployment per client.
- One Postgres volume per client.
- One API and one web container per client.
- Traefik routes each customer domain.

### Near Future

- Deployment templates per client.
- Backup automation.
- Upgrade scripts.
- Demo environment.
- Internal Scalyns workspace.

### Future SaaS

- `app.scalyns.cloud` as central SaaS portal.
- Workspace provisioning.
- Billing.
- Plans and limits.
- Multi-tenant database or hybrid tenant model.
- App marketplace/module selection.

Recommended SaaS tenant model:

- Shared database with strict `workspace_id` isolation for normal SMB customers.
- Dedicated database/deployment for enterprise or compliance customers.

## Commercial Packaging

### Managed Plans

```text
Implementation setup
Monthly hosting/support
CRM configuration
Data migration
Email setup
Workflow setup
Training
```

### SaaS Plans Later

Starter:

- CRM basics.
- Limited users.
- Limited contacts/leads.
- Basic inbox.

Growth:

- More users.
- Automations.
- Campaigns.
- Templates.
- Reporting.

Pro:

- Advanced automations.
- Multiple inboxes.
- Integrations.
- Priority support.

Dedicated:

- Dedicated deployment.
- Custom domain.
- Migration.
- Custom integrations.
- SLA/backups.

## Strategic Principle

Do not rush self-service SaaS before the operational product is stable.

The best next step is to use real client deployments to discover the highest-value workflows, then turn repeated patterns into productized features.

Mobile principle:

```text
Mobile-first daily operations, desktop-first configuration.
```
