# MCP gateway deployment

The gateway is a central control service. It does not belong in a customer API stack.

## Topology

```text
mcp.scalyns.cloud  -> gateway /mcp (local MCP executor)
auth.scalyns.cloud -> gateway /oauth
  -> gateway Postgres (control plane only)
  -> tenant issuer introspection and token exchange
  -> tenant API /assistant-query and /assistant-command
```

`mcp.scalyns.cloud` must point only to this gateway. No tenant MCP hostname or container is required in direct mode. The legacy proxy mode remains available for compatibility and rollback.

## Prerequisites

- Public DNS and TLS for `mcp.scalyns.cloud` and `auth.scalyns.cloud`.
- External Docker network `edge` with Traefik and `mytlschallenge`.
- A gateway PostgreSQL database.
- For each direct tenant: public API/OAuth, gateway authorization client and a separate executor client.
- ChatGPT public app client ID and exact redirect URI.
- Optional additional MCP hosts with pre-registered OAuth clients (for example n8n).

## Configure

```sh
cd deploy/gateway
cp .env.example .env
chmod 600 .env
```

Fill:

- `POSTGRES_PASSWORD`
- `GATEWAY_STORAGE_KEY` (32+ random characters, separate from tenant keys)
- `GATEWAY_CHATGPT_CLIENT_ID`
- `GATEWAY_CHATGPT_REDIRECT_URIS`
- optional `GATEWAY_CLIENTS_JSON` for additional pre-registered clients
- `GATEWAY_TENANTS_JSON`
- optional `GATEWAY_ALLOWED_SCOPES` (defaults to all read scopes if empty; set the full catalog to expose writes)

For n8n, add a confidential client and keep automatic client registration off:

```dotenv
GATEWAY_CLIENTS_JSON=[{"client_id":"n8n-workflows","client_name":"n8n Workflows","redirect_uris":["https://n8n.scalyns.com/rest/oauth2-credential/callback"],"token_endpoint_auth_method":"client_secret_basic","client_secret":"<32+ random characters>"}]
```

See [n8n connector](../../docs/mcp/n8n-connector.md) for the complete credential, scope and troubleshooting guide.

## Build and publish

```sh
pnpm --filter @scalyns/mcp-gateway build
docker build -f Dockerfile.mcp-gateway.prod -t matheushygino/scalyns-mcp-gateway:v0.6.0 .
docker push matheushygino/scalyns-mcp-gateway:v0.6.0
```

Direct tenants also need the API and MCP server images that contain the 64 KB tool input limit and the current executor contract.

## Validate and start

```sh
docker network inspect edge >/dev/null
docker compose --env-file .env config --quiet
docker compose --env-file .env pull scalyns_mcp_gateway
docker compose --env-file .env up -d
docker compose --env-file .env ps
docker compose --env-file .env logs --tail=100 scalyns_mcp_gateway
```

The gateway runs the schema migration on startup. The migration adds
`gateway_connections.client_id` for existing databases.

For the optional PostgreSQL store integration test, start a disposable local database and set:

```sh
GATEWAY_TEST_DATABASE_URL=postgresql://synthetic:synthetic@127.0.0.1:55433/scalyns_gateway_test \
  pnpm --filter @scalyns/mcp-gateway test
```

Without that variable the test is skipped; the in-memory gateway/OAuth/proxy tests still run.

## Health and discovery

```sh
curl -fsS https://mcp.scalyns.cloud/health
curl -fsS https://mcp.scalyns.cloud/ready
curl -fsS https://mcp.scalyns.cloud/.well-known/oauth-protected-resource/mcp
curl -fsS https://auth.scalyns.cloud/.well-known/oauth-authorization-server/oauth
curl -i -X POST https://mcp.scalyns.cloud/mcp -H 'content-type: application/json' -d '{}'
```

Expected: health/ready 200, metadata with the central issuer and enabled scopes, and a 401 challenge on the MCP POST.

## Tenant operations

```sh
docker compose exec scalyns_mcp_gateway pnpm --filter @scalyns/mcp-gateway tenant:list
docker compose exec scalyns_mcp_gateway pnpm --filter @scalyns/mcp-gateway tenant:disable jsm
```

For a new direct tenant, register the gateway authorization client and a separate executor client in the tenant API, update `GATEWAY_TENANTS_JSON` with `execution_mode: "direct"`, then restart the gateway. The gateway seeds and encrypts the new credentials on boot. See [tenant onboarding](../../docs/mcp/gateway-tenant-onboarding.md).

## Migrate a tenant from proxy to direct

1. Upgrade the tenant API to the version that accepts `MCP_EXECUTOR_CLIENTS_JSON` and the full tool catalog.
2. Set `MCP_ENABLED=true` and add the executor client to `MCP_EXECUTOR_CLIENTS_JSON`, preserving existing clients.
3. Expose `/oauth/*`, `/.well-known/*`, `/assistant-query/*` and `/assistant-command/*` on the tenant API origin without path stripping.
4. Add `execution_mode`, `api_base_url`, `api_resource_url`, `executor_client_id` and `executor_client_secret` to that tenant in `GATEWAY_TENANTS_JSON`.
5. Recreate the gateway.
6. Reconnect or start a new authorization and verify `tools/list` plus one read.
7. Keep the old tenant MCP running until the direct path is validated; rollback is reverting the tenant entry to `execution_mode: "proxy"` and recreating the gateway.

## Rollback

1. Disable the gateway tenant or route if isolation is in doubt.
2. Restore the previous gateway image and `.env`.
3. Keep the gateway Postgres volume for connection history; do not delete it.
4. Confirm `/health`, `/ready`, metadata and an unauthenticated 401.
5. Do not rotate tenant executor or gateway credentials during a rollback; rotate them separately with both sides updated.

## Security notes

- Never commit `.env` or `GATEWAY_TENANTS_JSON` with real secrets.
- Do not mount docker.sock into the gateway.
- Do not attach the gateway to tenant internal networks.
- Keep the control-plane database separate from customer databases.
- Back up the gateway database and `GATEWAY_STORAGE_KEY` together; without the key, stored tenant tokens are unreadable.
- The gateway is a high-availability dependency for all public app tenants; monitor it separately.
- Each connection is bound to the OAuth client, tenant and workspace used at consent.
