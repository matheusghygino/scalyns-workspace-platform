import type { OAuthMetadata } from "@modelcontextprotocol/server";
import { assistantScopes } from "@scalyns/api-contracts";
import type { ScalynsMcpConfig } from "../config/mcp-config.js";

export function buildAuthorizationMetadata(config: ScalynsMcpConfig): OAuthMetadata {
  return {
    issuer: config.issuer,
    authorization_endpoint: `${config.issuer}/authorize`,
    token_endpoint: `${config.issuer}/token`,
    revocation_endpoint: `${config.issuer}/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
    scopes_supported: [...assistantScopes],
    authorization_response_iss_parameter_supported: true,
  };
}
