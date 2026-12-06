# Workspace Assistant and private MCP connector

**Status:** implementation and local automated verification complete, including low-risk write tools. The MCP server was modularized and published with API `v1.14.0-rc.3` and MCP `v0.3.1`; the central gateway `v0.1.0` is also published but not deployed. CRM/Platform/ERP keep the previous release tags. The ChatGPT connection is **not** live yet: the plugin/app management screen has not been configured, so the exact public client ID and redirect URI are still pending. Until the staging end-to-end test is completed, treat this as a staging prototype.

## 1. Scope

This delivery adds two paths over the same authorized query/command facade:

- **Internal assistant:** a shared chat panel inside Scalyns Workspace, CRM and ERP. It uses the AI provider connections already configured in the Integration Hub. The model can query data and **prepare** business actions; nothing is written until the user confirms the action card.
- **Private MCP connector:** an OAuth-protected endpoint that lets a ChatGPT plugin/app query the same authorized CRM/ERP data and perform a limited set of low-risk actions directly.

Both paths share:

- Tool contracts and input/output schemas (`packages/api-contracts/src/assistant.ts` and `assistant-actions.ts`).
- Authorization checks and projections (`apps/api/src/modules/assistant-query/` and `apps/api/src/modules/assistant/`).
- Audit events, rate limits and result-size limits.
- Native Scalyns RBAC and resource visibility.

Direct MCP writes are limited to notes, allowlisted opportunity fields, activities, inactive automation drafts and ERP drafts. Bulk daily-report application, financial posting/payment, inventory movement, project deletion, external sends, activation and provider synchronization are **not** exposed through the connector. Internal chat applies daily-report actions only through explicit confirmation.

## 2. Architecture

```text
Workspace / CRM / ERP chat
  -> API /assistant (cookie session + CSRF)
  -> provider gateway (OpenAI, DeepSeek, Groq, OpenRouter, Gemini)
  -> read tools + action-preparation tools
  -> user confirms action card
  -> shared action executor -> existing CRM/ERP services and RBAC

ChatGPT
  -> MCP server (Bearer OAuth token)
  -> token exchange for a different API audience
  -> API /assistant-query/:tool for reads
  -> API /assistant-command/:tool for low-risk writes
  -> same query/command registries and RBAC
```

The MCP server has no database access and never receives provider keys. The bearer token issued to ChatGPT is only sent to the authorization server; the domain API receives a short-lived delegated token with a different audience.

## 3. Authorization model

Every query revalidates, in this order:

1. Credential and grant are active (not revoked, not expired, correct audience).
2. User, workspace and membership are active and not archived.
3. The application (CRM or ERP) is enabled for the workspace and the user has an active per-member grant for that application.
4. The connection grant for that application includes the required capability (`ai.chat` for chat; per-scope MCP access for the connector).
5. The MCP scope / internal capability is allowed for the user's current role.
6. Native Scalyns permission is present.
7. The specific record and its related records pass the current resource policy (`self`/`team`/`workspace`, admin and legacy-container rules).

The workspace is chosen during consent and bound to the grant. A tool cannot switch workspaces. Removing a membership, revoking a connection, disabling an app or removing a scope takes effect on the next call even if the access token has not expired.

## 4. Public endpoints

### API authorization server (`MCP_AUTH_ISSUER`, ends in `/oauth`)

- `GET /oauth/authorize`
- `GET /oauth/authorize/:uid` (interaction resume)
- `POST /oauth/token` (authorization code + PKCE S256, refresh token, and internal token exchange)
- `POST /oauth/revoke`
- `GET /oauth/jwks`
- Discovery:
  - `GET /oauth/.well-known/openid-configuration`
  - `GET /.well-known/oauth-authorization-server/oauth`
  - Both discovery responses are served by the API custom metadata and advertise `openid` plus all assistant read/write scopes.
- Consent UI (Platform, CRM or ERP depending on `MCP_CONSENT_URL`): `/?page=oauth-consent&request=<uid>`
- Account connections: `GET/DELETE /account/connections`, `POST /oauth/introspect`
- Internal delegated queries: `POST /assistant-query/:tool` (Bearer with the API audience)
- Internal delegated writes: `POST /assistant-command/:tool` (Bearer with the API audience and the command scope)
- Internal chat: `/assistant/*`
- Isolated CRM/ERP consent origin: configure `MCP_CONSENT_URL`; fallback is `WORKSPACE_PUBLIC_URL`

