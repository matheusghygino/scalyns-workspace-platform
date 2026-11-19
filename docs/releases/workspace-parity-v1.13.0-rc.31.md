# Release candidate — ERP/CRM parity and application access (`v1.13.0-rc.31`)

**Status:** locally implemented and verified. No production deployment or commit was performed.

## Bundle

| Component | Tag |
|---|---|
| API and worker | `matheushygino/scalyns-api:v1.13.0-rc.31` |
| CRM | `matheushygino/scalyns-crm-web:v1.13.0-rc.31` |
| Platform | `matheushygino/scalyns-platform-web:v1.9.0-rc.2` |
| ERP | `matheushygino/scalyns-erp-web:v1.9.1` |
| MCP | `matheushygino/scalyns-mcp-server:v0.1.1` |

Artifacts in the repository root:

- `scalyns-workspace-parity-v1.13.0-rc.31.tar`
- `scalyns-workspace-parity-v1.13.0-rc.31.tar.json`
- SHA-256: `0f76c9c31bff660712fb265f1cae87fc358b5f50eb1effcf5c23b9641493e5e0`
- Platform: `linux/amd64`
- Migration: `0065_membership_app_grants`

## Included changes

### Per-application access

- Explicit `membership_app_grants` with audit-friendly revocation.
- Effective access requires user, workspace, membership, enabled application, application grant, role permission and resource visibility.
- API middleware blocks direct product routes when the application grant is missing.
- Owners/admins do not bypass product grants.
- Conservative migration backfill based on the role's existing `app.access.<app>.workspace`.

### Invitations

- Workspace-originated invitations choose applications explicitly.
- CRM-originated invitations grant CRM only.
- ERP-originated invitations grant ERP only.
- Pending invitations can be listed, resent and revoked.
- Acceptance is transactional and single-use.
- Existing active members keep their role/visibility and receive only the missing application grants.
- Invitation acceptance exists in the ERP standalone flow.
- Invitation emails identify the workspace and applications, not a single product.

### Shared administration and identity

- Shared `WorkspaceAdminPanel` in Platform, CRM and ERP for members, invitations, teams and roles.
- Application access checkboxes per member; delegation is limited to the applications the administrator holds.
- CRM and ERP administration pages are scoped to their own product; Platform is the central cross-application administration.
- Shared Scalyns logo in ERP and Platform.
- Shared `AppearanceFooterControls` theme button and language selector in all shells.
- Account-level theme/locale persistence via `GET/PATCH /account/preferences`, applied after sign-in in every product.

### ERP integrations

- ERP now has an Integrations page backed by the shared `IntegrationHub`.
- Shared connection/grant administration appears in Platform, CRM and ERP.
- AI providers expose `ai.chat` to CRM and ERP; Quo, Jobber and Calendar remain CRM consumers.
- OAuth `returnApp` supports `erp` and redirects only to configured public URLs.
- `ERP_PUBLIC_URL` is required in production for ERP OAuth returns and invitations.

## Validation

Executed locally:

- `node scripts/test-assistant.mjs` — security, OAuth, MCP tools, chat and application access.
- `node scripts/test-assistant.mjs access` — per-app direct-route blocking, scoped invitations, additive membership access, delegation limits, revoke/resend, account preferences and tenant isolation.
- `pnpm test:integrations` — Integration Hub HTTP/PostgreSQL.
- `pnpm test:integrations` with `--runtime`, `--workflows`, `--lifecycle`, `--acquisition`, `--communications`, `--ai`.
- `pnpm test:erp:financial`, `pnpm test:erp:analytics`, `pnpm test:demo`.
- `pnpm --filter @scalyns/api test`, `pnpm --filter @scalyns/mcp-server test`.
- `pnpm --filter @scalyns/{platform,crm,erp}-web typecheck` and production Vite builds.
- Lint: API, DB, SDK, UI, CRM, ERP and Platform have zero errors (only existing warnings).
- Packaged images:
  - `node scripts/test-assistant-images.mjs` — migrations 0064/0065, packaged assistant surface, per-app access, account preferences, ERP runtime config, MCP health/metadata/challenge.
  - `node scripts/test-integration-images.mjs` — API/CRM/Platform/worker, migrations, seeds and runtime URLs.

## Known pre-existing issue

Two Jobber reconciliation integration subtests still expect name-only matching behavior that the current branch removed in its Jobber matching refactor:

- “exact normalized phone wins over a conflicting e-mail, while New Call never becomes a name match”;
- “a name-only possible match requires an explicit contact link, instead of silently duplicating the contact”.

These are unrelated to the application-access/ERP parity changes and were not modified in this delivery. The remaining Jobber subtests pass. The runtime test was updated only to count opportunities separately from lifecycle customer records.

## Upgrade notes

- Run migration `0065` before starting the new API.
- Keep the same `SECRETS_ENCRYPTION_KEY`.
- Configure `ERP_PUBLIC_URL` wherever ERP OAuth/invitations must return to ERP.
- Legacy pending invitations without `appKeys` must be reissued.
- Removing an application grant blocks direct REST access and assistant/MCP use for that user; it does not disable a workspace-owned integration connection or scheduled job.
- Existing members with an active membership keep their role; invitations only add the invited applications. Reactivation of a disabled/archived membership remains an explicit administrative action.
