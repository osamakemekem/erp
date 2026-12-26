# Purchasing API

The base path is `/api/v1/workspace/tenants/:tenantId/companies/:companyId/purchases`. The API uses a company session, purchasing permissions and the tenant feature entitlement. Writes require JSON and the company workspace origin.

| Operation | Path |
| --- | --- |
| Read capabilities, receiving locations and purchase journals | `GET /setup` |
| Search active products and suppliers | `GET /products?search=`, `GET /suppliers?search=` |
| Read dated prices for a supplier, product, unit and currency | `GET /supplier-prices?supplierId=&productId=&unitId=&currency=&page=` |
| Add or update a dated price | `POST /supplier-prices` |
| Report supplier delivery performance | `GET /supplier-delivery?from=&to=&supplierId=&page=` |
| List and inspect records | `GET /:collection`, `GET /:collection/:id` |
| Create a draft request or purchase order | `POST /requests`, `POST /orders` |
| Submit, approve, reject, cancel or close | `PATCH /requests/:id/decision`, `PATCH /orders/:id/decision` |
| Request, record and close quotations | `POST /quotes`, `PATCH /quotes/:id/response`, `PATCH /quotes/:id/close` |
| Record partial stock or service receipts | `POST /orders/:id/receipts` |
| Post a bill against receipts | `POST /orders/:id/bills` |
| Post a return against the received lines | `POST /orders/:id/returns` |
| Post a supplier debit note against a return and bill | `POST /bills/:id/debit-notes` |

Collections are `requests`, `quotes`, `orders`, `receipts`, `bills` and `returns`. Quotes can belong to an approved request, and a received quote can populate a purchase order. PostgreSQL allocates a number per company, document type and year. Purchase order lines snapshot quantities, price, product, unit conversion and tax details. Read a record to retrieve its activity. Order details include related receiving, billing and return documents.

Supplier price writes require `purchases.update`. The body contains `supplierId`, `productId`, `unitId`, `currency`, `effectiveFrom`, optional `effectiveThrough` and a decimal string `unitPrice`. Saving the same key and start date updates that row. A direct order line can omit `unitPrice` to select the most recently effective matching price on the order date, inclusive of both endpoints. A missing match fails the whole order. Explicit prices and received quotations keep their agreed values. Existing orders and idempotent retries retain their original price snapshots when a list changes.

Receipts, returns, bills and debit notes require an open fiscal date. The server locks the company transaction before measuring remaining quantities and creating inventory or ledger effects. Money and quantity inputs use decimal strings. Goods receipts increase inventory at the approved net price and receipt exchange rate. Service receipts establish receipt quantity without stock movement. Bills clear goods received not invoiced for stocked goods, recognize service expense and input tax, and establish the vendor payable. A changed unit price requires approval and a reason. Document currency amounts and rate snapshots are retained on the bill. Its ledger posting uses company currency so historical receipt amounts clear exactly.

Stock returns use the inventory movement engine. The purchase return records the originating receipt cost and any difference between that amount and the stock issue cost. Supplier debit notes use the original bill and completed returns, consume only remaining creditable amounts and reverse the matched accounting amounts. Posted inventory receipts, returns and bills retain their accounting links and source history. Vendor payments and applications follow in P11.

In **Purchasing → Supplier delivery performance**, enter an order date range and optionally select a supplier. The end date also limits which receipts count. The report includes currently approved and closed orders from the date range. An order is fully received on the first date by which every line's cumulative receipt quantity reaches the ordered amount. A completed order is on time if that date is on or before its expected date. Incomplete orders with an expected date before the cutoff count as overdue. Orders without expected dates have a separate count. Supplier returns retain their own records and leave the receipt completion date intact.
