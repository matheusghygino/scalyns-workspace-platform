# Assistant Actions v1.14.0-rc.5

## Image

- API and worker: `matheushygino/scalyns-api:v1.14.0-rc.5`

## Contents

- Confirmed CRM action batches with idempotency and persisted Quo message references.
- Confirmed structural pipeline and stage changes.
- Quo evidence reads that do not change Inbox read state.
- Email and SMS campaign draft preparation only; no scheduling or delivery path is exposed.

## Upgrade

The API command applies migrations and seeds before startup. This release includes migrations `0068_assistant_action_idempotency.sql` and `0069_assistant_action_evidence.sql`.

Update API and worker together, then verify `/health` before reconnecting ChatGPT with newly enabled scopes.
