# P11 Treasury verification

The full local gate passed with six Jest tests, three ETA fixture tests, 10 build tasks, 31 Playwright tests and BullMQ readiness. All 29 migrations were applied to both existing local ERP schemas.

- The workspace configured cash and bank accounts and posted a transfer and exact linked reversal. Concurrent attempts to spend the same cash authorized one posting. The API denied cross-tenant and out-of-branch account access.
- Receipts and petty cash expenses posted ledger movements. Customer collections and vendor payments applied to posted invoices and bills, including credits and debit notes. The tests exercised over-allocation rejection, reversal, historical aging and customer and supplier statements.
- The workspace closed a counted register against the posted ledger balance and rejected a mismatched count and backdated postings. Bank reconciliation matched the posted bank line, retained the statement balances, and denied a reused match.

The local workflow settles in company currency. Bank statement lines are entered and matched in the workspace. [Treasury API](api/TREASURY.md)
