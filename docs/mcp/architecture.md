# MCP architecture

This document describes the current `apps/mcp-server` implementation. It is intentionally split into transport, authorization, execution, adapter and observability modules so the same core can later serve a gateway without changing business tools.

## Deployment model

The public ChatGPT app uses **one central MCP executor** in `apps/mcp-gateway`:

```text
ChatGPT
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
| `src/tools/tool-registry.ts` | Reuses the shared assistant contracts and registers 31 read tools, 10 low-risk direct writes and 31 confirmed CRM tools. The registry does not know about HTTP or OAuth. |
| `src/transport/http-handler.ts` | Wires auth, tools, metadata, health/ready and the MCP SDK. Adds origin checks, deadlines, structured tool logs and safe error responses. |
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

Writes are **never automatically retried** by the adapter. A transport-level retry can duplicate a note, activity or draft; the low-risk catalog reflects that limitation.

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

- Default MCP request deadline: 10 seconds; override with `MCP_REQUEST_TIMEOUT_MS` between 1000 and 60000 ms.
- Introspection uses the same bounded timeout and uses a dedicated API rate-limit bucket.
- Read API calls: one retry for transient 5xx responses only.
- Write API calls: no retry.
- `/health` is a process liveness check.
- `/ready` checks both the authorization issuer discovery and the API `/health` endpoint. It returns 503 if either is unavailable.

## Extension points

- Add a tool by adding a descriptor to `AssistantToolName` / `AssistantMcpWriteName` contracts and the registry. Do not add tool-specific HTTP code to the transport.
- Add a new domain API by implementing `WorkspaceApiAdapter` and injecting it through `McpHandlerDependencies`; the current handler constructs `HttpWorkspaceApiAdapter` by default.
- A future gateway should reuse the registry, adapter interface, introspection shape and observability contract rather than copy the monolithic handler.