### MCP server (`MCP_RESOURCE_URL`)

- `POST /mcp` (Streamable HTTP, supports both current and previous protocol eras)
- `GET /health`
- `GET /ready`
- `GET /.well-known/oauth-protected-resource/mcp`

## 5. Environment variables

Names only; see `.env.example` for descriptions.

API/assistant:

- `ASSISTANT_ENABLED`
- `SECRETS_ENCRYPTION_KEY`

MCP:

- `MCP_ENABLED`
- `MCP_AUTH_ISSUER`
- `MCP_RESOURCE_URL`
- `MCP_API_RESOURCE_URL`
- `MCP_API_BASE_URL`
- `MCP_CONSENT_URL` (optional; falls back to `WORKSPACE_PUBLIC_URL`)
- `MCP_PORT`
- `MCP_BIND_HOST`
- `MCP_ALLOWED_ORIGINS`
- `MCP_ALLOWED_SCOPES` (optional tool allowlist; the public app pilot uses Workspace/CRM read scopes)
- `MCP_OAUTH_STORAGE_KEY`
- `MCP_OAUTH_SIGNING_JWKS`
- `MCP_OAUTH_CLIENTS_JSON`
- `MCP_API_CLIENT_ID`
- `MCP_API_CLIENT_SECRET`
- `MCP_ACCESS_TOKEN_TTL_SECONDS`
- `MCP_REFRESH_TOKEN_TTL_SECONDS`
- `MCP_REQUEST_TIMEOUT_MS` (optional, 1000-60000 ms)
- `MCP_INTROSPECTION_RATE_LIMIT_MAX` (API-side adapter bucket, default 600)
- `MCP_INTROSPECTION_RATE_LIMIT_WINDOW_MS` (API-side bucket window, default 60000)

The API and `apps/mcp-server` must share the issuer, resource, API audience, adapter client ID and secret. See [architecture](../mcp/architecture.md), [deployment](../mcp/deployment.md), [ChatGPT connector](../mcp/chatgpt-connector.md) and [gateway roadmap](../mcp/multi-tenant-gateway.md) for the modular layout and provisioning details.

### Signing key

Generate one private RSA JWK per environment and store the JSON in `MCP_OAUTH_SIGNING_JWKS`. Rotate by appending a new key to `keys`, reloading replicas, then moving it to the front. Never reuse connector/provider credentials.

### Client registration

`MCP_OAUTH_CLIENTS_JSON` is a JSON array of pre-registered OAuth clients:

```json
[
  {
    "client_id": "<from ChatGPT plugin settings>",
    "client_name": "ChatGPT",
    "redirect_uris": ["<exact redirect URI from ChatGPT plugin settings>"],
    "token_endpoint_auth_method": "none"
  }
]
```

Do **not** invent these values. The MCP server management screen in ChatGPT shows the client identification mode and redirect URI. This implementation supports pre-registered clients; CIMD and dynamic client registration are not enabled in MCP 0.3. If the ChatGPT connection requires CIMD/DCR, add that mode before connecting.

Issuer identification (RFC 9207) is enabled, so the stable ChatGPT redirect may be usable once confirmed in the plugin settings. Confirm the exact value there before allowlisting.

## 6. Local run

```powershell
pnpm install
pnpm --filter @scalyns/api... build
pnpm db:up
pnpm db:migrate
pnpm db:seed

# Terminal 1
pnpm dev:api

# Terminal 2 (with MCP_* variables exported)
pnpm --filter @scalyns/mcp-server dev
```

For local tests, the API accepts HTTP only for `localhost`/`127.0.0.1`. Production requires HTTPS for the issuer, resource and all redirect URIs.

## 7. Configure providers and grants

1. In the Integration Hub, add an AI provider (OpenAI, DeepSeek, Groq, OpenRouter or Gemini), save the API key and run the explicit credential test.
2. Open **Apps & permissions**, choose the consumer application (CRM or ERP) and grant `ai.chat`.
3. Confirm the role has `assistant.use.workspace`. Default roles receive it; custom roles need it added explicitly.
4. For MCP, the OAuth consent screen shows only workspaces where every requested scope is currently allowed. It also marks whether the requested connection can change data. The user may not be able to select a workspace if the provider grant or role is missing.
5. Write scopes (`crm.leads.write`, `crm.activities.write`, `crm.automations.write`, `erp.*.write`) are shown separately in consent and only returned when the role has the corresponding native write permission.

