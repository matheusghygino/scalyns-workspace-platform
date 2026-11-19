# MCP Gateway v0.2.1

## Image

- Gateway: `matheushygino/scalyns-mcp-gateway:v0.2.1`

## Contents

- Adds `crm.actions.write` to the gateway's supported scope allowlist.
- Allows the existing prepare, review, confirm, and apply CRM action protocol to be enabled per tenant.

## Upgrade

Update the gateway image and add `crm.actions.write` to both `GATEWAY_ALLOWED_SCOPES` and the intended tenant's `allowed_scopes`. Recreate the gateway, run `tenant:seed`, and require a new ChatGPT consent.
