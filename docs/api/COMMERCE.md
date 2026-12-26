# E-commerce connector protocol

The Company Workspace E-commerce tab configures a store connection to a branch stock location and an active company base-currency price list. The provider field identifies the adapter on the store side. ERP exposes the same signed contract to each adapter. The store sends order and refund events to ERP and pulls catalog, availability and fulfillment snapshots. This works without giving ERP a provider URL. Live store credentials and provider acceptance remain open.

Use a random base64url signing key of at least 32 bytes. ERP encrypts it for the connection. The key is entered at creation or rotation and omitted from setup and event responses. The integration runs under the Company identity that last saved the connection, and the worker checks that identity's scoped grants and feature access when processing. The identity needs the Sales, Contacts, Catalog and Inventory permissions used by the connection and the Sales posting permission for credit notes.

## Provider requests

Send JSON to `POST /api/v1/commerce/{connectionId}/webhook` or `POST /api/v1/commerce/{connectionId}/feed` over HTTPS outside local development.

- Set `X-ERP-Timestamp` to the current Unix time in seconds. The accepted clock window is five minutes.
- Set `X-ERP-Signature` to `sha256=` followed by the lowercase HMAC-SHA256 hex digest. Sign the timestamp, a period, the connection UUID, a period and the exact UTF-8 request body in that order.
- An invalid signature, inactive connection, missing grant or unknown connection returns 404. An authenticated request with invalid JSON fields returns 400. Reusing an identifier with different content returns 409.

The API verifies the signature against the raw body before accepting the event. It compares digests in constant time. [NestJS request bodies](https://docs.nestjs.com/faq/raw-body) · [GitHub webhook signature guidance](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries)

| Endpoint and topic | JSON fields and result |
| --- | --- |
| Webhook `order.created` | `data` contains `externalId`, `date`, `currency`, `customer` with `externalId`, `name`, optional `email` and `phone`, and `lines` with `sku`, `quantity` and `unitPrice`. ERP links the store customer, verifies the current ERP price and submits one Sales order for approval. |
| Webhook `refund.created` | `data` contains `externalId`, `orderExternalId`, `invoiceId`, `date`, `amount` and `lines` with the posted sales-return `lineId` and `quantity`. ERP verifies that the original invoice belongs to the linked order, applies the Sales credit rules and compares the posted amount. Treasury and provider cash payout are separate workflows. |
| Feed `catalog.snapshot` | Send a UUID `requestId` and optional `after` from the prior result. ERP returns a page of product and variant data, active flags, prices, and stock available at the connection's location. For a new snapshot, use a fresh request ID. |
| Feed `order.status` | Send a UUID `requestId` and the order `externalId`. ERP returns status, shipments, stock returns, invoice references and credit notes for the linked order. |

Dates use `YYYY-MM-DD`. Amounts and quantities are decimal strings. The webhook returns HTTP 202 with the event ID and state. Send the same event again with a fresh signature to read its current state and result. The worker applies business effects and updates the event in a single transaction. When review is required, the workspace shows the reason and allows authorized managers to retry the same event after correcting its data dependencies. A feed request ID replays its original snapshot.

## Company management

These routes are relative to `/api/v1/workspace/tenants/{tenantId}/companies/{companyId}/commerce`.

| Method and route | Function |
| --- | --- |
| GET `/setup` | List permitted branches and configured store connections. |
| GET `/options?branchId={id}` | List active stock locations and company price lists for setup. |
| POST `/connections` | Create a store connection with branch, provider, stock location, price list and signing key. |
| PATCH `/connections/{id}` | Update settings or rotate the credential using the current version. Deactivation disables provider access. |
| GET `/connections/{id}/events?page={page}` | List inbound and outbound activity, status, reason and attempts. |
| PATCH `/connections/{id}/events/{eventId}/retry` | Requeue an event that requires review. |
