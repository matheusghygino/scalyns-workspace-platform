import { and, asc, eq, gt, sql } from "drizzle-orm";
import { connectorConfigs, oauthTokens, type db } from "@scalyns/db";
import { encryptSecret } from "../../shared/crypto/secrets.js";
import { encryptStoredIntegrationConfig, hasUnencryptedIntegrationSecrets } from "./integration.credentials.js";

/** Explicit operational backfill. Default is dry-run; it never logs or returns credentials. */
export async function backfillIntegrationSecrets(database: typeof db, options: { apply?: boolean; key?: string } = {}) {
  if (options.apply && !options.key) throw new Error("secrets_encryption_key_required");
  const result = { mode: options.apply ? "apply" : "dry-run", configurationsScanned: 0, configurationsNeedingEncryption: 0, tokensScanned: 0, tokensNeedingEncryption: 0 };
  let after: string | undefined;
  for (;;) {
    const rows = await database.select().from(connectorConfigs).where(after ? gt(connectorConfigs.id, after) : undefined).orderBy(asc(connectorConfigs.id)).limit(100);
    if (!rows.length) break;
    for (const row of rows) {
      result.configurationsScanned++;
      if (!hasUnencryptedIntegrationSecrets(row.config)) continue;
      result.configurationsNeedingEncryption++;
      if (options.apply) await database.transaction(async (tx) => {
        const [current] = await tx.select().from(connectorConfigs).where(eq(connectorConfigs.id, row.id)).for("update");
        if (!current || !hasUnencryptedIntegrationSecrets(current.config)) return;
        await tx.update(connectorConfigs).set({ config: encryptStoredIntegrationConfig(current.config, options.key!), version: sql`${connectorConfigs.version} + 1`, updatedAt: new Date() }).where(and(eq(connectorConfigs.id, current.id), eq(connectorConfigs.workspaceId, current.workspaceId)));
      });
    }
    after = rows.at(-1)!.id;
  }
  after = undefined;
  const plain = (value: string | null) => Boolean(value && !value.startsWith("enc:v1:"));
  for (;;) {
    const rows = await database.select().from(oauthTokens).where(after ? gt(oauthTokens.id, after) : undefined).orderBy(asc(oauthTokens.id)).limit(100);
    if (!rows.length) break;
    for (const row of rows) {
      result.tokensScanned++;
      if (!plain(row.accessToken) && !plain(row.refreshToken)) continue;
      result.tokensNeedingEncryption++;
      if (options.apply) await database.transaction(async (tx) => {
        const [current] = await tx.select().from(oauthTokens).where(eq(oauthTokens.id, row.id)).for("update");
        if (!current) return;
        await tx.update(oauthTokens).set({ accessToken: encryptSecret(current.accessToken, options.key)!, refreshToken: encryptSecret(current.refreshToken, options.key) ?? null, updatedAt: new Date() }).where(eq(oauthTokens.id, current.id));
      });
    }
    after = rows.at(-1)!.id;
  }
  return result;
}
