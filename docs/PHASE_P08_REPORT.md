# P08 inventory

**Status — Verified locally on 2026-12-11.**

The company workspace supports warehouses and locations, receipts, deliveries, transfers, adjustments, linked returns, partial reservation consumption, stock availability, physical counts, reorder rules and movement history. Stock quantities use six decimals and company inventory value uses four. Perpetual moving weighted average is calculated per company and product. A transfer preserves total company quantity and value. A final issue consumes the remaining value. Delivery returns restore the corresponding portion of their original cost.

Receipts, deliveries, returns and adjustments commit the inventory and accounting effects atomically. Posting requires an eligible product and location, an open fiscal period and a valid sequence date. Inventory control accounts accept stock-originated postings. Posted movements, stock counts and their final documents are protected from edits. A count rejects a stale expected quantity. Reordering suggestions use available stock after deducting reservations.

`pnpm verify` completed frozen install, Prisma generation, lint, strict type checking, six Jest tests, ten builds, Chromium setup, migrations in the local and verification schemas, seed, 27 Playwright cases and BullMQ readiness. Prisma reported no drift. The first end-to-end run exposed an ambiguous SQL variable in reservation consumption. The migration corrected the variable reference, and the inventory and regression tests passed afterward.

The tests exercised concurrent reservation denial, partial delivery, transfer, returns within the original quantity, date barriers, cross-tenant denial, posting replay and immutable history. The count test reconciled stock losses to the inventory ledger. The browser created its warehouse and location, posted a receipt, displayed the resulting balance and posted a physical count. Branch is a warehouse attribute. Company-scoped inventory permissions apply to inventory operations. Commercial valuation requires qualified accounting review. Purchase and sales document integration belongs to P09 and P10. [Inventory API](api/INVENTORY.md)

The restarted local stack returned HTTP 200 for all frontend URLs and the API health and documentation endpoints. API readiness reported PostgreSQL and Redis healthy, and the detached BullMQ worker reached readiness.
