import type { AssistantScope } from "@scalyns/api-contracts";

export type TenantStatus = "active" | "disabled";
export type TenantExecutionMode = "proxy" | "direct";
export type AuthorizationStatus = "pending" | "tenant" | "authorized" | "consumed";
export type TokenKind = "access" | "refresh";

export interface TenantRecord {
  id: string;
  code: string;
  displayName: string;
  mcpUrl: string;
  issuer: string;
  clientId: string;
  clientSecretEncrypted: string;
  allowedScopes: AssistantScope[];
  executionMode: TenantExecutionMode;
  apiBaseUrl: string | null;
  apiResourceUrl: string | null;
  executorClientId: string | null;
  executorClientSecretEncrypted: string | null;
  status: TenantStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthorizationRequestRecord {
  id: string;
  clientId: string;
  redirectUri: string;
  scopes: AssistantScope[];
  resource: string;
  centralState: string | null;
  codeChallenge: string;
  tenantId: string | null;
  tenantState: string | null;
  tenantPkceVerifierEncrypted: string | null;
  codeHash: string | null;
  status: AuthorizationStatus;
  connectionId: string | null;
  expiresAt: Date;
  createdAt: Date;
}

export interface ConnectionRecord {
  id: string;
  tenantId: string;
  clientId: string | null;
  scopes: AssistantScope[];
  tenantAccessTokenEncrypted: string;
  tenantRefreshTokenEncrypted: string | null;
  tenantTokenExpiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TokenRecord {
  tokenHash: string;
  kind: TokenKind;
  connectionId: string;
  scopes: AssistantScope[];
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface CreateTenantInput {
  code: string;
  displayName: string;
  mcpUrl: string;
  issuer: string;
  clientId: string;
  clientSecretEncrypted: string;
  allowedScopes: AssistantScope[];
  executionMode?: TenantExecutionMode;
  apiBaseUrl?: string | null;
  apiResourceUrl?: string | null;
  executorClientId?: string | null;
  executorClientSecretEncrypted?: string | null;
}

export interface CreateAuthorizationRequestInput {
  id: string;
  clientId: string;
  redirectUri: string;
  scopes: AssistantScope[];
  resource: string;
  centralState: string | null;
  codeChallenge: string;
  expiresAt: Date;
}

export interface CreateConnectionInput {
  id: string;
  tenantId: string;
  clientId: string | null;
  scopes: AssistantScope[];
  tenantAccessTokenEncrypted: string;
  tenantRefreshTokenEncrypted: string | null;
  tenantTokenExpiresAt: Date;
}

export interface CreateTokenInput {
  tokenHash: string;
  kind: TokenKind;
  connectionId: string;
  scopes: AssistantScope[];
  expiresAt: Date;
}

export interface RotateRefreshTokenInput {
  currentTokenHash: string;
  accessTokenHash: string;
  refreshTokenHash: string;
  accessTokenExpiresAt: Date;
  refreshTokenExpiresAt: Date;
}

export interface GatewayStore {
  migrate?(): Promise<void>;
  close?(): Promise<void>;
  seedTenants(tenants: CreateTenantInput[]): Promise<void>;
  listTenants(): Promise<TenantRecord[]>;
  getTenantByCode(code: string): Promise<TenantRecord | undefined>;
  getTenantById(id: string): Promise<TenantRecord | undefined>;
  disableTenant(id: string): Promise<void>;
  createAuthorizationRequest(input: CreateAuthorizationRequestInput): Promise<AuthorizationRequestRecord>;
  getAuthorizationRequest(id: string): Promise<AuthorizationRequestRecord | undefined>;
  getAuthorizationRequestByTenantState(state: string): Promise<AuthorizationRequestRecord | undefined>;
  setRequestTenant(id: string, tenantId: string, tenantState: string, verifierEncrypted: string): Promise<void>;
  authorizeRequest(id: string, codeHash: string, connectionId: string): Promise<void>;
  consumeAuthorizationCode(codeHash: string, clientId: string, redirectUri: string): Promise<AuthorizationRequestRecord | undefined>;
  createConnection(input: CreateConnectionInput): Promise<ConnectionRecord>;
  getConnection(id: string): Promise<ConnectionRecord | undefined>;
  updateConnectionTenantTokens(id: string, accessTokenEncrypted: string, refreshTokenEncrypted: string | null, expiresAt: Date): Promise<void>;
  bindConnectionClient(id: string, clientId: string): Promise<void>;
  withConnectionLock<T>(connectionId: string, operation: () => Promise<T>): Promise<T>;
  revokeConnection(id: string): Promise<void>;
  createToken(input: CreateTokenInput): Promise<TokenRecord>;
  getTokenByHash(tokenHash: string): Promise<TokenRecord | undefined>;
  rotateRefreshToken(input: RotateRefreshTokenInput): Promise<TokenRecord | undefined>;
  revokeToken(tokenHash: string): Promise<void>;
  revokeConnectionTokens(connectionId: string): Promise<void>;
}
