# MCP gateway and read-only tool policy

**Release:** gateway `v0.1.0`, MCP `v0.3.1`
**Date:** 2026-11-12
**Source:** working tree, revision `2889abddb0869815b5b2ea338e77772a01418f6e`
**Database:** gateway control plane migration `0001_gateway`; tenant schema remains `0066_assistant_actions`

## Summary

This release introduces the central MCP gateway for the planned public Scalyns ChatGPT app and adds a tenant-level tool allowlist.

- Central OAuth broker with one pre-registered public ChatGPT client.
- Authorization Code + PKCE S256, opaque central access/refresh tokens.
- Workspace-code tenant selection followed by the tenant's login/consent.
- Encrypted tenant access/refresh tokens in a separate gateway control-plane database.
- Authenticated MCP proxy with tenant token refresh and revocation handling.
- Tenant resolution from the connection, never from model arguments or caller headers.
- `MCP_ALLOWED_SCOPES` on the tenant MCP hides tools outside the public app policy.
- Read-only pilot policy: Workspace and CRM read scopes.

## Published images

| Component | Tag | Digest |
|---|---|---|
| Gateway | `matheushygino/scalyns-mcp-gateway:v0.1.0` | `sha256:c17dbf7344127f2993cfec81845dfa1baec63e4042fb99734983d861c3f91c2a` |
| MCP | `matheushygino/scalyns-mcp-server:v0.3.1` | `sha256:466c42cab14eccb61743ece1c037c4b088013b36766684233085ba8f3da65bb5` |

The API/worker remains `matheushygino/scalyns-api:v1.14.0-rc.3`.

## Verification

- Gateway: typecheck, lint, build, 12 tests including the PostgreSQL store integration test.
- MCP: typecheck, lint, build, 13 tests.
- Gateway image smoke test with a disposable PostgreSQL: health, protected-resource metadata and workspace connect page.
- Assistant image test: API/ERP/MCP packaging, MCP health/metadata/401 challenge.

## Not done

- Gateway and tenant MCP are not deployed.
- Public ChatGPT app is not published.
- No real ChatGPT OAuth flow has been validated.
- The first connection still requires a workspace code.

## Deployment note

`mcp.scalyns.cloud` currently belongs to the private MCP deployment. Before switching it to the gateway, move the private MCP to its tenant hostname or use a temporary gateway hostname. See [gateway deployment](../../deploy/gateway/README.md).
