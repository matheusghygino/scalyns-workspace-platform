import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, sendJson, type Router } from "../../shared/http/router.js";
import { connectorRegistry } from "./connector.registry.js";
import { syncConnector } from "./connector.sync.js";
import {
  createConnectorConfig, deleteConnectorConfig, getConnectorConfig, handleOAuthCallback, initiateOAuth, listConnectorConfigs, updateConnectorConfig,
} from "./connector.service.js";
import { createConnectorConfigSchema, oauthInitiateSchema, updateConnectorConfigSchema } from "./connector.validators.js";

export function registerConnectorRoutes(router: Router): void {
  router.add("GET", "/connectors/registry", async () => {
    return { connectors: connectorRegistry };
  });

  router.add("GET", "/connectors/configs", async (context) => {
    await requirePermission(context, "analytics.view.workspace");
    return { configs: await listConnectorConfigs(context.db, context.workspace!.id) };
  });

  router.add("POST", "/connectors/configs", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const input = createConnectorConfigSchema.parse(await readJson(context.request));
    return { config: await createConnectorConfig(context.db, input, { workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/connectors/configs/:id", async (context) => {
    await requirePermission(context, "analytics.view.workspace");
    return { config: await getConnectorConfig(context.db, context.workspace!.id, context.params.id!) };
  });

  router.add("PATCH", "/connectors/configs/:id", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const input = updateConnectorConfigSchema.parse(await readJson(context.request));
    return { config: await updateConnectorConfig(context.db, context.params.id!, input, { workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/connectors/configs/:id", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    await deleteConnectorConfig(context.db, context.params.id!, { workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/connectors/oauth/initiate", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const input = oauthInitiateSchema.parse(await readJson(context.request));
    context.logger.info(`Connector OAuth env status: googleClientId=${context.env.googleClientId ? "set" : "missing"}, googleRedirectUri=${context.env.googleRedirectUri ? "set" : "default"}, metaAppId=${context.env.metaAppId ? "set" : "missing"}`);
    try {
      return await initiateOAuth(context.db, input, { workspaceId: context.workspace!.id }, { googleClientId: context.env.googleClientId, googleRedirectUri: context.env.googleRedirectUri, metaAppId: context.env.metaAppId, metaRedirectUri: context.env.metaRedirectUri });
    } catch (error) {
      context.logger.error("Connector OAuth initiate failed", { connectorConfigId: input.connectorConfigId, error });
      throw error;
    }
  });

  router.add("POST", "/connectors/configs/:id/sync", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    return syncConnector(context.db, context.params.id!, { googleAdsDeveloperToken: context.env.googleAdsDeveloperToken, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/connectors/google/callback", async (context) => {
    const code = context.url.searchParams.get("code");
    const state = context.url.searchParams.get("state");
    if (!code || !state) { sendJson(context.response, 400, { error: "missing_params" }); return; }
    await handleOAuthCallback(context.db, "google", code, state, { googleClientId: context.env.googleClientId, googleClientSecret: context.env.googleClientSecret, googleRedirectUri: context.env.googleRedirectUri });
    context.response.writeHead(302, { location: "http://localhost:3001?connector=connected" });
    context.response.end();
  });

  router.add("GET", "/connectors/meta/callback", async (context) => {
    const code = context.url.searchParams.get("code");
    const state = context.url.searchParams.get("state");
    if (!code || !state) { sendJson(context.response, 400, { error: "missing_params" }); return; }
    await handleOAuthCallback(context.db, "meta", code, state, { metaAppId: context.env.metaAppId, metaAppSecret: context.env.metaAppSecret, metaRedirectUri: context.env.metaRedirectUri });
    context.response.writeHead(302, { location: "http://localhost:3001?connector=connected" });
    context.response.end();
  });
}
