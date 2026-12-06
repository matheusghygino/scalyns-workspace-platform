# Reconciliation engine

The reconciliation engine is a native API/worker subsystem. It does not depend on ChatGPT and does not share databases, queues or credentials between customer installations. Every case, event, checkpoint, decision and effect is workspace-scoped.

## Components

| Component | Responsibility |
|---|---|
| `apps/api/src/modules/reconciliation/reconciliation.events.ts` | Durable event envelope, deduplication, leases and checkpoints |
| `apps/api/src/modules/reconciliation/reconciliation.identity.ts` | Deterministic external identity resolution |
| `apps/api/src/modules/reconciliation/reconciliation.rules.ts` | Provider event interpretation and safe proposal generation |
| `apps/api/src/modules/reconciliation/reconciliation.scan.ts` | Incremental Jobber/Quo ingestion and native portfolio audit |
| `apps/api/src/modules/reconciliation/reconciliation.service.ts` | Case ledger, approval, idempotent apply, logs and operational timeline |
| `apps/api/src/modules/reconciliation/reconciliation.runner.ts` | Worker entry point for leased event processing |
| `apps/api/src/modules/reconciliation/reconciliation.routes.ts` | Workspace-scoped administrative API |
| `apps/mcp-server` | MCP read tools and confirmed-action prepare/apply lifecycle |

## Event flow

1. A webhook, connector scan or provider import produces an event envelope.
2. The event is persisted before acknowledgement. Replays are rejected by `(connector, externalEventId)`.
3. A worker claims due events with `FOR UPDATE SKIP LOCKED` and a 120-second lease.
4. The engine resolves identity and evaluates deterministic rules.
5. Cases preserve evidence, conflicts, proposal, policy version and automation mode.
6. Observe mode records only. Assisted mode returns a preview. Controlled automatic mode applies only explicitly enabled safe rules.
7. Apply persists a durable effect receipt with an idempotency key.
8. Any provider failure is retried with exponential backoff. Exhausted events remain inspectable as `dead`.

Out-of-order delivery is safe because rules evaluate the persisted source facts and never use `updatedAt` as evidence of contact, lead creation, service completion or payment.

Connector scans are incremental and advance the checkpoint only after the selected batch is persisted. Repeated worker cycles therefore cover the full normalized set without re-reading completed history; a manual `full` scan is a bounded audit request and can be repeated without duplicating events. A `reprocess` run re-evaluates a persisted event snapshot without refetching a provider; it records its scope, time boundary, failures and result counters.

Requested scans are consumed by a dedicated worker lane independent from lifecycle, Jobber, calendar and campaign work. The worker heartbeats the run lease while scanning, recovers expired `running` runs, expires abandoned `pending` requests and never lets an old request block new ones.

## Identity order

1. Persisted external identity link for the same connection and provider.
2. Jobber CRM link or Quo communication identity.
3. Normalized e-mail.
4. Normalized phone.
5. No match or ambiguous match.

Two or more distinct contacts produce an `identity_ambiguity` case with `critical` severity. The engine never chooses one silently.

Automatic contact merge requires **all** of:

- normalized full name exactly equal;
- normalized primary e-mail exactly equal;
- no conflicting organization;
- no conflicting external identity set.

Secondary e-mails, shared organizations, phone-only overlap and transitive e-mail/phone graphs never merge contacts. Every merge is pair-verified, transactional and audited. All phones, e-mails, addresses, tags, opportunities, activities, demands, services, communications, ERP links and reconciliation links move to the survivor.

## Opportunity identity

The same person may have several legitimate services. The engine merges cards automatically only when they have the same primary contact and exactly the same external event evidence: the same Jobber job IDs and the same Quo conversation IDs. Different jobs, quotes, conversations or the absence of external evidence keep cards separate.

## Case types

| Case | Meaning |
|---|---|
| `identity_ambiguity` | Two or more CRM contacts match deterministic identifiers |
| `possible_duplicate_contacts` | Exact normalized phone/e-mail identity group |
| `possible_duplicate_opportunities` | Multiple open cards share the same primary contact |
| `new_slack_opportunity`, `new_quo_opportunity` | New commercial request with no open opportunity |
| `recurring_service_review` | Existing customer started a new service conversation |
| `conversation_existing_opportunity` | Conversation should be reviewed under an existing card |
| `pipeline_stage_overload` | First sales stage exceeds the configured threshold |
| `activity_missing_due_date`, `work_request_missing_due` | Open work without a due date; never classified as overdue and no date is invented |
| `work_request_missing_owner` | Open demand without responsibility |
| `activity_completed_evidence` | Completed Jobber service/visit matches the activity and proves completion |
| `work_request_completion_evidence` | Completed service references or post-dates an open demand for review |
| `duplicate_activity` | Pending activities share contact/card, normalized title and due date |
| `exact_duplicate_contacts`, `contact_identity_conflict` | Exact identity can be merged or is blocked by external conflict |
| `exact_duplicate_opportunities` | Cards prove the same external job/conversation event |
| `jobber_identity_link`, `unlinked_jobber_client` | Jobber client can be linked or needs a contact |
| `quote_accepted_review`, `quote_rejected_review` | Quote evidence requires human commercial review |
| `invoice_not_payment` | Issued invoice without receipt is not financial evidence |
| `spam_review`, `slack_incomplete_lead`, `quo_incomplete_identity` | Unsafe or incomplete source data |
| `quo_contact_only`, `quo_intent_review` | Contact-only classification when a Quo conversation lacks deterministic commercial intent |

