import { and, asc, count, eq, isNull } from "drizzle-orm";
import { organizations, socialAccounts, socialClients, type db } from "@scalyns/db";

import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import type { SocialActor } from "./social.types.js";

export interface SocialClientInput {
  name?: string;
  organizationId?: string | null;
  timezone?: string;
  color?: string | null;
}

function assertTimezone(timezone: string | undefined): string | undefined {
  if (!timezone) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
    return timezone;
  } catch {
    throw badRequest("social_timezone_invalid");
  }
}

async function organizationName(database: typeof db, workspaceId: string, organizationId: string) {
  const [organization] = await database
    .select({ id: organizations.id, name: organizations.name })
    .from(organizations)
    .where(
      and(
        eq(organizations.id, organizationId),
        eq(organizations.workspaceId, workspaceId),
        isNull(organizations.archivedAt),
      ),
    )
    .limit(1);
  if (!organization) throw badRequest("social_organization_not_found");
  return organization;
}

export async function listSocialClients(database: typeof db, workspaceId: string) {
  const rows = await database
    .select({
      accountCount: count(socialAccounts.id),
      color: socialClients.color,
      createdAt: socialClients.createdAt,
      id: socialClients.id,
      name: socialClients.name,
      organizationId: socialClients.organizationId,
      organizationName: organizations.name,
      status: socialClients.status,
      timezone: socialClients.timezone,
    })
    .from(socialClients)
    .leftJoin(organizations, eq(organizations.id, socialClients.organizationId))
    .leftJoin(
      socialAccounts,
      and(eq(socialAccounts.socialClientId, socialClients.id), isNull(socialAccounts.archivedAt)),
    )
    .where(and(eq(socialClients.workspaceId, workspaceId), isNull(socialClients.archivedAt)))
    .groupBy(socialClients.id, organizations.name)
    .orderBy(asc(socialClients.name));
  return rows.map((row) => ({
    accountCount: Number(row.accountCount),
    color: row.color,
    createdAt: row.createdAt,
    id: row.id,
    name: row.name,
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    status: row.status,
    timezone: row.timezone,
  }));
}

export async function createSocialClient(
  database: typeof db,
  input: SocialClientInput,
  actor: SocialActor,
) {
  const timezone = assertTimezone(input.timezone) ?? "UTC";
  let name = input.name?.trim();
  if (input.organizationId) {
    const organization = await organizationName(database, actor.workspaceId, input.organizationId);
    name = name || organization.name;
  }
  if (!name) throw badRequest("social_client_name_required");
  if (input.organizationId) {
    const [existing] = await database
      .select({ id: socialClients.id })
      .from(socialClients)
      .where(
        and(
          eq(socialClients.workspaceId, actor.workspaceId),
          eq(socialClients.organizationId, input.organizationId),
        ),
      )
      .limit(1);
    if (existing) throw conflict("social_client_organization_already_linked");
  }
  const [client] = await database
    .insert(socialClients)
    .values({
      color: input.color ?? null,
      createdByMembershipId: actor.membershipId,
      name,
      organizationId: input.organizationId ?? null,
      timezone,
      workspaceId: actor.workspaceId,
    })
    .returning();
  await createAuditLog(database, {
    action: "social.client.created",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { organizationId: input.organizationId ?? null, timezone },
    resourceId: client!.id,
    resourceType: "social_client",
    workspaceId: actor.workspaceId,
  });
  return client!;
}

export async function updateSocialClient(
  database: typeof db,
  id: string,
  input: SocialClientInput & { archived?: boolean },
  actor: SocialActor,
) {
  const [current] = await database
    .select()
    .from(socialClients)
    .where(
      and(
        eq(socialClients.id, id),
        eq(socialClients.workspaceId, actor.workspaceId),
        isNull(socialClients.archivedAt),
      ),
    )
    .limit(1);
  if (!current) throw notFound("social_client_not_found");
  if (input.archived) {
    const [active] = await database
      .select({ value: count() })
      .from(socialAccounts)
      .where(and(eq(socialAccounts.socialClientId, id), isNull(socialAccounts.archivedAt)));
    if (Number(active?.value ?? 0) > 0) throw conflict("social_client_has_accounts");
  }
  let nextOrganizationId = current.organizationId;
  let nextName = input.name?.trim() || current.name;
  if (input.organizationId !== undefined) {
    if (input.organizationId) {
      const organization = await organizationName(
        database,
        actor.workspaceId,
        input.organizationId,
      );
      nextOrganizationId = organization.id;
      if (!input.name) nextName = organization.name;
      const [existing] = await database
        .select({ id: socialClients.id })
        .from(socialClients)
        .where(
          and(
            eq(socialClients.workspaceId, actor.workspaceId),
            eq(socialClients.organizationId, input.organizationId),
          ),
        )
        .limit(1);
      if (existing && existing.id !== id)
        throw conflict("social_client_organization_already_linked");
    } else {
      nextOrganizationId = null;
    }
  }
  const [updated] = await database
    .update(socialClients)
    .set({
      archivedAt: input.archived ? new Date() : current.archivedAt,
      color: input.color === undefined ? current.color : input.color,
      name: nextName,
      organizationId: nextOrganizationId,
      status: input.archived ? "archived" : current.status,
      timezone: assertTimezone(input.timezone) ?? current.timezone,
      updatedAt: new Date(),
    })
    .where(and(eq(socialClients.id, id), eq(socialClients.workspaceId, actor.workspaceId)))
    .returning();
  await createAuditLog(database, {
    action: input.archived ? "social.client.archived" : "social.client.updated",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { organizationId: nextOrganizationId, timezone: input.timezone ?? current.timezone },
    resourceId: id,
    resourceType: "social_client",
    workspaceId: actor.workspaceId,
  });
  return updated!;
}

export async function getSocialClient(database: typeof db, workspaceId: string, id: string) {
  const [client] = await database
    .select()
    .from(socialClients)
    .where(
      and(
        eq(socialClients.id, id),
        eq(socialClients.workspaceId, workspaceId),
        isNull(socialClients.archivedAt),
      ),
    )
    .limit(1);
  if (!client) throw notFound("social_client_not_found");
  return client;
}
