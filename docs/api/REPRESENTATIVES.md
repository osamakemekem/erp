# Field Sales API

The dedicated Field Sales app runs on port 3404 through the workspace scripts. It uses the Company Workspace account and scoped grants. Its same-origin bridge forwards only Company authentication and Field Sales requests. A nonlocal deployment can set `REPRESENTATIVE_WEB_ORIGIN` to its HTTPS origin.

Endpoints are relative to `/api/v1/workspace/tenants/{tenantId}/companies/{companyId}/representatives`. Company mutations use JSON and the configured Company Workspace origin.

| Method and route | Behavior |
| --- | --- |
| GET `/setup` | Lists the actor's accessible branches, capabilities and profiles. |
| GET `/options/{resource}?branchId={id}&search={text}` | Searches eligible members, locations, customers, price lists, sales journals, cash journals, cash accounts or cash methods for setup. |
| POST `/profiles` and PATCH `/profiles/{id}` | Configures a branch representative, stock location, optional invoice journal and optional cash account, journal and method. |
| GET and POST `/profiles/{id}/customers` | Lists or assigns active customers and their company base-currency price lists. |
| GET `/profiles/{id}/visits?page={page}` | Lists scheduled and finished visits. |
| POST `/customers/{assignmentId}/visits` | Schedules a visit for an assigned customer. |
| PATCH `/visits/{id}/finish` | Completes or cancels a scheduled visit. Optional coordinates require a completion by the authorized profile holder. |
| GET `/customers/{assignmentId}/products?search={text}` | Lists current assignment prices and availability at the configured branch stock location. |
| GET `/customers/{assignmentId}/orders/{orderId}/billable` | Lists shipped quantities eligible for invoicing. |
| GET `/customers/{assignmentId}/open-invoices` | Lists eligible customer invoice balances. |
| POST `/customers/{assignmentId}/orders` | Submits a Sales order with current assigned prices. |
| POST `/customers/{assignmentId}/invoices` | Posts eligible delivered quantities through Sales and Ledger. |
| POST `/customers/{assignmentId}/collections` | Posts a cash receipt and allocates it through Treasury and Ledger. |
| GET `/profiles/{id}/history?page={page}` | Lists linked orders, invoices and collection receipts. |
| GET `/profiles/{id}/performance?from={date}&to={date}` | Returns operation counts and totals by currency and visit counts by status. |

The Sales Representative role can submit orders and record visits. Sales Representative Posting adds invoicing and collections. Field Sales Manager can configure profiles and customer assignments, view results and manage visits in granted branches. Field operations require an active assignment and posting under the representative's own profile.

Every order, invoice and collection requires a business date, reference and UUID idempotency key. The app stores drafts for an open session in IndexedDB and replays the same key after reconnection. The server returns the original posted record for an identical request and returns HTTP 409 when a replay differs or pricing and posting conditions have changed. Authentication and workspace screens are fetched over the network. After an offline reload, reconnect to sign in and resume saved drafts. Visit coordinates are requested only after the user selects completion with location. Browser geolocation requires permission and a secure context. [MDN Geolocation](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition)
