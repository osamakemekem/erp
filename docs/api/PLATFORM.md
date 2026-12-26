# Platform operations API

Platform operators access `/api/v1/platform` with an active platform session. The admin app forwards the same requests through `/platform-api`. Mutations require JSON and the Platform Administration Origin.

| Request | Operation |
| --- | --- |
| `GET /?q=&page=` | Directory, tenant counts, scoped usage, catalogs, support queue and recent platform audit. |
| `GET /health` | Current PostgreSQL and Redis readiness. |
| `PATCH /tenants/:tenantId/status` | Set the organization to active or suspended. |
| `PATCH /onboarding` | Change the availability of new organization onboarding. |
| `POST /plans` | Save an internal plan by unique code with positive company, branch and member limits. |
| `PATCH /tenants/:tenantId/plan` | Assign an active plan or clear the plan. |
| `POST /features` | Save an internal feature definition and availability. |
| `PATCH /tenants/:tenantId/features/:featureCode` | Set an explicit tenant entitlement. |
| `POST /tenants/:tenantId/support` | Open an internal support case. Customer submissions arrive through the company workspace. |
| `PATCH /support/:caseId/status` | Advance a case through a valid status transition. |

The operator database role may inspect organization metadata and aggregate company, branch and active member counts. It cannot read company records, account emails, or company financial data. A support case persists its own notes and does not grant access to a tenant session. Platform mutations append safe audit metadata. Subscription prices, platform invoices and payment status are available through the separate billing workspace. [SaaS billing API](PLATFORM_BILLING.md)
