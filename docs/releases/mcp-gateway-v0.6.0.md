# MCP Gateway v0.6.0

## Published images

Published `2026-11-30` for `linux/amd64` from revision `06aded542922410ee70d0e2bfef1da59ae4afff0`
(working tree), migration `0078_social_media`.

| Component | Tag | Digest |
|---|---|---|
| Gateway | `matheushygino/scalyns-mcp-gateway:v0.6.0` | `sha256:763e610df55dd59863140c17c48044db0266d3d56fce03cce31eee56f95871ee` |
| API/worker | `matheushygino/scalyns-api:v1.17.0-rc.5` | `sha256:9e8a3146ce96a5620b8f5ffeb3b6b02bdc9e51b2a690471ebc35a79ca8d7957b` |
| MCP server (standalone/proxy) | `matheushygino/scalyns-mcp-server:v0.6.2` | `sha256:9a885ed15468a7a55fbb48ec597d3c7b7c77039848261b3b5670bbf4966ced9d` |

The gateway direct executor embeds the MCP server; the standalone MCP image is
only required for proxy mode or a dedicated MCP deployment.

## Contents

- Serves multiple pre-registered OAuth clients through the same gateway endpoint.
  ChatGPT remains a public client; n8n is supported as a confidential client
  with `client_secret_basic` or `client_secret_post`.
- Adds `GATEWAY_CLIENTS_JSON` for additional clients without changing the
  ChatGPT variables.
- Binds `gateway_connections` to the OAuth client that created it and rejects
  refresh-token use by another client.
- Adds the n8n callback and client name to the gateway consent page.
- Expands the gateway-supported scope catalog to all assistant scopes.
- Raises the MCP/API tool input limit from 16 KB to 64 KB for batch tools.
- Adds automated coverage for n8n Basic/body client authentication, refresh
  binding, client-name consent rendering and >16 KB MCP inputs.

## Upgrade

1. Pull or recreate the three images above.
2. Add the n8n client to `GATEWAY_CLIENTS_JSON` and the full desired scope list to
   `GATEWAY_ALLOWED_SCOPES` and the tenant `allowed_scopes`.
3. Recreate the gateway. The startup migration adds `gateway_connections.client_id`.
4. Recreate the API for the 64 KB tool input limit if it uses the packaged image.
5. Configure the n8n MCP OAuth2 credential with automatic registration off,
   Grant Type PKCE, the exact callback and the explicit Resource URL.
6. Existing ChatGPT connections remain valid; legacy connections bind to the
   requesting client on their next refresh.

See [n8n connector](../mcp/n8n-connector.md) for the full configuration and
acceptance checklist.
