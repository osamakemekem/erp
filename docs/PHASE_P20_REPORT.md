# P20 fixed assets

The full `pnpm verify` gate passed with 43 migrations in each ERP schema, six Jest tests, three ETA fixture tests, 11 builds, 20 browser tests, 17 API tests and BullMQ readiness. Prisma reported no schema drift in either local schema.

The fixed-asset register records classes, branch locations, acquisitions, capitalization, straight-line depreciation schedules, transfers, maintenance, revaluation, disposals and sales. Financial events link to their posted ledger entry and use the existing chart, journals and fiscal periods.

Playwright recorded an acquisition in the workspace, posted January depreciation, rejected a posting spanning two periods and reconciled the subsequent class revaluation. It verified both an increase to the revaluation reserve and a decrease through earnings. It also covered capitalization and revaluation replay, denied posting and transfers outside an operator's grant, maintenance history, a disposal loss, a sale gain and the guard on direct ledger reversals.

The depreciation schedule prorates by calendar day and rounds cumulative charges to ledger precision. Revaluation uses the remaining useful life and requires every in-service asset in the configured class. [Fixed Assets API](api/FIXED_ASSETS.md)
