# ERP Customers And Vendors Spec

## Overview

Customers and vendors are ERP entities. They can link to CRM contacts and organizations, but ERP owns billing and financial data.

---

## Entities

### Customer

Required fields:

- `workspace_id`
- `display_name`
- `status`

Optional fields:

- `crm_contact_id`
- `crm_organization_id`
- `billing_name`
- `tax_id`
- `primary_email`
- `primary_phone`
- `billing_address`
- `shipping_address`
- `payment_terms_id`
- `owner_membership_id`
- `notes`
- `custom_fields`

Statuses:

- `active`
- `inactive`
- `archived`

### Vendor

Required fields:

- `workspace_id`
- `display_name`
- `status`

Optional fields:

- `crm_contact_id`
- `crm_organization_id`
- `legal_name`
- `tax_id`
- `primary_email`
- `primary_phone`
- `billing_address`
- `payment_terms_id`
- `expense_category_id`
- `notes`
- `custom_fields`

Statuses:

- `active`
- `inactive`
- `archived`

---

## Rules

- A CRM organization can be linked to one or more ERP roles when needed.
- The same real-world company can be customer and vendor.
- Archiving is preferred over deleting when records have transactions.
- Hard delete is allowed only when no dependent ERP documents exist.
- Tax ID is optional in V1.
- Billing address is optional in V1 but should be supported.

---

## CRM Linking

Customer/vendor creation should allow:

- search CRM organizations
- search CRM contacts
- create ERP record from CRM organization/contact
- keep ERP billing data editable independently

---

## Endpoints

Expected endpoints:

```txt
GET    /erp/customers
POST   /erp/customers
GET    /erp/customers/:id
PATCH  /erp/customers/:id
DELETE /erp/customers/:id

GET    /erp/vendors
POST   /erp/vendors
GET    /erp/vendors/:id
PATCH  /erp/vendors/:id
DELETE /erp/vendors/:id
```

---

## UI Requirements

- list view with search, status and owner filters
- detail page or modal with financial summary
- visible CRM link when connected
- quick actions to create quote, order, invoice/cobrança or expense
- responsive card layout on mobile

---

## i18n Labels

| Key | en | pt-BR |
|---|---|---|
| `erp.customers` | Customers | Clientes |
| `erp.vendors` | Vendors | Fornecedores |
| `erp.billing_name` | Billing name | Nome de cobrança |
| `erp.tax_id` | Tax ID | Documento fiscal |
| `erp.payment_terms` | Payment terms | Condições de pagamento |
