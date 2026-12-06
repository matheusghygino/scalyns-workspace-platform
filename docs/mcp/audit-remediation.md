# MCP audit and remediation

Date: 2026-11-19

Scope: Scalyns Platform, CRM and ERP. Edupop is excluded.

## Diagnosis

The audit distinguished server-side defects from client/runtime limitations.

### Confirmed server-side defects

1. **Tenant refresh races.** The gateway refreshed a tenant token without serialization. Parallel MCP calls near expiry could redeem the same refresh token. The gateway also converted every refresh failure into `401 invalid_token`, including timeouts, `429` and `5xx`, which prompted unnecessary ChatGPT reconnections.
2. **Non-atomic central refresh rotation.** A refresh token was read, revoked and replaced in separate queries. Concurrent redemptions could produce competing token families.
3. **OAuth path-prefix defect.** The workspace selector always posted to `/oauth/authorize`, even when discovery advertised a prefixed issuer.
4. **Direct-write duplicate risk.** Direct MCP writes inserted an action receipt without an idempotency key. A host retry after a timeout could duplicate a note, activity or ERP draft.
5. **Incomplete receipt recovery.** `crm_get_confirmed_action` rejected direct-write receipts because it required a confirmed CRM command.
6. **Orphaned failed turns.** The internal assistant persisted the user message before running the model and could not retry the same `requestId` after a failure. Retrying left an unresolved user message in history.
7. **Transport error shape.** Downstream authentication failures were returned as plain tool text, without the protected-resource challenge metadata used by successful authentication failures.
8. **Limited operational coverage.** Organizations and automation execution history had domain APIs but no MCP read tools.

### External or unproven limitations

- `link_6aff...` identifiers are client-side ChatGPT connection identifiers. They are not sent to the MCP server and must not be used for routing or fallback. Routing remains token → connection → tenant.
- `The previous Code Mode continuation is no longer available` originates in the host execution runtime. The Scalyns MCP handler is stateless and does not own Code Mode continuation state. The server now supports safe recovery through idempotency receipts, but it cannot resume a host-side continuation that the host has discarded.
- Whether ChatGPT proactively refreshes tokens is controlled by the host. The server now distinguishes transient refresh failures from a rejected grant so the host is not told to reconnect during a temporary upstream outage.
- No production log bundle was available in this workspace. The diagnosis above is based on reproduced code paths and disposable PostgreSQL tests, not on unverified log claims.

## Implemented fixes

### Gateway and OAuth

- Added advisory-lock serialization per connection for tenant refresh.
- Re-reads the connection after acquiring the lock and reuses a token refreshed by another request.
- Added atomic refresh-token consumption plus token-pair creation in one PostgreSQL transaction.
- Added typed tenant-token failures:
  - `transient` → HTTP `503` with `Retry-After`;
  - `invalid_grant` → reconnect challenge;
  - configuration failure → `503` without a reconnect challenge.
- Validates returned scopes and refuses a silently reduced grant.
- Propagates one request deadline into proxy mode and direct execution.
- Returns `504 upstream_timeout` when the gateway deadline expires.
- Emits structured gateway lifecycle logs for requests, refresh and token failures without tokens or payloads.
- Fixed path-prefixed OAuth issuers.
- Returns challenge metadata for downstream `401` tool failures.

### Write safety and recovery

- Every direct MCP write now has a durable idempotency key. Callers may send `idempotency-key`; otherwise the API derives a five-minute replay key from tool, canonical input and actor.
- Identical retries return the original `actionId` and receipt instead of writing again.
- Concurrent inserts are protected by the existing partial unique index.
- `crm_get_confirmed_action` now reads both confirmed actions and direct-write receipts.
- Additive direct-write responses include `replayed: true` when a receipt was reused.

### Assistant turns

- Added `assistant_turns.user_message_id`, `attempt`, `error_code` and `updated_at`.
- A failed turn can be retried with the same `requestId`.
- A `running` turn whose conversation lease expired after a process crash is treated as stale and can also be retried.
- Retry deletes the orphan user message and stale turn inside the conversation lock, then reruns with incremented attempt.
- Completed turns still replay the stored answer without another provider call.

### Coverage

- Added `crm_list_organizations`.
- Added `crm_list_automation_runs` for recent runs and failures without raw error text or payloads.
- Current MCP catalog: 33 read tools, 10 low-risk direct writes, 34 confirmed CRM tools.

## Migrations

`packages/db/migrations/0072_assistant_turn_recovery.sql` adds the turn recovery columns. The gateway uses its existing migration file; no new gateway table was needed.

## Tests executed

