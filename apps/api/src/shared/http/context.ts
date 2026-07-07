import type { IncomingMessage, ServerResponse } from "node:http";

import type { db } from "@scalyns/db";

import type { ApiEnv } from "../env.js";
import type { Logger } from "../logger.js";

export interface AuthContext {
  currentWorkspaceId: string | null;
  permissions: string[];
  sessionId: string;
  user: { id: string; email: string; name: string; status: string };
}

export interface WorkspaceContext {
  id: string;
  membership: {
    id: string;
    roleId: string;
    visibilityScope: "self" | "team" | "workspace";
  };
  permissions: string[];
}

export interface RequestContext {
  auth?: AuthContext;
  body?: unknown;
  db: typeof db;
  env: ApiEnv;
  logger: Logger;
  params: Record<string, string>;
  request: IncomingMessage;
  response: ServerResponse;
  url: URL;
  workspace?: WorkspaceContext;
}
