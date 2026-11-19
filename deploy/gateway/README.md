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
- `GATEWAY_TENANTS_JSON`
- optional `GATEWAY_ALLOWED_SCOPES` (defaults to all read scopes if empty)

Build and publish the image:

```sh
pnpm --filter @scalyns/mcp-gateway build
  docker build -f Dockerfile.mcp-gateway.prod -t matheushygino/scalyns-mcp-gateway:v0.4.2 .
  docker push matheushygino/scalyns-mcp-gateway:v0.4.2
```

Current published digest:

```text
  matheushygino/scalyns-mcp-gateway:v0.4.2
sha256:714985ac8d22b62ed7d45f6c96864ed097d0c08822db1ec4263d44a2d67fa66b
```

Direct tenants require API `matheushygino/scalyns-api:v1.16.0-rc.3` or later, which accepts `MCP_EXECUTOR_CLIENTS_JSON` and the full automation/template tool catalog. See [gateway testing](../../docs/mcp/gateway-testing.md) for the acceptance checklist.

Validate and start:

```sh
docker network inspect edge >/dev/null
docker compose --env-file .env config --quiet
docker compose --env-file .env pull scalyns_mcp_gateway
docker compose --env-file .env up -d
docker compose --env-file .env ps
docker compose --env-file .env logs --tail=100 scalyns_mcp_gateway
```

The gateway runs the schema migration on startup.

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

Expected: health/ready 200, metadata with the central issuer and read scopes, and a 401 challenge on the MCP POST.

## Tenant operations

```sh
docker compose exec scalyns_mcp_gateway pnpm --filter @scalyns/mcp-gateway tenant:list
docker compose exec scalyns_mcp_gateway pnpm --filter @scalyns/mcp-gateway tenant:disable jsm
```

For a new direct tenant, register the gateway authorization client and a separate executor client in the tenant API, update `GATEWAY_TENANTS_JSON` with `execution_mode: "direct"`, then restart the gateway. The gateway seeds and encrypts the new credentials on boot. See [tenant onboarding](../../docs/mcp/gateway-tenant-onboarding.md).

## Migrate a tenant from proxy to direct

1. Upgrade the tenant API to `matheushygino/scalyns-api:v1.16.0-rc.3` or later.
2. Set `MCP_ENABLED=true` and add the executor client to `MCP_EXECUTOR_CLIENTS_JSON`, preserving existing clients.
3. Expose `/oauth/*`, `/.well-known/*`, `/assistant-query/*` and `/assistant-command/*` on the tenant API origin without path stripping.
4. Add `execution_mode`, `api_base_url`, `api_resource_url`, `executor_client_id` and `executor_client_secret` to that tenant in `GATEWAY_TENANTS_JSON`.
5. Upgrade the gateway to `v0.4.2` and recreate it.
6. Reconnect or start a new ChatGPT authorization and verify `tools/list` plus one read.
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
