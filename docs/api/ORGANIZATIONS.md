# Organization API v1

Company requests use the `/api/v1/workspace` prefix and the existing company session. The Company Workspace forwards the same requests through `/workspace-api`. Mutation requests require JSON and the Company Workspace's exact Origin. Platform identities have no access to these routes.

| Request | Operation |
| --- | --- |
| `GET /` | List available organizations, their companies, the stored context and branches in the active company. |
| `POST /onboarding` | Create an organization, initial owner membership, first company and first branch in one transaction. Send `idempotencyKey`, `tenantName`, `company` and `branch`. Reusing a key with different data returns 409. |
| `PUT /selection` | Validate and persist `tenantId`, `companyId` and nullable `branchId`. |
| `POST /tenants/:tenantId/companies` | Add a company to an owned organization. |
| `GET /tenants/:tenantId/companies/:companyId` | Read company settings and branches. |
| `PATCH /tenants/:tenantId/companies/:companyId` | Update company settings. |
| `GET /tenants/:tenantId/companies/:companyId/support?page=1` | List the signed-in customer's own cases for this company. |
| `POST /tenants/:tenantId/companies/:companyId/support` | Open a support case with `idempotencyKey`, `title`, and `message`. |
| `GET /tenants/:tenantId/companies/:companyId/onboarding-checkpoints` | Read the company's recorded setup reviews. |
| `PUT /tenants/:tenantId/companies/:companyId/onboarding-checkpoints/:code` | Set a review state using `reviewed` and an optional `reference`. |
| `POST /tenants/:tenantId/companies/:companyId/branches` | Add a branch to the company. |
| `PATCH /tenants/:tenantId/companies/:companyId/branches/:branchId` | Update a branch. |
| `GET /tenants/:tenantId/companies/:companyId/export` | Return the scoped JSON snapshot immediately. |
| `POST /tenants/:tenantId/companies/:companyId/export-jobs` | Request a background snapshot with an empty JSON body. Returns a job ID. |
| `GET /tenants/:tenantId/companies/:companyId/export-jobs/:jobId` | Retrieve the status and a completed snapshot under the requesting session. |

Company settings require a name, code, base currency, time zone and fiscal year start month. Branches require a name and code. Codes are normalized to uppercase and unique within their scope. The API returns 404 for inaccessible company or branch identifiers.

The **Support** tab opens and tracks customer cases for the selected company. Submission requires workspace read access. Retrying the same request key with the same content returns the original case. A changed retry returns 409. The creator sees the case ID, subject, message, status and timestamps. Operators work from their existing support queue. Internal notes remain in the operator console. [Operator support](PLATFORM.md)

The **Setup checklist** gives company managers a guide to seven reviewed steps. Codes are `company`, `access`, `masterData`, `ledger`, `stock`, `trade`, and `reconciliation`. A manager can add a short evidence reference when marking a step reviewed. Reopening clears the current reference and retains an audit entry for the prior action. Repeating an unchanged review leaves the status and audit unchanged. The checklist records review activity. Keep independent sign-off artifacts with the onboarding evidence. [Reconciliation procedure](../product-evolution/ONBOARDING-RECONCILIATION.md)

The database connection assumes the restricted ERP organization role for one transaction and installs the authenticated actor and scoped identifiers as local settings. The queue is separated by ERP database schema. A worker checks the originating session and reads the snapshot through the same tenant-aware data entry point. Queue results are temporary, and the API rechecks ownership and expires access to the result after 15 minutes.
