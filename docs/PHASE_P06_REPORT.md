# P06 accounting engine

**Status — Verified locally on 2026-12-11.**

The company workspace manages a chart of accounts, journals, fiscal years and periods, exchange rates, taxes and posting accounts for receivables, payables, inventory, sales, tax and cash. An opening journal uses the same posting safeguards as other journals. Authorized users can draft, edit, post and reverse entries, review account activity, and run the trial balance, balance sheet and profit and loss statement from posted entries.

The ledger uses fixed-precision amounts and records the exchange rate with each entry. PostgreSQL protects the original posted entry and its lines, checks company scope and open periods, and allocates journal numbers transactionally. Corrections create linked reversals. Company posting mappings reject accounts in the wrong class and protect mapped accounts against deactivation. The database can retain a unique source event for entries created by later integrated workflows.

## Verification

The P06 migrations are additive and applied to the local ERP schema and the dedicated Playwright schema. `pnpm verify` exited successfully. It covered the frozen install, Prisma generation, migrations and seed, lint, strict typechecking, six unit tests, ten builds, 23 Playwright tests and the BullMQ readiness check.

The accounting tests exercised direct database immutability, cross-tenant denial, unbalanced and closed-period rejection, concurrent numbering, reversal and idempotency, decimal exchange-rate rounding, financial report reconciliation and administration of posting accounts. The browser journey configured a control account, posted an opening entry and verified the trial balance. The first run exposed a selector accessibility issue and a repeated support case test name. Both fixes passed the full rerun.

After the verifier, the workspace, platform administration and all six marketing pages returned HTTP 200 on the development instance. API health, liveness, readiness, Swagger and OpenAPI also returned HTTP 200. Readiness reported both PostgreSQL and Redis healthy. The separate BullMQ process reached readiness.

## Remaining delivery

Trade-generated journal entries are part of P08–P10. Payment allocations, reconciliation and aging are P11. Commercial accounting use requires qualified review of the ledger, reporting conventions, account configuration and local tax treatment. [Ledger API](api/LEDGER.md)
