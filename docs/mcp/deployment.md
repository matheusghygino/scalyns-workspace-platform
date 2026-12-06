# MCP deployment

There are two supported deployment modes:

- **Central executor (recommended for the public ChatGPT app):** one public MCP endpoint in `apps/mcp-gateway`. Each tenant keeps only its API, OAuth issuer and database. No tenant MCP container or MCP subdomain is required.
- **Legacy per-installation MCP:** the standalone `apps/mcp-server` container remains available for private connectors and enterprise installations that require a dedicated MCP process.

## Topology

### Central executor

```text
ChatGPT
  -> https://mcp.scalyns.cloud/mcp            -> gateway OAuth + local MCP executor
  -> https://auth.scalyns.cloud/oauth         -> gateway OAuth broker
     -> tenant issuer introspection/token exchange
     -> tenant /assistant-query/:tool
     -> tenant API, RBAC and database
```

### Legacy per-installation MCP

```text
Internet
  -> TLS reverse proxy / Traefik
     -> /oauth/*, discovery, /account/connections  -> Scalyns API
     -> /mcp, /health, /ready, protected-resource  -> MCP service
  -> MCP service
     -> Scalyns API (introspection, token exchange, assistant facade)
```

Neither the gateway nor the MCP container needs database access to tenant data. The gateway has its own control-plane database. The legacy MCP container needs outbound HTTPS to the API issuer and the API base URL.

## Required public endpoints

