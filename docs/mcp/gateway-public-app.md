# Public ChatGPT app

## Goal

Users find **Scalyns** in ChatGPT, install it, sign in to their Scalyns workspace, review the scopes and click **Allow**. They do not configure a Client ID, redirect URI or gateway URL.

## Status

- The current gateway adds the central direct executor and multi-client OAuth support and is deployed privately.
- Direct tenants use an API version with the executor client and the current tool catalog; no tenant MCP service is required.
- Public app is not published yet.
- One production ChatGPT connection has been validated for the Scalyns tenant.
- Initial policy: Workspace/CRM read-only.
- Deployment: [gateway deployment](../../deploy/gateway/README.md).
- Test guide: [gateway-testing.md](gateway-testing.md).

## App configuration

```text
App name: Scalyns
MCP URL: https://mcp.scalyns.cloud/mcp
OAuth issuer: https://auth.scalyns.cloud/oauth
Client: one public pre-registered client
Token endpoint auth: none
PKCE: S256 required
Redirect URI: exact value shown by ChatGPT (stored centrally)
DCR: disabled
CIMD: not implemented
```

The public client values are stored in the gateway `.env`, not in each tenant.

## Other pre-registered hosts

The same endpoint can serve additional MCP hosts with their own pre-registered
OAuth client. n8n is configured through `GATEWAY_CLIENTS_JSON` with a
confidential client (`client_secret_basic` or `client_secret_post`) and the exact
n8n callback. DCR/CIMD remain disabled, so n8n must keep **Register Client
Automatically** off and use **Grant Type PKCE**. See
[n8n connector](n8n-connector.md).

## Required scopes for v1

```text
workspace.memberships.read
crm.contacts.read
crm.leads.read
crm.pipelines.read
crm.activities.read
```

The gateway applies the same read-only allowlist per tenant, so ERP and write tools are not listed.

## First connection experience

1. User installs the Scalyns app.
2. ChatGPT opens `https://auth.scalyns.cloud/oauth/authorize`.
3. The gateway asks for the workspace code/URL on the first connection.
4. The user is redirected to the tenant login/consent page.
5. If already logged in, the user only reviews the workspace and scopes and clicks **Allow**.
6. The gateway stores the tenant connection, returns the authorization code to ChatGPT and the app is ready.
7. The workspace code is remembered in a gateway cookie for subsequent connections; a new user/device still needs the code once.

A password is never shared with ChatGPT. The gateway receives tokens only after the tenant consent.

## Publication sequence

1. Internal/unlisted test with JSM.
2. MCP Inspector and direct gateway tests.
3. ChatGPT test account.
4. Security review of the gateway and tenant isolation.
5. Publish to the directory/app catalog.
6. Add FS, EB and remaining tenants.
7. Add ERP reads and low-risk writes only after the read-only path is stable.

## Before publishing

- Privacy policy and terms URLs.
- Support channel and incident process.
- Test tenant with synthetic data.
- Verified exact ChatGPT Client ID and Redirect URI.
- Public TLS for `mcp.scalyns.cloud` and `auth.scalyns.cloud`.
- Gateway logs exclude tokens, tool arguments and record data.
- Tenant disable and connection revoke tested.
- Cross-tenant access tests pass for at least two synthetic tenants.

## What the public app is not

- It is not a per-client private connector.
- It is not a single shared database.
- It is not a central identity system; the first version uses a workspace code to locate the isolated installation.
- It does not implement DCR/CIMD now.

## Future identity improvement

To remove the workspace code and approach a true one-click experience, add central identity/SSO:

- central Scalyns account linking across installations;
- verified email/domain-to-tenant resolution;
- a workspace picker after login;
- explicit consent for linking identities.

That is a separate identity project and is not required for the gateway pilot.
