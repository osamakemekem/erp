# Contacts and catalog API

The base path is `/api/v1/workspace/tenants/:tenantId/companies/:companyId/master`. Company sessions and module capabilities constrain every request. Write requests require JSON and the company workspace origin.

| Operation | Path |
| --- | --- |
| List records | `GET /:collection?page=1&status=active` |
| Read a record and its activity | `GET /:collection/:recordId` |
| Create a record | `POST /:collection` |
| Edit a record | `PATCH /:collection/:recordId` |
| Archive or restore | `PATCH /:collection/:recordId/status` with a boolean `active` |
| Download a contact CSV template | `GET /contacts/import-template` |
| Preview a contact import | `POST /contacts/import-preview` with `{ "csv": "…" }` |
| Import contacts | `POST /contacts/import` with the same JSON body |
| Download a product CSV template | `GET /products/import-template` |
| Preview a product import | `POST /products/import-preview` with `{ "csv": "…" }` |
| Import products | `POST /products/import` with the same JSON body |

The contacts collections are `contacts`, `addresses` and `people`. Contacts support both customer and supplier roles, payment terms in days, credit limits and optional accounts. `addresses` and `people` can filter by the owning contact using `parentId`.

The catalog collections are `categories`, `units`, `products`, `conversions`, `price-lists` and `prices`. A product uses an active category and a base unit. Service products prohibit an inventory account. A conversion specifies how many base units one alternate unit contains. Product prices apply to the base unit in the price list currency. A priced product or product with conversions keeps its base unit, and a price list with prices keeps its currency. Optional account references require eligible ledger account types.

List status accepts `active`, `archived` and `all`. Search covers identifiers and names on the master lists and labels or names on contact subrecords. Money and quantities use decimal strings. Creation and replacement requests use the same field schema. Archived masters remain readable for history. A new detail cannot reference an archived master. Identifier conflicts, wrong-company references and invalid state changes return `409`. Validation errors return `400`. Unavailable company data and insufficient scopes return `404`.

## Import file formats

For contacts, products, employees and opening balances in Accounting, Inventory and Treasury, get the CSV template from the import screen or add `?format=xlsx` to its template URL for Excel. Upload UTF-8 CSV as `{ "csv": "…" }` or a base64-encoded Excel workbook as `{ "xlsx": "…" }` to the preview and confirmation routes. Include any other fields required by the route. A CSV file is limited to 64 KiB and an Excel file to 128 KiB. Both accept up to 250 data records under the template header.

Use one visible Excel worksheet with the exact template columns. Keep identifiers, phone numbers and barcodes as text to preserve leading zeroes or prefixes. Use plain values and `YYYY-MM-DD` dates. Formulas, merged cells, hidden rows, and workbooks with unsupported embedded parts are rejected. Save a values-only copy when importing from a workbook that uses calculations.

Invalid workbook contents return HTTP 400. A reader startup failure, parsing deadline or worker failure returns HTTP 503 before the import writes records. Retry the same request when the service is available. The `import.workbook.unavailable` warning records the reason and duration.

## Contact import

The Contacts workspace offers templates, preview and confirmation to users who can view and create contacts for the selected company. Keep the template columns in order. Use `true` or `false` for `customer` and `supplier` and set at least one to `true`. Empty payment days default to zero. Credit limits use the company base currency. In CSV, quote text fields containing commas, quotation marks or newlines.

Preview reports each import record and leaves the contacts unchanged. Blank records are ignored. Commit checks the current company data again under the company lock. Duplicate codes within the file, archived records with the same code and conflicting contact details stop the entire import. Matching active contacts are counted as existing. The response reports `created` and `existing`, so concurrent retries preserve a single creation event per contact. The ordinary contact activity history records the actor and creation time.

## Product import

Open Products in the catalog and download a template. The fields are `sku,name,kind,categoryCode,unitCode,barcode`. Use `stockable` or `service` for `kind`. The category and base-unit codes must belong to active records in the selected company. Keep barcodes as text to preserve leading zeroes. The shared import file size and record limits apply.

Catalog creation permission is required. Preview reports duplicate SKUs or barcodes, conflicting product data and unresolved references. Confirmation resolves the references again and creates the eligible records in one transaction. Existing active matches are counted separately. The import creates the product and its ordinary audit record. Product variants, prices, conversions, and opening stock use their own workflows.
