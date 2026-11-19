# MCP refactor and OAuth discovery

**Release:** API `v1.14.0-rc.3`, MCP `v0.3.0`
**Date:** 2026-11-10
**Source:** working tree, revision `2889abddb0869815b5b2ea338e77772a01418f6e`
**Database:** no new migration; schema remains at `0066_assistant_actions`

## Summary

This release makes the MCP server modular and aligns the OAuth discovery metadata with the scopes actually exposed by the connector.

- MCP split into config, auth, context, adapter, tool registry, transport, observability and shared security modules.
- Discovery now advertises `openid` plus the CRM/ERP read and write scopes through a custom API response.
- Introspection returns `workspace_id`, `membership_id` and `grant_id` as optional audit context.
- Introspection uses a dedicated API rate-limit bucket.
- `MCP_REQUEST_TIMEOUT_MS` is configurable from 1000 to 60000 ms.
- Reads retry once on transient 5xx; writes never retry in the adapter.
- Tests added for config validation, introspection, token exchange/request shape, adapter retry policy, registry behavior, metadata and readiness.

## Published images

| Component | Tag | Digest |
|---|---|---|
| API and worker | `matheushygino/scalyns-api:v1.14.0-rc.3` | `sha256:97a000eab32665b66e242e99b326bb1a1e635991bed3ac2b2eca0fbf98bb655e` |
| MCP | `matheushygino/scalyns-mcp-server:v0.3.0` | `sha256:95b29b9728575c351f0f4399e8b091784ea2183faed87e17748fa78efb8347b8` |

CRM remains `matheushygino/scalyns-crm-web:v1.14.0-rc.2`. Platform and ERP remain `matheushygino/scalyns-platform-web:v1.10.0-rc.2` and `matheushygino/scalyns-erp-web:v1.10.0-rc.2`.

No new archive bundle was exported. The previous isolated-consent bundle remains `scalyns-isolated-consent-v1.14.0-rc.2.tar`.

## Verification

- MCP: typecheck, lint, 12 unit tests and build.
- Full assistant suite: security, OAuth, MCP queries/writes, chat, actions and app access.
- `node scripts/test-assistant-images.mjs`.
- `node scripts/test-integration-images.mjs`.

All tests used disposable PostgreSQL and synthetic credentials/providers. No live ChatGPT connection was exercised.

## Deployment notes

- Deploy API `v1.14.0-rc.3` before or together with MCP `v0.3.0`; the old API image does not contain the discovery fix.
- Keep the issuer, resource URL, API audience, adapter client ID/secret and signing keys unchanged during rollout.
- Confirm `GET /health`, `GET /ready`, authorization discovery and protected-resource metadata after deployment.
- Use `GET /health`, not `HEAD`, for the MCP health probe.

## Pending

- Exact ChatGPT client ID and redirect URI from the connector screen.
- Public HTTPS staging validation of discovery, consent, refresh, step-up and revocation in ChatGPT.
- CIMD/DCR remain unimplemented.
