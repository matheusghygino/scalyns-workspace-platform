import { assistantMcpMaxRequestBodyBytes, isAssistantToolName } from "@scalyns/api-contracts";
import { badRequest, notFound } from "../../shared/http/errors.js";
import { readJson, sendJson, type Router } from "../../shared/http/router.js";
import { isDelegationClient, readOAuthAccessToken } from "../oauth/oauth.provider.js";
import { executeAssistantQuery } from "./assistant-query.service.js";

export function registerAssistantQueryRoutes(router: Router) {
  router.add("POST", "/assistant-query/:tool", async (context) => {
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
    const name = context.params.tool!;
    if (!isAssistantToolName(name)) throw badRequest("unknown_tool");
    const { grant, token } = credentials;
    return executeAssistantQuery(context.db, { userId: grant.userId, workspaceId: grant.workspaceId, membershipId: grant.membershipId, grantId: grant.id, providerGrantId: grant.providerGrantId, origin: "mcp", scopes: [...token.scopes], correlationId: context.response.getHeader("x-request-id")?.toString() }, name, await readJson(context.request, assistantMcpMaxRequestBodyBytes));
  });
}
