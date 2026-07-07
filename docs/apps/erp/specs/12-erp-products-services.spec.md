# ERP Products And Services Spec

## Overview

Products and services are sellable or purchasable items used in quotes, orders, invoices/cobranças, expenses and inventory.

---

## Item Types

- `product`
- `service`

Products can track inventory.

Services do not track inventory.

---

## Product / Service Entity

Required fields:

- `workspace_id`
- `name`
- `type`
- `status`

Optional fields:

- `sku`
- `description`
- `category_id`
- `unit_id`
- `sales_price`
- `cost_price`
- `currency`
- `track_inventory`
- `reorder_point`
- `barcode`
- `custom_fields`

Statuses:

- `active`
- `inactive`
- `archived`

---

## Units

ERP should support units such as:

- each
- hour
- day
- month
- kg
- liter
- meter
- box

Units should be configurable later, but V1 can seed common units.

---

## Categories

Categories help reporting and filtering.

Examples:

- Cleaning Services
- Labor
- Materials
- Equipment
- Products
- Subscriptions

---

## Rules

- SKU should be unique per workspace when provided.
- Archived items cannot be added to new documents.
- Existing documents keep item snapshot data even if item is later edited.
- Product line items should store name, SKU, unit price and tax/future metadata as snapshot fields.
- Inventory tracking can be enabled only for `product` type.

---

## Endpoints

```txt
GET    /erp/items
POST   /erp/items
GET    /erp/items/:id
PATCH  /erp/items/:id
DELETE /erp/items/:id

GET    /erp/item-categories
POST   /erp/item-categories
PATCH  /erp/item-categories/:id
DELETE /erp/item-categories/:id

GET    /erp/units
```

---

## UI Requirements

- products and services list with type filter
- create/edit modal or page
- inventory summary for tracked products
- price and cost visible to users with appropriate permissions
- mobile-friendly item cards

---

## i18n Labels

| Key | en | pt-BR |
|---|---|---|
| `erp.products_services` | Products & Services | Produtos e Serviços |
| `erp.product` | Product | Produto |
| `erp.service` | Service | Serviço |
| `erp.sku` | SKU | SKU |
| `erp.track_inventory` | Track inventory | Controlar estoque |
