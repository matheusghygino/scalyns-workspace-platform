import { createHash } from "node:crypto";
import { assistantContractDescriptor, assistantContractVersion } from "@scalyns/api-contracts";

const version = process.env.APP_VERSION?.trim() || "1.17.0-rc.6";
const commit = process.env.GIT_SHA?.trim() || "unknown";
const buildTime = process.env.BUILD_TIME?.trim() || null;
const catalogHash = createHash("sha256").update(JSON.stringify(assistantContractDescriptor)).digest("hex");

export const apiRuntimeInfo = {
  service: "scalyns-api",
  version,
  commit,
  buildTime,
  contractVersion: assistantContractVersion,
  catalogHash,
} as const;

export function assistantContractResponse() {
  return {
    ...apiRuntimeInfo,
    catalog: {
      tools: assistantContractDescriptor.tools.length,
      directWrites: assistantContractDescriptor.directWrites.length,
      confirmedActions: assistantContractDescriptor.confirmedActions.length,
      commands: assistantContractDescriptor.commands.length,
    },
    toolNames: assistantContractDescriptor.tools,
  };
}
