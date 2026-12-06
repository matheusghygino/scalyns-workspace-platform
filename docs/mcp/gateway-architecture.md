# MCP gateway architecture

**Status:** The gateway supports a direct executor mode alongside the proxy compatibility mode. It serves multiple pre-registered OAuth clients; the public ChatGPT connector is deployed privately and n8n uses the same endpoint with a pre-registered confidential client.

The gateway is the public entry point and MCP executor for Scalyns MCP hosts. It keeps tenant OAuth and API/data boundaries isolated without requiring a tenant MCP server or subdomain.

## Target flow

```text
ChatGPT or n8n (HTTP Streamable)
  -> https://mcp.scalyns.cloud/mcp
  -> gateway access token
  -> connection lookup
  -> local MCP executor with a tenant access token
  -> tenant API and database

Browser
  -> https://auth.scalyns.cloud/oauth/authorize
  -> workspace code
  -> tenant login/consent
  -> gateway callback
  -> ChatGPT or n8n callback
```

## Responsibilities

| Layer | Responsibility |
|---|---|
| MCP host (ChatGPT, n8n) | Authorize and call tools |
| Gateway | Public OAuth broker for pre-registered clients, tenant selection, connection store and MCP executor |
| Tenant registry | Map a workspace code to the tenant issuer/API and encrypted gateway/executor clients |
| Direct executor | Existing MCP v0.3 transport, tool registry and tenant token exchange, running in the gateway |
| Tenant API | RBAC, workspace, resource visibility, audit and data |
| Tenant database | Customer data; never accessed by the gateway |

## Current implementation

- `apps/mcp-gateway`: public gateway service.
- `mcp.scalyns.cloud/mcp`: public MCP proxy.
- `auth.scalyns.cloud/oauth`: public OAuth broker issuer.
- Central OAuth clients: pre-registered in the gateway configuration.
  - ChatGPT: public client (`token_endpoint_auth_method: none`).
  - n8n: confidential client (`client_secret_basic` or `client_secret_post`).
  - Additional clients may be added in `GATEWAY_CLIENTS_JSON`.
- No DCR and no CIMD in this phase.
- OAuth: Authorization Code + PKCE S256, opaque access/refresh tokens.
- Tenant OAuth: gateway uses a confidential client with PKCE at the tenant API.
- Tenant connection: access and refresh tokens are encrypted with the gateway storage key. The connection is bound to the client that created it, including refresh-token use.
- Direct mode: validates the central token, resolves the connection, refreshes the tenant token, then runs the MCP handler locally with the tenant API issuer and executor credential.
- Proxy mode remains available only for compatibility during migration.
- Tenant isolation: the tenant is resolved from the connection, never from a tool argument, header or model output.

## Central data model

```text
gateway_tenants
   code, display_name, execution_mode, mcp_resource_url, issuer,
   api_base_url, api_resource_url, oauth_client_id,
   encrypted oauth_client_secret, executor_client_id,
   encrypted executor_client_secret, allowed_scopes, status

gateway_connections
  tenant_id, client_id, scopes, encrypted tenant access/refresh tokens, expiry, revocation

gateway_oauth_requests
  central OAuth request, PKCE challenge, tenant selection, one-time gateway code

gateway_tokens
  hashed opaque access/refresh tokens, scopes, expiry and revocation
```

The gateway control-plane database is separate from customer databases. It contains no CRM/ERP records.

## Security boundaries

- The public token only maps to a gateway connection. It is not a tenant token and cannot be used against a tenant MCP directly.
- The gateway replaces the bearer before direct execution; it never forwards the central token to the tenant API.
- Cross-tenant access requires both a valid connection and the matching tenant record.
- Disabling a tenant immediately blocks proxy calls.
- Revoking a gateway token/connection blocks subsequent calls.
- Tenant token refresh is server-side; the refresh token is never sent to ChatGPT.
- Tool arguments and MCP payloads are not logged.
- The gateway cannot access tenant databases.
- `workspace_id` is not accepted from the model as a routing decision.

## Scope policy

The default gateway policy is Workspace + CRM read-only. The full catalog can be
enabled per deployment by listing every desired scope in `GATEWAY_ALLOWED_SCOPES`
and in the tenant `allowed_scopes`:

```text
workspace.memberships.read
crm.contacts.read
crm.leads.read
crm.pipelines.read
crm.activities.read
crm.communications.read
crm.leads.write
crm.activities.write
crm.automations.write
crm.actions.write
crm.reconciliation.read
crm.reconciliation.write
crm.marketing.read
crm.marketing.manage
crm.marketing.send
erp.customers.read
erp.vendors.read
erp.items.read
erp.inventory.read
erp.quotes.read
erp.orders.read
erp.invoices.read
erp.expenses.read
erp.financial.read
erp.quotes.write
erp.orders.write
erp.invoices.write
erp.expenses.write
```

The gateway applies the intersection of the connection scopes and the tenant
allowlist when creating the per-tenant local handler. The public discovery
advertises `GATEWAY_ALLOWED_SCOPES`; write scopes are still bound by the tenant
role and resource permissions at consent and execution time.

## Known limitations

- The first connection requires a workspace code/URL because Scalyns has no central identity across isolated installations.
- The app is not published in the ChatGPT directory yet.
- The gateway is a new critical service; availability and security reviews are required.
- Direct tenants need a separately configured, token-exchange-only executor client at their API.
- There is no central self-service admin UI yet; tenant onboarding uses environment + CLI.
- DCR/CIMD remain unimplemented. n8n must keep automatic client registration off.
- Each MCP host connection is bound to one tenant and one workspace selected at consent.

## Related documents

- [Tenant onboarding](gateway-tenant-onboarding.md)
- [Public app](gateway-public-app.md)
- [n8n connector](n8n-connector.md)
- [Testing](gateway-testing.md)
- [Deployment](../../deploy/gateway/README.md)
- [Existing MCP architecture](architecture.md)
