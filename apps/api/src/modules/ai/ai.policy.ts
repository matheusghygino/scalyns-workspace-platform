import { and, eq } from "drizzle-orm";
import { aiRules, type db } from "@scalyns/db";
import { badRequest, forbidden, notFound } from "../../shared/http/errors.js";
import { hasPermission, resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";

export type AiActor = { workspaceId: string; membershipId: string; userId: string };
export type AiRuleRecord = typeof aiRules.$inferSelect;
export async function assertAiActor(
  database: typeof db,
  actor: AiActor,
  action: "read" | "run" | "apply",
  admin = false,
) {
  const access = await resolveMembershipPermissions(database, actor.membershipId);
  if (
    !access ||
    access.membership.workspaceId !== actor.workspaceId ||
    access.membership.userId !== actor.userId ||
    !access.appKeys.includes("crm") ||
    !hasPermission(access.permissions, `ai.analyses.${action}`)
  )
    throw forbidden("permission_denied");
  if (admin && !access.isAdmin) throw forbidden("workspace_admin_required");
  return access;
}
export async function findAiRule(database: typeof db, workspaceId: string, id: string) {
  const [rule] = await database
    .select()
    .from(aiRules)
    .where(and(eq(aiRules.workspaceId, workspaceId), eq(aiRules.id, id)))
    .limit(1);
  if (!rule) throw notFound("ai_rule_not_found");
  return rule;
}
export async function aiRuleConnections(
  database: typeof db,
  rule: Pick<AiRuleRecord, "workspaceId" | "connectionId" | "sourceConnectionId" | "enabled">,
  action: "read" | "analyze" | "apply",
) {
  const historical = action === "read";
  const connection = await assertIntegrationUse(
    database,
    rule.workspaceId,
    rule.connectionId,
    `ai.${action}`,
    { historical },
  );
  const source = await assertIntegrationUse(
    database,
    rule.workspaceId,
    rule.sourceConnectionId,
    "communications.read",
    { historical },
  );
  if (
    !["openai", "deepseek", "groq", "openrouter"].includes(connection.connectorKey) ||
    source.connectorKey !== "quo"
  )
    throw badRequest("ai_provider_invalid");
  if (!historical) {
    if (!rule.enabled) throw forbidden("ai_rule_disabled");
    await assertIntegrationUse(
      database,
      rule.workspaceId,
      rule.sourceConnectionId,
      "communications.analyze",
    );
    if (
      !connection.enabled ||
      connection.status !== "connected" ||
      !source.enabled ||
      source.status !== "connected"
    )
      throw forbidden("integration_disconnected");
  }
  return { connection, source };
}
