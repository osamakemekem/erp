# Architecture

`apps/web`, `apps/admin`, `apps/website` and `apps/representative` are separate Next.js App Router applications. They use shared UI and i18n packages. The UI only imports public contracts.

`apps/api` is the NestJS modular monolith for future operational endpoints. The API owns authorization and transactions when the corresponding phases land. The `apps/worker` process consumes BullMQ jobs and will revalidate tenant context for approved future jobs. Redis is infrastructure for jobs and will never hold the authoritative ledger or stock history.

PostgreSQL is the transactional store. P02 stores verified identities, one-time challenges and revocable sessions through Prisma. The readiness probe checks Prisma access when authentication is enabled and uses native PostgreSQL probing otherwise. Configuration, validation, database and queue packages are server-only by dependency direction.

Liveness proves the HTTP server responds. Readiness returns HTTP 503 if either PostgreSQL or Redis cannot answer. Routes and payloads are documented in [Health API](api/HEALTH.md).

The [enterprise scope](ENTERPRISE_SCOPE.md) extends this modular monolith. New workflows use the existing ledger and inventory posting services through explicit transaction-aware interfaces. Feature permissions, entitlements and database scope apply at each entry point, including reports and BullMQ jobs. Persist a source event and idempotency record with the business effects. Dispatch external work after commit and verify incoming provider events before applying financial or inventory effects.

Field Sales uses a same-origin bridge for Company authentication and representative-scoped API requests. Offline drafts use IndexedDB in the browser. The service worker caches static assets and the offline screen. Posting uses a transaction-scoped internal authorization and reuses the existing Sales, Inventory, Treasury and Ledger rules. [Field Sales API](api/REPRESENTATIVES.md)

The Vercel deployment layout uses four frontend projects, a persistent API and worker, and environment-specific database and Redis connections. [Vercel hosting](VERCEL_HOSTING.md)
