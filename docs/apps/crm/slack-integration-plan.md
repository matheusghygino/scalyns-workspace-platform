# JSM Slack Integration Plan

> Created: 2026-07-12
> Status: Initial native implementation in progress on branch `feature/jsm-slack-crm-integration`

## Goal

Build a native Slack integration for the JSM CRM deployment.

The integration must support both directions:

- Inbound Slack -> CRM: create new CRM leads from Slack messages that follow a structured pattern.
- Outbound CRM -> Slack: send selected CRM events, such as won leads, to fixed Slack channels.

## Initial JSM Use Case

Users will write a message in a Slack channel using a simple field pattern such as:

```txt
nome: Maria Silva
numero: +1 555 123 4567
endereco: 123 Main St, Newark, NJ
```

When a Slack message contains at least `nome`, `numero` and `endereco`, the CRM should create a new lead in the Sales pipeline.

Expected CRM mapping for the first version:

- `nome` -> contact name and lead title
- `numero` -> contact phone
- `endereco` -> contact address or lead custom field, depending on current field availability
- Slack channel/message metadata -> lead source/custom fields/audit metadata
- Pipeline -> fixed Sales pipeline config
- Stage -> first/open stage of the Sales pipeline unless a configured stage is provided
- Owner -> optional default membership configured for the integration

## Outbound Events

First outbound event:

- Lead won -> post a message to a fixed Slack channel used for wins/news.

Likely future outbound events:

- New lead created from Slack.
- Lead moved to proposal/estimate.
- Activity overdue or completed.
- Lead lost.

Outbound channels should be fixed per workspace configuration, not chosen by every automation run.

## Native Integration Shape

Use the existing connector architecture rather than a separate integration subsystem.

Recommended backend changes:

- Add Slack to `apps/api/src/modules/connectors/connector.registry.ts`. Done.
- Extend connector provider type to include `slack`. Done.
- Add Slack OAuth initiate/callback support in connector service/routes. Done.
- Encrypt Slack access tokens before storage. Done for Slack tokens.
- Store Slack workspace/team/channel configuration in `connector_configs.config`. Done.
- Add public Slack event endpoint(s) with Slack signature verification. Done at `POST /connectors/slack/events`.
- Add message parser for the structured lead pattern. Done.
- Add service function to create a lead from parsed Slack data. Done in Slack events route.
- Add outbound Slack posting helper using Slack Web API. Done for lead-won notifications.

Recommended frontend changes:

- Show Slack in `ConnectorsPage`. Done via connector registry.
- Allow admin to connect Slack through OAuth. Done through existing connector OAuth flow.
- Allow admin to configure inbound source channel(s), Sales pipeline/stage and won-lead notification channel. Done with guided dropdowns after OAuth.
- Expose connection status and last error. Done through existing connector card.

## Slack App Requirements

Slack app configuration will likely need:

- OAuth redirect URL pointing to the CRM API callback.
- Bot token scopes for reading channel events and posting messages.
- Event subscriptions for message events in selected channels.
- Signing secret for request verification.

Candidate scopes, to confirm during implementation:

```txt
chat:write
channels:read
groups:read
channels:history
groups:history
```

Security note: prefer an app mention or dedicated channel event pattern to broad channel history access if possible.

## Inbound Message Parsing

The first parser should be strict enough to avoid accidental lead creation.

Minimum required fields:

- `nome`
- `numero`
- `endereco`

Accepted aliases can be added later, for example:

- `name` for `nome`
- `phone`, `telefone` for `numero`
- `address` for `endereco`

Recommended parsing rules:

- Normalize field keys by trimming, lowercasing and removing accents.
- Support `key: value` lines.
- Ignore unrelated lines.
- Require all minimum fields before creating a lead.
- Store original Slack message text in lead metadata/custom field for traceability.
- Deduplicate initially by phone plus recent Slack message ID, then consider contact/lead duplicate checks.

## Current CRM Constraints To Respect

