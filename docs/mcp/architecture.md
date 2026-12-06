# MCP architecture

This document describes the current `apps/mcp-server` implementation. It is intentionally split into transport, authorization, execution, adapter and observability modules so the same core can later serve a gateway without changing business tools.

## Deployment model

The public ChatGPT app and n8n use **one central MCP executor** in `apps/mcp-gateway`:

```text
ChatGPT or n8n (HTTP Streamable)
  -> gateway executor
  -> tenant API authorization server and assistant facade
  -> that tenant's CRM/ERP database
```

Each tenant keeps its own API, issuer, executor credential and database. A tenant is resolved only from the encrypted gateway connection, never from tool input. The executor has no tenant database connection and no provider credentials.

The standalone `apps/mcp-server` service remains supported for private connectors and enterprise installations that require a dedicated MCP process. See [gateway-architecture.md](gateway-architecture.md).

## Module map

| Module | Responsibility |
|---|---|
| `src/config/mcp-config.ts` | Loads and validates the MCP environment. Requires HTTPS outside local development, an issuer ending in `/oauth`, distinct MCP/API audiences and a strong adapter secret. `MCP_ALLOWED_SCOPES` can hide tools outside the tenant's public app policy. |
| `src/context/mcp-context.ts` | Defines `McpAuthInfo` and the per-request `McpExecutionContext`. Workspace, membership and grant IDs are optional metadata supplied by introspection, never by the model. |
| `src/auth/introspection.ts` | Verifies bearer tokens through the API's confidential adapter client. Rejects inactive, expired or wrong-audience tokens and filters unknown scopes. |
| `src/auth/token-exchange.ts` | Exchanges the external bearer for a short-lived delegated token with the API audience and only the scopes required by the selected tool. |
| `src/auth/metadata.ts` | Builds the protected-resource and authorization metadata exposed to MCP clients. |
| `src/adapters/workspace-api-adapter.ts` | The only HTTP adapter used by tools. It calls `/assistant-query/:tool` or `/assistant-command/:tool`, validates the bounded result schema, maps remote errors and correlates requests. |
| `src/tools/tool-registry.ts` | Reuses the shared assistant contracts and registers the read, low-risk direct-write and confirmed CRM tools. The reconciliation catalog adds overview, case, duplicate, log and timeline reads, maintenance and contact-only workflows. The registry does not know about HTTP or OAuth. |
| `src/transport/http-handler.ts` | Wires auth, tools, metadata, health/ready and the MCP SDK. Adds origin checks, deadlines, structured tool logs, safe error details and contract compatibility checks. |
| `src/contract.ts` | Shared catalog version/hash and safe API compatibility checks used by health/ready. |
| `src/security/remote-errors.ts` | Maps API status/code/issue responses to structured MCP errors without exposing raw payloads. |
| `src/transport/node-server.ts` | Creates the Node HTTP listener, host validation and server timeouts. |
| `src/observability/logger.ts` | Structured logger abstraction. Tool logs exclude arguments and returned record data. |
| `src/security/http.ts`, `src/security/remote-errors.ts` | Shared bounded HTTP helpers, signal composition and remote error mapping. |

`src/server.ts` remains the public compatibility facade and re-exports the config type, handler and server. `src/index.ts` only loads configuration and starts the listener.

## Read request flow

```text
POST /mcp (Bearer external token)
  -> introspection via the API adapter client
  -> MCP SDK auth gate
  -> registry selects a read tool
  -> token exchange with the tool's read scopes
  -> POST /assistant-query/:tool (delegated Bearer)
  -> API revalidates grant, membership, role, native permission and record visibility
  -> bounded assistant result
```

Reads may retry once on HTTP 502/503/504. Permission errors, invalid input and authentication failures are not retried.

## Write request flow

```text
POST /mcp (Bearer external token)
  -> introspection and scope challenge
  -> token exchange with the tool's write scope
  -> POST /assistant-command/:tool (delegated Bearer)
  -> API revalidates the same authorization and native write permission
  -> domain service writes the record and records an assistant action receipt
  -> bounded assistant result
```

Writes are **never automatically retried** by the adapter. Every direct write now carries a durable idempotency key: the caller may send `idempotency-key`, and otherwise the API derives a five-minute replay key from the tool, canonical input and actor. An identical retry returns the stored `actionId` and receipt instead of writing again. `crm_get_confirmed_action` can read both confirmed actions and direct-write receipts.

## Reconciliation

The native reconciliation engine is independent of MCP. MCP reads cases, evidence, logs, review queues, changes and the contact operational timeline; requests durable full/incremental scans; previews batches; updates configuration; prepares exact case versions and eligible batches; and reverts technically reversible effects. Every confirmed path revalidates workspace, connection, case version, policy mode, evidence and native permissions. See [../reconciliation/architecture.md](../reconciliation/architecture.md).

## Authorization boundary

The MCP service is not the source of truth for authorization. It may cache nothing and must treat every introspection response as a point-in-time check. The API remains responsible for:

- active user, workspace and membership;
- enabled application and per-member application grant;
- OAuth scope and connection grant;
- role capability and native permission;
- resource visibility (`self` / `team` / `workspace`, admin and legacy-container rules).

`workspace_id`, `membership_id` and `grant_id` returned by introspection are context for logging and audit only. Tool arguments are never trusted to select a workspace.

## OAuth discovery

The public authorization-server discovery is served by the API's custom `oauthDiscoveryMetadata` response and by the MCP protected-resource metadata. Both must advertise the same `openid` plus CRM/ERP scopes. The OIDC provider's internal `scopes` option is intentionally not used for this list because changing it altered interaction resume behavior. Keep discovery metadata and tool scopes in sync when adding a scope.

## Retry, deadline and readiness policy

- Tool input requests are bounded to 64 KB (`assistantMcpMaxRequestBodyBytes`) at both the MCP transport and the API assistant routes; results remain bounded to 30 KB.
- Default MCP request deadline: 10 seconds; override with `MCP_REQUEST_TIMEOUT_MS` between 1000 and 60000 ms.
- Introspection uses the same bounded timeout and uses a dedicated API rate-limit bucket.
- Read API calls: one retry for transient 5xx responses only.
- Write API calls: no retry.
- `/health` is a process liveness check and reports the MCP version, contract version and catalog hash.
- `/ready` checks the authorization issuer discovery, the API `/health` endpoint and the API `/assistant-contract`. It returns 503 if the API contract version/hash or tool catalog differs from the MCP catalog.
- Tool input validation happens in the registry after transport delivery, so errors include `tool`, `requestId`, safe `details` and a hint instead of a generic SDK validation string.
- Gateway tenant refresh is serialized per connection with a PostgreSQL advisory lock. A transient tenant-token failure returns `503` and `Retry-After`; only a rejected grant returns the reconnect challenge.
- Gateway refresh-token rotation consumes the old token atomically, so concurrent redemption cannot create two token families.
- Path-prefixed OAuth issuers keep the selector form on the advertised authorization endpoint.

## Extension points

- Add a tool by adding a descriptor to `AssistantToolName` / `AssistantMcpWriteName` contracts and the registry. Do not add tool-specific HTTP code to the transport.
- Add a new domain API by implementing `WorkspaceApiAdapter` and injecting it through `McpHandlerDependencies`; the current handler constructs `HttpWorkspaceApiAdapter` by default.
- A future gateway should reuse the registry, adapter interface, introspection shape and observability contract rather than copy the monolithic handler.
