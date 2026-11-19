# Jobber reconciliation — v1.13.0-rc.5

API/worker: `matheushygino/scalyns-api:v1.13.0-rc.5`.
CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.5`.

## Behavior

- Each mutation, CRM record, external link and operation log commits in one transaction, serialized by connection. Repeated or concurrent requests reuse records.
- Reconciliation reads all CRM leads and connection links when matching the imported snapshot; the previous 1,000-lead / 2,000-link cutoffs cannot hide newly created records.
- Known contacts are reused by external identity, normalized phone or email, including secondary identifiers. Name-only or multiple candidates require an explicit link.
- Completed jobs, or completed one-off visits, create/update Won leads. Scheduled and recurring work uses the workspace's configured pipeline/stages. Cancelled work is excluded from pending lead creation.
- Customer service history supplies recurrence, job counts, first-sale context, last/next service dates and value totals separated by currency. New service jobs reuse the customer lead; existing Won leads retain their original sale value/date.
- Jobber imports and manual actions share the same lifecycle rules. Reading the queue does not write inferred links.
- Sales analytics use actual Won CRM leads, persisted sale values and CRM close dates, avoiding one sale per linked service. Recurrence analytics include history-backed CRM classifications.

## Existing records

1. Configure pipeline, Won stage, scheduled stage and recurring stage in the Jobber integration.
2. Open **Jobber Ops → Matched / Correspondências**.
3. Select the desired loaded records and use **Reconcile leads / Conciliar leads** to update existing cards and their service history.
4. Resolved records remain in Matched as reference, labeled Reconciled, and are excluded from pending creation/closing queues. The loaded snapshot may refill with other pending records.
5. Ambiguous matches stay actionable with a specific error; use Details → Link existing to identify the intended CRM record.

No automatic deletion or merging of pre-existing duplicate CRM cards is performed.

## Verification

```text
node scripts/test-integrations.mjs --jobber
node scripts/test-integrations.mjs --runtime
node scripts/test-integration-images.mjs --jobber-ops
```

The image/browser check requires `SCALYNS_PLAYWRIGHT_MODULE`; all provider responses are synthetic and PostgreSQL runs in disposable containers.
