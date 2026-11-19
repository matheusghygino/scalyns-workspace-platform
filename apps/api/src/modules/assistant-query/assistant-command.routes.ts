import { isAssistantMcpConfirmedActionName, isAssistantMcpWriteName } from "@scalyns/api-contracts";
import { badRequest, notFound } from "../../shared/http/errors.js";
import { readJson, sendJson, type Router } from "../../shared/http/router.js";
import { isDelegationClient, readOAuthAccessToken } from "../oauth/oauth.provider.js";
import { executeAssistantMcpConfirmedAction, executeAssistantMcpWrite } from "../assistant/assistant-actions.service.js";

export function registerAssistantCommandRoutes(router: Router) {
  router.add("POST", "/assistant-command/:tool", async (context) => {
    const config = context.env.mcpOAuth;
    if (!config) throw notFound();
    context.response.setHeader("cache-control", "no-store");
    const header = context.request.headers.authorization;
    let credentials: Awaited<ReturnType<typeof readOAuthAccessToken>>;
    try {
      if (!header?.startsWith("Bearer ")) throw new Error("missing_token");
      credentials = await readOAuthAccessToken(context.db, context.env, header.slice(7), config.apiResource);
      if (!isDelegationClient(credentials.token.clientId ?? "", config)) throw new Error("invalid_delegate");
    } catch { sendJson(context.response, 401, { error: "invalid_token" }, { "www-authenticate": "Bearer", "cache-control": "no-store" }); return; }
    const tool = context.params.tool!;
    if (!isAssistantMcpWriteName(tool) && !isAssistantMcpConfirmedActionName(tool)) throw badRequest("unknown_tool");
    const { grant, token } = credentials;
    const actor = { userId: grant.userId, workspaceId: grant.workspaceId, membershipId: grant.membershipId, grantId: grant.id, providerGrantId: grant.providerGrantId, origin: "mcp" as const, scopes: [...token.scopes], correlationId: context.response.getHeader("x-request-id")?.toString() };
    const input = await readJson(context.request, 16_384);
    if (isAssistantMcpConfirmedActionName(tool)) return executeAssistantMcpConfirmedAction(context.db, actor, tool, input);
    return executeAssistantMcpWrite(context.db, actor, tool, input);
  });
}
