# MCP Server v0.3.3

## Image

- MCP server: `matheushygino/scalyns-mcp-server:v0.3.3`

## Contents

- Recognizes `crm.actions.write` in `MCP_ALLOWED_SCOPES`.
- Exposes the confirmed CRM prepare, review, confirm, and apply tools when that scope is granted.

## Upgrade

Keep `crm.actions.write` in `MCP_ALLOWED_SCOPES`, update only the MCP server image, and recreate the MCP service. No API or worker restart is required.
