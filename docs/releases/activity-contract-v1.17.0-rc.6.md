# Activity MCP contract v1.17.0-rc.6

## Image

- API/worker: `matheushygino/scalyns-api:v1.17.0-rc.6`
- Digest: `sha256:3f0904decd73774c47a974097d1b3f0350738dc340d519f376b596e3906a6058`

## Contents

- `crm_list_activities` and `crm_get_activity` now return `createdAt`,
  `updatedAt`, `ownerMembershipId` and, when available and authorized,
  `owner: { userId, name }`.
- Owner identity is omitted when the owner membership/user is not active or is
  not resolvable. It is never replaced by a fabricated name.
- Nullable `dueAt`, `startAt` and `endAt` remain present as `null`; they are not
  omitted or confused with unavailable owner identity.
- Existing fields, pagination, scopes, resource visibility, rate limits and
  tenant isolation are unchanged.
- Adds contract, null/unavailable owner and cross-tenant isolation coverage to
  the assistant queries integration suite.

## Upgrade

1. Pull `matheushygino/scalyns-api:v1.17.0-rc.6` and recreate API/worker in the
   tenant deployment that serves MCP.
2. No database migration is required for this change; the API startup
   `db:migrate` step remains safe and does not add a new migration.
3. No gateway or MCP server image update is required. The gateway direct
   executor and the standalone MCP server continue to forward the API result.
4. Validate one `crm_list_activities` and one `crm_get_activity` after the
   deploy.

## Notes

- The image was built from the current working tree at revision
  `06aded542922410ee70d0e2bfef1da59ae4afff0`, migration `0078_social_media`.
- The shared `assistantContractVersion` is unchanged because the tool catalog
  and input schemas did not change.
