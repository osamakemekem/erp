# Advanced reporting

Open **Reports** in the company workspace. The builder supports the general ledger, sales, purchasing, warehouse locations, inventory valuation, POS, CRM, payroll, fixed assets, projects, manufacturing, Treasury and tax. Use date, text, status and eligible branch filters. Group rows by code, status, month or branch, then select a group to inspect its source rows. Amounts use the company currency. CRM opportunities in another currency remain visible without adding their amount to the total.

The company route starts at `/api/v1/workspace/tenants/{tenantId}/companies/{companyId}/analytics`. Report previews require analytics access and the source module permissions. Exports and scheduled reports also require `analytics.export`. A branch-scoped user must select an authorized branch on a dataset that supports branch reporting. The source tables enforce their existing row-level policies.

For a dated transaction report, run a preview with both dates and use **Compare periods** below the result. `POST /compare` takes the report `definition` and a `comparison` object with `from`, `to`, and optional `branchId`. Both ranges use the same search, status and selected group filters. The comparison uses the report branch unless you choose another authorized branch. A result drilled down to a single branch bucket keeps its branch scope. The difference is the report-period total minus the comparison-period total. Ledger, sales, purchases, POS, payroll, projects, Treasury and tax support comparison. Current stock valuation and other current-state snapshots keep their existing preview behavior. Comparisons are interactive and the saved report definition and exports still use the original period.

| Route | Operation |
| --- | --- |
| `GET /setup` | List datasets, scoped branches and the current user's saved reports. |
| `POST /preview` | Run a `definition` with a one-based `page` of up to 50 rows. |
| `POST /export` | Export `definition` as `csv`, `xlsx` or `pdf`. |
| `POST /saved`, `PATCH /saved/{id}` | Save `name`, `definition`, `pinned` and optional `scheduleHour` in UTC. |
| `GET /saved/{id}/runs` | Review scheduled runs owned by the current user. |
| `GET /runs/{id}/export?format=csv` | Export a saved result after its scope and permissions are checked again. |

Exports include up to 1,500 rows. The worker runs each due saved report once per UTC day and records a result or a failure. Pinned reports display current totals in the workspace. Statutory filing and accounting review remain separate from the report builder. [ExcelJS documentation](https://github.com/exceljs/exceljs) · [PDFKit documentation](https://pdfkit.org/docs/getting_started.html)
