# P07 contacts and product catalog

**Status — Verified locally on 2026-12-11.**

The company workspace manages customers and suppliers, shared customer-supplier contacts, people, addresses, payment days and credit settings. The product catalog manages stockable items and services, SKUs and barcodes, categories, units and conversions, price lists and optional tax and ledger account references. Both modules provide permission-aware forms, paginated tables, search, archive and restore, and activity history.

The additive migrations preserve existing records, enforce tenant and company references, and restrict each table by permission and entitlement. Active lifecycle checks protect master data references and preserve archived records. A priced product or product with conversions keeps its base unit. A price list with prices keeps its currency. The revision history records the actor without storing contact or financial data in audit events.

`pnpm verify` passed frozen install, Prisma generation, lint, strict type checking, six Jest tests, all ten builds, Chromium setup, migrations, seed, 25 Playwright tests and BullMQ readiness. Playwright exercised the contacts and catalog screens, direct SQL isolation, unauthorized access, duplicate identifiers, cross-company references, archive history, service product rules and exact prices. Prisma reported no drift for the master data schema.

CSV import remains outside the available module. Customer and supplier transactions, outstanding balances and document snapshots depend on the purchasing, sales and settlement phases. [Master data API](api/MASTER_DATA.md)
