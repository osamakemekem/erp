# Multi-tenancy

The organization hierarchy is platform → tenant → company → optional branch. A warehouse may belong to a company without a branch. A company identity may have memberships in multiple tenants. The API derives its scope from authenticated membership and rechecks it for every organization read, write and export.

Organization foreign keys include tenant and company identifiers where applicable. Prisma organization queries assume a non-owner role inside a transaction and set actor and context locally before using restricted tables. Export jobs revalidate the company session and selected scope. Platform identities have no tenant workspace access. [P03 verification](PHASE_P03_REPORT.md)

For a dedicated organization export worker login, set `ERP_ORGANIZATION_EXPORT_DATABASE_URL` to the same ERP database and schema as the worker's `DATABASE_URL`. Grant the login `erp_platform_export` with inheritance and role switching. The export role can read only the identity and session fields needed for the export check and switches to the organization role for scoped data. When the variable is set, the worker checks these role boundaries before consuming export jobs. Existing local setups can use `DATABASE_URL` for exports.

Scheduled analytics can use `ERP_ANALYTICS_DATABASE_URL`, pointing to the same database and schema. The login inherits `erp_analytics_scheduler` and can switch to the organization role for report execution. Scheduler functions claim and settle runs. Report generation rechecks the saved report owner's current permissions and entitlements under organization scope.

Queued commerce imports can use `ERP_COMMERCE_DATABASE_URL` for the same database and schema. The login inherits `erp_commerce_worker` and can switch to the organization role when processing an event. The worker resolves only queued inbound events and rechecks the connection's current permissions under organization scope. The API uses separate lookup functions to resolve a signed storefront or attendance delivery by its identifier.

Provider state transitions use transaction-local roles available through `erp_platform_api`. Company payment processing scopes the transaction to one tenant and company. Platform subscription billing scopes it to one tenant. The platform billing scheduler can use `ERP_PLATFORM_BILLING_DATABASE_URL` for a login that inherits `erp_platform_billing_worker` and invokes renewal functions.

The optional Egyptian Tax Authority worker can use `ERP_ETA_DATABASE_URL` on the same database and schema. A migration administrator assigns that login to one tenant, company and ETA environment in `EtaWorkerScope`. The login inherits `erp_eta_worker`, and the worker checks the assignment before it starts. Database policies enforce the assignment before it can claim submissions or update delivery status. A synthetic browser fixture verified the database flow with a local provider stub.

Run `pnpm test:restricted-api` and `pnpm test:restricted-ui` against the local Compose PostgreSQL and Redis instances. The runner creates short-lived API and worker logins in `erp_auth_verify`. Test setup and unrelated worker jobs use the isolated fixture's primary login.
