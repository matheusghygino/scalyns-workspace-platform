# Reconciliation operations and per-instance upgrade

This procedure is executed separately for each customer installation. It does not assume shared infrastructure, database, credentials or queues. Do not run these steps from the development machine against production data.

## Requirements

- PostgreSQL 16.
- API image contains the worker entry point; the customer Compose must run both `scalyns_api` and `scalyns_worker`, using the same image tag.
- The worker must expose a fresh heartbeat file for the Compose healthcheck. The reference compose mounts `/tmp` by default and uses `/tmp/scalyns-worker-heartbeat`.
- `INTERNAL_JOB_TOKEN` configured identically in API and worker.
- `SECRETS_ENCRYPTION_KEY` preserved across upgrades.
- Migrations `0073_reconciliation_engine.sql`, `0074_reconciliation_scan_runs.sql`, `0075_reconciliation_scan_heartbeat.sql`, `0076_reconciliation_reliability.sql` and `0077_runtime_diagnostics.sql` available in the image.
- Integration connections and credentials configured inside the instance, never in the repository.

## Published images for this release

| Image | Tag | Digest |
|---|---|---|
| API/worker | `matheushygino/scalyns-api:v1.17.0-rc.3` | `sha256:d4a07984d20c75e899750395a54bb3911f96eeefb70853e224779ee35a232801` |
| CRM web | `matheushygino/scalyns-crm-web:v1.16.0-rc.8` | `sha256:492194df018e15b4f0cec131e05c05b031bb6891235f31c5ff29e323932bfa88` |
| MCP server | `matheushygino/scalyns-mcp-server:v0.6.1` | `sha256:d2e0db69ae3de662606d5c5afcafd36d7170646956ca5e9dff766b16d4129b2b` |
| MCP gateway | `matheushygino/scalyns-mcp-gateway:v0.5.1` | `sha256:461e1d9c24f7fe464b429f480b02ff4dc41d00c9b9b90dbc3fb1ac23cd0a08a6` |

These tags were published to Docker Hub. Publishing does not deploy any customer instance.

## 1. Backup

Recommended before any image update:

```sh
docker compose exec -T scalyns_postgres pg_dump -U scalyns -d scalyns_workspace_platform -Fc > backup-before-reconciliation.dump
```

Also back up the Compose file and `.env` with the customer's secret manager. Do not paste credentials or customer data into tickets or source control.

## 2. Image publication

Build and publish the API/worker image and the MCP image from the release tag. Keep immutable tags. Do not overwrite an existing customer deployment tag after validation.

```sh
docker build --platform linux/amd64 --build-arg APP_VERSION=<release> --build-arg GIT_SHA=<sha> -f Dockerfile.api.prod -t matheushygino/scalyns-api:<release> .
docker push matheushygino/scalyns-api:<release>
docker build --platform linux/amd64 --build-arg APP_VERSION=<mcp-release> --build-arg GIT_SHA=<sha> -f Dockerfile.mcp.prod -t matheushygino/scalyns-mcp-server:<mcp-release> .
docker push matheushygino/scalyns-mcp-server:<mcp-release>
docker build --platform linux/amd64 --build-arg APP_VERSION=<gateway-release> --build-arg GIT_SHA=<sha> -f Dockerfile.mcp-gateway.prod -t matheushygino/scalyns-mcp-gateway:<gateway-release> .
docker push matheushygino/scalyns-mcp-gateway:<gateway-release>
```

The gateway image must be rebuilt when the embedded MCP catalog, contract hashing or protocol behavior changes.

## 3. Compose update

In the customer's isolated Compose:

1. Update `scalyns_api.image` and `scalyns_worker.image` to the same API/worker tag.
2. Update `scalyns_mcp_gateway.image` and any standalone MCP server image to the paired release.
3. Update `scalyns_crm_web.image` only if the release includes a web change.
4. Keep the existing PostgreSQL volume and all secrets.
5. Confirm `scalyns_worker` is present. Without it, reconciliation events remain pending.
6. Keep the existing Traefik/network configuration.
7. Do not deploy a MCP/gateway image that publishes a newer contract than the API. `/ready` must report the same contract version and hash.

The official example is `deploy/scalyns-crm/docker-compose.yml`.

