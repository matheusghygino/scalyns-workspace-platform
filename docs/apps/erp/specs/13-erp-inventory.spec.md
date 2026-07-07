# ERP Inventory Spec

## Overview

Inventory is included in ERP V1. It should support basic stock control for commerce and product-based services.

---

## Entities

### Inventory Location

Required fields:

- `workspace_id`
- `name`
- `status`

Optional fields:

- `description`
- `address`
- `is_default`

Statuses:

- `active`
- `inactive`

### Stock Balance

Derived or stored balance by:

- `workspace_id`
- `item_id`
- `location_id`

Quantities:

- `quantity_on_hand`
- `quantity_reserved` optional V1.5
- `quantity_available`

### Inventory Movement

Required fields:

- `workspace_id`
- `item_id`
- `location_id`
- `type`
- `quantity`
- `occurred_at`

Types:

- `initial_stock`
- `purchase`
- `sale`
- `adjustment_in`
- `adjustment_out`
- `transfer_in`
- `transfer_out`
- `return`
- `reversal`

Optional fields:

- `source_type`
- `source_id`
- `notes`
- `created_by_membership_id`

---

## Rules

- Only products with `track_inventory = true` generate stock balances.
- Services never generate stock movements.
- Stock movements are append-only after creation.
- Corrections should create reversal/adjustment movements, not edit historical movements.
- Negative stock can be allowed or blocked based on ERP settings.
- Low stock is when `quantity_available <= reorder_point`.

---

## Document Integration

Inventory can be affected by:

- order fulfillment
- invoice issue if no order exists
- manual stock adjustment
- purchase/expense future integration

V1 should start with explicit stock movements and simple automatic sale movement when order/invoice is fulfilled or issued depending on setting.

---

## Endpoints

```txt
GET    /erp/inventory/locations
POST   /erp/inventory/locations
PATCH  /erp/inventory/locations/:id
DELETE /erp/inventory/locations/:id

GET    /erp/inventory/balances
GET    /erp/inventory/movements
POST   /erp/inventory/movements
POST   /erp/inventory/movements/:id/reverse
```

---

## UI Requirements

- inventory dashboard with low stock alerts
- stock balances by product/location
- movement history
- adjustment modal
- mobile-friendly stock cards
- clear warnings when stock is insufficient

---

## i18n Labels

| Key | en | pt-BR |
|---|---|---|
| `erp.inventory` | Inventory | Estoque |
| `erp.location` | Location | Local |
| `erp.quantity_on_hand` | Quantity on hand | Quantidade em estoque |
| `erp.low_stock` | Low stock | Estoque baixo |
| `erp.stock_adjustment` | Stock adjustment | Ajuste de estoque |
