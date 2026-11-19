import { z } from "zod";
import { conflict, badRequest, notFound } from "../../shared/http/errors.js";
import { requirePermission as requirePlatformPermission } from "../../shared/http/middleware.js";
import type { RequestContext } from "../../shared/http/context.js";
import { readJson, type Router } from "../../shared/http/router.js";
import {
  createConnectorConfig,
  getConnectorConfig,
  initiateOAuth,
  updateConnectorConfig,
} from "../connectors/connector.service.js";
import { testQuoConnector } from "../communications/communication.service.js";
import { testOpenAiConnector } from "../ai/openai.provider.js";
import { testDeepSeekConnector } from "../ai/deepseek.provider.js";
import { testCompatibleConnector } from "../ai/compatible.provider.js";
import { testGeminiConnector } from "../ai/gemini.provider.js";
import { changeIntegrationLifecycle, setIntegrationGrant } from "./integration.lifecycle.js";
import {
  assertAvailableProvider,
  connectionCredentialsPatch,
  getIntegrationDto,
  getIntegrationHub,
  integrationActivity,
} from "./integration.service.js";
import {
  enqueueIntegrationSync,
  integrationRuntimeHistory,
  retryIntegrationJob,
} from "./integration.queue.js";

const idSchema = z.string().uuid();
const credentialsSchema = z.record(z.string().max(16_384));
const versionSchema = z.object({ expectedVersion: z.number().int().positive() }).strict();
const createSchema = z
  .object({
    providerKey: z.string().min(1).max(80),
    label: z.string().trim().min(1).max(120),
    credentials: credentialsSchema.default({}),
    capabilities: z.array(z.string().max(80)).max(30).default([]),
    appKey: z.enum(["crm", "erp"]).default("crm"),
  })
  .strict();
const updateSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    label: z.string().trim().min(1).max(120).optional(),
    credentials: credentialsSchema.optional(),
  })
  .strict();
const grantSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    enabled: z.boolean(),
    capabilities: z.array(z.string().max(80)).max(30),
  })
  .strict();
const syncSchema = z.object({ requestId: z.string().uuid().optional() }).strict();

async function requirePermission(context: RequestContext, permission: string) {
  await requirePlatformPermission(context, permission);
  if (!context.env.integrationHubEnabled) throw notFound("integration_hub_disabled");
}

