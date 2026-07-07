import { pgEnum } from "drizzle-orm/pg-core";

export const userStatus = pgEnum("user_status", ["active", "disabled", "archived"]);

export const workspaceStatus = pgEnum("workspace_status", ["active", "suspended", "archived"]);

export const membershipStatus = pgEnum("membership_status", ["active", "invited", "disabled", "archived"]);

export const visibilityScope = pgEnum("visibility_scope", ["self", "team", "workspace"]);

export const invitationStatus = pgEnum("invitation_status", ["pending", "accepted", "expired", "revoked"]);
