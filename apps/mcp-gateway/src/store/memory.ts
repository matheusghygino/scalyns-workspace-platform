import { randomUUID } from "node:crypto";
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

export class MemoryGatewayStore implements GatewayStore {
  private readonly tenants = new Map<string, TenantRecord>();
  private readonly requests = new Map<string, AuthorizationRequestRecord>();
  private readonly connections = new Map<string, ConnectionRecord>();
  private readonly tokens = new Map<string, TokenRecord>();
  private readonly connectionLocks = new Map<string, Promise<void>>();

  async seedTenants(tenants: CreateTenantInput[]): Promise<void> {
    for (const tenant of tenants) {
      const existing = [...this.tenants.values()].find((value) => value.code === tenant.code);
      const now = new Date();
      const id = existing?.id ?? randomUUID();
      this.tenants.set(id, {
        id,
        code: tenant.code,
        displayName: tenant.displayName,
        mcpUrl: tenant.mcpUrl,
        issuer: tenant.issuer,
        clientId: tenant.clientId,
        clientSecretEncrypted: tenant.clientSecretEncrypted,
        allowedScopes: [...tenant.allowedScopes],
        executionMode: tenant.executionMode ?? "proxy",
        apiBaseUrl: tenant.apiBaseUrl ?? null,
        apiResourceUrl: tenant.apiResourceUrl ?? null,
        executorClientId: tenant.executorClientId ?? null,
        executorClientSecretEncrypted: tenant.executorClientSecretEncrypted ?? null,
        status: "active",
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      });
    }
  }

  async listTenants(): Promise<TenantRecord[]> {
    return [...this.tenants.values()].map((tenant) => ({ ...tenant, allowedScopes: [...tenant.allowedScopes] }));
  }

  async getTenantByCode(code: string): Promise<TenantRecord | undefined> {
    const tenant = [...this.tenants.values()].find((value) => value.code === code);
    return tenant ? { ...tenant, allowedScopes: [...tenant.allowedScopes] } : undefined;
  }

  async getTenantById(id: string): Promise<TenantRecord | undefined> {
    const tenant = this.tenants.get(id);
    return tenant ? { ...tenant, allowedScopes: [...tenant.allowedScopes] } : undefined;
  }

  async disableTenant(id: string): Promise<void> {
    const tenant = this.tenants.get(id);
    if (tenant) this.tenants.set(id, { ...tenant, status: "disabled", updatedAt: new Date() });
  }

  async createAuthorizationRequest(input: CreateAuthorizationRequestInput): Promise<AuthorizationRequestRecord> {
    const record: AuthorizationRequestRecord = {
      ...input,
      scopes: [...input.scopes],
      tenantId: null,
      tenantState: null,
      tenantPkceVerifierEncrypted: null,
      codeHash: null,
      status: "pending",
      connectionId: null,
      createdAt: new Date(),
    };
    this.requests.set(record.id, record);
    return { ...record, scopes: [...record.scopes] };
  }

  async getAuthorizationRequest(id: string): Promise<AuthorizationRequestRecord | undefined> {
    const record = this.requests.get(id);
    return record ? { ...record, scopes: [...record.scopes] } : undefined;
  }

  async getAuthorizationRequestByTenantState(state: string): Promise<AuthorizationRequestRecord | undefined> {
    const record = [...this.requests.values()].find((value) => value.tenantState === state);
    return record ? { ...record, scopes: [...record.scopes] } : undefined;
  }

  async setRequestTenant(id: string, tenantId: string, tenantState: string, verifierEncrypted: string): Promise<void> {
    const record = this.requests.get(id);
    if (!record || record.status !== "pending" || record.expiresAt <= new Date()) throw new Error("authorization_request_unavailable");
    this.requests.set(id, { ...record, tenantId, tenantState, tenantPkceVerifierEncrypted: verifierEncrypted, status: "tenant" });
  }

  async authorizeRequest(id: string, codeHash: string, connectionId: string): Promise<void> {
    const record = this.requests.get(id);
    if (!record || record.status !== "tenant" || record.expiresAt <= new Date()) throw new Error("authorization_request_unavailable");
    this.requests.set(id, { ...record, codeHash, connectionId, status: "authorized" });
  }