## 8. Tool inventory

### Read-only tools

All read tools are marked `readOnlyHint: true`, `destructiveHint: false`, are idempotent and use bounded pagination (default 25, maximum 50). Results are limited to 30 KB.

### Workspace and CRM

| Tool | Inputs | Required scope | Native permission |
|---|---|---|---|
| `workspace_list_accessible` | none | `workspace.memberships.read` | active membership |
| `crm_search_contacts` | `term` (2-120), `page`, `limit`, `type` | `crm.contacts.read` | `contacts.read.*` |
| `crm_get_contact` | `id` | `crm.contacts.read` | contact + related organization visibility |
| `crm_list_pipelines` | `page`, `limit`, `visibility` | `crm.pipelines.read` | `pipelines.read.*` + container audience |
| `crm_list_leads` | `pipelineId`, `stageId`, `ownerMembershipId`, `visibility`, `search`, page | `crm.leads.read` | `leads.read.*` + pipeline audience |
| `crm_get_lead` | `id` | `crm.leads.read` | lead visibility; related contact only with contact read |
| `crm_get_pipeline_summary` | `id`, `ownerMembershipId`, `search`, IANA `timezone` | `crm.pipelines.read`, `crm.leads.read` | pipeline + leads visibility |
| `crm_list_activities` | status, type, priority, `dueFrom`/`dueTo` (max 93 days), lead, owner, search, page | `crm.activities.read` | activity visibility |
| `crm_get_activity` | `id` | `crm.activities.read` | activity visibility; archived returns 404 |

Projections intentionally omit notes, descriptions, custom fields, provider payloads, calendar sync state, creator emails and internal flags.

`crm_list_activities` and `crm_get_activity` include `createdAt`, `updatedAt`, `ownerMembershipId` and, when the activity is visible and the owner membership/user is active, `owner: { userId, name }`. The `owner` field is omitted when the responsible identity is unavailable or unauthorized; it is not replaced with a fabricated name. Nullable `dueAt`, `startAt` and `endAt` remain present as `null` when the database value is null.

### ERP

| Tool | Inputs | Required scope | Notes |
|---|---|---|---|
| `erp_get_financial_summary` | `from`, `to` (max 366 days), `currency` | `erp.financial.read` | also requires `erp.view_financial_reports` and `erp.view.workspace`; snapshot is current, not historical |
| `erp_list_financial_records` | `kind`, `currency`, `from`/`to` for period kinds, `overdueOnly` for receivables/payables, `recordId`, page | `erp.financial.read` | never mixes currencies |
| `erp_search_customers` | search, status, type, page | `erp.customers.read` | omits tax IDs and private contact details |
| `erp_search_vendors` | search, status, type, page | `erp.vendors.read` | same minimization |
| `erp_search_items` | search, status, type, page | `erp.items.read` | omits cost price and custom fields |
| `erp_list_inventory` | currency, `stockRisk`, page | `erp.inventory.read` | requires financial reports; unknown cost is null |
| `erp_list_documents` | `kind` (quote/order/invoice/expense), search, status, customer/vendor, page | per kind: `erp.quotes.read`, `erp.orders.read`, `erp.invoices.read`, `erp.expenses.read` | no period/currency filter |
| `erp_get_document` | `kind`, `id` | same per kind | bounded lines; omits billing details, notes and raw payments |

### Low-risk MCP write tools

These tools are marked `readOnlyHint: false`, `destructiveHint: false`, `openWorldHint: false`. Each call revalidates the OAuth scope, active app grant, membership and native resource permission, then records an applied/failed `assistant_actions` receipt and an access event.

