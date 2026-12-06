# Multi-tenant gateway

## Implementation status

Gateway `v0.6.0` implements the central executor in `apps/mcp-gateway`: tenant control plane, multi-client OAuth broker for pre-registered hosts, encrypted connection store, direct MCP execution and the legacy proxy mode. The tenant API provides the separately scoped executor client. The gateway is deployed privately for the Scalyns tenant; JSM is the next direct-tenant pilot.

See [gateway-architecture.md](gateway-architecture.md), [gateway-tenant-onboarding.md](gateway-tenant-onboarding.md), [gateway-testing.md](gateway-testing.md), [gateway-public-app.md](gateway-public-app.md) and [n8n-connector.md](n8n-connector.md).

## Decision

There is one public MCP endpoint shared by multiple pre-registered MCP hosts:

```text
ChatGPT or n8n (HTTP Streamable)
  -> https://mcp.scalyns.cloud/mcp
  -> gateway executor
  -> tenant issuer and API
  -> tenant database
```

The ChatGPT public client and the n8n confidential client are both configured in
the gateway environment. Each host connection is bound to its client, tenant and
workspace; a refresh token cannot be used by another client.

Each customer keeps an isolated API, OAuth issuer and database. The tenant is resolved exclusively from the stored gateway connection; it is never selected by a model argument, caller header or tool input.

## Why the executor is central but tenancy is not shared

The gateway resolves, per request:

- which tenant connection and API the central token belongs to;
- which issuer introspects the tenant token;
- which API audience and base URL receive the delegated call;
- which scopes and tools the tenant policy allows;
- which consent origin, rate limits and audit context apply.

A mistake in any boundary is a cross-tenant data leak. The gateway therefore never accepts tenant routing from request content, and each tenant keeps its own authorization server, executor credential and data boundary.

## Deployment modes

### Direct (recommended)

```text
gateway -> tenant API -> tenant database
```

The gateway runs the MCP transport and tool registry locally. It introspects the tenant token, exchanges it for a short-lived API-audience token, calls `/assistant-query/:tool` for reads and `/assistant-command/:tool` for confirmed writes. No tenant MCP container or MCP subdomain exists.

### Proxy (compatibility)

```text
gateway -> tenant MCP -> tenant API -> tenant database
```

The gateway forwards raw MCP traffic to a tenant MCP. Keep it only for existing installations or rollback while tenants migrate to direct mode.

## Reused components

- `McpToolRegistry`: domain tools and schemas independent of transport.
- `HttpWorkspaceApiAdapter`: fixed assistant façade calls with bounded payloads and timeouts.
- `McpAuthInfo` / `McpExecutionContext`: workspace, membership and grant remain audit context, not routing authority.
- MCP SDK transport, protected-resource metadata and structured non-sensitive logging.

## Boundaries that remain per tenant

- Issuer, JWKS, consent origin and visible workspace.
- API base URL and delegated audience.
- Gateway authorization client and executor client.
- Scopes, tool policy and rate limits.
- Data visibility and audit inside the tenant API.
- Encryption of tenant access/refresh tokens with the gateway storage key.

## Hardening roadmap

1. Per-tenant rate limits, concurrency budgets and circuit breakers in the gateway.
2. Gateway-side connection listing and explicit revoke endpoint.
3. Tenant-to-gateway revocation event.
4. Operator API/UI for lifecycle states, pending verification and credential rotation.
5. Self-service onboarding with endpoint verification and SSRF policy.
6. Tenant-tagged audit events and availability targets.

## Open questions

- Approval and lifecycle model for tenant self-service activation.
- Dual-secret rotation and rollback procedure exposed in the product UI.
- Whether direct mode should support low-risk writes after read-only validation.
- Availability target for the shared public connector.

Until self-service is implemented, tenant onboarding remains an operator action using the gateway environment and CLI.
