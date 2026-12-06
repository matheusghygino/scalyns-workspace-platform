# MCP coverage matrix

This matrix reflects the contracts in `packages/api-contracts/src/assistant.ts` and `assistant-actions.ts`, the MCP registry in `apps/mcp-server/src/tools/tool-registry.ts`, and the API handlers under `apps/api/src/modules/assistant-query` and `apps/api/src/modules/assistant`. Edupop is not part of Scalyns and is not included.

Status legend:

- **read**: exposed as an MCP read tool.
- **direct**: exposed as a low-risk direct write with a durable receipt.
- **confirmed**: exposed through the prepare/get/apply/discard lifecycle. Batch apply is supported for CRM core actions.
- **API only**: the domain API exists but is not exposed through MCP.
- **absent**: no suitable domain API was found.

## Platform

| Module | Operation | API exists | MCP tool | Status |
|---|---|---|---|---|
| Workspaces | List workspaces accessible to the user | Yes | `workspace_list_accessible` | read |
| Workspaces | Create/rename/archive workspace | Yes | None | API only |
| Workspaces | Switch current workspace | Yes | None; the connection workspace is bound at consent | API only |
| Members | List/invite/revoke members | Yes | None | API only |
| Roles and permissions | Assign roles, inspect permissions | Yes | None | API only |
| Invitations | List/resend/revoke invitations | Yes | None | API only |
| Apps | Enable/disable CRM/ERP for the workspace | Yes | None | API only |
| Connections | List/revoke account connections | Yes | None | API only |
| Configuration | Workspace settings and feature flags | Yes | None | API only |
| Diagnostics | API/MCP versions, contract compatibility and worker heartbeat | Yes | `workspace_get_runtime_diagnostics` | read |

Platform administrative writes are intentionally not exposed until a dedicated scoped command contract and confirmation policy are implemented. The MCP must not bypass the same RBAC checks used by the UI.

## CRM

| Module | Operation | API exists | MCP tool | Status |
|---|---|---|---|---|
| Contacts | Search, create, update contacts | Yes | `crm_search_contacts`, `crm_get_contact`; confirmed prepare tools | read + confirmed |
| Organizations | List/search organizations | Yes | `crm_list_organizations` | read |
| Organizations | Create/update/archive organization | Yes | None | API only |
| Contacts | Duplicate detection and association to organizations | Yes | `crm_list_reconciliation_duplicates`; reviewed merge through confirmed reconciliation | read + confirmed |
| Pipelines | List pipelines/stages | Yes | `crm_list_pipelines` | read |
| Pipelines | Create/update/archive pipeline and stages | Yes | Confirmed prepare tools | confirmed |
| Cards | List/get opportunities | Yes | `crm_list_leads`, `crm_get_lead` | read |
| Cards | Create card | Yes | Confirmed prepare tool | confirmed |
| Cards | Update allowlisted fields | Yes | `crm_update_lead` | direct |
| Cards | Move between stages/pipelines | Yes | Confirmed prepare tool and automation `move_stage` | confirmed |
| Cards | Assign owner | Yes | Confirmed lead update where permitted | confirmed |
| Cards | Reversible archive/restore card | Yes | `crm_preview_lead_archive_batch`, `crm_prepare_lead_archive`, `crm_prepare_lead_restore`, `crm_prepare_lead_archive_batch` + `crm_apply_confirmed_action` | confirmed |
| Activities | List/get activities | Yes | `crm_list_activities`, `crm_get_activity` | read |
| Activities | Create/update/complete/cancel/archive | Yes | `crm_create_activity`; confirmed update/complete/cancel/archive | direct + confirmed |
| Operational demands | List/get work requests | Yes | `crm_list_work_requests`, `crm_get_work_request` | read |
| Notes/history | Add note and read lead history | Yes | `crm_add_lead_note`; lead history remains bounded/omitted | direct |
| Communications | Quo conversation evidence | Yes | `crm_get_quo_conversation_evidence` | read |
| Communications | Inbox search, send, sync, link | Yes | None | API only |
| Automations | List/get/options | Yes | `crm_list_automations`, `crm_get_automation`, `crm_get_automation_options` | read |
| Automations | Recent runs and failures | Yes | `crm_list_automation_runs` | read |
| Automations | Create/update/activate/pause/archive | Yes | Draft direct write plus confirmed lifecycle | direct + confirmed |
| Automations | Run/simulate manually | Yes | None | API only |
| Email campaigns | List/get/estimate | Yes | `crm_list_email_campaigns`, `crm_get_email_campaign`, `crm_estimate_email_campaign` | read |
| Email campaigns | Create/update/cancel/send/test/retry | Yes | Confirmed draft/update/cancel; send/test/retry absent | confirmed partial |
| SMS campaigns | List/get/estimate | Yes | `crm_list_sms_campaigns`, `crm_get_sms_campaign`, `crm_estimate_sms_campaign` | read |
| SMS campaigns | Create/update/cancel/send/test/retry | Yes | Confirmed draft/update/cancel; send/test/retry absent | confirmed partial |
| Marketing sequences | List/get/metrics/eligibility preview | Yes | Four corresponding read tools | read |
| Marketing sequences | Create/update/activate/pause/archive, enroll/cancel | Yes | Confirmed prepare tools | confirmed |
| Reports/KPIs | Pipeline summary | Yes | `crm_get_pipeline_summary` | read |
| Reports/KPIs | Dashboards, analytics, exports | Yes | None | API only |
| Integrations | Inspect/manage integration hub | Yes | None | API only |
| Imports/exports | Bulk import/export | Yes | None | API only |
| Reconciliation | Overview, configuration, cases, duplicates, logs, review queue | Yes | `crm_get_reconciliation_overview`, `crm_get_reconciliation_config`, `crm_list_reconciliation_cases`, `crm_get_reconciliation_case`, `crm_list_reconciliation_duplicates`, `crm_list_reconciliation_logs`, `crm_list_reconciliation_review` | read |
| Reconciliation | Unified contact operational timeline | Yes | `crm_get_contact_operational_timeline` | read |
| Reconciliation | Full/incremental scan and scan history | Yes | `crm_start_reconciliation_scan`, `crm_get_reconciliation_scan`, `crm_list_reconciliation_scan_runs` | direct + read |
| Reconciliation | Batch preview and applied-change history | Yes | `crm_preview_reconciliation_batch`, `crm_list_reconciliation_changes` | read |
| Reconciliation | Apply, dismiss or contact-only reclassify reviewed cases | Yes | `crm_prepare_reconciliation_case_apply`, `crm_prepare_reconciliation_case_dismiss`, `crm_prepare_reconciliation_contact_only_reclassify`, `crm_prepare_reconciliation_apply_eligible` + `crm_apply_confirmed_action` | confirmed |
| Reconciliation | Configure mode, timezone and rules | Yes | `crm_prepare_reconciliation_config_update` + `crm_apply_confirmed_action` | confirmed |
| Reconciliation | Revert technically reversible changes | Yes | `crm_prepare_reconciliation_effect_revert` + `crm_apply_confirmed_action` | confirmed |
| Reconciliation | Observe/assisted/controlled automatic modes and safe-rule execution | Yes | Config and eligible application exposed through MCP | read + confirmed |
| Reconciliation | Jobber quotes, clients, jobs, visits and invoices ingested | Yes | Evidence appears in cases and timeline | read/API |
| Reconciliation | Quo conversation intake and Slack durable webhook intake | Yes | Persisted by the engine; no raw payload exposure | API only |
| Actions | Receipt lookup after timeout | Yes | `crm_get_confirmed_action` | read |

