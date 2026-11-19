# Confirmed CRM MCP Tools v1.14.0-rc.8

## Images

- API and worker: `matheushygino/scalyns-api:v1.14.0-rc.8`
- MCP server: `matheushygino/scalyns-mcp-server:v0.3.6`
- MCP gateway: `matheushygino/scalyns-mcp-gateway:v0.2.4`

## Explicit CRM tools

The MCP catalog now exposes strict, command-specific prepare tools for CRM
writes that require confirmation:

- `crm_prepare_contact_create`
- `crm_prepare_lead_create`
- `crm_prepare_lead_note`
- `crm_prepare_lead_update`
- `crm_prepare_activity_create`
- `crm_prepare_activity_update`
- `crm_prepare_activity_complete`

Each tool persists a preview and must be followed by
`crm_apply_confirmed_action` with explicit confirmation. No record is created
or changed during the prepare step.

The legacy `crm_prepare_confirmed_action` tool remains available and now
publishes a discriminated `oneOf` schema instead of `anyOf`.

## Tenant selection

The gateway now always displays the tenant selector during authorization. A
saved tenant cookie is used only to prefill the selection, so connecting a
second CRM cannot silently reuse the prior tenant.

## Upgrade

Upgrade API, MCP server and gateway together. Keep `crm.actions.write` in both
the gateway allowlist and every tenant that should offer confirmed CRM writes.
Reconnect a ChatGPT connection after deployment to refresh its tool catalog.