## 4. Migrations

The API startup command applies Drizzle migrations before starting the server. For the official Compose this is automatic.

The new migration is additive:

- Creates reconciliation configuration, checkpoint, event, identity, case, decision and effect tables.
- Creates `jobber_quotes`.
- Creates durable scan runs (with heartbeat, attempts and stale-run recovery) and deduplicated notification records.
- Adds `reverted_at` to reconciliation effects.
- Adds event revisions, evidence/reference records, optimistic case versions and checkpoint coverage needed for deterministic replay.
- Adds `worker_heartbeats` for the read-only runtime diagnostics tool.
- Backfills one `assisted` reconciliation configuration per active workspace.
- Adds no destructive column change and does not rewrite existing CRM records.

For a manual run:

```sh
docker compose run --rm scalyns_api pnpm --filter @scalyns/db db:migrate
```

Do not renumber or edit an already deployed migration.

## 5. Post-deploy validation

1. `GET /health` returns `200` and reports API `version`, `contractVersion` and `catalogHash`.
2. `GET /assistant-contract` returns the same contract version/hash and includes the maintenance tools.
3. MCP `/ready` returns `200` only when the API contract matches the MCP catalog. `workspace_get_runtime_diagnostics` reports the API version, contract hash and a fresh worker heartbeat.
4. Worker logs show `Reconciliation scan` and `Reconciliation queue` scheduler activity without repeating failures.
5. In the instance, read `GET /reconciliation/overview` as an authorized manager.
6. Confirm mode is `assisted` and automatic safe rules are disabled by default.
7. Run `POST /reconciliation/scan` with `{"full":false}` and inspect `GET /reconciliation/logs`.
8. Confirm a known Jobber client is proposed as a link or remains an explicit ambiguity case; no contact was silently merged.
9. Confirm no new Sales card was created solely because a message or sync ran.
10. Confirm an activity with no due date generated `activity_missing_due_date`, not an overdue flag.
11. Confirm cases from another workspace are not visible.
12. For MCP, renew consent if the existing grant lacks `crm.reconciliation.read` or `crm.reconciliation.write`; then list cases and prepare one case without applying it.
13. Apply only a test case or a specifically reviewed low-risk case. Confirm the receipt and the resulting activity/contact.
14. Verify `crm_get_confirmed_action` returns the same receipt when retried.
15. Use `crm_start_reconciliation_scan` with `mode: "full"` and poll `crm_get_reconciliation_scan` until `succeeded`. Confirm the run shows attempts, heartbeat and a completed timestamp; pending requests older than 10 minutes must become failed, never remain blocking.
16. Confirm `crm_list_reconciliation_review`, `crm_list_reconciliation_changes`, `crm_list_work_requests`, and `crm_preview_reconciliation_batch` are listed.
17. Confirm different jobs for the same customer remain separate cards; only identical external event identity is merged.
18. Confirm tasks without due dates still have `dueAt: null` after repeated scans.
19. Prepare `crm_prepare_lead_archive` for a test opportunity, confirm the preview shows the current status, apply it, and restore it with `crm_prepare_lead_restore`. Verify no lost/won status or KPI was fabricated.
20. Use `crm_preview_lead_archive_batch` before `crm_prepare_lead_archive_batch`; confirm blocked customers/active services and per-record results.
21. For historic Quo cleanup, prepare `crm_prepare_reconciliation_contact_only_reclassify` with `createContacts: false`, inspect the preview and confirm it. It must resolve only reviewed cases, create no opportunities and send no campaigns.
22. If Quo webhooks are enabled for the connection, configure its signed endpoint at `/connectors/quo/webhooks`. The API acknowledges only after persisting the delivery and scheduling a normal provider sync; polling remains the fallback.

Never run a destructive correction in production merely to test the engine. Prefer observe mode and generated cases.

## 6. Rollback

Application rollback:

1. Stop API and worker.
2. Restore the previous image tags in the Compose.
3. Start PostgreSQL, API and worker.

Database rollback is only necessary if the migration must be removed. Restore the backup from step 1 into a clean database, or keep the additive tables and roll back only the application. The application must not be pointed at a database whose migration journal is ahead of its code without validating compatibility.

