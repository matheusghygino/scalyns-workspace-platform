import assert from "node:assert/strict";
import test from "node:test";
import { mcpToolDescriptors } from "./tool-registry.js";
import { isToolAllowed } from "../transport/http-handler.js";

test("MCP tool allowlists hide tools whose scopes are not granted", () => {
  const readCrm = ["workspace.memberships.read", "crm.contacts.read", "crm.leads.read", "crm.pipelines.read", "crm.activities.read"];
  const visible = mcpToolDescriptors.filter((tool) => isToolAllowed(tool, readCrm));
  assert.deepEqual(visible.map((tool) => tool.name), ["workspace_list_accessible", "crm_search_contacts", "crm_get_contact", "crm_list_pipelines", "crm_list_leads", "crm_get_lead", "crm_get_pipeline_summary", "crm_list_activities", "crm_get_activity"]);
  assert.equal(isToolAllowed(mcpToolDescriptors.find((tool) => tool.name === "crm_add_lead_note")!, readCrm), false);
  assert.equal(isToolAllowed(mcpToolDescriptors.find((tool) => tool.name === "erp_list_documents")!, readCrm), false);
  assert.equal(isToolAllowed(mcpToolDescriptors.find((tool) => tool.name === "erp_list_documents")!, [...readCrm, "erp.quotes.read"]), true);
  assert.equal(isToolAllowed(mcpToolDescriptors[0]!, undefined), true);
});
