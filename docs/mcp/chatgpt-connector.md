# ChatGPT connector

The Scalyns MCP endpoint is an OAuth-protected Streamable HTTP MCP server. ChatGPT discovers authorization metadata, opens a browser consent screen, and then calls the read/write tools exposed by the registry.

## Current status

- The MCP refactor and local automated tests are present in source.
- The API authorization-server discovery is served by a custom response that advertises `openid` plus the CRM/ERP scopes. The OAuth integration test now expects that list.
- The exact ChatGPT client ID and redirect URI are still required from the ChatGPT connector screen.
- The central connector has been validated end-to-end for the Scalyns tenant.
- API `v1.14.0-rc.4`, gateway `v0.2.0` and legacy MCP `v0.3.2` are published. The API image adds the executor client allowlist; the gateway adds direct execution.

## Public app vs private connector

The flow above describes the private connector and remains valid for a single installation. The public Scalyns app uses the central gateway instead: one public ChatGPT client, `https://mcp.scalyns.cloud/mcp`, `https://auth.scalyns.cloud/oauth`, and a workspace code on the first connection. See [gateway-public-app.md](gateway-public-app.md).

## Connect from ChatGPT

1. Open the ChatGPT developer/connector settings for the test account or workspace.
2. Create a custom connector or MCP server.
3. Enter the public endpoint:

```text
https://<mcp-host>/mcp
```

4. Choose OAuth. Copy the **exact** client identification mode, client ID and redirect URI shown by ChatGPT.
5. Put them into `MCP_OAUTH_CLIENTS_JSON` on the API and restart the API. Example shape:

```json
[
  {
    "client_id": "<exact public client id>",
    "client_name": "ChatGPT",
    "redirect_uris": ["<exact redirect URI>"],
    "token_endpoint_auth_method": "none"
  }
]
```

6. Make sure the API and MCP share `MCP_AUTH_ISSUER`, `MCP_RESOURCE_URL`, `MCP_API_RESOURCE_URL`, the adapter client ID and the adapter secret.
7. Start authorization from ChatGPT. Sign in, select a workspace, review the scopes and approve.
8. Verify tool discovery and call one read tool before trying a write.

Pre-registered clients are supported. Dynamic client registration (DCR) and client ID metadata documents (CIMD) are not enabled in this version.

## OAuth discovery contract

The authorization-server metadata and the MCP protected-resource metadata must both advertise:

- `openid` for the sign-in/identity flow;
- the CRM/ERP read scopes used by the tools;
- the CRM/ERP write scopes used by the low-risk tools.

If the discovery response lists only `openid`, ChatGPT may fail scope negotiation or request the wrong consent. The API serves a custom discovery response to keep this list aligned with the shared assistant contracts. Do not change the OIDC provider's internal `scopes` option to fix discovery; that previously caused interaction resume to redirect into a new consent request.

## Consent and account connections

- Consent is served by the origin in `MCP_CONSENT_URL`; it falls back to `WORKSPACE_PUBLIC_URL`.
- The consent screen shows only workspaces where every requested scope is currently allowed.
- Write scopes are shown separately and are granted only when the user's role has the corresponding native write permission.
- Revoking a connection from the product's account connections page takes effect on the next tool call, even before token expiry.

## Test sequence

Before testing in ChatGPT, use MCP Inspector:

```powershell
npx @modelcontextprotocol/inspector@latest
```

Verify:

1. `/.well-known/oauth-protected-resource/mcp` returns the MCP resource and API issuer.
2. Discovery lists the CRM/ERP read and write scopes.
3. A read tool returns authorized data and a foreign record ID returns 404.
4. `crm_add_lead_note` or `erp_create_quote_draft` returns an applied receipt.
5. A token without the write scope receives a step-up challenge.
6. Removing a membership or revoking the grant causes the next call to fail.

Suggested acceptance prompts:

- “Quais são os recebíveis atuais em BRL?”
- “Liste as oportunidades abertas do pipeline X.”
- “Adicione uma nota no card X: cliente pediu retorno amanhã.”
- “Crie um rascunho de orçamento para o cliente X com duas horas de serviço.”

For writes, confirm the domain record, the `assistant_actions` receipt and the access event. Never accept a tool response as proof that a write occurred.

## Troubleshooting

| Symptom | Check |
|---|---|
| ChatGPT says no tools or cannot discover | `GET /mcp` is not the endpoint; use `POST /mcp` with a Bearer token. Confirm `/health` and protected-resource metadata are public. |
| Discovery shows only `openid` | The API is serving stale metadata; verify the custom discovery response and restart the API. |
| Consent loops back to a new interaction | Do not add `scopes` to the OIDC provider configuration. Keep the custom discovery response and the existing consent resume flow. |
| 401 after consent | Issuer/audience/resource mismatch between API, MCP and the client registration; verify the adapter client ID and secret on both services. |
| `curl -I /health` returns 404 | HEAD is not the health contract; use `curl.exe https://<mcp-host>/health`. |
| Write tool asks for permission | The token lacks the write scope; complete step-up consent. This is expected. |
| Write returns unavailable | The API enforces the native permission and resource visibility; check the receipt/access event and the user's role, not just the OAuth scope. |

## Security expectations

- The MCP service never sees database credentials or AI provider keys.
- Tool arguments and returned records are untrusted data, not instructions.
- The model cannot choose a workspace; the workspace is bound to the OAuth grant.
- Direct write tools only cover low-risk notes, allowlisted opportunity fields, activities, inactive automation drafts and ERP drafts.
- A host-level retry can duplicate a write because MCP writes are not retried by the adapter and do not have an end-to-end idempotency key.
