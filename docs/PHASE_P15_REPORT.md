# P15 shared accounting and inventory expansion

P15 passed `pnpm verify` on 13 December 2026. The gate passed lint, type checking, 10 build tasks, six Jest tests, three ETA fixture tests, 15 browser tests, 17 API tests and BullMQ readiness. The existing local ERP database and its Playwright verification schema both applied 35 migrations. Prisma reported no drift in either schema.

| Workflow | Verified behavior |
| --- | --- |
| Accounting planning | Account group type checks, cost-center tagged journal lines, reversal preserving the center, period budget variance and cash-flow classification |
| Fiscal closing | Prior-period requirements, final-period lock, retained earnings posting, immutable closing entry and preserved historical profit and loss |
| FIFO | Opt-in before the first stock movement, cost layers across warehouse transfers, partial customer returns, receipt-specific supplier returns and reconciliation to the inventory control account |
| Lots, serials and expiry | Required receiving codes, rejection of duplicate serials, unexpired issue selection, original-issue returns, through-document trace history and isolation by company |
| Product and barcode workflows | Product families, unique variant attribute combinations, exact scanner lookup preserving leading zeroes and archive rules |
| Low-stock notifications | Threshold crossing and recovery, renewed shortage, archive, per-user read acknowledgment, idempotent retry and tenant isolation |

Costing and tracking policies are set before a product's first posted stock movement. Existing products retain moving weighted average and their untracked historical movements. Physical lot selection and FIFO cost allocation use separate histories. Low-stock notifications appear in the company workspace.

[Accounting API](api/LEDGER.md) · [Inventory API](api/INVENTORY.md) · [Purchasing API](api/PURCHASING.md) · [Sales API](api/SALES.md)