| Tool | Required scope | Effect |
|---|---|---|
| `crm_add_lead_note` | `crm.leads.write` | appends a note to an authorized opportunity |
| `crm_update_lead` | `crm.leads.write` | updates allowlisted fields; stage/owner changes can trigger automations and notifications |
| `crm_create_activity` | `crm.activities.write` | creates an activity for an authorized lead/contact or the current user |
| `crm_update_activity` | `crm.activities.write` | updates title, due date, priority or description with an observed version |
| `crm_complete_activity` | `crm.activities.write` | completes an activity; completion automations may run |
| `crm_create_automation_draft` | `crm.automations.write` | creates an inactive automation draft; never activates it |
| `erp_create_quote_draft` | `erp.quotes.write` | creates a draft quote with server-calculated totals |
| `erp_create_order_draft` | `erp.orders.write` | creates a draft order; no send or fulfillment |
| `erp_create_invoice_draft` | `erp.invoices.write` | creates a draft invoice; no issuance, send or payment |
| `erp_create_expense_draft` | `erp.expenses.write` | creates a draft expense; no payment |

The connector does **not** expose report-action application, payments, receivables, stock movements, destructive archive/merge operations, automation activation, arbitrary HTTP, SQL or workspace switching. Those require separate product decisions and are not part of this phase.

## 9. Limits and observability

- MCP/chat read rate limit: 90 queries per actor/workspace per minute, plus 30 per tool. MCP writes: 30 per actor/workspace per minute. Chat turns: 10 per minute. Conversation creation: 10 per minute.
- Query transaction: read-only, repeatable read, 8-second statement timeout. MCP request deadline defaults to 10 seconds and is configurable with `MCP_REQUEST_TIMEOUT_MS`. Chat turn deadline: 60 seconds.
- MCP write tools rely on the underlying domain transaction and record an `assistant_actions` receipt plus an `assistant_access_events` row. A failed write never returns a success receipt.
- Maximum 4 tool rounds and 6 tool calls per chat turn.
- Conversation history is capped at 80 messages and the last 20 messages are sent to the model, further trimmed to 40 KB.
- Tool output is bounded to 30 KB; provider responses to 2 MB; chat output to 24,000 characters.
- Audit rows record timestamp, actor, membership, workspace, grant, tool, version, decision, outcome, record count, elapsed time and correlation ID. Arguments and raw payloads are not logged.
- Access tokens, refresh tokens and OAuth artifacts are stored encrypted or hashed. Access tokens never enter access logs.

## 10. Tests

```powershell
# Security prerequisites, OAuth, read/write MCP tools and the internal chat
node scripts/test-assistant.mjs
node scripts/test-assistant.mjs security
node scripts/test-assistant.mjs oauth
node scripts/test-assistant.mjs queries
node scripts/test-assistant.mjs chat
node scripts/test-assistant.mjs actions

# MCP unit tests
pnpm --filter @scalyns/mcp-server test

# Existing regressions
pnpm test:integrations
pnpm test:erp:financial
pnpm test:erp:analytics
pnpm --filter @scalyns/api test
```

All suites use a disposable PostgreSQL container and synthetic providers. No live provider credential is required.

## 11. MCP Inspector and staging

```powershell
npx @modelcontextprotocol/inspector@latest
```

1. Point the Inspector at `MCP_RESOURCE_URL`.
2. Confirm the protected-resource metadata, authorization server, PKCE S256 and tool list.
3. Complete consent with a test tenant and call each tool with representative and empty inputs.
4. Verify cross-tenant IDs return 404, writes without the required scope trigger step-up, and authorized low-risk write tools return an applied receipt.

Staging requires:

- Public HTTPS for the API issuer and MCP endpoint.
- DNS/TLS terminated in front of both services; `MCP_BIND_HOST` may stay private behind the proxy.
- Separate test tenant, provider key and MCP signing keys.
- `MCP_OAUTH_CLIENTS_JSON` filled from the ChatGPT plugin screen.

## 12. Homologation images

The MCP refactor release is published as `linux/amd64` images with migrations up to `0066_assistant_actions`:

| Component | Tag |
|---|---|
| API and worker | `matheushygino/scalyns-api:v1.14.0-rc.3` |
| CRM | `matheushygino/scalyns-crm-web:v1.14.0-rc.2` |
| Platform | `matheushygino/scalyns-platform-web:v1.10.0-rc.2` |
| ERP | `matheushygino/scalyns-erp-web:v1.10.0-rc.2` |
| MCP | `matheushygino/scalyns-mcp-server:v0.3.1` |

Registry digests:

