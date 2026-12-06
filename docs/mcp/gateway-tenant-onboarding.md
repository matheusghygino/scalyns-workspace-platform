# Gateway tenant onboarding

Each customer installation keeps its own API and database. The gateway is the only public MCP endpoint and executes tools against the selected tenant API after a tenant-specific consent.

## Prerequisites

- Public HTTPS for the tenant API.
- API with the custom OAuth discovery and introspection fields.
- A tenant code, for example `jsm`.
- Gateway authorization and executor clients registered in that tenant.
- The tenant API URL and issuer.

## 1. Enable tenant OAuth for the central executor

For the read-only public app pilot:

```dotenv
MCP_ENABLED=true
MCP_RESOURCE_URL=https://mcp.scalyns.cloud/mcp
MCP_AUTH_ISSUER=https://crm.jsm.example/oauth
MCP_API_RESOURCE_URL=https://crm.jsm.example/assistant-query
MCP_CONSENT_URL=https://crm.jsm.example
MCP_OAUTH_STORAGE_KEY=<32+ random characters>
MCP_OAUTH_SIGNING_JWKS=<private RSA JWKS>
MCP_API_CLIENT_ID=scalyns-mcp-adapter
MCP_API_CLIENT_SECRET=<32+ random characters>
```

`MCP_RESOURCE_URL` is the shared central endpoint. Do not create an MCP subdomain or container for this tenant.

## 2. Register gateway and executor clients in the tenant API

Add one client to the tenant's `MCP_OAUTH_CLIENTS_JSON`, preserving existing clients:

```json
{
  "client_id": "gateway-scalyns",
  "client_name": "Scalyns MCP Gateway",
  "redirect_uris": [
    "https://auth.scalyns.cloud/oauth/tenant/callback"
  ],
  "token_endpoint_auth_method": "client_secret_basic",
  "client_secret": "<at-least-32-random-characters>"
}
```

The redirect URI is the central gateway callback, not a ChatGPT callback. The client secret is the gateway-to-tenant authorization credential and must be stored in the gateway tenant registry too.

Add a separate client to `MCP_EXECUTOR_CLIENTS_JSON`:

```json
[
  {
    "client_id": "scalyns-central-executor",
    "client_secret": "<at-least-32-random-characters>"
  }
]
```

This secret authorizes introspection and token exchange only. It must be distinct from the gateway authorization client and the legacy MCP adapter secret.

## 3. Add the tenant to the gateway

The initial mechanism is `GATEWAY_TENANTS_JSON` in the gateway `.env`:

```json
[
  {
    "code": "jsm",
    "display_name": "JSM Cleaning Solutions",
    "mcp_url": "https://mcp.scalyns.cloud/mcp",
    "issuer": "https://crm.jsm.example/oauth",
    "client_id": "gateway-scalyns",
    "client_secret": "<same tenant gateway secret>",
    "execution_mode": "direct",
    "api_base_url": "https://crm.jsm.example",
    "api_resource_url": "https://crm.jsm.example/assistant-query",
    "executor_client_id": "scalyns-central-executor",
    "executor_client_secret": "<same tenant executor secret>",
    "allowed_scopes": [
      "workspace.memberships.read",
      "crm.contacts.read",
      "crm.leads.read",
      "crm.pipelines.read",
      "crm.activities.read"
    ]
  }
]
```

The gateway encrypts both client secrets before storing them. Never put tenant database passwords or AI keys here.

### Confirmed CRM writes

The default gateway configuration is read-only. To enable the explicit prepare/review/apply CRM protocol for one tenant, add `crm.actions.write` to both the gateway's `GATEWAY_ALLOWED_SCOPES` and that tenant's `allowed_scopes`, then require a new ChatGPT consent. Do not enable the legacy direct write scopes for this workflow.

For compatibility with existing ChatGPT connections, reconciliation tools now use the already-consented CRM scopes: reads use `crm.leads.read`/`crm.contacts.read`/`crm.activities.read`, and scan/config/apply/revert use `crm.actions.write`. The dedicated `crm.reconciliation.read`/`crm.reconciliation.write` scopes may remain advertised for future use, but are not required by the current tool catalog. Native `reconciliation.read.workspace`, `reconciliation.manage.workspace`, `reconciliation.apply.workspace` and underlying resource permissions are still enforced by the tenant API.

### Full catalog (n8n)

To expose the full tool catalog to n8n, set `GATEWAY_ALLOWED_SCOPES` and this
tenant's `allowed_scopes` to the complete list in
[n8n connector](n8n-connector.md#1-register-the-n8n-client-in-the-gateway). The
same gateway tenant client is reused; no additional tenant OAuth client is
needed for n8n. The consenting n8n user/role must allow every requested scope,
and the tenant still enforces RBAC and resource visibility on each call.

After the first boot, use the control-plane tools:

```sh
pnpm --filter @scalyns/mcp-gateway tenant:list
pnpm --filter @scalyns/mcp-gateway tenant:disable jsm
pnpm --filter @scalyns/mcp-gateway tenant:seed
```

`tenant:seed` reads `GATEWAY_TENANTS_JSON`; it does not delete tenants already in the database.

## 4. Validate the tenant

```sh
curl -fsS https://crm.jsm.example/api/health
curl -fsS https://crm.jsm.example/oauth/.well-known/openid-configuration
```

Then start the public app authorization and select `jsm`. The tenant login/consent page must show the workspace and only the requested read scopes. After consent, the gateway should execute tools against the tenant API with a short-lived delegated token, never the ChatGPT token.

## 5. Revoke and rotate

- Remove/disable the gateway client in the tenant API to stop new authorizations.
- Use `tenant:disable jsm` to block all gateway traffic immediately.
- Revoke the connection from the tenant account connections page; the gateway will receive 401 on the next call.
- Rotate the gateway-tenant client secret in both the tenant `MCP_OAUTH_CLIENTS_JSON` and the gateway tenant record.
- Rotate the tenant executor credential independently from the gateway authorization credential.
