# n8n MCP connector

This document configures n8n as a second pre-registered MCP host on the existing
central gateway. ChatGPT and n8n share the same endpoint and gateway process:

```text
n8n MCP Client / MCP Client Tool (HTTP Streamable)
  -> https://mcp.scalyns.cloud/mcp
  -> gateway access token
  -> stored tenant connection
  -> gateway direct executor
  -> tenant API and database
```

The gateway remains the only public MCP server. No tenant MCP container or
separate n8n-specific endpoint is required.

## Status and scope

- n8n 2.x, node `MCP Client` v1.1+ or `MCP Client Tool` v1.2+.
- Transport: Streamable HTTP. The SSE-only nodes are not supported and receive
  `405` on `GET /mcp`.
- Authentication: MCP OAuth2 with PKCE S256 and a pre-registered confidential
  client. DCR and CIMD remain disabled.
- Each n8n credential connects to one tenant and one workspace selected during
  consent.
- The scopes exposed to n8n follow the gateway and tenant policy. A deployment
  may grant only reads or the full catalog.

## Prerequisites

- Public HTTPS for `https://mcp.scalyns.cloud`, `https://auth.scalyns.cloud` and
  the n8n instance.
- n8n OAuth callback URL exactly as shown in the credential:
  `https://n8n.scalyns.com/rest/oauth2-credential/callback`.
  It changes if the n8n base URL or `N8N_PATH` changes.
- A gateway client secret with at least 32 random characters.
- A tenant and workspace whose user role allows every requested scope.
- The tenant seed in `GATEWAY_TENANTS_JSON` must include the same scopes in
  `allowed_scopes`.
- The gateway's client entry in the tenant `MCP_OAUTH_CLIENTS_JSON` is shared by
  ChatGPT and n8n. If it is still named `ChatGPT via Scalyns`, consider renaming
  it to `Scalyns MCP Gateway` so the tenant consent screen is accurate for both
  hosts.

## 1. Register the n8n client in the gateway

Edit the gateway `.env` and preserve the existing ChatGPT values:

```dotenv
GATEWAY_CHATGPT_CLIENT_ID=...
GATEWAY_CHATGPT_REDIRECT_URIS=https://chatgpt.com/connector_platform_oauth_redirect

GATEWAY_CLIENTS_JSON=[{"client_id":"n8n-workflows","client_name":"n8n Workflows","redirect_uris":["https://n8n.scalyns.com/rest/oauth2-credential/callback"],"token_endpoint_auth_method":"client_secret_basic","client_secret":"<32+ random characters>"}]
```

`token_endpoint_auth_method` must match the n8n credential:

| n8n Authentication | Gateway value |
|---|---|
| Header | `client_secret_basic` |
| Body | `client_secret_post` |

Generate the secret with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Set `GATEWAY_ALLOWED_SCOPES` to every scope the n8n credential may request. For
the full catalog:

```dotenv
GATEWAY_ALLOWED_SCOPES=workspace.memberships.read,crm.contacts.read,crm.leads.read,crm.pipelines.read,crm.activities.read,crm.communications.read,crm.leads.write,crm.activities.write,crm.automations.write,crm.actions.write,crm.reconciliation.read,crm.reconciliation.write,crm.marketing.read,crm.marketing.manage,crm.marketing.send,erp.customers.read,erp.vendors.read,erp.items.read,erp.inventory.read,erp.quotes.read,erp.orders.read,erp.invoices.read,erp.expenses.read,erp.financial.read,erp.quotes.write,erp.orders.write,erp.invoices.write,erp.expenses.write
```

Update the matching tenant in `GATEWAY_TENANTS_JSON` so its `allowed_scopes`
contains the same list. Restart the gateway. The startup migration adds the
connection `client_id` column automatically.

## 2. Create the n8n credential

Create an **MCP OAuth2 API** credential and set:

| Field | Value |
|---|---|
| Register Client Automatically | **Off** |
| Grant Type | **PKCE** |
| Authorization URL | `https://auth.scalyns.cloud/oauth/authorize` |
| Access Token URL | `https://auth.scalyns.cloud/oauth/token` |
| Client ID | `n8n-workflows` |
| Client Secret | the same secret configured in `GATEWAY_CLIENTS_JSON` |
| Authentication | Header or Body, matching the gateway client method |
| Scope | every scope the workflow needs, space-separated |
| Resource URL | `https://mcp.scalyns.cloud/mcp` |
| Ignore SSL Issues | Off |

The full scope string is:

