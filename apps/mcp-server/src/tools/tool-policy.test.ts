import assert from "node:assert/strict";
import test from "node:test";
import { mcpToolDescriptors } from "./tool-registry.js";
import { isToolAllowed } from "../transport/http-handler.js";

test("MCP tool allowlists hide tools whose scopes are not granted", () => {
  const readCrm = ["workspace.memberships.read", "crm.contacts.read", "crm.leads.read", "crm.pipelines.read", "crm.activities.read"];
  const visible = mcpToolDescriptors.filter((tool) => isToolAllowed(tool, readCrm));
  assert.deepEqual(visible.map((tool) => tool.name), ["workspace_list_accessible", "workspace_get_runtime_diagnostics", "crm_search_contacts", "crm_get_contact", "crm_list_organizations", "crm_list_pipelines", "crm_list_leads", "crm_get_lead", "crm_preview_lead_archive_batch", "crm_get_pipeline_summary", "crm_list_activities", "crm_get_activity", "crm_get_reconciliation_overview", "crm_get_reconciliation_config", "crm_list_reconciliation_cases", "crm_get_reconciliation_case", "crm_list_reconciliation_duplicates", "crm_list_reconciliation_logs", "crm_get_contact_operational_timeline", "crm_get_reconciliation_scan", "crm_list_reconciliation_scan_runs", "crm_list_reconciliation_changes", "crm_list_reconciliation_review", "crm_preview_reconciliation_batch", "crm_list_work_requests", "crm_get_work_request"]);
  assert.equal(isToolAllowed(mcpToolDescriptors.find((tool) => tool.name === "crm_add_lead_note")!, readCrm), false);
  assert.equal(isToolAllowed(mcpToolDescriptors.find((tool) => tool.name === "erp_list_documents")!, readCrm), false);
  assert.equal(isToolAllowed(mcpToolDescriptors.find((tool) => tool.name === "erp_list_documents")!, [...readCrm, "erp.quotes.read"]), true);
  const withReconciliation: string[] = mcpToolDescriptors.filter((tool) => isToolAllowed(tool, [...readCrm, "crm.reconciliation.read"])).map((tool) => String(tool.name));
  for (const name of ["crm_get_reconciliation_overview", "crm_get_reconciliation_config", "crm_list_reconciliation_cases", "crm_get_reconciliation_case", "crm_list_reconciliation_duplicates", "crm_list_reconciliation_logs", "crm_get_contact_operational_timeline"]) assert.ok(withReconciliation.includes(name), name);
  assert.equal(isToolAllowed(mcpToolDescriptors.find((tool) => tool.name === "crm_prepare_reconciliation_case_apply")!, readCrm), false);
  assert.equal(isToolAllowed(mcpToolDescriptors.find((tool) => tool.name === "crm_prepare_reconciliation_case_apply")!, [...readCrm, "crm.actions.write"]), true);
  assert.equal(isToolAllowed(mcpToolDescriptors[0]!, undefined), true);
});