export function registerIntegrationRoutes(router: Router): void {
  router.add("GET", "/integrations", async (context) => {
    await requirePermission(context, "integrations.read.workspace");
    return {
      ...(await getIntegrationHub(context.db, {
        workspaceId: context.workspace!.id,
        membershipId: context.workspace!.membership.id,
      })),
      runtime: {
        enabled: context.env.integrationRuntimeEnabled,
        providers: ["jobber", "quo", "openai", "deepseek", "groq", "openrouter"],
      },
    };
  });
  router.add("POST", "/integrations/connections", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    const input = createSchema.parse(await readJson(context.request));
    assertAvailableProvider(input.providerKey);
    const connection = await createConnectorConfig(
      context.db,
      {
        connectorKey: input.providerKey,
        label: input.label,
        config: connectionCredentialsPatch(input.providerKey, input.credentials),
      },
      {
        workspaceId: context.workspace!.id,
        membershipId: context.workspace!.membership.id,
        userId: context.auth!.user.id,
      },
      { capabilities: input.capabilities, consumerApp: input.appKey, secretsEncryptionKey: context.env.secretsEncryptionKey },
    );
    return {
      connection: await getIntegrationDto(context.db, context.workspace!.id, connection.id),
    };
  });
  router.add("PATCH", "/integrations/connections/:id", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    const id = idSchema.parse(context.params.id);
    const input = updateSchema.parse(await readJson(context.request));
    const current = await getConnectorConfig(context.db, context.workspace!.id, id);
    if (current.version !== input.expectedVersion) throw conflict("integration_changed");
    await updateConnectorConfig(
      context.db,
      id,
      {
        label: input.label,
        config: input.credentials
          ? connectionCredentialsPatch(current.connectorKey, input.credentials)
          : undefined,
        expectedVersion: input.expectedVersion,
      },
      {
        workspaceId: context.workspace!.id,
        membershipId: context.workspace!.membership.id,
        userId: context.auth!.user.id,
        secretsEncryptionKey: context.env.secretsEncryptionKey,
      },
    );
    return { connection: await getIntegrationDto(context.db, context.workspace!.id, id) };
  });
  for (const action of ["pause", "resume", "disconnect"] as const)
    router.add("POST", `/integrations/connections/:id/${action}`, async (context) => {
      await requirePermission(context, "integrations.manage.workspace");
      const id = idSchema.parse(context.params.id);
      const { expectedVersion } = versionSchema.parse(await readJson(context.request));
      await changeIntegrationLifecycle(
        context.db,
        id,
        action,
        {
          workspaceId: context.workspace!.id,
          membershipId: context.workspace!.membership.id,
          userId: context.auth!.user.id,
        },
        expectedVersion,
      );
      return { connection: await getIntegrationDto(context.db, context.workspace!.id, id) };
    });
  router.add("PATCH", "/integrations/connections/:id/grants/:appKey", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    const id = idSchema.parse(context.params.id);
    const input = grantSchema.parse(await readJson(context.request));
    await setIntegrationGrant(
      context.db,
      id,
      { ...input, appKey: context.params.appKey! },
      {
        workspaceId: context.workspace!.id,
        membershipId: context.workspace!.membership.id,
        userId: context.auth!.user.id,
      },
    );
    return { connection: await getIntegrationDto(context.db, context.workspace!.id, id) };
  });
  router.add("POST", "/integrations/connections/:id/oauth", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    const { returnApp } = z
      .object({ returnApp: z.enum(["crm", "erp", "workspace"]).default("workspace") })
      .strict()
      .parse(await readJson(context.request));
    if (
      returnApp === "workspace" &&
      context.env.nodeEnv === "production" &&
      !context.env.workspacePublicUrl
    )
      throw badRequest("integration_workspace_url_required");
    if (returnApp === "crm" && context.env.nodeEnv === "production" && !context.env.crmPublicUrl) throw badRequest("integration_crm_url_required");
    if (returnApp === "erp" && context.env.nodeEnv === "production" && !context.env.erpPublicUrl) throw badRequest("integration_erp_url_required");
    const id = idSchema.parse(context.params.id);
    return initiateOAuth(
      context.db,
      { connectorConfigId: id, returnApp },
      {
        workspaceId: context.workspace!.id,
        membershipId: context.workspace!.membership.id,
        sessionId: context.auth!.sessionId,
      },
      context.env,
    );
  });
  router.add("POST", "/integrations/connections/:id/test", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    const id = idSchema.parse(context.params.id);
    const connection = await getConnectorConfig(context.db, context.workspace!.id, id);
    if (!["quo", "openai", "deepseek", "groq", "openrouter", "gemini"].includes(connection.connectorKey))
      throw badRequest("integration_test_unavailable");
    if (connection.connectorKey === "gemini")
      await testGeminiConnector(context.db, id, { workspaceId: context.workspace!.id, secretsEncryptionKey: context.env.secretsEncryptionKey });
    else if (connection.connectorKey === "groq" || connection.connectorKey === "openrouter")
      await testCompatibleConnector(context.db, id, connection.connectorKey, {
        workspaceId: context.workspace!.id,
        secretsEncryptionKey: context.env.secretsEncryptionKey,
        membershipId: context.workspace!.membership.id,
        userId: context.auth!.user.id,
      });
    else {
      const test =
        connection.connectorKey === "openai"
          ? testOpenAiConnector
          : connection.connectorKey === "deepseek"
            ? testDeepSeekConnector
            : testQuoConnector;
      await test(context.db, id, {
        ...{ logger: context.logger, correlationId: String(context.response.getHeader("x-request-id")) },
        workspaceId: context.workspace!.id,
        secretsEncryptionKey: context.env.secretsEncryptionKey,
        membershipId: context.workspace!.membership.id,
        userId: context.auth!.user.id,
      });
    }
    return { connection: await getIntegrationDto(context.db, context.workspace!.id, id) };
  });
  router.add("GET", "/integrations/connections/:id/activity", async (context) => {
    await requirePermission(context, "integrations.read.workspace");
    return {
      activity: await integrationActivity(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
      ),
    };
  });
  router.add("POST", "/integrations/connections/:id/sync", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    if (!context.env.integrationRuntimeEnabled) throw badRequest("integration_runtime_disabled");
    const input = syncSchema.parse(await readJson(context.request));
    const result = await enqueueIntegrationSync(
      context.db,
      idSchema.parse(context.params.id),
      {
        workspaceId: context.workspace!.id,
        membershipId: context.workspace!.membership.id,
        userId: context.auth!.user.id,
      },
      { ...input, trigger: "manual" },
    );
    return {
      queued: true,
      jobId: result.job.id,
      state: result.job.state,
      correlationId: result.job.correlationId,
      coalesced: result.coalesced,
    };
  });
  router.add("GET", "/integrations/connections/:id/runtime", async (context) => {
    await requirePermission(context, "integrations.read.workspace");
    return integrationRuntimeHistory(
      context.db,
      context.workspace!.id,
      idSchema.parse(context.params.id),
    );
  });
  router.add("POST", "/integrations/jobs/:id/retry", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    if (!context.env.integrationRuntimeEnabled) throw badRequest("integration_runtime_disabled");
    const input = versionSchema.parse(await readJson(context.request));
    await retryIntegrationJob(
      context.db,
      context.workspace!.id,
      idSchema.parse(context.params.id),
      input.expectedVersion,
      {
        workspaceId: context.workspace!.id,
        membershipId: context.workspace!.membership.id,
        userId: context.auth!.user.id,
      },
    );
    return { queued: true };
  });
}
