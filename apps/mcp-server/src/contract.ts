import { createHash } from "node:crypto";
import { assistantContractDescriptor, assistantContractVersion } from "@scalyns/api-contracts";

export const mcpServerVersion = "0.6.2";
const catalogHash = createHash("sha256").update(JSON.stringify(assistantContractDescriptor)).digest("hex");

export const mcpContractInfo = {
  service: "scalyns-mcp",
  version: mcpServerVersion,
  contractVersion: assistantContractVersion,
  catalogHash,
  catalog: {
    tools: assistantContractDescriptor.tools.length,
    directWrites: assistantContractDescriptor.directWrites.length,
    confirmedActions: assistantContractDescriptor.confirmedActions.length,
    commands: assistantContractDescriptor.commands.length,
  },
} as const;

export interface ApiContractCheck {
  compatible: boolean;
  apiReachable: boolean;
  apiVersion?: string;
  apiContractVersion?: string;
  apiCatalogHash?: string;
  reason?: string;
}

export function contractCheckFromPayload(payload: unknown): ApiContractCheck {
  if (!payload || typeof payload !== "object") return { compatible: false, apiReachable: false, reason: "api_contract_invalid" };
  const value = payload as Record<string, unknown>;
  const tools = Array.isArray(value.toolNames) ? value.toolNames.filter((name): name is string => typeof name === "string").sort() : [];
  const expected = [...assistantContractDescriptor.tools].sort();
  const sameTools = tools.length === expected.length && tools.every((name, index) => name === expected[index]);
  const compatible = value.contractVersion === assistantContractVersion && value.catalogHash === catalogHash && sameTools;
  return {
    compatible,
    apiReachable: true,
    apiVersion: typeof value.version === "string" ? value.version : undefined,
    apiContractVersion: typeof value.contractVersion === "string" ? value.contractVersion : undefined,
    apiCatalogHash: typeof value.catalogHash === "string" ? value.catalogHash : undefined,
    reason: compatible ? undefined : "api_contract_mismatch",
  };
}
