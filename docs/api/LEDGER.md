# Accounting API v1

The company portal calls `/api/v1/workspace/tenants/:tenantId/companies/:companyId/ledger` through its same-origin workspace proxy. An active company session, explicit accounting permissions and effective tenant feature access are required. A branch-only grant does not authorize company-wide ledger access.

| Operation | Route |
| --- | --- |
| Read accounts, account groups, cost centers, journals, fiscal years, rates and taxes | `GET /setup` |
| Create or archive a ledger account | `POST /accounts`, `PATCH /accounts/:recordId` |
| Create an account group or cost center | `POST /groups`, `POST /cost-centers` |
| Assign an account group or cash-flow category | `PATCH /accounts/:recordId/classification` |
| Save a budget or read period budget versus actual | `POST /budgets`, `GET /budgets?periodId=UUID` |
| Read cash-flow totals | `GET /cash-flow?from=YYYY-MM-DD&to=YYYY-MM-DD` |
| Create a journal | `POST /journals` |
| Create one fiscal year with 12 monthly periods | `POST /years` |
| Review or close a fiscal year | `GET /years/:recordId/close-preview`, `POST /years/:recordId/close` |
| Close a fiscal period | `POST /periods/:recordId/close` |
| Save a dated exchange rate or a tax configuration | `POST /rates`, `POST /taxes` |
| Set a company posting account for a defined purpose | `PATCH /posting-accounts/:purpose` |
| List drafts and posted entries | `GET /entries?page=1` |
| Create or update a draft | `POST /entries`, `PATCH /entries/:recordId` |
| Download a template, preview balances and create one opening journal draft | `GET /opening-balances/import-template`, `POST /opening-balances/import-preview`, `POST /opening-balances/import` |
| Post a draft or create a posting reversal | `POST /entries/:recordId/post`, `POST /entries/:recordId/reverse` |
| Read trial balance, profit and loss, and balance-sheet totals | `GET /reports?from=YYYY-MM-DD&to=YYYY-MM-DD` |
| Read posted account movements | `GET /accounts/:recordId/activity?from=YYYY-MM-DD&to=YYYY-MM-DD&page=1` |

The ledger stores monetary values as PostgreSQL fixed-precision decimals. Requests send monetary values as strings. Currency conversion rounds each base-currency line to four places. Both currencies must balance after conversion. Foreign entries use a configured rate, date and source. Reversals reuse the original exchange-rate snapshot. Opening journals restrict entries to balance-sheet accounts.

An account group shares the account's type. Draft lines accept an optional `costCenterId`, which is preserved in any reversal. Set `groupId` or `cashFlowClass` to null to clear an assignment. Cash-flow categories are `operating`, `investing` and `financing`. The cash-flow report derives cash from treasury ledger accounts and the ledger cash mapping. It reports opening, closing and net cash in the company base currency. Uncategorized movements appear as unclassified and classification changes apply to historical reports.

Save a budget with `periodId`, `ledgerAccountId`, `costCenterId` and `amount`. A null center covers the whole company. Center budgets and company-wide budgets can overlap. The report shows posted actual in the account's normal sign and variance as actual minus budget. Fiscal closing entries are excluded from actual.

Review year-end balances by account and cost center in the close preview. Close the earlier periods, then submit the general `journalId` and the equity `retainedEarningsId` to finalize. When a closing entry is needed, finalization posts it in the last period and closes that period and year in the same transaction. Drafts block period closing. Profit and loss excludes the closing entry and the trial balance and balance sheet include it.

Posting checks the company's base currency, fiscal period, active postable accounts, arithmetic and permissions. The database allocates journal numbers in the same transaction as posting. A failed post leaves the draft and counter unchanged. Posted headers and lines are immutable. An exact opposite entry in an open period corrects a posted entry. Dates and amounts in this contract describe ERP mechanics. Commercial accounting and tax use requires qualified review. [PostgreSQL numeric types](https://www.postgresql.org/docs/17/datatype-numeric.html)

Define the accounting feature in Platform Administration to control its availability explicitly. An active definition requires an enabled entitlement for the tenant. The initial local configuration permits accounting when the definition is absent, subject to role and company checks.

## Opening balance import

From **Accounting → Journal entries → Import opening balances**, choose an opening journal and a date in an open period. The CSV and Excel templates use `accountCode,debit,credit,costCenterCode`. Supply one positive debit or credit per row in company base currency, with at most four decimal places. The cost center is optional. Each file needs at least two data rows. [Import file formats](MASTER_DATA.md#import-file-formats)

Preview resolves active, postable balance-sheet accounts and cost centers in the company and reports exact debit and credit totals. Company-level mappings and contact or product control account overrides are excluded. Opening receivables, payables and stock use their dedicated import workflows. Confirmation checks the file again under the normal ledger write lock, then creates a draft. An authorized user can review and post it through the ordinary journal entry workflow. [Opening items](TREASURY.md#opening-receivables-and-payables) · [Opening stock](INVENTORY.md#opening-stock-import)

Both POST requests include `journalId`, `date`, `description`, `idempotencyKey` and either `csv` or `xlsx`. An unchanged retry with the same key returns the original entry. A changed request with the same key returns a conflict.