## Automation modes

- **observe**: detects and stores evidence; apply is blocked.
- **assisted**: default; every correction is a reviewed proposal.
- **controlled_automatic**: safe rules run only when explicitly enabled. Exact contact merges require `autoMergeExactIdentity`; exact opportunity merges require `autoMergeExactOpportunities`; activity completion requires `autoCompleteActivityFromExternalEvidence`; demand completion requires `autoCompleteWorkRequestFromServiceEvidence`; link identity and other safe rules require `autoApplySafeRules`.

Conflicting identities, new contacts/cards, quote decisions, financial changes, exclusions and manual-review cases always require an explicit apply action. Exact identity/event merges and evidence-backed completions remain auditable and reversible only where technically possible.

## Persistence

- `reconciliation_configs`: workspace mode, rules and scan lease.
- `reconciliation_checkpoints`: per-connection watermark and state.
- `reconciliation_events`: immutable source envelope, payload hash and processing state.
- `reconciliation_identity_links`: provider-neutral external-to-CRM identity.
- `reconciliation_cases`: current evidence, conflicts, proposal, status and version.
- `reconciliation_case_events`: append-only decision history.
- `reconciliation_effects`: idempotent receipts with resource identifiers, before/after data and reversal state.
- `reconciliation_scan_runs`: durable full/incremental/reprocess requests with attempts, heartbeat, lease, scope, results and stale-run recovery.
- `reconciliation_notifications`: deduplicated exception notifications for configured Slack channels.
- `jobber_quotes`: incremental Jobber quote projection used as commercial evidence.
- `worker_heartbeats`: latest worker version/build/heartbeat used by runtime diagnostics.

All tables use workspace or composite tenant references. A connection ID is never a tenant selector.

## MCP boundary

Read tools:

- `crm_get_reconciliation_overview`
- `crm_get_reconciliation_config`
- `crm_list_reconciliation_cases`
- `crm_get_reconciliation_case`
- `crm_list_reconciliation_duplicates`
- `crm_list_reconciliation_logs`
- `crm_get_contact_operational_timeline`
- `crm_get_reconciliation_scan`, `crm_list_reconciliation_scan_runs`
- `crm_list_reconciliation_changes`, `crm_list_reconciliation_review`
- `crm_preview_reconciliation_batch`
- `crm_list_work_requests`, `crm_get_work_request`
- `workspace_get_runtime_diagnostics`, `crm_preview_lead_archive_batch`

Direct write path:

- `crm_start_reconciliation_scan` creates a durable scan run only.

Confirmed write path:

- `crm_prepare_reconciliation_case_apply`
- `crm_prepare_reconciliation_case_dismiss`
- `crm_prepare_reconciliation_config_update`
- `crm_prepare_reconciliation_apply_eligible`
- `crm_prepare_reconciliation_effect_revert`
- `crm_prepare_reconciliation_contact_only_reclassify`
- `crm_prepare_lead_archive`, `crm_prepare_lead_restore`, `crm_prepare_lead_archive_batch`
- `crm_prepare_activity_archive`, `crm_prepare_activity_cancel`
- `crm_apply_confirmed_action`

For compatibility with existing ChatGPT connections, reconciliation reads use the existing CRM read scopes and writes use `crm.actions.write`. Native `reconciliation.read.workspace`, `reconciliation.manage.workspace`, `reconciliation.apply.workspace` and underlying resource permissions remain mandatory. The workspace always comes from the gateway-bound token.

## Non-goals and safeguards

- The engine does not infer payment from an issued invoice.
- It does not infer service completion from an archived or won card.
- It does not treat a sent message as complaint resolution.
- It does not mark a task overdue when the due date is absent, and it does not invent a due date.
- It does not create a new card for every inbound message or merely because a Quo contact already exists; a Quo opportunity requires deterministic commercial intent.
- It does not merge organizations; organization merge remains a separate audited workflow.
- It does not perform ERP postings or irreversible financial writes.
- Automatic reversal exists for due-date, assignment, identity-link and completed-activity/demand effects. Contact and opportunity merges are documented as not automatically reversible.
