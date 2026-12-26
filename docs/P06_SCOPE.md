# P06 scope and verification

Build the double-entry ledger and accounting setup before integrating trade modules. P06 uses company-scoped accounts and journals, fiscal years and closeable periods, currency and exchange-rate snapshots, configurable taxes, draft entries, atomic posting and auditable reversals.

Store line amounts as fixed-precision decimals. Enforce balance, open periods, valid accounts and same-company references in PostgreSQL. Allocate journal numbers inside the posting transaction. Published entries and their lines are immutable. Derive reports from posted records.

Verify direct database constraints, failed-post rollback, concurrency, idempotency, currency handling, reversals, fiscal closing and ledger/report reconciliation. Commercial use requires accountant review. Payment allocations and aging are separate P11 work.