## ERP

| Module | Operation | API exists | MCP tool | Status |
|---|---|---|---|---|
| Customers | Search | Yes | `erp_search_customers` | read |
| Customers | Create/update/archive | Yes | None | API only |
| Vendors | Search | Yes | `erp_search_vendors` | read |
| Vendors | Create/update/archive | Yes | None | API only |
| Products/services | Search | Yes | `erp_search_items` | read |
| Products/services | Create/update/archive/categories | Yes | None | API only |
| Inventory | List valuation/risk | Yes | `erp_list_inventory` | read |
| Inventory | Movements/adjustments | Yes | None | API only |
| Quotes | List/get | Yes | `erp_list_documents`, `erp_get_document` | read |
| Quotes | Create draft | Yes | `erp_create_quote_draft` | direct |
| Quotes | Send/accept/reject/convert | Yes | None | API only |
| Orders | List/get | Yes | `erp_list_documents`, `erp_get_document` | read |
| Orders | Create draft | Yes | `erp_create_order_draft` | direct |
| Orders | Confirm/fulfil/cancel | Yes | None | API only |
| Invoices | List/get | Yes | `erp_list_documents`, `erp_get_document` | read |
| Invoices | Create draft | Yes | `erp_create_invoice_draft` | direct |
| Invoices | Issue/void/payment | Yes | None | API only |
| Expenses | List/get | Yes | `erp_list_documents`, `erp_get_document` | read |
| Expenses | Create draft | Yes | `erp_create_expense_draft` | direct |
| Expenses | Pay/cancel | Yes | None | API only |
| Financial | Summary and evidence records | Yes | `erp_get_financial_summary`, `erp_list_financial_records` | read |
| Financial | Detailed reports/exports | Yes | None | API only |
| Settings/approvals | ERP configuration and approvals | Yes | None | API only |

ERP financial posting, payment, cancellation, approval and inventory movement remain outside MCP until an ERP confirmed-action lifecycle is implemented and tested. Direct ERP tools create drafts only.

## Safety model

- Reads are actor-scoped and revalidate grant, workspace, membership, app, role, native permission and record visibility.
- Direct writes are actor-scoped, recorded as receipts and idempotent for retries.
- Confirmed writes require a persisted preview, exact version, explicit confirmation and idempotency key. CRM batch apply returns a per-item result.
- For compatibility with existing ChatGPT connections, reconciliation reads use `crm.leads.read`/`crm.contacts.read` and writes use `crm.actions.write`. Native `reconciliation.read.workspace`, `reconciliation.manage.workspace`, `reconciliation.apply.workspace` and underlying resource permissions remain mandatory.
- No tool accepts `workspaceId` as a routing argument; the workspace comes from the authorized connection.
- A request that returns `assistant_action_in_progress` must not be retried with a new key. Use `crm_get_confirmed_action` with the returned `actionId` to inspect the receipt.
- Archival is reversible and preserves commercial status. Customers and opportunities with a scheduled service are blocked.
- Batch maintenance requires explicit IDs, dry-run preview, a reason and returns per-record results.
- MCP input errors include `tool`, `requestId` and safe `details`; an API that does not recognize a newly published tool returns `unsupported_tool`, never a generic `invalid_tool_input`.
- `/assistant-contract` and `/ready` compare versions and catalog hashes so a MCP/API image skew is visible before a write is attempted.