- Lead creation should go through existing pipeline service logic where possible.
- Workspace isolation must be explicit because Slack event routes are public and will not use browser cookies.
- Slack routes must resolve workspace by stored Slack team/install config, not by `x-workspace-id`.
- Public Slack event routes must verify Slack signatures and reject replayed timestamps.
- Do not return or log raw Slack tokens.
- Current automations only execute `lead.moved` with `move_lead` and `send_email`; outbound Slack should either extend the automation executor or use a small explicit dispatcher for the first event.

## Suggested Implementation Phases

### Phase 1: Connector Install And Config

- Add Slack connector definition. Done.
- Add provider type and env variables. Done.
- Implement OAuth initiate/callback. Done.
- Store encrypted bot token and Slack team ID. Done.
- Add config fields for inbound channel, Sales pipeline/stage and won channel. Done with guided UI after OAuth.

### Phase 2: Inbound Lead Creation

- Add public Slack events route. Done.
- Verify Slack signature. Done.
- Parse message pattern. Done for `nome`, `numero`, `endereco` and English aliases.
- Create or reuse contact. Done by exact primary phone match.
- Create lead in Sales pipeline. Done.
- Deduplicate Slack retries by `slackMessageTs`. Done.
- Record audit log with Slack metadata. Done.
- Reply or post confirmation in Slack only if configured.

### Phase 3: Outbound Lead Won Notification

- Wire lead won dispatcher when lead moves to a won stage. Done.
- Fetch Slack config for workspace. Done.
- Post formatted message to configured channel. Done.
- Record success/failure in audit log or automation run log. Failure audit log done.

### Phase 4: Automation Integration

- Add `send_slack_message` action to automation builder.
- Add backend executor for `send_slack_message`.
- Add `lead.won`/`lead.lost` automation dispatchers.
- Optionally implement `call_webhook` for n8n fallback.

## Open Decisions

- Should inbound Slack creation listen to every message in selected channel, only app mentions, or slash commands?
- Should the CRM post a Slack confirmation after creating a lead?
- Should address be stored as contact address immediately or first as lead custom field?
- Which exact pipeline/stage ID is JSM's Sales pipeline in production?
- Which Slack channel IDs should be fixed for inbound leads and won-lead announcements?

## Current Setup Checklist

- Set API env vars: `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI`, `SLACK_SIGNING_SECRET`.
- In Slack app OAuth settings, add redirect URL matching `SLACK_REDIRECT_URI`.
- In Slack app Event Subscriptions, set request URL to `/api/connectors/slack/events` in production same-domain deployments.
- Subscribe to message events for the selected channel type.
- Install/connect Slack from CRM Connectors.
- Configure Slack from the connected connector card using dropdowns for Slack channels, CRM pipeline, CRM stage and default owner.

## Implemented UX

The Slack connector no longer asks for technical IDs before connecting. The available connector card explains what Slack can do and shows a single connect action.

After OAuth succeeds, the connected Slack card displays a guided setup panel:

- Slack workspace name.
- Capability: create leads from Slack messages.
- Capability: notify a channel when leads are won.
- Dropdown for Slack channel selection.
- Dropdown for CRM pipeline selection.
- Dropdown for initial stage based on the selected pipeline.
- Dropdown for default lead owner.
- Optional Slack confirmation when a lead is created.
- Configurable message field labels for name, phone and address.
- Editable lead-won message template.
- Button to send a test Slack notification.

Config is stored under `connector_configs.config.crm`:

```json
{
  "crm": {
    "inboundLeads": {
      "enabled": true,
      "channelId": "C123",
      "fieldLabels": {
        "name": "name",
        "phone": "phone",
        "address": "address"
      },
      "pipelineId": "...",
      "stageId": "...",
      "ownerMembershipId": "...",
      "sendConfirmation": true
    },
    "leadWonNotification": {
      "enabled": true,
      "channelId": "C456",
      "messageTemplate": "Lead ganho: {{lead.title}} - {{lead.value}}"
    }
  }
}
```

Legacy flat fields such as `salesPipelineId` and `wonChannelId` are still read as fallback.
