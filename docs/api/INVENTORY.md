# Inventory API

The base path is `/api/v1/workspace/tenants/:tenantId/companies/:companyId/inventory`. Requests require a company session and the corresponding inventory permissions and entitlement. Writes require JSON from the company workspace origin.

| Operation | Path |
| --- | --- |
| Read warehouse setup and capabilities | `GET /setup` |
| Search stockable products and units | `GET /products?search=` or `GET /products?ids=` |
| Resolve an exact stockable product barcode | `GET /products/by-barcode?code=` |
| Read or set a stockable product's costing method | `GET /products/:id/cost-method`, `PATCH /products/:id/cost-method` |
| Add or update a warehouse or location | `POST /warehouses`, `POST /locations`, `PATCH /warehouses/:id`, `PATCH /locations/:id` |
| List documents, stock and history | `GET /documents`, `/balances`, `/valuation`, `/movements`, `/reservations` |
| Draft an inventory document | `POST /documents` with `idempotencyKey`, `kind`, `date`, `reference` and `lines` |
| Download an opening stock template, preview a file or create an opening stock draft | `GET /opening-stock/import-template`, `POST /opening-stock/import-preview`, `POST /opening-stock/import` |
| Read a document and its lines | `GET /documents/:id` |
| Edit draft metadata | `PATCH /documents/:id` |
| Post or cancel a document | `PATCH /documents/:id/post`, `PATCH /documents/:id/cancel` |
| Reserve or release a quantity | `POST /reservations`, `PATCH /reservations/:id/release` |
| Record or list physical counts | `POST /counts`, `GET /counts` |
| Configure and review reorder rules | `POST /reorder-rules`, `PATCH /reorder-rules/:id`, `GET /reorder-rules` |
| Review or acknowledge low-stock notifications | `GET /low-stock-alerts?state=open`, `PATCH /low-stock-alerts/:id/read` |
| Read or set a stockable product's tracking mode | `GET /products/:id/tracking-mode`, `PATCH /products/:id/tracking-mode` |
| Review lot and serial balances and trace history | `GET /tracking-balances`, `GET /tracking-history` |

Products start with moving weighted average. Inventory admins can set `{"method":"fifo"}` before the first posted stock movement. FIFO issues use the oldest layers at the source location. Transfers preserve receipt order and value. A supplier return uses layers from the original receipt, and a customer return restores the cost allocations from the original delivery. Document detail includes the allocation quantities, values and receipt references.

An active reorder rule opens a notification when unreserved stock drops below the minimum and resolves it on recovery or when the rule goes inactive. A repeat shortage opens a new notification. Acknowledgments belong to the signed-in recipient.

Stock starts untracked. Set `{"mode":"lot"}` or `{"mode":"serial"}` before the first stock posting for a product. Tracked receipts and positive adjustments take `traceInputs` with `code`, base-unit `quantity`, and optional `expiresOn`. Serials require one base unit per code. Outbound document lines can select exact codes or draw from eligible stock in expiry order. Deliveries skip expired stock. Returns retain the originating trace references. Balance and history routes accept `productId`, `locationId` and exact `code`. Balance reports can filter expired stock or stock expiring within 30 days.

Use decimal strings for quantities and values. Document lines identify a stockable product, unit and quantity. Receipts take a destination and total inbound value in company currency. Deliveries take a source and can consume an existing reservation. Transfers take both locations. Adjustment lines use one location and incoming adjustments specify value. Returns identify the original posted line and use its original location. The API rejects backdating across a later stock event for the product. The business date must be in an open fiscal period and no later than the company's current date.

Valued postings require a company inventory journal, eligible stock asset account and the relevant offset account. Receipt costing credits goods received not invoiced. Outbound deliveries debit cost of sales, and returns and adjustments use their documented offsets. Zero-value documents and transfers change quantities without posting an accounting value. Inventory control accounts accept inventory postings. Corrections to an integrated entry originate in inventory. A posted document or movement is immutable.

A physical count compares an observed quantity against the current base-unit balance. It rejects a stale observed balance. A nonzero variance posts an adjustment in the same transaction. Reorder rules compare available stock with a configured minimum and suggest replenishment up to the target.

`409` covers unavailable quantity, incompatible references, fiscal and document state conflicts, and changed retry payloads. `404` covers unavailable scope or access. The warehouse branch is descriptive in these company-wide inventory routes. Company-scoped permissions govern inventory access.

## Stock inactivity

`GET /inactivity` lists products with a positive current on-hand balance, grouped by location and ordered by longest inactivity first. Use `minimumDays` from 0 to 36500 (default 30), with optional `productId`, `locationId`, and `page`. The response includes the company-local `asOf` date, quantities on hand and reserved, the latest posted movement date and elapsed calendar days. A transfer counts as activity at both locations. Draft documents and reservations alone do not reset the movement date. In the workspace, use **Inventory → Stock inactivity**.

## Stock receipt aging

Use **Inventory → Stock receipt aging** or `GET /receipt-aging` with optional `productId`, `locationId`, and `page`. The report groups current on-hand quantities by product, location and source date. It uses lot or serial trace origins where available and FIFO layers for untracked FIFO stock. Transfers and returns keep their recorded origins. A positive adjustment takes its source date from the adjustment that introduced the stock.

An opening stock cohort shows the recorded cutover date and leaves its age blank. Untracked weighted-average quantity has no attributable receipt in the current data model and appears as **Receipt origin unavailable**. Its quantity still reconciles to on-hand stock. Ages count company-local calendar days. A posting dated after the report day shows its recorded date with no elapsed age.

## Opening stock import

Open **Inventory → Stock documents → Import opening stock**. The CSV and Excel templates use `sku,warehouseCode,locationCode,quantity,inboundValue,traceCode,expiresOn`. Supply quantities in the product's base unit and total inbound value per row in the company's base currency. Enter zero explicitly for unvalued stock. Supply one lot code per tracked row or one serial per serialized unit. The expiry date is optional for tracked stock. Keep serials and lot codes as text. [Import file formats](MASTER_DATA.md#import-file-formats)

Preview and confirmation take `date`, `reference`, `idempotencyKey`, optional `notes` and either `csv` or `xlsx`. The date must be current or past and in an open period. Preview checks the scoped product and location, trace information and total value. Confirmation creates one immutable opening draft per idempotency key and records the importing actor. A draft can be cancelled. Posting remains a separate action with inventory posting permission and records the posting actor.

Valued opening stock uses the inventory journal, an inventory asset account and the equity account mapped to `stockOpeningClearing` in Accounting setup. Posting moves stock through the existing lot, serial and costing rules and credits the dedicated opening account. A product can have opening stock in several locations on the same date. A location can receive opening stock for that product once. Once ordinary inventory activity starts for the product, further opening stock is refused. Posting rechecks these rules under the inventory write lock.
