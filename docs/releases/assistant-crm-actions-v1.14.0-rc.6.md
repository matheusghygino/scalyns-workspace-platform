# Assistant CRM Actions v1.14.0-rc.6

## Images

- API and worker: `matheushygino/scalyns-api:v1.14.0-rc.6`
- MCP server: `matheushygino/scalyns-mcp-server:v0.3.4`
- MCP gateway: `matheushygino/scalyns-mcp-gateway:v0.2.2`

## Confirmed CRM Actions

- Create contacts and opportunity cards through the existing prepare, review, confirm, and apply protocol.
- Create email campaigns, SMS campaigns, and automations as drafts through that same protocol.
- Query automation inventory and draft-preflight options, including visible pipelines, stages, email accounts/templates, and Quo channels.
- Prepare a draft automation for a lead-created event or a Won status transition with CRM, email, or SMS steps.

## Safety

- Campaigns and automations created through MCP remain drafts.
- MCP cannot activate automations, send campaigns, or dispatch SMS/email in this release.
- Contact duplicate detection blocks creation unless a separate confirmed request explicitly sets `forceDuplicate`.