- `pnpm --filter @scalyns/mcp-gateway test` with disposable PostgreSQL: 20/20 passed.
- `node scripts/test-assistant.mjs actions`: 17/17 passed.
- `node scripts/test-assistant.mjs chat`: 8/8 passed, including failed-turn retry.
- `node scripts/test-assistant.mjs queries`: 12/12 passed, including idempotent direct-write replay and receipt lookup.
- `pnpm --filter @scalyns/mcp-server test`: passed after updating the tool allowlist expectation.
- Typechecks passed for API, CRM web, DB, MCP server and MCP gateway.
- Gateway tests include concurrent tenant refresh, concurrent central refresh, transient versus permanent failure, path-prefixed issuer and PostgreSQL atomic rotation.
- `node scripts/test-assistant-images.mjs` passed against the published rc.6/MCP 0.5.4 images with a disposable PostgreSQL and MCP health/OAuth metadata checks.

## Published artifacts

- `matheushygino/scalyns-api:v1.16.0-rc.6` — `sha256:1123b9ee397d653bf0702952d6e253e8e941a5284aa45b70d3cb255ed6e064c4`
- `matheushygino/scalyns-crm-web:v1.16.0-rc.6` — `sha256:3173ffc8d843e912f05ab575cc3aa07232b4d3a04caa23c088f0b8a4ebc510ed`
- `matheushygino/scalyns-mcp-server:v0.5.4` — `sha256:3bdf4510ede27d0b10e1d90c5954152ea01d3493ebac23a8d67e02a44e1d6e58`
- `matheushygino/scalyns-mcp-gateway:v0.4.4` — `sha256:409c5fcb35541de29549d8c02fe21d59afd9fa29c390c545038586bdc8d77dc7`

The JSM and gateway compose files now pin these tags.

## Deployment

1. Back up the application database and gateway database.
2. Build and publish API/CRM as `v1.16.0-rc.6`, MCP server as `v0.5.4`, gateway as `v0.4.4`.
3. Apply `0072_assistant_turn_recovery.sql` through the normal API migration command.
4. Deploy the gateway first or together with the tenant API. The gateway service does not require the new application migration, but refresh classification and locking are required for the fix.
5. Verify:
   - `GET /health` and `GET /ready` on the gateway;
   - protected-resource and authorization-server metadata;
   - OAuth authorization with a prefixed and non-prefixed issuer in staging;
   - two independent connections against different workspaces;
   - a repeated direct write returns the same action ID;
   - `crm_get_confirmed_action` returns the receipt;
   - a failed assistant turn can be retried with the same `requestId`.

## Rollback

- Roll back API/CRM/MCP/gateway images to the previous tags.
- The migration is additive and can remain applied during an application rollback. Do not drop the columns while the previous application version is running.
- If the gateway must be rolled back alone, old connections remain valid; refresh-token rows are opaque and the schema is compatible.

## Known gaps and next work

- Platform administrative writes (members, roles, invitations, workspace settings) are still API-only.
- ERP confirmed-action lifecycle for payments, invoice issuing, order confirmation and inventory movement is not implemented.
- Automation and campaign write operations still use CRM confirmation only.
- Jobber/Quo reconciliation has read-only evidence support but no dedicated batch reconciliation planner.
- Gateway connection listing/revocation UI is not implemented.
- Structured logs were added, but a Prometheus-style metrics endpoint and p50/p95/p99 dashboards are still pending.
- End-to-end verification through production Traefik and the ChatGPT host requires staging credentials and a host reconnect.

## Contract skew incident and release 2026-11-26

The published crm_prepare_reconciliation_contact_only_reclassify tool returned invalid_tool_input for a valid payload. Reproduction with the exact one-case and eight-case payloads showed:

- MCP validation and gateway forwarding preserved the payload.
- MCP 	ools/list advertised the tool.
- API 1.17.0-rc.2 accepted it and persisted a preview.
- API 1.16.0-rc.11 returned 400 unknown_tool; the MCP mapped every 400 to the generic invalid_tool_input. 

Fix delivered in API/worker 1.17.0-rc.3, MCP server 0.6.1 and gateway 0.5.1:

- Shared contract version 2026-11-26.1, catalog hash and API /assistant-contract endpoint.
- MCP /ready fails when API and MCP catalogs differ.
- Structured tool errors with 	ool, equestId, safe validation details and unsupported_tool for an older API.
- Reversible lead archive/restore, activity archive/cancel, case dismissal, dry-run batch preview and per-record batch results.
- Runtime diagnostics with API versions, contract hash and worker heartbeat.
- Current catalog: 49 read tools, 11 direct writes and 45 confirmed actions (105 tools).

