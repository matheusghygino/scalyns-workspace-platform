import { assistantMcpConfirmedActionInput, assistantMcpConfirmedActionNames, assistantMcpConfirmedActionScopes, assistantMcpConfirmedActions, assistantMcpWriteInput, assistantMcpWriteNames, assistantMcpWriteScopes, assistantMcpWrites, assistantToolNames, assistantTools, requiredAssistantScopes, type AssistantMcpCommandName, type AssistantToolName } from "@scalyns/api-contracts";
import type { WorkspaceApiAdapter } from "../adapters/workspace-api-adapter.js";
import type { McpAuthInfo, McpExecutionContext } from "../context/mcp-context.js";
import { McpToolInputError, RemoteApiError } from "../security/remote-errors.js";

export type McpToolName = AssistantToolName | AssistantMcpCommandName;
type ToolInputSchema = (typeof assistantTools)[AssistantToolName]["input"] | ReturnType<typeof assistantMcpWriteInput> | ReturnType<typeof assistantMcpConfirmedActionInput>;
export interface McpToolDescriptor {
  name: McpToolName;
  kind: "read" | "write";
  app: "crm" | "erp" | null;
  description: string;
  inputSchema: ToolInputSchema;
  scopes: readonly string[];
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  requiredScopes: (input: unknown) => readonly string[];
}

const readTools: McpToolDescriptor[] = assistantToolNames.map((name) => {
  const definition = assistantTools[name];
  return {
    name,
    kind: "read",
    app: definition.app,
    description: definition.description,
    inputSchema: definition.input,
    scopes: definition.scopes,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    requiredScopes: (input) => requiredAssistantScopes(name, input),
  };
});
const writeTools: McpToolDescriptor[] = assistantMcpWriteNames.map((name) => {
  const definition = assistantMcpWrites[name];
  const scopes = assistantMcpWriteScopes(name);
  return {
    name,
    kind: "write",
    app: name.startsWith("crm_") ? "crm" : "erp",
    description: definition.description,
    inputSchema: assistantMcpWriteInput(name),
    scopes,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: definition.idempotent, openWorldHint: false },
    requiredScopes: () => scopes,
  };
});
const confirmedActionTools: McpToolDescriptor[] = assistantMcpConfirmedActionNames.map((name) => {
  const definition = assistantMcpConfirmedActions[name];
  const scopes = assistantMcpConfirmedActionScopes(name);
  return {
    name,
    kind: "write",
    app: "crm",
    description: definition.description,
    inputSchema: assistantMcpConfirmedActionInput(name),
    scopes,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: name !== "crm_prepare_confirmed_action", openWorldHint: false },
    requiredScopes: () => scopes,
  };
});
export const mcpToolDescriptors: readonly McpToolDescriptor[] = [...readTools, ...writeTools, ...confirmedActionTools];

export class McpToolRegistry {
  constructor(private readonly api: WorkspaceApiAdapter) {}

  get tools(): readonly McpToolDescriptor[] { return mcpToolDescriptors; }

  find(name: string): McpToolDescriptor | undefined {
    return mcpToolDescriptors.find((tool) => tool.name === name);
  }

  async execute(tool: McpToolDescriptor, rawInput: unknown, auth: McpAuthInfo, context: McpExecutionContext, signal?: AbortSignal) {
    const parsed = tool.inputSchema.safeParse(rawInput);
    if (!parsed.success) throw new McpToolInputError(parsed.error.issues.slice(0, 20).map((issue) => ({
      path: issue.path.map((part) => String(part)).join(".") || "input",
      code: issue.code,
      message: issue.message.slice(0, 300),
    })));
    const required = tool.requiredScopes(parsed.data);
    if (required.some((scope) => !auth.scopes.includes(scope))) throw new RemoteApiError(403, "permission_denied");
    if (tool.kind === "read") return this.api.query(tool.name as AssistantToolName, parsed.data, auth, context, signal);
    return this.api.command(tool.name as AssistantMcpCommandName, parsed.data, auth, context, signal);
  }
}
