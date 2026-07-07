# ADR-009: CRM And ERP Customer Boundary

## Status

Accepted

## Context

CRM already manages contacts, organizations and leads. ERP needs customers and vendors for financial and operational workflows.

Using CRM contacts/organizations directly as financial customers would make billing, tax, vendor and audit requirements harder to model.

## Decision

ERP will have its own `customers` and `vendors` entities.

ERP customers/vendors may link to CRM contacts and organizations through nullable reference IDs.

CRM remains the owner of leads, pipeline, contacts and organizations.

ERP remains the owner of customers, vendors, items, inventory, quotes, orders, invoices/cobranças, payments and expenses.

## Consequences

- A CRM organization can become an ERP customer without moving out of CRM.
- A CRM organization/contact can be linked to both customer and vendor records when needed.
- ERP can store billing-specific fields independently from CRM.
- Cross-app links require permission checks.
- Reporting can connect lead source to revenue through explicit references.

## Related Documents

- [ERP CRM Integration](../product/10-erp-crm-integration.md)
- [Cross-App Data Sharing](../../../architecture/09-cross-app-data-sharing.md)
