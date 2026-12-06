# Gateway test guide

## Scope

This guide tests the public-app path without changing customer data:

```text
ChatGPT
  -> https://mcp.scalyns.cloud/mcp
  -> gateway executor
  -> tenant issuer introspection and token exchange
  -> tenant API
```

The first release is **read-only Workspace + CRM**.

## 0. Automated checks

```sh
pnpm --filter @scalyns/mcp-gateway typecheck
pnpm --filter @scalyns/mcp-gateway test
pnpm --filter @scalyns/mcp-gateway lint
pnpm --filter @scalyns/mcp-gateway build

pnpm --filter @scalyns/mcp-server typecheck
pnpm --filter @scalyns/mcp-server test
pnpm --filter @scalyns/mcp-server lint
pnpm --filter @scalyns/mcp-server build
```

PostgreSQL store test with a disposable database:

```sh
docker network create scalyns-gateway-test-net
docker run --detach --rm --name scalyns-gateway-test-pg \
  --network scalyns-gateway-test-net \
  -p 127.0.0.1:55433:5432 \
  -e POSTGRES_USER=synthetic -e POSTGRES_PASSWORD=synthetic \
  -e POSTGRES_DB=scalyns_gateway_test postgres:16-alpine

GATEWAY_TEST_DATABASE_URL=postgresql://synthetic:synthetic@127.0.0.1:55433/scalyns_gateway_test \
  pnpm --filter @scalyns/mcp-gateway test
```

Use a local port mapping or run the test from a container on the same network. Remove the database afterward.

## 1. Prepare the tenant

For JSM, use:

- tenant code: `jsm`
- shared MCP audience: `https://mcp.scalyns.cloud/mcp` (no tenant MCP host)
- issuer: `https://crm.jsmcleaningsolutions.com/oauth`
- API/base: `https://crm.jsmcleaningsolutions.com`
- API audience: `https://crm.jsmcleaningsolutions.com/assistant-query`
- read-only scopes:
  `workspace.memberships.read,crm.contacts.read,crm.leads.read,crm.pipelines.read,crm.activities.read`

Enable MCP OAuth on the tenant API with `MCP_ENABLED=true`, the shared resource URL and that API audience. Register the gateway as a confidential client in the tenant API:

```json
{
  "client_id": "gateway-scalyns",
  "client_name": "Scalyns MCP Gateway",
  "redirect_uris": ["https://auth.scalyns.cloud/oauth/tenant/callback"],
  "token_endpoint_auth_method": "client_secret_basic",
  "client_secret": "<32+ random characters>"
}
```

Add it to the tenant's `MCP_OAUTH_CLIENTS_JSON` array, preserving existing clients. Add a separate executor credential to `MCP_EXECUTOR_CLIENTS_JSON`:

```json
[{ "client_id": "scalyns-central-executor", "client_secret": "<32+ random characters>" }]
```

Expose `/oauth/*`, `/.well-known/*`, `/assistant-query/*` and `/assistant-command/*` on the tenant API origin without path stripping.

## 2. Prepare the gateway

```sh
cd deploy/gateway
cp .env.example .env
chmod 600 .env
```

Set:

- `GATEWAY_CHATGPT_CLIENT_ID` and `GATEWAY_CHATGPT_REDIRECT_URIS` to the exact values shown by ChatGPT.
- `GATEWAY_TENANTS_JSON` with code `jsm`, `execution_mode: "direct"`, the tenant API metadata and the gateway/executor credentials.
- `GATEWAY_ALLOWED_SCOPES` to the scope policy this deployment should expose. `.env.example` lists the full catalog; trim it for read-only pilots. Reconciliation tools currently use existing CRM read scopes and `crm.actions.write`, so no additional consent scope is required for the current catalog. Dedicated reconciliation scopes remain advertised for future use.
- A new `GATEWAY_STORAGE_KEY`.

Start:

```sh
docker compose --env-file .env config --quiet
docker compose --env-file .env up -d
docker compose --env-file .env ps
docker compose --env-file .env logs --tail=100 scalyns_mcp_gateway
```

## 3. Gateway checks

