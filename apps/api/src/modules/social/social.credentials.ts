import type { ApiEnv } from "../../shared/env.js";
import { badRequest, notFound } from "../../shared/http/errors.js";
import { metaCredentials } from "./providers/meta.provider.js";

export function requireSocialEnabled(env: ApiEnv): void {
  if (!env.socialEnabled) throw notFound("social_disabled");
}

export function requireSocialMeta(env: ApiEnv): {
  appId: string;
  appSecret: string;
  redirectUri: string;
} {
  requireSocialEnabled(env);
  if (!env.socialMetaEnabled) throw badRequest("social_meta_disabled");
  return metaCredentials(env);
}