| Path | Target |
|---|---|
| `POST /mcp` | MCP service |
| `GET /health` | MCP service |
| `GET /ready` | MCP service |
| `GET /.well-known/oauth-protected-resource/mcp` | MCP service |
| `GET /oauth/.well-known/openid-configuration` | API |
| `GET /.well-known/oauth-authorization-server/oauth` | API |
| `GET/POST /oauth/*` | API |
| `GET /oauth/jwks` | API |
| `GET /account/connections` | API (or the product origin's account UI) |
| Consent UI | The origin configured by `MCP_CONSENT_URL` |

Production requires HTTPS for every endpoint. Local HTTP is accepted only for `localhost` and `127.0.0.1`.

## Environment

### API

- `MCP_ENABLED=true`
- `MCP_AUTH_ISSUER=https://<api-host>/oauth`
- `MCP_RESOURCE_URL=https://<mcp-host>/mcp`
- `MCP_API_RESOURCE_URL=https://<api-host>/assistant-query` (must differ from `MCP_RESOURCE_URL`)
- `MCP_CONSENT_URL=https://<product-host>` (optional; falls back to `WORKSPACE_PUBLIC_URL`)
- `MCP_OAUTH_STORAGE_KEY=<32+ random characters>`
- `MCP_OAUTH_SIGNING_JWKS=<private RSA JWKS>`
- `MCP_OAUTH_CLIENTS_JSON=<central gateway authorization client>`
- `MCP_EXECUTOR_CLIENTS_JSON=<central executor client only>` (token exchange and introspection; keep separate from the gateway authorization client and the legacy adapter)
- `MCP_API_CLIENT_ID=scalyns-mcp-adapter`
- `MCP_API_CLIENT_SECRET=<32+ random characters>`
- `MCP_INTROSPECTION_RATE_LIMIT_MAX=600`
- `MCP_INTROSPECTION_RATE_LIMIT_WINDOW_MS=60000`

### Central gateway

See [gateway deployment](../../deploy/gateway/README.md). The tenant entry uses `execution_mode: "direct"` and:

- `mcp_url=https://mcp.scalyns.cloud/mcp` (shared OAuth audience, not a tenant service)
- `issuer=https://<api-host>/oauth`
- `api_base_url=https://<api-host>`
- `api_resource_url=https://<api-host>/assistant-query`
- `client_id`/`client_secret` for tenant consent
- `executor_client_id`/`executor_client_secret` for introspection and token exchange

### Legacy MCP service

Use the same issuer, resource URL, API audience, adapter client ID and secret:

- `MCP_RESOURCE_URL=https://<mcp-host>/mcp`
- `MCP_AUTH_ISSUER=https://<api-host>/oauth`
- `MCP_API_RESOURCE_URL=https://<api-host>/assistant-query`
- `MCP_API_BASE_URL=https://<api-host>`
- `MCP_API_CLIENT_ID=scalyns-mcp-adapter`
- `MCP_API_CLIENT_SECRET=<same secret as the API>`
- `MCP_PORT=4010`
- `MCP_BIND_HOST=0.0.0.0` behind a proxy
- `MCP_ALLOWED_ORIGINS=https://chatgpt.com` (comma-separated; add every browser origin that calls MCP)
- `MCP_ALLOWED_SCOPES` (optional comma-separated allowlist; the public app pilot uses Workspace/CRM read scopes)
- `MCP_REQUEST_TIMEOUT_MS=10000` (optional; 1000-60000)
- OAuth signing/storage/client values only if the same process hosts them; in the split deployment they belong to the API

Do not reuse connector provider keys, database passwords or the secrets encryption key as the adapter secret.

## Provisioning steps

### Central executor tenant

1. Create DNS/TLS only for the tenant API; no MCP host is required.
2. Configure the API with `MCP_ENABLED=true`, `MCP_RESOURCE_URL=https://mcp.scalyns.cloud/mcp`, the tenant issuer/API audience, gateway authorization client and executor client.
3. Expose `/oauth/*`, `/.well-known/*`, `/assistant-query/*` and `/assistant-command/*` on the tenant API origin without path stripping.
4. Register the tenant in the gateway with `execution_mode: "direct"` and the API/executor metadata.
5. Verify tenant discovery:

```powershell
curl.exe https://<api-host>/oauth/.well-known/openid-configuration
curl.exe https://mcp.scalyns.cloud/.well-known/oauth-protected-resource/mcp
```

6. Complete one authorization and confirm the gateway executes `tools/list` and a read tool without calling any tenant MCP endpoint.
7. Disable the tenant, revoke the connection and confirm the next call is blocked.

### Legacy per-installation MCP

1. Create DNS records for the API and MCP hosts and issue certificates.
2. Configure the API variables above and restart the API.
3. Configure the MCP service with the matching values.
4. Register the MCP client exactly as shown by ChatGPT. Do not invent the client ID or redirect URI.
5. Start the MCP service and verify discovery:

```powershell
curl.exe https://<api-host>/oauth/.well-known/openid-configuration
curl.exe https://<mcp-host>/.well-known/oauth-protected-resource/mcp
```

Both responses must advertise `openid` plus the CRM/ERP read and write scopes. The protected-resource metadata must point to the API issuer and the MCP resource URL.

6. Complete one OAuth authorization with a test tenant and confirm the access and refresh tokens are stored encrypted.
7. Call a read tool, a scoped write tool and a write tool without its scope (step-up challenge).

## Published images

The current multi-client release is published on Docker Hub:

| Component | Tag | Digest |
|---|---|---|
| API/worker | `matheushygino/scalyns-api:v1.17.0-rc.6` | `sha256:3f0904decd73774c47a974097d1b3f0350738dc340d519f376b596e3906a6058` |
| Gateway | `matheushygino/scalyns-mcp-gateway:v0.6.0` | `sha256:763e610df55dd59863140c17c48044db0266d3d56fce03cce31eee56f95871ee` |
| MCP server (standalone/proxy) | `matheushygino/scalyns-mcp-server:v0.6.2` | `sha256:9a885ed15468a7a55fbb48ec597d3c7b7c77039848261b3b5670bbf4966ced9d` |

API `v1.17.0-rc.6` adds the activity MCP contract fields (`createdAt`,
`updatedAt`, `ownerMembershipId`, safe owner identity) plus the 64 KB assistant
tool input limit and the current catalog. Gateway `v0.6.0` adds multi-client OAuth
(ChatGPT + n8n) while retaining direct execution and proxy mode for rollback. See
[activity-contract-v1.17.0-rc.6.md](../releases/activity-contract-v1.17.0-rc.6.md)
and [mcp-gateway-v0.6.0.md](../releases/mcp-gateway-v0.6.0.md).

## Building the images

```powershell
pnpm --filter @scalyns/mcp-gateway build
docker build -f Dockerfile.mcp-gateway.prod -t matheushygino/scalyns-mcp-gateway:v0.6.0 .
docker build -f Dockerfile.api.prod -t matheushygino/scalyns-api:v1.17.0-rc.6 .
docker build -f Dockerfile.mcp.prod -t matheushygino/scalyns-mcp-server:v0.6.2 .
node scripts/test-assistant-images.mjs
node scripts/test-integration-images.mjs
```

For the public multi-tenant app, use the gateway deployment in [`deploy/gateway`](../../deploy/gateway/README.md). Keep the legacy MCP only for private or enterprise installations that require a dedicated MCP process.

## Health and readiness

- `GET /health` returns 200 when the process is alive. Use it for the container liveness probe.
- `GET /ready` returns 200 only when the API issuer discovery and the API `/health` endpoint are reachable; otherwise 503.
- Use `curl.exe https://<mcp-host>/health`, not `curl -I`: HEAD is intentionally not the health contract and may return 404.

## Upgrade and rollback

1. Build and test the new immutable image.
2. Run migrations before starting the API if the release contains any.
3. Deploy the API first, then the MCP service. Keep the same issuer, audience, adapter client and signing keys during the rollout.
4. Verify `/health`, `/ready`, discovery, one read and one write.
5. Roll back both images and the reverse-proxy configuration together if the adapter contract changes. Do not rotate signing keys as part of a rollback.

## Operational notes

- `workspace_id`, `membership_id` and `grant_id` are optional audit context. A missing value must not grant broader access.
- The MCP service can be horizontally scaled; it is stateless. Keep the API introspection and token-exchange endpoints reachable from every replica.
- Keep the adapter introspection bucket separate from user login and chat limits.
- Log only correlation and outcome fields. Never log bearer tokens, arguments, record names or response payloads.
- For an isolated CRM/ERP, point `MCP_CONSENT_URL` at that product origin; Platform is not required to host consent.
