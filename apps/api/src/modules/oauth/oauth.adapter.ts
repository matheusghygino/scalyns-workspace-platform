import { and, eq, gt, isNull } from "drizzle-orm";
import { oauthArtifacts, workspaceOauthGrants, type db } from "@scalyns/db";
import { errors, type Adapter, type AdapterConstructor, type AdapterPayload } from "oidc-provider";
import { hashToken } from "../../shared/auth/tokens.js";
import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";
import { boundGrant } from "./oauth.grants.js";

export function oauthAdapter(database: typeof db, encryptionKey: string): AdapterConstructor {
  return class PersistentOAuthAdapter implements Adapter {
    constructor(private readonly model: string) {}
    async upsert(id: string, payload: AdapterPayload, expiresIn = 30 * 86400) {
      const values = { model: this.model, idHash: hashToken(id), payloadEncrypted: encryptSecret(JSON.stringify(payload), encryptionKey)!, grantId: payload.grantId ?? (this.model === "Grant" ? id : null), uidHash: payload.uid ? hashToken(payload.uid) : null, expiresAt: new Date(Date.now() + expiresIn * 1000) };
      if (this.model === "ReplayDetection") {
        // Unique insert, not last-writer-wins: concurrent assertion replay must fail closed.
        const inserted = await database.insert(oauthArtifacts).values(values).onConflictDoNothing().returning({ id: oauthArtifacts.idHash });
        if (!inserted.length) throw new errors.InvalidGrant("replayed credential");
      } else await database.insert(oauthArtifacts).values(values).onConflictDoUpdate({ target: [oauthArtifacts.model, oauthArtifacts.idHash], set: { payloadEncrypted: values.payloadEncrypted, grantId: values.grantId, uidHash: values.uidHash, expiresAt: values.expiresAt } });
    }
    private async load(condition: ReturnType<typeof eq>): Promise<AdapterPayload | undefined> {
      const [row] = await database.select().from(oauthArtifacts).where(and(eq(oauthArtifacts.model, this.model), condition, gt(oauthArtifacts.expiresAt, new Date()))).limit(1);
      if (!row) return undefined;
      if (row.grantId) { try { await boundGrant(database, row.grantId); } catch { return undefined; } }
      const payload = JSON.parse(decryptSecret(row.payloadEncrypted, encryptionKey)!) as AdapterPayload;
      if (row.consumedAt) payload.consumed = Math.floor(row.consumedAt.getTime() / 1000);
      return payload;
    }
    find(id: string) { return this.load(eq(oauthArtifacts.idHash, hashToken(id))); }
    findByUid(uid: string) { return this.load(eq(oauthArtifacts.uidHash, hashToken(uid))); }
    async findByUserCode() { return undefined; }
    async consume(id: string) {
      const rows = await database.update(oauthArtifacts).set({ consumedAt: new Date() }).where(and(eq(oauthArtifacts.model, this.model), eq(oauthArtifacts.idHash, hashToken(id)), isNull(oauthArtifacts.consumedAt), gt(oauthArtifacts.expiresAt, new Date()))).returning({ id: oauthArtifacts.idHash });
      if (!rows.length) throw new errors.InvalidGrant("credential already consumed");
    }
    async destroy(id: string) { await database.delete(oauthArtifacts).where(and(eq(oauthArtifacts.model, this.model), eq(oauthArtifacts.idHash, hashToken(id)))); }
    async revokeByGrantId(grantId: string) {
      await database.update(workspaceOauthGrants).set({ revokedAt: new Date() }).where(eq(workspaceOauthGrants.providerGrantId, grantId));
      await database.delete(oauthArtifacts).where(eq(oauthArtifacts.grantId, grantId));
    }
  };
}
