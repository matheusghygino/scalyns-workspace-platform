# ADR-008: ERP As Second App

## Status

Accepted

## Context

Scalyns Workspace Platform started with CRM as the first app. Existing docs mentioned several potential next apps, including Email Hub, Marketing, Support, Projects, Billing and ERP.

The product direction now prioritizes an ERP as the second independent app because it completes the business loop after CRM: customer, product/service, inventory, quote, order, invoice/cobrança, payment and expense.

## Decision

ERP will be the second independent app in Scalyns Workspace Platform.

It will use:

- app key `erp`
- frontend `apps/erp-web`
- backend modules under `apps/api`
- database tables prefixed with `erp_`
- permissions under `erp.*`

Email, Automations, Analytics and Connectors may remain CRM modules or cross-app capabilities for now. They are not the second independent app.

## Consequences

- Platform docs must refer to ERP as App 2.
- The app launcher must eventually support ERP.
- Workspace app activation must include `erp`.
- ERP must not be built as a CRM sidebar page.
- ERP must be bilingual and responsive from V1.

## Related Documents

- [ERP Product Vision](../product/08-erp-product-vision.md)
- [App Catalog](../../../platform/01-app-catalog.md)
- [Frontend App Architecture](../../../architecture/07-frontend-app-architecture.md)
