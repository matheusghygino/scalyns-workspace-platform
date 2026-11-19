# ADR-010: ERP Financial Integrity

## Status

Accepted

## Context

CRM data can often be edited or deleted with relatively low risk. ERP financial and inventory data requires stronger integrity because invoices, payments, expenses and stock movements affect reports and business decisions.

## Decision

ERP V1 will use stricter lifecycle rules:

- draft documents can be edited
- issued/confirmed documents require audit logs
- issued invoices/cobranças are voided, not deleted
- payments are voided/refunded, not deleted
- inventory movements are reversed/adjusted, not edited historically
- line items store snapshots of customer/item/pricing data

ERP V1 will not implement deep fiscal compliance or full accounting ledger.

## Consequences

- UI must show `Void`, `Cancel` or `Archive` depending on record type, not always `Delete`.
- Backend must reject destructive actions on issued/paid records.
- Audit logs are required for financial and inventory changes.
- Reports can trust historical records more reliably.
- Future fiscal/accounting features can be added without rewriting basic lifecycle rules.

## Related Documents

- [ERP Core Spec](../specs/10-erp-core.spec.md)
- [ERP Invoicing And Receivables Spec](../specs/15-erp-invoicing-receivables.spec.md)
- [ERP Inventory Spec](../specs/13-erp-inventory.spec.md)
- [Current financial integrity implementation and verification](../financial-integrity.md)
- [Approved ERP/Workspace evolution plan](../../../product/erp-workspace-evolution-plan.md)