  async consumeAuthorizationCode(codeHash: string, clientId: string, redirectUri: string): Promise<AuthorizationRequestRecord | undefined> {
    const record = [...this.requests.values()].find((value) => value.codeHash === codeHash);
    if (!record || record.status !== "authorized" || record.expiresAt <= new Date() || record.clientId !== clientId || record.redirectUri !== redirectUri) return undefined;
    const consumed: AuthorizationRequestRecord = { ...record, status: "consumed" };
    this.requests.set(record.id, consumed);
    return { ...consumed, scopes: [...consumed.scopes] };
  }

  async createConnection(input: CreateConnectionInput): Promise<ConnectionRecord> {
    const now = new Date();
    const connection: ConnectionRecord = { ...input, scopes: [...input.scopes], revokedAt: null, createdAt: now, updatedAt: now };
    this.connections.set(connection.id, connection);
    return { ...connection, scopes: [...connection.scopes] };
  }

  async getConnection(id: string): Promise<ConnectionRecord | undefined> {
    const connection = this.connections.get(id);
    return connection ? { ...connection, scopes: [...connection.scopes] } : undefined;
  }

  async updateConnectionTenantTokens(id: string, accessTokenEncrypted: string, refreshTokenEncrypted: string | null, expiresAt: Date): Promise<void> {
    const connection = this.connections.get(id);
    if (!connection) throw new Error("connection_not_found");
    this.connections.set(id, { ...connection, tenantAccessTokenEncrypted: accessTokenEncrypted, tenantRefreshTokenEncrypted: refreshTokenEncrypted ?? connection.tenantRefreshTokenEncrypted, tenantTokenExpiresAt: expiresAt, updatedAt: new Date() });
  }

  async bindConnectionClient(id: string, clientId: string): Promise<void> {
    const connection = this.connections.get(id);
    if (connection && !connection.clientId) this.connections.set(id, { ...connection, clientId, updatedAt: new Date() });
  }

  async withConnectionLock<T>(connectionId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.connectionLocks.get(connectionId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => current);
    this.connectionLocks.set(connectionId, tail);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.connectionLocks.get(connectionId) === tail) this.connectionLocks.delete(connectionId);
    }
  }

  async revokeConnection(id: string): Promise<void> {
    const connection = this.connections.get(id);
    if (connection) this.connections.set(id, { ...connection, revokedAt: new Date(), updatedAt: new Date() });
    await this.revokeConnectionTokens(id);
  }

  async createToken(input: CreateTokenInput): Promise<TokenRecord> {
    const token: TokenRecord = { ...input, scopes: [...input.scopes], revokedAt: null, createdAt: new Date() };
    this.tokens.set(token.tokenHash, token);
    return { ...token, scopes: [...token.scopes] };
  }

  async getTokenByHash(tokenHash: string): Promise<TokenRecord | undefined> {
    const token = this.tokens.get(tokenHash);
    return token ? { ...token, scopes: [...token.scopes] } : undefined;
  }

  async rotateRefreshToken(input: RotateRefreshTokenInput): Promise<TokenRecord | undefined> {
    const current = this.tokens.get(input.currentTokenHash);
    if (!current || current.kind !== "refresh" || current.revokedAt || current.expiresAt <= new Date()) return undefined;
    const now = new Date();
    const revoked = { ...current, revokedAt: now };
    const access: TokenRecord = { tokenHash: input.accessTokenHash, kind: "access", connectionId: current.connectionId, scopes: [...current.scopes], expiresAt: input.accessTokenExpiresAt, revokedAt: null, createdAt: now };
    const refresh: TokenRecord = { tokenHash: input.refreshTokenHash, kind: "refresh", connectionId: current.connectionId, scopes: [...current.scopes], expiresAt: input.refreshTokenExpiresAt, revokedAt: null, createdAt: now };
    this.tokens.set(current.tokenHash, revoked);
    this.tokens.set(access.tokenHash, access);
    this.tokens.set(refresh.tokenHash, refresh);
    return { ...revoked, scopes: [...revoked.scopes] };
  }

  async revokeToken(tokenHash: string): Promise<void> {
    const token = this.tokens.get(tokenHash);
    if (token) this.tokens.set(tokenHash, { ...token, revokedAt: new Date() });
  }

  async revokeConnectionTokens(connectionId: string): Promise<void> {
    for (const [hash, token] of this.tokens) if (token.connectionId === connectionId) this.tokens.set(hash, { ...token, revokedAt: new Date() });
  }
}
