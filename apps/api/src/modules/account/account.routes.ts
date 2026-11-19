import { eq } from "drizzle-orm";
import { users } from "@scalyns/db";
import { z } from "zod";

import { requireAuth } from "../../shared/http/middleware.js";
import { badRequest } from "../../shared/http/errors.js";
import { readJson, type Router } from "../../shared/http/router.js";

const preferencesSchema = z.object({
  theme: z.enum(["light", "dark", "system"]).optional(),
  locale: z.enum(["en", "pt-BR"]).optional(),
}).strict();

async function readPreferences(database: Parameters<typeof requireAuth>[0]["db"], userId: string) {
  const [row] = await database.select({ theme: users.theme, locale: users.locale }).from(users).where(eq(users.id, userId)).limit(1);
  return { theme: row?.theme ?? null, locale: row?.locale ?? null };
}

export function registerAccountRoutes(router: Router): void {
  router.add("GET", "/account/preferences", async (context) => {
    await requireAuth(context);
    context.response.setHeader("cache-control", "no-store");
    return { preferences: await readPreferences(context.db, context.auth!.user.id) };
  });

  router.add("PATCH", "/account/preferences", async (context) => {
    await requireAuth(context);
    const input = preferencesSchema.parse(await readJson(context.request, 2048));
    if (input.theme === undefined && input.locale === undefined) throw badRequest("preference_required");
    await context.db.update(users).set({ ...(input.theme !== undefined ? { theme: input.theme } : {}), ...(input.locale !== undefined ? { locale: input.locale } : {}), updatedAt: new Date() }).where(eq(users.id, context.auth!.user.id));
    context.response.setHeader("cache-control", "no-store");
    return { preferences: await readPreferences(context.db, context.auth!.user.id) };
  });
}
