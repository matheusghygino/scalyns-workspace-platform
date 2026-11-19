# Workspace access, applications and shared administration

## 1. Access model

Product access is explicit per workspace member. A role defines **what** a person can do; an application grant defines **where** they can do it.

```text
authorized data =
  active user + workspace + membership
  AND application enabled in the workspace
  AND active membership_app_grant for that application
  AND role permission
  AND resource visibility (self / team / workspace)
```

Workspace (Portal, members, invitations, teams, roles and integrations administration) is Core and is not itself an application grant. Owners and administrators do not bypass application grants: an owner without the ERP grant can still administer the workspace, but cannot read ERP product routes.

`membership_app_grants` keeps revoked rows for audit and to prevent a backfill from restoring an explicit revocation. The effective applications are returned as `appKeys` by the authenticated workspace context.

### Migration

`0065_membership_app_grants` creates the grant table, adds invitation snapshots and account preference columns, and backfills grants conservatively: only active memberships whose current role already contained `app.access.<app>.workspace`, with an enabled application and active tenant/identity. Nothing is granted merely because a role is owner or admin.

## 2. Invitations

Each invitation stores an immutable `appKeys` snapshot and its `sourceApp`.

| Origin | Access granted |
|---|---|
| Workspace administration | Explicit selection of one or two enabled applications. |
| CRM | CRM only. Other applications are rejected server-side. |
| ERP | ERP only. Other applications are rejected server-side. |

Rules:

- The inviter must be a workspace administrator and may only delegate applications they currently hold; the system owner may grant any enabled application.
- Pending invitations can be listed, resent (new token and expiry) and revoked.
- Acceptance is transactional and consumes the invitation once.
- New users require name and password. Existing users must confirm their password.
- An existing active membership keeps its role, visibility, owner status and teams; acceptance only adds the invited application grants.
- A disabled or archived membership requires explicit administrative reactivation; an invitation cannot silently reactivate it.
- Legacy pending invitations without an application snapshot must be reissued.

Invitation emails identify the workspace and the granted applications, not a single product. The accept URL uses the configured public URL for the origin application (`CRM_PUBLIC_URL`, `ERP_PUBLIC_URL` or the Workspace URL), with the portal as fallback.

## 3. Administration UI

`WorkspaceAdminPanel` is shared by Platform, CRM and ERP. It provides:

- members with role, status, visibility and application checkboxes;
- invitation creation with application selection when opened from Workspace;
- pending invitations with resend/revoke;
- teams with roster, manager flag and archive;
- roles and permission editing, excluding `app.access.*` (managed by application grants).

Platform shows both enabled applications. CRM and ERP open the same panel scoped to their own application, so product-originated invitations cannot broaden access. The Workspace administration is the central place to manage all applications.

The API enforces the same rules; hiding a control in the UI is not the security boundary.

## 4. Integrations

Platform and ERP use the shared `IntegrationHub`. CRM keeps its product-specific setup panels (Quo, Jobber, Calendar) and opens the same Hub for shared connection and grant administration.

- The Hub administers workspace connections and grants; it does not make CRM-specific operations available in ERP.
- Each provider exposes its real consumers. AI providers support `ai.chat` for CRM and ERP; Quo, Jobber and Calendar remain CRM consumers until an ERP consumer is implemented.
- OAuth `returnApp` accepts `crm`, `erp` or `workspace` and redirects only to configured public URLs. No arbitrary redirect is accepted.
- `ERP_PUBLIC_URL` must be configured in production for ERP OAuth returns and invitations.

## 5. Appearance and language

The account stores optional `theme` and `locale`. When present, they are applied after sign-in in every product; when absent, the current browser preference is preserved. Changes made through the CRM-style theme button, the language selector or the CRM preferences page are saved to the account and shared across Workspace, CRM and ERP.

`AppearanceFooterControls` provides the same theme button and language selector in all product shells. The ERP also uses the shared Scalyns logo and semantic tokens.

## 6. API surface added

| Method and path | Purpose |
|---|---|
| `GET /account/preferences` | Read account theme/locale (`null` when never set). |
| `PATCH /account/preferences` | Save theme/locale with CSRF. |
| `PATCH /memberships/:id/apps` | Enable/disable selected application grants with audit. |
| `GET /workspaces/:id/invitations` | List pending invitations. |
| `POST /workspaces/:id/invitations` | Workspace invitation with explicit `appKeys`. |
| `POST /crm/workspaces/:id/invitations` | CRM-only invitation. |
| `POST /erp/workspaces/:id/invitations` | ERP-only invitation. |
| `DELETE /workspaces/:id/invitations/:invitationId` | Revoke a pending invitation. |
| `POST /workspaces/:id/invitations/:invitationId/resend` | Rotate token/expiry and resend. |

## 7. Verification

```powershell
node scripts/test-assistant.mjs access
node scripts/test-assistant.mjs
pnpm test:integrations
pnpm test:erp:financial
pnpm test:erp:analytics
pnpm --filter @scalyns/api test
```

The access suite covers direct-route blocking after revocation, Workspace/CRM/ERP invitation scope, additive access for existing members, delegation limits, invitation revoke/resend, account preferences and tenant isolation.

## 8. Known limits

- Legacy pending invitations without `appKeys` require reissue.
- ERP authorization still uses workspace-wide `erp.view.workspace`; per-owner ERP resource visibility is not introduced here.
- Background integration jobs continue to use the configured automation owner and connection grants; per-user application revocation blocks that user's HTTP/assistant access, not a workspace-owned scheduled integration.
- The ChatGPT/MCP staging connection still depends on public HTTPS and the exact client values from the ChatGPT plugin screen.
