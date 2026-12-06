CREATE TABLE IF NOT EXISTS gateway_tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  display_name text NOT NULL,
  mcp_url text NOT NULL,
  issuer text NOT NULL,
  oauth_client_id text NOT NULL,
  oauth_client_secret_encrypted text NOT NULL,
  allowed_scopes jsonb NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gateway_connections (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES gateway_tenants(id) ON DELETE CASCADE,
  client_id text,
  scopes jsonb NOT NULL,
  tenant_access_token_encrypted text NOT NULL,
  tenant_refresh_token_encrypted text,
  tenant_token_expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gateway_connections_tenant_idx ON gateway_connections(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS gateway_oauth_requests (
  id text PRIMARY KEY,
  client_id text NOT NULL,
  redirect_uri text NOT NULL,
  scopes jsonb NOT NULL,
  resource text NOT NULL,
  central_state text,
  code_challenge text NOT NULL,
  tenant_id uuid REFERENCES gateway_tenants(id) ON DELETE CASCADE,
  tenant_state text UNIQUE,
  tenant_pkce_verifier_encrypted text,
  code_hash text UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','tenant','authorized','consumed')),
  connection_id uuid REFERENCES gateway_connections(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gateway_oauth_requests_expiry_idx ON gateway_oauth_requests(expires_at);

CREATE TABLE IF NOT EXISTS gateway_tokens (
  token_hash text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('access','refresh')),
  connection_id uuid NOT NULL REFERENCES gateway_connections(id) ON DELETE CASCADE,
  scopes jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gateway_tokens_connection_idx ON gateway_tokens(connection_id, kind);
CREATE INDEX IF NOT EXISTS gateway_tokens_expiry_idx ON gateway_tokens(expires_at);

ALTER TABLE gateway_tenants ADD COLUMN IF NOT EXISTS execution_mode text NOT NULL DEFAULT 'proxy' CHECK (execution_mode IN ('proxy', 'direct'));
ALTER TABLE gateway_tenants ADD COLUMN IF NOT EXISTS api_base_url text;
ALTER TABLE gateway_tenants ADD COLUMN IF NOT EXISTS api_resource_url text;
ALTER TABLE gateway_tenants ADD COLUMN IF NOT EXISTS executor_client_id text;
ALTER TABLE gateway_tenants ADD COLUMN IF NOT EXISTS executor_client_secret_encrypted text;
ALTER TABLE gateway_connections ADD COLUMN IF NOT EXISTS client_id text;
