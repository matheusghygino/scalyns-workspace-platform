# Release candidate — Assistant actions and ChatGPT writes (`v1.14.0-rc.1`)

**Status:** locally implemented and verified; images were pushed to Docker Hub. No production deployment or commit was performed.

## Bundle

| Component | Tag |
|---|---|
| API and worker | `matheushygino/scalyns-api:v1.14.0-rc.1` |
| CRM | `matheushygino/scalyns-crm-web:v1.14.0-rc.1` |
| Platform | `matheushygino/scalyns-platform-web:v1.10.0-rc.1` |
| ERP | `matheushygino/scalyns-erp-web:v1.10.0-rc.1` |
| MCP | `matheushygino/scalyns-mcp-server:v0.2.0` |

Published image tags were pushed on this date. Artifacts in the repository root:

- `scalyns-workspace-assistant-actions-v1.14.0-rc.1-r3.tar`
- `scalyns-workspace-assistant-actions-v1.14.0-rc.1-r3.tar.json`
- SHA-256: `cc7d36f344b11a354bdd18a294578d9ffaebc322684cc7c376b86ea950ab606e`
- Platform: `linux/amd64`
- Migration: `0066_assistant_actions`
- Pushed manifests: API `sha256:fce925cf9461c81e7ce905323f13ed6e9a24631cdce851ca5bc3dc8dadffbb2f`, CRM `sha256:36563a011e274472bb728f951c8b0ab53af1c5de2563068554477dd7d24d0c69`, Platform `sha256:04387df075fe8cc176847de665b1050d081fe08492f625abe4a168a538f6b085`, ERP `sha256:6efcd252d6a41d82b91b748f22bb58d29ee6d4d0f274569fee6be277cf5a3407`, MCP `sha256:07265b8a13505c9f7d98ab93c5a1ac6f9250b887d0099b922351837f4f6daa99`

## Included changes

### Floating assistant

- Circular AI/chat launcher on every authenticated CRM/ERP page except the product dashboard.
- Launcher remains visible while capabilities load or fail, with retry and provider guidance.
- Mobile position above the bottom navigation with safe-area support.
- Panel resets on workspace changes and closes when entering the dashboard.

### Internal chat actions

- New `assistant_actions` table and migration `0066`.
- Shared prepare/apply/discard executor with 15-minute expiry, actor/tenant scoping, app grants, native permissions, resource visibility, optimistic versions and applied/failed receipts.
- The model only **prepares** actions; the user confirms the action card before any business write.
- CRM actions: note, allowlisted opportunity update, activity create/update/complete, pending daily-report actions and inactive automation draft.
- ERP actions: quote, order, invoice and expense drafts with server-calculated totals and no send/payment/issuance.
- Action cards show preview, details, warnings, status and applied receipt. Applied actions are idempotent on replay.

### ChatGPT/MCP low-risk writes

- New write scopes for CRM leads, activities and automations, and ERP quotes, orders, invoices and expenses.
- Ten direct MCP tools for notes, opportunities, activities, inactive automation drafts and ERP drafts.
- Separate `/assistant-command/:tool` delegated endpoint with audience, adapter, scope, app, permission and resource revalidation.
- `readOnlyHint: false`, `destructiveHint: false`, idempotency hints and OAuth scope challenges on write tools.
- Consent and account connections now identify whether a connection can change data.
- No MCP exposure for bulk daily-report application, payments, receivables, inventory movements, destructive merges/archives, automation activation, arbitrary HTTP, SQL or workspace switching.

## Validation

- `node scripts/test-assistant.mjs` — security, OAuth, read/write MCP, internal chat, action executor and application access.
- `node scripts/test-assistant.mjs actions` — prepare/apply/discard/expiry, cross-user isolation, CRM notes/updates/activities, automation draft, ERP drafts and chat-prepared action cards.
- `node scripts/test-assistant.mjs queries` — read registry, MCP write registry, scope step-up, annotations, low-risk writes and tenancy/resource policies.
- `pnpm --filter @scalyns/mcp-server test`.
- `node scripts/test-assistant-images.mjs` — migrations 0064/0065/0066, packaged assistant surface, preferences, per-app access, MCP metadata/challenge.
- `node scripts/test-integration-images.mjs` — packaged API/CRM/Platform/worker, migrations/seed data and runtime URLs.
- Typecheck, lint and production builds for API, MCP, UI, CRM, ERP and Platform.
- Headless Chrome verification of the circular launcher, dashboard exclusion, capabilities failure state, action card rendering and Confirm → Applied flow.

## Known limitations

- The ChatGPT connector is **not live**. Public HTTPS, issuer/resource URLs, signing keys, the exact client ID/redirect URI and the staging end-to-end test are still required.
- Direct MCP writes rely on the host/model only calling them when the user explicitly asks. Server-side scope, permission, visibility and audit checks are enforced, but ChatGPT confirmation UI cannot be proven by the API.
- A host-level retry that creates a new MCP request can duplicate a note, activity or draft. Write receipts are recorded, but there is no cross-request idempotency key yet.
- Daily-report application is implemented for the internal chat with confirmation and is not exposed as an MCP write tool.
- The dedicated daily-report worker path is verified by existing AI suites, not by a new end-to-end action test in this increment.
- Two legacy Jobber reconciliation tests remain inconsistent with the branch's name-matching refactor; they are unrelated to this increment.
