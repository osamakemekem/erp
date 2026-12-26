# P16 point of sale

P16 passed `pnpm verify` against the existing ERP infrastructure. The run applied 37 migrations across both local schemas and passed lint, type checking, 10 builds, six Jest tests, three ETA fixture tests, 16 browser tests, 17 API tests, and BullMQ readiness.

The checkout test verified branch-scoped cashier access, terminal setup, a serialized shift opening, counted cash closing, exact barcode lookup, price validation, discounts, and split cash and card tenders. Checkout created one sale, shipment, invoice and the matching treasury allocations. The refund restored the stock and reversed the tenders against a linked credit note. The offline browser test retained a queued checkout and posted it on reconnection. Replay returned the same receipt.

Refunds cover the full original receipt. Card tenders record the payment-terminal reference and post the captured amount. Live provider integration is tracked in P24. Offline lookup uses the device's cached catalog, and a checkout retains its original shift when replayed.

[Point-of-sale API](api/POS.md)