```text
workspace.memberships.read crm.contacts.read crm.leads.read crm.pipelines.read crm.activities.read crm.communications.read crm.leads.write crm.activities.write crm.automations.write crm.actions.write crm.reconciliation.read crm.reconciliation.write crm.marketing.read crm.marketing.manage crm.marketing.send erp.customers.read erp.vendors.read erp.items.read erp.inventory.read erp.quotes.read erp.orders.read erp.invoices.read erp.expenses.read erp.financial.read erp.quotes.write erp.orders.write erp.invoices.write erp.expenses.write
```

Click **Connect**. The browser opens the gateway consent page, asks for the
workspace code (the tenant code, for example `jsm`), then redirects to the
tenant login/consent page. Choose the workspace and approve the scopes. The
gateway stores the encrypted tenant tokens and returns the authorization code to
n8n.

## 3. Configure the n8n node

For a workflow step:

- Add **MCP Client**.
- Server Transport: **HTTP Streamable**.
- MCP Endpoint URL: `https://mcp.scalyns.cloud/mcp`.
- Authentication: **MCP OAuth2** using the credential above.
- Select the tool and fill its input.
- Set the node timeout to at least the gateway timeout.

For an AI Agent tool:

- Add **MCP Client Tool** v1.2 or later.
- Server Transport: **HTTP Streamable**.
- Endpoint and credential as above.
- Select all tools or a filtered list.

## 4. Verify

1. The node lists the tools allowed by the granted scopes.
2. Run a read tool such as `crm_search_contacts`.
3. Run a low-risk write only when the workflow explicitly needs it and the
   connection has the write scope.
4. Check the tenant audit/access events and the gateway connection.
5. Revoke the connection in the tenant Account connections page and confirm the
   next tool call fails.

## Critical configuration notes

- **Resource URL is mandatory.** Left empty, n8n omits the RFC 8707 `resource`
  parameter and the gateway rejects the authorization with `invalid_target`.
  Use the exact value, without a trailing slash.
- **Grant Type must be PKCE.** The default Authorization Code flow does not send
  a PKCE challenge. The gateway requires S256.
- **Scope must be explicit and space-separated.** If the n8n field is empty, n8n
  sends `openid` by default. The gateway does not enable `openid`, so
  authorization fails with `invalid_scope`. Do not use commas between scopes.
- **Authentication method must match.** Header requires
  `client_secret_basic`; Body requires `client_secret_post`.
- **Use a Streamable HTTP node.** SSE-only nodes call `GET /mcp`, which is not
  available in the stateless transport.
- **One workspace per credential.** Selecting another workspace requires another
  n8n credential/connection.
- **All-scope consent is restrictive.** The consent screen only offers
  workspaces where the signed-in user currently has every requested scope. Use
  a dedicated user/role or request only the scopes each workflow needs.
- **Writes are real.** The MCP server enforces scopes, RBAC and audit, but n8n
  decides when to call a write. Use read-only or low-risk credentials for
  autonomous workflows.
- **Token refresh.** n8n stores and rotates access/refresh tokens. The gateway
  refresh token TTL defaults to 30 days; an unused connection must be
  reconnected after it expires.
- **Rate limits and deadlines.** Gateway/MCP reads and writes are rate-limited
  and bounded by `GATEWAY_REQUEST_TIMEOUT_MS`. n8n loops must handle `429` and
  timeouts with backoff.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `invalid_client` | Client ID, secret, or Header/Body method does not match `GATEWAY_CLIENTS_JSON`. |
| `invalid_request` with `PKCE S256 required` | Grant Type is not PKCE. |
| `invalid_target` | Resource URL is empty, has a trailing slash, or differs from `GATEWAY_RESOURCE_URL`. |
| `invalid_scope` | Scope is not enabled by `GATEWAY_ALLOWED_SCOPES` or tenant `allowed_scopes`. |
| Redirect URI not registered | Gateway redirect URI does not exactly match the n8n callback. |
| No tools listed | The granted scopes are too narrow or the tenant/role does not allow the requested scopes. |
| `405` on `GET /mcp` | The n8n node is using SSE instead of Streamable HTTP. |
| `413` | A tool input exceeds the 64 KB request limit or the result exceeds the bounded result limit. |
| `429` | Gateway/tenant rate limit; retry with backoff. |
| Reconnect required after weeks | Gateway refresh token expired; create a new authorization. |

## Related documents

- [Gateway architecture](gateway-architecture.md)
- [Gateway testing](gateway-testing.md)
- [Tenant onboarding](gateway-tenant-onboarding.md)
- [Assistant MCP connector](../integrations/assistant-mcp.md)
