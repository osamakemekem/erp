# Projects API

The Company Workspace manages projects in a branch and associates each project with a company cost center. The selected cost center attributes ledger entries and budgets to that project. A project may also reference an active customer.

Routes are relative to `/api/v1/workspace/tenants/{tenantId}/companies/{companyId}/projects`.

| Method and route | Behavior |
| --- | --- |
| GET `/setup` | Lists permitted branches and visible customer, ledger and Treasury options. |
| GET and POST `/records` | Lists or creates projects. The list accepts a branch and page. |
| GET and PATCH `/records/{id}` | Reads project history and progress or updates the plan and lifecycle. A project can be completed after its tasks and time reviews finish. |
| GET `/records/{id}/employees` | Lists the branch employees eligible for assignment. |
| POST `/records/{id}/resources` and PATCH `/records/{id}/resources/{resourceId}` | Manages employee, contractor or equipment resources and hourly costs. |
| POST `/records/{id}/tasks` and PATCH `/records/{id}/tasks/{taskId}` | Records tasks, dates, estimates, assignments and progress. A milestone uses one date and completes in one step. |
| POST `/records/{id}/dependencies` and PATCH `/records/{id}/dependencies/{dependencyId}/remove` | Adds or removes finish-to-start links. Cycles and conflicting date or progress changes are rejected. |
| POST `/records/{id}/timesheets` and PATCH `/records/{id}/timesheets/{timeId}` | Records resource time and authorizes approval or rejection. A submitted timesheet preserves the hourly rate and cost at submission. |
| POST `/records/{id}/budgets` | Sets an existing Ledger budget by project cost center, period and account. |
| POST `/records/{id}/finance` | Posts project revenue or expense through a general journal or Treasury settlement. |
| GET `/records/{id}/profitability?from={date}&to={date}` | Returns booked revenue, expense and profit, period budgets, approved minutes and approved time cost. |

Ledger project postings use the project cost center on the revenue or expense line. Treasury postings use the existing receipt or expense workflow and link the posted settlement to the project. Approved time cost tracks the project's use of resources. Booked profit uses financial postings and reflects dated reversals. Budgets include the full allocation for fiscal periods overlapping the selected dates.

Dates use ISO business days. Money uses decimal strings in the company currency. Time submission and financial posting require UUID idempotency keys. Branch grants control access to projects. Posting also applies the standard accounting or Treasury permissions and period checks.
