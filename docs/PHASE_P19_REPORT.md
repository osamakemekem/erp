# P19 e-commerce connections

The full `pnpm verify` gate passed with 42 migrations in each ERP schema, six Jest tests, three ETA fixture tests, 11 builds, 19 browser tests, 17 API tests and BullMQ readiness.

The store fixture created a branch-scoped connection in the Company Workspace, verified signed delivery and replay rules, and pulled priced catalog and stock snapshots. It checked rejection for unknown connections, incorrect credentials and expired signatures. Two concurrent webhooks produced one order and one customer link. The test approved, shipped and invoiced the order in ERP, then read fulfillment status and current available stock through the signed feed.

A refund event posted a single linked credit note and ledger entry after the return was received. A mismatched refund amount rolled back the credit. An unknown SKU entered review, and a manager successfully retried the original event after creating the product and price. Credential rotation invalidated the old key, and deactivation blocked both provider routes.

This phase verified the provider-neutral webhook and pull protocol with a local store fixture. Live store acceptance requires an authorized store and its adapter credentials. [E-commerce API](api/COMMERCE.md)