- API: `sha256:97a000eab32665b66e242e99b326bb1a1e635991bed3ac2b2eca0fbf98bb655e`
- MCP: `sha256:466c42cab14eccb61743ece1c037c4b088013b36766684233085ba8f3da65bb5`
- Release notes: [mcp-refactor-v1.14.0-rc.3.md](../releases/mcp-refactor-v1.14.0-rc.3.md)

No new archive bundle was exported for this release; the two images were built and pushed from the working tree. The previous isolated-consent bundle remains at `scalyns-isolated-consent-v1.14.0-rc.2.tar`, SHA-256 `edfbb10482a85f9fd6fbfe0907d60a60a8b424be2ed0d67f284fbc3bf2289a26`, with release notes [workspace-isolated-consent-v1.14.0-rc.2.md](../releases/workspace-isolated-consent-v1.14.0-rc.2.md).

The previous parity bundle remains preserved as `scalyns-workspace-parity-v1.13.0-rc.31.tar`; `r1` and `r2` candidates are also preserved. The homologation Compose does not start the MCP service by default because it requires public HTTPS, issuer/resource URLs and a registered ChatGPT client. Start the packaged MCP image only after those values exist.
For an isolated CRM or ERP, set `MCP_CONSENT_URL` to that product origin; it serves `/?page=oauth-consent` and the personal Account connections page, so no Platform deployment is required.

Rebuild/export:

```powershell
pnpm images:integrations -- --archive <new-name>.tar
node scripts/test-assistant-images.mjs
node scripts/test-integration-images.mjs
```

Pull on the test machine:

```powershell
docker pull matheushygino/scalyns-api:v1.14.0-rc.3
docker pull matheushygino/scalyns-mcp-server:v0.3.1
```

`deploy/integrations-test/docker-compose.yml` now points to these tags and includes ERP (`http://localhost:3302`). The internal assistant is enabled there. MCP stays `MCP_ENABLED=false` in that Compose because local HTTP is not a valid production issuer; enable it only with public HTTPS and the ChatGPT client values.

## 13. ChatGPT connection

1. Open the ChatGPT plugin/app management screen and create a custom MCP server connection.
2. Enter the public MCP URL (`https://<host>/mcp`).
3. Choose OAuth. Copy the **exact** client identification mode, client ID and redirect URI shown there.
4. Put those values in `MCP_OAUTH_CLIENTS_JSON`, restart the API, and complete authorization.
5. Verify tool discovery, consent, one CRM query and one ERP query.
6. Refresh metadata after any tool name/schema change.

The connector must not be described as connected and functional until steps 1-5 are complete end to end.

## 14. Residual risks and pending items

- **ChatGPT client registration:** exact client ID/redirect URI still pending from the plugin screen. CIMD/DCR are not implemented in MCP 0.3.
- **Staging HTTPS:** not yet exercised. Local HTTP is accepted only on loopback.
- **ERP self/team visibility:** ERP reads remain predominantly workspace-wide. This implementation does not silently promote or reinterpret `self`/`team`; it requires `erp.view.workspace` and does not add per-owner ERP ACLs.
- **Related-record authorization:** contacts, organizations and leads are projected only when their own visibility check passes. PII minimization is implemented per tool, not as a generic redaction engine.
- **Existing audit helper:** it accepts arbitrary metadata; the assistant writes only allowlisted fields.
- **Provider pricing:** assistant usage counts tokens correctly per provider, but the existing financial cost estimate remains OpenAI-priced. Do not treat it as multi-provider billing.
- **Write idempotency:** direct MCP writes record receipts and access events, but a host-level retry that creates a new MCP request can still duplicate a note, activity or draft. The low-risk scope reflects that limitation. High-risk writes and bulk daily-report application remain out of scope by design.
- **ChatGPT write confirmation:** direct low-risk write tools rely on the host/model only calling them when the user explicitly asks. The server enforces scopes, permissions, resource visibility and audit, but cannot prove that a ChatGPT conversation displayed a native confirmation prompt.

## 15. Testing the connector in ChatGPT

The images are published at:

- `matheushygino/scalyns-api:v1.14.0-rc.3`
- `matheushygino/scalyns-crm-web:v1.14.0-rc.2`
- `matheushygino/scalyns-platform-web:v1.10.0-rc.2`
- `matheushygino/scalyns-erp-web:v1.10.0-rc.2`
- `matheushygino/scalyns-mcp-server:v0.3.1`

