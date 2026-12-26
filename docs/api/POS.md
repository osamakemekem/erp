# Point-of-sale API

The base path is `/api/v1/workspace/tenants/:tenantId/companies/:companyId/pos`. An active company session, the POS entitlement and the appropriate branch grant are required. Terminal settings require `pos.admin`, checkout requires `pos.operate`, and refunds require `pos.refund`.

| Operation | Route |
| --- | --- |
| Discover terminals and cashier capabilities | `GET /setup` |
| Read terminal setup choices | `GET /options/:resource` |
| Create or update a terminal | `POST /terminals`, `PATCH /terminals/:id` |
| Read tender settings and configuration choices | `GET /terminals/:id/channels`, `GET /terminals/:id/tender-options/:resource` |
| Add or change a tender channel | `POST /terminals/:id/channels`, `PATCH /channels/:id` |
| Open or list shifts | `POST /terminals/:id/shifts`, `GET /terminals/:id/shifts` |
| Read or close one shift | `GET /shifts/:id`, `PATCH /shifts/:id/close` |
| Look up a terminal's products | `GET /terminals/:id/products?barcode=` or `GET /terminals/:id/products?search=` |
| Post a checkout or refund | `POST /shifts/:id/checkout`, `POST /shifts/:id/refunds` |
| Read receipts | `GET /terminals/:id/receipts`, `GET /receipts/:id` |

A terminal uses a location and cash drawer in its branch, an active walk-in customer, a base-currency price list and a sales journal. Configure a tender channel with an existing treasury method, account and matching journal. Cash routes to the terminal drawer. Other tenders route to an eligible bank account in the branch.

An open shift records the counted opening cash and the opening ledger balance. Expected closing cash is the opening count plus net posted drawer movement during the shift. A discrepancy requires an explanation. A terminal can have one open shift.

A checkout contains an `idempotencyKey`, item lines with base `unitId`, decimal `quantity`, `expectedPrice` and `discountPercent`, and tender lines with `channelId`, `amount` and optional `reference`. Noncash tenders require a reference from the payment terminal. The server validates catalog prices, stock, tax and the exact sum of tenders. The receipt links the sale, inventory shipment, fiscal invoice and collections in one database transaction.

A full refund takes the original `receiptId` and a new `idempotencyKey`. It requires an open shift at the original terminal. The refund posts a linked goods return, credit note and exact tender reversals. The workspace stores unsent sale requests by operator, terminal and shift. It retries them after reconnection using the same idempotency key and retains rejected requests for cashier review. An offline register can search products already cached on that device.
