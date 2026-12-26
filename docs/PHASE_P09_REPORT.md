# P09 Purchasing verification

P09 passed the full local `pnpm verify` gate on 12 December 2026. Frozen dependency installation, lint, strict type checking, all 10 build tasks, six Jest tests, 29 Playwright tests and BullMQ readiness passed.

The existing ERP Compose services were healthy. API readiness confirmed PostgreSQL and Redis connectivity. Prisma applied the additive supplier price migration to the existing `public` and `erp_auth_verify` schemas. The public schema had no Prisma data-model drift. Verification used ERP-scoped browser, API and worker processes and made no database resets.

- The API journey submitted and approved a requisition, recorded a supplier quotation, converted it into an approved order, and posted partial goods and service receipts. It denied unauthorized approval, cross-tenant access, excess quantities, and vendor bill posting when one match was invalid. A concurrent receipt allowed only one of two competing writes.
- The API matched vendor bills to multiple receipts, posted a price variance, accepted a supplier return and two partial debit notes, and rejected excess credit. It verified valuation of eight units at EGP 80, EGP 88.40 in assets, EGP 192.40 in liabilities, and a zero received-not-invoiced balance. Posted bills remained immutable.
- The workspace journey maintained a supplier price, used it on a new order, approved the order, and posted a partial receipt, vendor bill and return. The API verified effective dates, currency matching and preservation of order prices across supplier price edits and retries.

Supplier statements and settlement are scheduled for P11. Purchasing reports are scheduled for P12. [Purchasing API](api/PURCHASING.md)