### 15.1 Start the staging stack

1. Copy `deploy/integrations-test/mcp.env.example` to `deploy/integrations-test/.env.mcp`.
2. Fill the real HTTPS issuer/resource/API URLs, JWKS, storage key, adapter secret and the exact ChatGPT client values.
3. Terminate TLS in a reverse proxy and route:
   - `/oauth/*`, `/.well-known/oauth-authorization-server/oauth`, `/.well-known/oauth-authorization-server` and `/oauth/.well-known/openid-configuration` to the API.
   - `/mcp`, `/.well-known/oauth-protected-resource/mcp`, `/health` and `/ready` to the MCP service.
4. Start the stack from `deploy/integrations-test`:

```powershell
docker compose --env-file .env.mcp -f docker-compose.yml -f docker-compose.mcp.yml up -d
```

5. Confirm:

```powershell
curl.exe https://<mcp-host>/health
curl.exe https://<mcp-host>/.well-known/oauth-protected-resource/mcp
curl.exe https://<api-host>/health
```

The protected-resource metadata must show the MCP resource URL, the authorization server and the read/write scopes.

### 15.2 Test OAuth outside ChatGPT

Use MCP Inspector first:

```powershell
npx @modelcontextprotocol/inspector@latest
```

Connect to `https://<mcp-host>/mcp`, complete OAuth, select the workspace on the Scalyns consent screen, and confirm that:

- read tools appear;
- write tools appear with `readOnlyHint: false`;
- a read tool returns authorized CRM/ERP data;
- `crm_add_lead_note` or `erp_create_quote_draft` returns an applied receipt;
- Account connections shows the new access and scopes.

### 15.3 Register in ChatGPT

1. Open the ChatGPT connector/developer settings for the account or workspace that will test it.
2. Create a custom connector and enter `https://<mcp-host>/mcp` as the MCP server URL.
3. Copy the exact client identification mode, client ID and redirect URI shown by ChatGPT into `MCP_OAUTH_CLIENTS_JSON`.
4. Restart the API and MCP service.
5. Start the connector authorization. Sign in to Scalyns, pick the workspace, review the read/write scopes and approve.
6. If the connector asks for more permission when a write tool is used, complete the step-up authorization.

### 15.4 Acceptance prompts

Reads:

- “Quais são os recebíveis atuais em BRL?”
- “Liste as oportunidades abertas do pipeline X.”
- “Quais atividades estão pendentes para amanhã?”

Writes:

- “Adicione uma nota no card X: cliente pediu retorno amanhã.”
- “Crie uma atividade de ligação para amanhã às 10h vinculada ao card X.”
- “Crie um rascunho de orçamento para o cliente X com duas horas de serviço.”
- “Crie uma automação em rascunho que adicione uma nota quando um card for criado.”

Then verify the CRM/ERP record, the `assistant_actions` receipt, the applied result and the access event. Revoke the connection from Conexões da conta in the app that served consent (Platform, CRM or ERP) and confirm the next tool call fails.

### 15.5 What still requires production validation

- Exact ChatGPT client/redirect values.
- Public TLS, proxy routing and DNS.
- OAuth consent, refresh, step-up and revocation in the real host.
- Tool discovery and schema refresh in ChatGPT after deployment.
- Write behavior with real data and real user permissions.

Until those steps pass, describe the connector as a staging candidate, not as an installed production integration.

## 16. n8n through the central gateway

n8n is a second pre-registered MCP host on the same central gateway endpoint
(`https://mcp.scalyns.cloud/mcp`). It uses HTTP Streamable, OAuth2 with PKCE
S256, a pre-registered confidential client in `GATEWAY_CLIENTS_JSON`, and the
exact n8n callback. DCR/CIMD remain disabled, so n8n must keep **Register Client
Automatically** off and select **Grant Type PKCE**.

The gateway accepts the full catalog when `GATEWAY_ALLOWED_SCOPES` and the
tenant `allowed_scopes` include every requested scope. Each n8n credential is
still bound to one tenant and workspace, and tenant RBAC, resource visibility,
rate limits and audit apply to every call. See
[n8n connector](../mcp/n8n-connector.md) for the credential, scope list,
acceptance checks and troubleshooting.