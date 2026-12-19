# Purchasing and inventory

Phase 3 uses the existing procurement approval and department budget records. It adds purchase orders, warehouse receiving, and a per-location inventory ledger.

## Configure and work through an order

1. Create an active warehouse with a unique code and delivery address. Give the people who physically confirm deliveries the Warehouse Officer role.
2. Use the supplier catalogue to mark each physical product that should create stock movements. Existing products default to non-stock. Services are always non-stock. Changes to a product's stock classification are allowed before it has tracked order or movement history.
3. Approve a purchase requisition through the existing workflow. In Purchase orders, choose the approved request and a destination warehouse. Conversion copies the approved delivery date, supplier, SKUs, quantities and prices. Stock-tracked products must still use the approved unit of measurement. The resulting draft snapshots the ship-to address and supplier payment terms. A requisition has one order, including after cancellation.
4. Issue the draft. Use Download PDF to obtain a supplier-facing document with the number, status, delivery information, lines and total. Issuance records the state inside OpsFlow. Delivery of the PDF to a supplier is manual.
5. A Warehouse Officer records the warehouse, delivery reference, receipt date, and accepted, damaged and rejected quantities for each delivery. The receipt date can fall between the UTC order issuance date and today. A receipt and its stock movements are written together.
6. Close the order after all deliveries are settled, or close a partial order with a reason to release what will never arrive. Cancel an order before any delivery to release its entire commitment.

Each order has a tenant-local number. Once created, the approved quantities and prices cannot be changed on the order. The approval version and amount remain in the original requisition history. The purchase order detail has a timeline of recent events and a separately paginated receipt history. The supplier detail links to that supplier's orders.

## States and quantities

| State | Meaning |
| --- | --- |
| Draft | The approved requisition has been converted. |
| Issued | Warehouse officers can confirm a delivery. |
| Partially received | A receipt exists and some ordered quantity is still outstanding. |
| Received | Every ordered quantity has a receipt disposition. |
| Closed | Receiving is finished. The remaining unused commitment has been released. |
| Cancelled | The order ended before any delivery. The full commitment was released. |

Outstanding quantity equals ordered minus accepted, damaged, and rejected. All three dispositions consume the corresponding ordered quantity. Only accepted, stock-tracked products add warehouse stock. Replacement quantities would require a separate approved request. The accepted value is tracked for stock products, non-stock products and services alike. A delivery reference can be used once per order. Exact retries with the same receipt operation key return the recorded receipt.

## Stock and alerts

Inventory shows the on-hand balance and optional low-stock threshold for each item and warehouse. A stock balance appears once an item has a movement or threshold at that location. The Stock movements screen lists each receipt, transfer and adjustment. Transfers record paired movements and preserve the organization total. Adjustments and transfers require a reason, and each movement records the quantity immediately after it was applied. Balances use three decimal places.

A stock balance is low when its quantity is strictly below its threshold. Confirming receipts or transfers updates the balance and updates the alert state in the same transaction. Setting a threshold above the current quantity or crossing below it creates one durable notification event. Replenishment clears the low-stock state and allows a future crossing to trigger a fresh alert. Alerts for inactive locations are excluded from the low-stock view. Enter an empty threshold to disable alerts for that stock position.

## Budget accounting

| Measure | Effect of purchasing |
| --- | --- |
| Reserved | Approval-stage hold from Phase 2. Converting or receiving an order does not change it. |
| Committed | The approved request amount stays committed at conversion and issuance. Cancellation releases all of it. Closure releases the difference between the order total and accepted value. The accepted value remains committed until future invoice posting. |
| Received | The value of accepted order quantities. OpsFlow rounds each line's cumulative accepted quantity times its unit price to four decimal places, half up, then adds the lines. This avoids delivery-splitting rounding differences. |
| Spent | Posted expenditure for a later invoice workflow. A goods receipt does not post expenditure. |

Stock receipts, budget releases, transitions, audit events, and notification records use serializable transactions with bounded retries. PostgreSQL constraints also protect balances and quantities. Recipient alerts share the procurement outbox and BullMQ worker. Phase 3 notifications are visible in the workspace.

## Permissions

- Owners and administrators manage warehouses. Owners, administrators, and procurement officers convert, issue, close and cancel orders.
- Warehouse officers confirm receipts and record stock transfers and adjustments. Warehouse officers, owners and administrators can maintain thresholds.
- Procurement, warehouse, and finance officers, owners, and administrators can view operational order and inventory records within their organization. Other employees can view orders and receipts for their own requisitions.

See the [Phase 3 acceptance report](phase-3-acceptance.md) for verification results and screenshots.
