# Release candidate — Isolated CRM/ERP consent (`v1.14.0-rc.2`)

**Status:** locally implemented and verified. Images are published to Docker Hub. No production deployment or commit was performed.

## Bundle

| Component | Tag |
|---|---|
| API and worker | `matheushygino/scalyns-api:v1.14.0-rc.2` |
| CRM | `matheushygino/scalyns-crm-web:v1.14.0-rc.2` |
| Platform | `matheushygino/scalyns-platform-web:v1.10.0-rc.2` |
| ERP | `matheushygino/scalyns-erp-web:v1.10.0-rc.2` |
| MCP | `matheushygino/scalyns-mcp-server:v0.2.0` |

Artifacts in the repository root:

- `scalyns-isolated-consent-v1.14.0-rc.2.tar`
- `scalyns-isolated-consent-v1.14.0-rc.2.tar.json`
- SHA-256: `edfbb10482a85f9fd6fbfe0907d60a60a8b424be2ed0d67f284fbc3bf2289a26`
- Platform: `linux/amd64`
- Migration: `0066_assistant_actions`
- Pushed manifests: API `sha256:8fcb9acc17aa6c9a4cb1f3648ed6139b51dcf9d5bb416cdd14557240cb68e74a`, CRM `sha256:c903a610b77d03a9398b0a521a25c1a326729516f4302c8fc3fb6706efd28d0e`, Platform `sha256:f89fc5888b9ce5e86a23183701b79bbb1ff3ae124b390cbb9fbd89f62e11449a`, ERP `sha256:685c6758a0f6fab0c63daa064a28ddbeab696933af4f7251ff0267b3ccb120fa`, MCP `sha256:39c50a31dcd6381000450da42bd1035d604f19ebde666ea5848519a2ff20dcba`

## Included changes

- New `MCP_CONSENT_URL` API configuration for the OAuth consent origin. It falls back to `WORKSPACE_PUBLIC_URL`, preserving existing Platform deployments.
- OAuth consent moved into a shared UI component used by Platform, CRM and ERP.
- Account connections moved into a shared UI component used by Platform, CRM and ERP.
- Isolated CRM gets:
  - `/?page=oauth-consent&request=<uid>` consent route;
  - personal **Conexões da conta** navigation/page;
  - no dependency on Platform for ChatGPT OAuth or connection revocation.
- Isolated ERP gets the same consent route and personal account connections page.
- Platform retains the original consent and connections behavior through the shared components.
- CRM/ERP demo environments hide account connections and do not expose consent as a normal product page.
- Added `deploy/integrations-test/docker-compose.mcp.yml` and `mcp.env.example` for a public MCP/OAuth staging stack.

## Configuration for isolated CRM

```dotenv
MCP_ENABLED=true
MCP_AUTH_ISSUER=https://crm.example.com/oauth
MCP_RESOURCE_URL=https://mcp.example.com/mcp
MCP_API_RESOURCE_URL=https://crm.example.com/api
MCP_API_BASE_URL=https://crm.example.com/api
MCP_CONSENT_URL=https://crm.example.com
```

The API OAuth issuer/discovery routes remain on the CRM host at `/oauth`; the consent page is served by the CRM web app. The MCP resource remains on its own host and ChatGPT OAuth redirects to the API issuer after approval.

For isolated ERP, use the same pattern with the ERP public origin and its API host.

## Validation

- `node scripts/test-assistant.mjs` — security, OAuth, reads/writes MCP, chat, actions and access.
- `pnpm --filter @scalyns/api test` — includes the new `MCP_CONSENT_URL`/fallback test.
- `node scripts/test-assistant-images.mjs` — migrations 0064/0065/0066 and packaged surface.
- `node scripts/test-integration-images.mjs` — packaged API/CRM/Platform/worker and runtime URLs.
- Typecheck and production builds for UI, Platform, CRM and ERP.
- Headless Chrome verification:
  - CRM consent page shows read/write scopes;
  - CRM account connections page lists the ChatGPT connection;
  - ERP consent and account connections pages render;
  - Platform consent and account connections continue to render.

## Known limitations

- ChatGPT registration and public TLS still require the customer/environment owner; the connector is not live until that end-to-end test passes.
- `MCP_CONSENT_URL` must be the public origin serving the selected product app. It must not be an API-only origin unless that origin also serves the consent SPA.
- A CRM/ERP host must route `/oauth` and OAuth discovery to the API without the `/api` strip-prefix.
- Direct MCP writes retain the previously documented retry/idempotency limitation.
