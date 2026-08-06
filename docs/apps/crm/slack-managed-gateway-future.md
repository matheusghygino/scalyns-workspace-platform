# Scalyns Managed Slack Gateway

This document records a future implementation direction for Slack integrations in Scalyns CRM. The current near-term implementation supports customer-owned Slack Apps configured through the CRM UI. The managed gateway described here is intended for a later SaaS-first experience.

## Goal

Allow customers to connect Slack with minimal setup:

- No Slack App creation by the customer.
- No `.env` changes per customer.
- No server administrator access required after onboarding.
- One guided OAuth flow from the CRM UI.
- Centralized Slack event handling for all SaaS tenants.

## Problem With Direct Per-Tenant Slack Apps

Slack Apps have fixed app-level settings, including:

- OAuth redirect URLs.
- Event subscription request URL.
- Bot scopes.
- Signing secret.

For dedicated installs, each customer can use their own Slack App and point it to their own CRM domain. That works, but it is not ideal for SaaS because each customer would need to create and configure a Slack App.

For a multi-tenant SaaS product, a Scalyns-managed Slack App should be used instead. The main limitation is that the Slack Events API sends events to one configured request URL. If customers live on separate domains or separate API deployments, events need to land in a central gateway first.

## Proposed Architecture

```txt
Slack App managed by Scalyns
        |
        | OAuth callback + Events API
        v
slack.scalyns.cloud
        |
        | Resolve tenant/workspace by Slack team ID
        v
Tenant CRM API or central CRM API
```

## Components

### 1. Scalyns Slack App

Owned and managed by Scalyns.

Recommended URLs:

```txt
OAuth Redirect URL:
https://slack.scalyns.cloud/oauth/callback

Event Request URL:
https://slack.scalyns.cloud/events
```

The app should include all scopes needed by the CRM Slack integration:

- `chat:write`
- `channels:read`
- `channels:history`
- `groups:read`
- `groups:history`

Additional scopes should be added only when required by product features.

### 2. Slack Gateway Service

A small central service that handles Slack-specific public traffic.

Responsibilities:

- Verify Slack request signatures using the Scalyns Slack App signing secret.
- Handle Slack OAuth callback.
- Store or forward workspace installation metadata.
- Resolve `team_id` to the correct Scalyns tenant/workspace.
- Forward normalized events to the correct CRM API.
- Provide retry/idempotency protection for Slack event deliveries.
- Log operational errors without exposing secrets or message contents unnecessarily.

### 3. Tenant Resolution

The gateway needs a durable mapping:

```txt
slack_team_id -> scalyns_tenant_id/workspace_id -> crm_api_base_url or internal tenant route
```

For a single multi-tenant API, the gateway can call the central API with tenant metadata.

For dedicated customer deployments, the gateway can route to the customer deployment's public API if the customer opted into managed Slack.

### 4. CRM API Contract

The CRM API should expose an internal or signed endpoint for gateway-delivered events.

Example:

```txt
POST /internal/slack/events
Authorization: Bearer <gateway-to-crm-token>
```

Payload should already be normalized and verified by the gateway:

```json
{
  "teamId": "T123",
  "channelId": "C123",
  "messageTs": "123.456",
  "userId": "U123",
  "text": "name: Maria\nphone: +1 555..."
}
```

The CRM API remains responsible for:

- Workspace-level Slack configuration.
- Field mapping.
- Lead/contact creation.
- Audit logs.
- Idempotency by Slack message timestamp.

## OAuth Flow

1. User clicks `Connect Slack` in CRM.
2. CRM asks gateway to create an OAuth state, or creates state and sends the user to the gateway.
3. Gateway redirects user to Slack OAuth using the Scalyns managed app credentials.
4. Slack redirects back to `https://slack.scalyns.cloud/oauth/callback`.
5. Gateway validates state and exchanges code for token.
6. Gateway stores token centrally or sends encrypted token metadata to the CRM API.
7. Gateway redirects user back to the CRM workspace.

## Event Flow

1. Slack sends event to `https://slack.scalyns.cloud/events`.
2. Gateway verifies signature and timestamp.
3. Gateway deduplicates by Slack event ID or message timestamp.
4. Gateway resolves `team_id` to tenant/workspace.
5. Gateway forwards event to CRM.
6. CRM parses message fields and creates/updates lead/contact based on workspace configuration.

## Security Requirements

- Slack client secret and signing secret live only in gateway secret storage.
- Bot tokens must be encrypted at rest.
- Gateway-to-CRM calls must use signed JWTs, mTLS, or shared internal secrets.
- Slack payloads should be logged minimally.
- Tenant resolution must prevent cross-tenant event delivery.
- OAuth state must be short-lived and single-use.

## Operational Requirements

- Gateway should be highly available.
- Gateway should have structured logs by `team_id`, `workspace_id`, and event type.
- Event forwarding should be idempotent.
- Failed events should be observable and retryable.
- Gateway deployment should be independent from individual customer deployments.

## Product UX

The CRM should eventually show two Slack setup modes:

1. `Use Scalyns managed Slack app` for SaaS/easy setup.
2. `Use my own Slack app` for dedicated/self-hosted/customer-controlled installations.

For the managed app mode, the customer should only need to:

- Click connect.
- Approve Slack OAuth.
- Choose channel/pipeline/fields in CRM.

## Open Questions

- Should Slack bot tokens be stored in the gateway or in the CRM API?
- Should the gateway support dedicated deployments, or only Scalyns-hosted SaaS tenants?
- What domain should be used permanently for the gateway: `slack.scalyns.cloud` or another subdomain?
- How should customer uninstall events be handled and propagated?
- What internal authentication method should protect gateway-to-CRM calls?

## Near-Term Implementation

Before the managed gateway exists, implement `Bring Your Own Slack App` in the CRM UI:

- User enters Slack Client ID, Client Secret, and Signing Secret in the CRM.
- Backend stores secrets encrypted.
- CRM displays production-ready redirect/event URLs for the customer's domain.
- OAuth and events use connector-level credentials before falling back to instance-level environment variables.
