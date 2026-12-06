import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import type { AssistantScope } from "@scalyns/api-contracts";
import type {
  AuthorizationRequestRecord,
  ConnectionRecord,
  CreateAuthorizationRequestInput,
  CreateConnectionInput,
  CreateTenantInput,
  CreateTokenInput,
  GatewayStore,
  RotateRefreshTokenInput,
  TenantRecord,
  TokenRecord,
} from "./types.js";

const { Pool } = pg;

export class PostgresGatewayStore implements GatewayStore {
  readonly pool: pg.Pool;
  constructor(databaseUrl: string) {
    this.pool = new Pool({ connectionString: databaseUrl, max: 10 });
  }

  async migrate(): Promise<void> {
    const sql = await readFile(resolve(import.meta.dirname, "../../migrations/0001_gateway.sql"), "utf8");
    await this.pool.query(sql);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async seedTenants(tenants: CreateTenantInput[]): Promise<void> {
    for (const tenant of tenants) {
      await this.pool.query(
        `INSERT INTO gateway_tenants (code, display_name, mcp_url, issuer, oauth_client_id, oauth_client_secret_encrypted, allowed_scopes, execution_mode, api_base_url, api_resource_url, executor_client_id, executor_client_secret_encrypted)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name, mcp_url = EXCLUDED.mcp_url, issuer = EXCLUDED.issuer,
            oauth_client_id = EXCLUDED.oauth_client_id, oauth_client_secret_encrypted = EXCLUDED.oauth_client_secret_encrypted,
            allowed_scopes = EXCLUDED.allowed_scopes, execution_mode = EXCLUDED.execution_mode, api_base_url = EXCLUDED.api_base_url,
            api_resource_url = EXCLUDED.api_resource_url, executor_client_id = EXCLUDED.executor_client_id,
            executor_client_secret_encrypted = EXCLUDED.executor_client_secret_encrypted, updated_at = now()`,
         [tenant.code, tenant.displayName, tenant.mcpUrl, tenant.issuer, tenant.clientId, tenant.clientSecretEncrypted, JSON.stringify(tenant.allowedScopes), tenant.executionMode ?? "proxy", tenant.apiBaseUrl ?? null, tenant.apiResourceUrl ?? null, tenant.executorClientId ?? null, tenant.executorClientSecretEncrypted ?? null],
      );
    }
  }

  async listTenants(): Promise<TenantRecord[]> {
    const result = await this.pool.query("SELECT * FROM gateway_tenants ORDER BY code");
    return result.rows.map(mapTenant);
  }

  async getTenantByCode(code: string): Promise<TenantRecord | undefined> {
    const result = await this.pool.query("SELECT * FROM gateway_tenants WHERE code = $1", [code]);
    return result.rows[0] ? mapTenant(result.rows[0]) : undefined;
  }

  async getTenantById(id: string): Promise<TenantRecord | undefined> {
    const result = await this.pool.query("SELECT * FROM gateway_tenants WHERE id = $1", [id]);
    return result.rows[0] ? mapTenant(result.rows[0]) : undefined;
  }

  async disableTenant(id: string): Promise<void> {
    await this.pool.query("UPDATE gateway_tenants SET status = 'disabled', updated_at = now() WHERE id = $1", [id]);
  }

  async createAuthorizationRequest(input: CreateAuthorizationRequestInput): Promise<AuthorizationRequestRecord> {
    const result = await this.pool.query(
      `INSERT INTO gateway_oauth_requests (id, client_id, redirect_uri, scopes, resource, central_state, code_challenge, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [input.id, input.clientId, input.redirectUri, JSON.stringify(input.scopes), input.resource, input.centralState, input.codeChallenge, input.expiresAt],
    );
    return mapRequest(result.rows[0]);
  }

  async getAuthorizationRequest(id: string): Promise<AuthorizationRequestRecord | undefined> {
    const result = await this.pool.query("SELECT * FROM gateway_oauth_requests WHERE id = $1", [id]);
    return result.rows[0] ? mapRequest(result.rows[0]) : undefined;
  }

  async getAuthorizationRequestByTenantState(state: string): Promise<AuthorizationRequestRecord | undefined> {
    const result = await this.pool.query("SELECT * FROM gateway_oauth_requests WHERE tenant_state = $1", [state]);
    return result.rows[0] ? mapRequest(result.rows[0]) : undefined;
  }

  async setRequestTenant(id: string, tenantId: string, tenantState: string, verifierEncrypted: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE gateway_oauth_requests SET tenant_id = $2, tenant_state = $3, tenant_pkce_verifier_encrypted = $4, status = 'tenant'
       WHERE id = $1 AND status = 'pending' AND expires_at > now() RETURNING id`,
      [id, tenantId, tenantState, verifierEncrypted],
    );
    if (!result.rowCount) throw new Error("authorization_request_unavailable");
  }

  async authorizeRequest(id: string, codeHash: string, connectionId: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE gateway_oauth_requests SET code_hash = $2, connection_id = $3, status = 'authorized', tenant_pkce_verifier_encrypted = NULL
       WHERE id = $1 AND status = 'tenant' AND expires_at > now() RETURNING id`,
      [id, codeHash, connectionId],
    );
    if (!result.rowCount) throw new Error("authorization_request_unavailable");
  }

  async consumeAuthorizationCode(codeHash: string, clientId: string, redirectUri: string): Promise<AuthorizationRequestRecord | undefined> {
    const result = await this.pool.query(
      `UPDATE gateway_oauth_requests SET status = 'consumed'
       WHERE code_hash = $1 AND client_id = $2 AND redirect_uri = $3 AND status = 'authorized' AND expires_at > now()
       RETURNING *`,
      [codeHash, clientId, redirectUri],
    );
    return result.rows[0] ? mapRequest(result.rows[0]) : undefined;
  }

  async createConnection(input: CreateConnectionInput): Promise<ConnectionRecord> {
    const result = await this.pool.query(
      `INSERT INTO gateway_connections (id, tenant_id, client_id, scopes, tenant_access_token_encrypted, tenant_refresh_token_encrypted, tenant_token_expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [input.id, input.tenantId, input.clientId, JSON.stringify(input.scopes), input.tenantAccessTokenEncrypted, input.tenantRefreshTokenEncrypted, input.tenantTokenExpiresAt],
    );
    return mapConnection(result.rows[0]);
  }

  async getConnection(id: string): Promise<ConnectionRecord | undefined> {
    const result = await this.pool.query("SELECT * FROM gateway_connections WHERE id = $1", [id]);
    return result.rows[0] ? mapConnection(result.rows[0]) : undefined;
  }

  async updateConnectionTenantTokens(id: string, accessTokenEncrypted: string, refreshTokenEncrypted: string | null, expiresAt: Date): Promise<void> {
    await this.pool.query(
      `UPDATE gateway_connections SET tenant_access_token_encrypted = $2, tenant_refresh_token_encrypted = COALESCE($3, tenant_refresh_token_encrypted), tenant_token_expires_at = $4, updated_at = now()
       WHERE id = $1`,
      [id, accessTokenEncrypted, refreshTokenEncrypted, expiresAt],
    );
  }

  async bindConnectionClient(id: string, clientId: string): Promise<void> {
    await this.pool.query(
      "UPDATE gateway_connections SET client_id = $2, updated_at = now() WHERE id = $1 AND client_id IS NULL",
      [id, clientId],
    );
  }

  async withConnectionLock<T>(connectionId: string, operation: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [connectionId]);
      return await operation();
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [connectionId]).catch(() => undefined);
      client.release();
    }
  }

  async revokeConnection(id: string): Promise<void> {
    await this.pool.query("UPDATE gateway_connections SET revoked_at = now(), updated_at = now() WHERE id = $1", [id]);
    await this.revokeConnectionTokens(id);
  }

  async createToken(input: CreateTokenInput): Promise<TokenRecord> {
    const result = await this.pool.query(
      `INSERT INTO gateway_tokens (token_hash, kind, connection_id, scopes, expires_at)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [input.tokenHash, input.kind, input.connectionId, JSON.stringify(input.scopes), input.expiresAt],
    );
    return mapToken(result.rows[0]);
  }

  async getTokenByHash(tokenHash: string): Promise<TokenRecord | undefined> {
    const result = await this.pool.query("SELECT * FROM gateway_tokens WHERE token_hash = $1", [tokenHash]);
    return result.rows[0] ? mapToken(result.rows[0]) : undefined;
  }

  async rotateRefreshToken(input: RotateRefreshTokenInput): Promise<TokenRecord | undefined> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const consumed = await client.query(
        `UPDATE gateway_tokens SET revoked_at = now()
         WHERE token_hash = $1 AND kind = 'refresh' AND revoked_at IS NULL AND expires_at > now()
         RETURNING *`,
        [input.currentTokenHash],
      );
      if (!consumed.rows[0]) {
        await client.query("ROLLBACK");
        return undefined;
      }
      const current = mapToken(consumed.rows[0]);
      await client.query(
        `INSERT INTO gateway_tokens (token_hash, kind, connection_id, scopes, expires_at)
         VALUES ($1, 'access', $2, $3, $4), ($5, 'refresh', $2, $3, $6)`,
        [input.accessTokenHash, current.connectionId, JSON.stringify(current.scopes), input.accessTokenExpiresAt, input.refreshTokenHash, input.refreshTokenExpiresAt],
      );
      await client.query("COMMIT");
      return current;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async revokeToken(tokenHash: string): Promise<void> {
    await this.pool.query("UPDATE gateway_tokens SET revoked_at = now() WHERE token_hash = $1", [tokenHash]);
  }

  async revokeConnectionTokens(connectionId: string): Promise<void> {
    await this.pool.query("UPDATE gateway_tokens SET revoked_at = now() WHERE connection_id = $1", [connectionId]);
  }
}

function scopes(value: unknown): AssistantScope[] {
  return Array.isArray(value) ? value as AssistantScope[] : [];
}

function mapTenant(row: Record<string, unknown>): TenantRecord {
  return {
    id: String(row.id), code: String(row.code), displayName: String(row.display_name), mcpUrl: String(row.mcp_url), issuer: String(row.issuer),
    clientId: String(row.oauth_client_id), clientSecretEncrypted: String(row.oauth_client_secret_encrypted), allowedScopes: scopes(row.allowed_scopes),
    executionMode: row.execution_mode === "direct" ? "direct" : "proxy", apiBaseUrl: row.api_base_url ? String(row.api_base_url) : null,
    apiResourceUrl: row.api_resource_url ? String(row.api_resource_url) : null, executorClientId: row.executor_client_id ? String(row.executor_client_id) : null,
    executorClientSecretEncrypted: row.executor_client_secret_encrypted ? String(row.executor_client_secret_encrypted) : null,
    status: row.status === "disabled" ? "disabled" : "active", createdAt: asDate(row.created_at), updatedAt: asDate(row.updated_at),
  };
}

function mapRequest(row: Record<string, unknown>): AuthorizationRequestRecord {
  return {
    id: String(row.id), clientId: String(row.client_id), redirectUri: String(row.redirect_uri), scopes: scopes(row.scopes), resource: String(row.resource),
    centralState: row.central_state ? String(row.central_state) : null, codeChallenge: String(row.code_challenge), tenantId: row.tenant_id ? String(row.tenant_id) : null,
    tenantState: row.tenant_state ? String(row.tenant_state) : null, tenantPkceVerifierEncrypted: row.tenant_pkce_verifier_encrypted ? String(row.tenant_pkce_verifier_encrypted) : null,
    codeHash: row.code_hash ? String(row.code_hash) : null,
    status: row.status === "consumed" ? "consumed" : row.status === "authorized" ? "authorized" : row.status === "tenant" ? "tenant" : "pending",
    connectionId: row.connection_id ? String(row.connection_id) : null, expiresAt: asDate(row.expires_at), createdAt: asDate(row.created_at),
  };
}

function mapConnection(row: Record<string, unknown>): ConnectionRecord {
  return {
    id: String(row.id), tenantId: String(row.tenant_id), clientId: row.client_id ? String(row.client_id) : null, scopes: scopes(row.scopes), tenantAccessTokenEncrypted: String(row.tenant_access_token_encrypted),
    tenantRefreshTokenEncrypted: row.tenant_refresh_token_encrypted ? String(row.tenant_refresh_token_encrypted) : null,
    tenantTokenExpiresAt: asDate(row.tenant_token_expires_at), revokedAt: row.revoked_at ? asDate(row.revoked_at) : null,
    createdAt: asDate(row.created_at), updatedAt: asDate(row.updated_at),
  };
}

function mapToken(row: Record<string, unknown>): TokenRecord {
  return {
    tokenHash: String(row.token_hash), kind: row.kind === "refresh" ? "refresh" : "access", connectionId: String(row.connection_id),
    scopes: scopes(row.scopes), expiresAt: asDate(row.expires_at), revokedAt: row.revoked_at ? asDate(row.revoked_at) : null, createdAt: asDate(row.created_at),
  };
}

function asDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}