```sh
curl -fsS https://mcp.scalyns.cloud/health
curl -fsS https://mcp.scalyns.cloud/ready
curl -fsS https://mcp.scalyns.cloud/.well-known/oauth-protected-resource/mcp
curl -fsS https://auth.scalyns.cloud/.well-known/oauth-authorization-server/oauth
curl -i -X POST https://mcp.scalyns.cloud/mcp -H 'content-type: application/json' -d '{}'
```

Expected:

- health/ready `200`;
- protected-resource `resource=https://mcp.scalyns.cloud/mcp`;
- authorization servers `https://auth.scalyns.cloud/oauth`;
- scopes only Workspace/CRM read;
- MCP POST without a token `401` and `WWW-Authenticate`.

## 4. Tenant checks

```sh
curl -fsS https://crm.jsmcleaningsolutions.com/api/health
curl -fsS https://crm.jsmcleaningsolutions.com/oauth/.well-known/openid-configuration
curl -i -X POST https://crm.jsmcleaningsolutions.com/assistant-query/synthetic -H 'content-type: application/json' -d '{}'
```

The discovery must advertise the shared MCP resource and the token-exchange grant. The unauthenticated `/assistant-query` request must return `401 invalid_token`, proving the route reaches the API. There is no tenant MCP health endpoint in direct mode.

## 5. ChatGPT test

1. Create/open the private ChatGPT connector for `https://mcp.scalyns.cloud/mcp`.
2. Use OAuth.
3. Enter the exact Client ID and Redirect URI in the gateway `.env`.
4. Restart/recreate the gateway.
5. Start authorization.
6. Enter workspace code `jsm`.
7. Sign in to the tenant if needed.
8. Review the workspace and the five read scopes and click **Allow**.
9. Confirm the connector lists only read tools from Workspace/CRM.
10. Run a read prompt:

```text
Quais são as oportunidades abertas do pipeline?
```

11. Confirm a write tool is not listed; if it is, check the tenant `allowed_scopes` in the gateway registry.

## 5.1 n8n test

1. Add the n8n client to `GATEWAY_CLIENTS_JSON` with the exact callback
   `https://n8n.scalyns.com/rest/oauth2-credential/callback`.
2. Restart the gateway and confirm `GATEWAY_CLIENTS_JSON` is present in the
   container environment.
3. In n8n, create an **MCP OAuth2 API** credential with:
   - Register Client Automatically: off
   - Grant Type: PKCE
   - Authorization URL: `https://auth.scalyns.cloud/oauth/authorize`
   - Access Token URL: `https://auth.scalyns.cloud/oauth/token`
   - Client ID/secret from `GATEWAY_CLIENTS_JSON`
   - Authentication matching `client_secret_basic`/`client_secret_post`
   - Scope list containing the desired tools
   - Resource URL: `https://mcp.scalyns.cloud/mcp`
4. Connect, enter workspace code `jsm`, complete tenant login/consent, and
   approve the scopes.
5. Add an **MCP Client** node with HTTP Streamable and call a read tool.
6. Call one allowed write tool and verify the tenant receipt/audit entry.
7. Try the wrong secret, the wrong auth method, an empty Resource URL, and an
   SSE-only node; each must fail with the documented error.
8. Revoke the tenant connection and confirm the next n8n tool call fails.

The detailed configuration and troubleshooting are in
[n8n connector](n8n-connector.md).

## 6. Negative tests

- Use a wrong workspace code; the gateway must not route.
- Disable the tenant with `tenant:disable jsm`; the next MCP call must return 401.
- Revoke the connection in the tenant account connections page; the next call must fail.
- Revoke the gateway token/close the ChatGPT connection; the next call must fail.
- Confirm a token/connection for JSM cannot reach another tenant.
- Confirm no request reaches a tenant MCP hostname during `tools/list` or a read call (direct mode).
- Confirm the tenant executor secret cannot be used for authorization and the gateway client cannot be used for token exchange.

## 7. Logs and evidence

The gateway logs should include correlation, tenant ID and outcome — never bearer tokens, tool arguments or record contents.

Do not call the connector “production ready” until:

- the gateway is deployed with the multi-client OAuth version and at least one `direct` tenant;
- the ChatGPT Client ID/redirect are configured;
- the n8n Client ID/redirect/secret are configured if n8n is enabled;
- one real read returns authorized data without a tenant MCP service;
- revocation and tenant disable are validated;
- cross-tenant isolation is validated with two tenants;
- the gateway and executor credentials have been rotated after any exposure.