Do not drop reconciliation tables while the worker is running. Preserve case/event history for audit unless the customer explicitly requires deletion.

## 7. Configuration

`GET/PATCH /reconciliation/config`:

```json
{
  "enabled": true,
  "mode": "assisted",
  "timezone": "UTC",
  "rules": {
    "scanWindowMinutes": 60,
    "maxFirstStageCards": 50,
    "autoApplySafeRules": false,
    "autoMergeExactIdentity": false,
    "autoMergeExactOpportunities": false,
    "autoCompleteActivityFromExternalEvidence": false,
    "autoCompleteWorkRequestFromServiceEvidence": false,
    "notifySlackConnectionId": "",
    "notifySlackChannelId": "",
    "notifyMinimumSeverity": "critical",
    "notifyCaseTypes": "identity_ambiguity,contact_identity_conflict,pipeline_stage_overload"
  }
}
```

Recommended rollout:

1. `observe` for one scan cycle.
2. `assisted` for reviewed corrections.
3. `controlled_automatic` only after the team validates safe-rule behavior and enables only the required flags.

JSM production configuration through the API or `crm_prepare_reconciliation_config_update`:

```json
{
  "enabled": true,
  "mode": "controlled_automatic",
  "timezone": "America/New_York",
  "rules": {
    "autoMergeExactIdentity": true,
    "autoMergeExactOpportunities": true,
    "autoCompleteActivityFromExternalEvidence": true,
    "autoCompleteWorkRequestFromServiceEvidence": true,
    "autoApplySafeRules": true,
    "notifySlackConnectionId": "<connection-id-in-the-instance>",
    "notifySlackChannelId": "<channel-id>",
    "notifyMinimumSeverity": "warning",
    "notifyCaseTypes": "identity_ambiguity,contact_identity_conflict,pipeline_stage_overload"
  }
}
```

Do not place JSM connection or channel IDs in source code. Configure them in the instance after deploy.

## 8. Troubleshooting

| Symptom | Check |
|---|---|
| Events stay `pending` | Worker running, `INTERNAL_JOB_TOKEN`, `INTEGRATION_RUNTIME_ENABLED` |
| `dead` events | `GET /reconciliation/logs?state=dead`, provider connectivity, then inspect the case history |
| Scan stays pending | Verify `scalyns_worker` image/tag and healthcheck, `/internal/jobs/reconciliation-scan-queue`, run attempts/heartbeat and `reconciliation.scan.claimed` logs. A pending run older than 10 minutes is marked failed and can be requested again. |
| No Jobber quotes | Jobber grant `jobber.sync`, quote migration, sync history and GraphQL errors |
| Everything is ambiguous | Duplicate contacts sharing phone/e-mail; resolve with reviewed merge |
| MCP hides tools | Gateway image v0.5.1+, tenant allowed scopes, existing connection scopes, and workspace permissions. Current reconciliation tools use existing CRM read scopes and `crm.actions.write`. |
| `unsupported_tool` or `invalid_tool_input` on a newly published tool | Compare `/assistant-contract` on the API with MCP `/ready`. Update API/worker and MCP/gateway together. The error includes `tool`, `requestId` and safe validation details. |
| Apply reports version conflict | Re-read the case; evidence changed after preparation. Prepare a new confirmation. |

## 9. Merge reversal and evidence

- Exact contact and opportunity merges move all valid relationships transactionally and archive the duplicate. They are **not** automatically reversible because individual records were relocated.
- To reverse a merge, use the audit/effect history to identify the survivor, restore the database backup from before the merge, or perform a reviewed manual reconstruction. Do not run ad-hoc SQL against production without a tested restore.
- Due-date, assignment, identity-link and evidence-backed completion effects can be reverted through `crm_prepare_reconciliation_effect_revert` when the current state still matches the receipt.
- Every merge and reversal produces an audit log, case event and effect receipt.

## 10. Security notes

- Event payloads can contain message text and contact identifiers. Do not expose raw payloads through MCP or logs.
- MCP list/log tools omit provider payloads and raw errors.
- A gateway connection cannot switch workspace. Do not add `workspaceId` to tool input.
- Keep financial operations out of the engine until an ERP confirmed-action lifecycle exists.
