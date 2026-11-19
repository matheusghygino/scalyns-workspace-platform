# MCP gateway architecture

**Status:** Gateway `v0.2.0` supports a direct executor mode alongside the proxy compatibility mode. The public ChatGPT connector is deployed privately.

The gateway is the public entry point and MCP executor for the Scalyns ChatGPT app. It keeps tenant OAuth and API/data boundaries isolated without requiring a tenant MCP server or subdomain.

## Target flow

```text
ChatGPT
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
  -> ChatGPT callback
```

## Responsibilities

| Layer | Responsibility |
|---|---|
| Public ChatGPT app | Install, authorize and call tools |
| Gateway | Public OAuth broker, tenant selection, connection store and MCP executor |
| Tenant registry | Map a workspace code to the tenant issuer/API and encrypted gateway/executor clients |
| Direct executor | Existing MCP v0.3 transport, tool registry and tenant token exchange, running in the gateway |
| Tenant API | RBAC, workspace, resource visibility, audit and data |
| Tenant database | Customer data; never accessed by the gateway |

## Current implementation

- `apps/mcp-gateway`: public gateway service.
- `mcp.scalyns.cloud/mcp`: public MCP proxy.
- `auth.scalyns.cloud/oauth`: public OAuth broker issuer.
- Central OAuth client: pre-registered in the gateway configuration.
- No DCR and no CIMD in this phase.
- OAuth: Authorization Code + PKCE S256, public client (`token_endpoint_auth_method: none`), opaque access/refresh tokens.
- Tenant OAuth: gateway uses a confidential client with PKCE at the tenant API.
- Tenant connection: access and refresh tokens are encrypted with the gateway storage key.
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
  tenant_id, scopes, encrypted tenant access/refresh tokens, expiry, revocation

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

## Read-only first release

The initial app policy is Workspace + CRM read-only:

```text
workspace.memberships.read
crm.contacts.read
crm.leads.read
crm.pipelines.read
crm.activities.read
```

The gateway applies this allowlist when creating the per-tenant local handler, so ERP and write tools are not advertised. The public discovery advertises the same scopes.

## Known limitations

- The first connection requires a workspace code/URL because Scalyns has no central identity across isolated installations.
- The app is not published in the ChatGPT directory yet.
- The gateway is a new critical service; availability and security reviews are required.
- Direct tenants need a separately configured, token-exchange-only executor client at their API.
- There is no central self-service admin UI yet; tenant onboarding uses environment + CLI.
- DCR/CIMD remain unimplemented.

## Related documents

- [Tenant onboarding](gateway-tenant-onboarding.md)
- [Public app](gateway-public-app.md)
- [Testing](gateway-testing.md)
- [Deployment](../../deploy/gateway/README.md)
- [Existing MCP architecture](architecture.md)
