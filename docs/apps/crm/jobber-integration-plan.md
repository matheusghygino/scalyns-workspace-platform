# Jobber Integration Plan

## Goal

Integrate Jobber as configurable operational data for customers that use both Jobber and Scalyns CRM.

The integration must not make Jobber the CRM source of truth. The first purpose is comparison, reporting, and reconciliation: identify whether clients, requests, scheduled work, completed visits, jobs, and invoices in Jobber match what the sales team records in Scalyns CRM.

## V1 - Read-only connector

Implemented as a safe first step, similar to the Slack bring-your-own-app setup.

- Add `Jobber` to the connector registry.
- Let the workspace save Jobber App `Client ID` and `Client Secret` in the UI.
- Show the OAuth Redirect URL in the UI.
- Use OAuth authorization code flow with Jobber.
- Store access and refresh tokens in `oauth_tokens`.
- Run manual sync from the connector screen.
- Query Jobber GraphQL for read-only samples of:
  - account
  - clients
  - requests
  - jobs
  - visits
  - invoices
- Save the last read-only sync summary in `connector_configs.config.jobber.lastSyncSummary`.
- Do not create contacts, leads, activities, or stage movements automatically in V1.

## V2 - Normalized Jobber data

Add persistent tables when the V1 OAuth and sync flow is validated with a real Jobber account.

Initial implementation added persistent read-only storage and a basic connector UI data viewer.

- `jobber_clients`
- `jobber_requests`
- `jobber_jobs`
- `jobber_visits`
- `jobber_invoices`
- `jobber_sync_state`

Each table should include:

- `workspaceId`
- `connectorConfigId`
- `jobberId`
- normalized fields used for reports
- `rawPayload`
- `createdAt`
- `updatedAt`
- `syncedAt`

Current V2 slice:

- Manual sync fetches paginated Jobber clients, requests, jobs, visits, and invoices.
- Records are upserted by connector config and Jobber ID.
- Connector screen can display imported records by entity.
- CRM records are still not changed automatically.

## V3 - CRM reconciliation

Add configurable matching logic without treating Jobber as authoritative.

- Match Jobber clients to CRM contacts/organizations by email, phone, name, and address.
- Match Jobber requests/jobs to CRM leads by client, address, title, source, and dates.
- Show warnings for:
  - Jobber client missing in CRM
  - CRM lead missing Jobber job
  - Jobber completed job but CRM lead still in an earlier stage
  - Jobber invoice issued/paid but CRM revenue missing

## V4 - Dashboard datasets

Add analytics datasets powered by normalized Jobber data.

- Jobs scheduled by period
- Jobs completed by period
- Visits scheduled/completed by user
- Requests by source
- Invoices issued
- Invoices paid
- Open/overdue invoices
- CRM vs Jobber reconciliation score

## V5 - Optional CRM actions

Only after explicit user configuration, add suggested or manual actions.

- Create CRM contact from Jobber client.
- Create CRM lead from Jobber request/job.
- Suggest moving CRM lead when Jobber confirms job completion.
- Suggest marking revenue when Jobber invoice is paid.

Default behavior should remain read-only unless a workspace explicitly enables automation.

## SaaS Managed App Future

Long term, Scalyns should use a central managed Jobber app.

- Customer clicks `Connect Jobber`.
- Customer authorizes the Scalyns Jobber app.
- Customer does not need to create a Jobber Developer Center app.
- Scalyns manages callback URLs, scopes, token refresh, and app review requirements.

Before offering this commercially, validate:

- Jobber app scopes required for clients, requests, jobs, visits and invoices.
- Whether the customer's Jobber plan allows API/app access.
- Jobber marketplace/app review requirements.
- Disconnect webhook requirements for published apps.
- Rate limits and pagination behavior for production-sized accounts.
