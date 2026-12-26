# Sales API

The base path is `/api/v1/workspace/tenants/:tenantId/companies/:companyId/sales`. Sales reads require `sales.view` and the company sales entitlement. Writes require a company session, the workspace origin and JSON.

| Operation | Path |
| --- | --- |
| Read company currency, time zone and sales capabilities | `GET /setup` |
| Search customers, products with units, or price lists | `GET /options/:resource?search=` |
| List customer quotations or orders | `GET /documents?kind=quote&page=1` or `GET /documents?kind=order&page=1` |
| Read a document, lines and status history | `GET /documents/:id` |
| Create a quotation, direct order draft or order draft from an accepted quotation | `POST /documents` |
| Record sending, acceptance, submission or cancellation | `PATCH /documents/:id/decision` |
| Approve a submitted order and reserve stock | `PATCH /documents/:id/approve` |
| Cancel an approved order and release its reservations | `PATCH /documents/:id/cancel-approval` |
| Post all or part of an approved order delivery | `POST /documents/:id/deliveries` |
| Post a return against an original delivery | `POST /documents/:id/returns` |
| Post an invoice against deliveries | `POST /documents/:id/invoices` |
| Post a credit note against a return and its original invoice | `POST /invoices/:id/credit-notes` |
| Set the default price list for a customer | `PATCH /customers/:id/price-list` |
| Set a team member's commission rate | `PATCH /commission-members/:id/rate` |
| Queue a signed invoice or credit note for ETA | `POST /invoices/:id/e-invoices` |
| Report net revenue, cost and gross margin by order | `GET /margin?from=&to=&customerId=&page=` |

Creation requires `sales.create`, an idempotency key and a business date. A direct document includes the kind, active customer, currency and lines. Each line supplies a product, unit, quantity and optional discount percentage as decimal strings. Supply an explicit unit price or an active price list in the same currency. List prices are per base unit and convert by the selected unit factor. A converted order takes an accepted `quoteId` and copies the source snapshots. Its date must fall within the quotation's validity period. An accepted quotation can be converted once.

Status changes require `sales.update`. A draft quotation can be marked `sent` and then `accepted`. A draft order can be marked `submitted`. Drafts, sent or accepted quotations, and submitted orders can be cancelled. A converted quotation retains its link to the resulting order.

Approval requires `sales.approve`. Send an open fiscal business `date` and `locations`, an object keyed by stockable order line ID with the warehouse location ID as its value. Service lines reserve no stock. Approval compares approved order commitments and the proposed order against the customer's credit limit in company currency. It acquires a company transaction lock before calculating exposure or reserving available stock. Cancellation uses the same permission and releases the order's reservations while retaining its history. Inventory's direct release operation rejects an active sales reservation.

Deliveries and returns require `sales.post`, an idempotency key, fiscal `date`, `reference`, and lines with a `lineId` and decimal `quantity`. A delivery refers to order lines and uses their reserved stock. A return refers to original delivery lines and brings stock back to the shipment location at its original issue cost. Service quantities track fulfillment without a stock document. The stock engine posts any valuation effects to inventory and cost of sales. Cancelling a partially fulfilled order releases only its unused reservations. Posted deliveries stay available for returns and invoicing. The cancelled order's remaining exposure reflects open fulfilled quantities or the uncredited invoice balance, whichever is higher.

Invoices and credit notes use the same posting fields plus a sales `journalId`. For invoices, `lineId` identifies a delivery line. For credits, it identifies a return line connected to an invoice line. Invoices post revenue, output tax and receivables. Credits reverse the matched quantities and amounts using the original invoice's accounts and rate snapshot. Due dates use the order's snapshotted terms. Payment allocation follows in P11.

Use **Sales → Sales gross margin** with sales and inventory read permissions for the company. Net revenue excludes tax and uses the invoice or credit date. Cost uses linked stock issues and returns on their movement dates. An unbilled delivery can show cost before revenue. The report uses company currency and totals all matching orders across pages. Manual journal adjustments and stock movements without a sales shipment are outside its scope.

Settings require `sales.admin`. Assign a customer a `priceListId` or clear the assignment with `null`. A direct document with unpriced lines can use the customer's active default list in its currency. Configure `percent` as a decimal from zero to 100 for the member who creates an order. Posted invoices record commission against base net revenue. Credits use the original commission rate even if settings later change. Records are visible to the eligible member and sales administrators.

ETA queuing requires `sales.admin`, `sales.post` and the accounting entitlement. Send `mode` as `preprod` or `production`, and `signedDocument` as the original JSON text from the authorized signing system. The submission must match the immutable document number, type and base total. A credit note also needs the original invoice's registered ETA reference in that environment. Each mode has its own persisted state and provider references. The lookup response omits signed invoice payloads.

Enable processing in the existing worker with `ERP_ETA_MODE`, `ERP_ETA_TENANT_ID`, `ERP_ETA_COMPANY_ID`, `ERP_ETA_ISSUER_ID`, `ERP_ETA_CLIENT_ID` and `ERP_ETA_CLIENT_SECRET`. The issuer ID is the configured tax registration number. Provide credentials through the worker environment. The worker leases one scoped record at a time, rechecks the submitter's permission, polls accepted submissions and retries safe throttling or read failures. It flags an uncertain POST outcome for review. The signing system, taxpayer credentials and live or pre-production service access are external dependencies. [ETA submission](https://sdk.invoicing.eta.gov.eg/einvoicingapi/01-submit-documents/) · [ETA status](https://sdk.invoicing.eta.gov.eg/einvoicingapi/09-get-submission/) · [ETA environments](https://sdk.invoicing.eta.gov.eg/faq/)
