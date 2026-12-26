# ERP hosting on Vercel

Deploy the four Next.js frontends as separate projects from the ERP monorepo. Use the Next.js framework preset, Node.js 24, and workspace dependencies from the repository root. Include source files outside the app's root directory so the build can read the shared packages and pnpm lockfile. Vercel configures each app's root directory in Project Settings. [Vercel monorepos](https://vercel.com/docs/monorepos) · [Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)

| Frontend | Root directory | Environment variables |
| --- | --- | --- |
| Company Workspace | `apps/web` | `ERP_API_ORIGIN` |
| Platform Administration | `apps/admin` | `ERP_API_ORIGIN`, `ERP_PLATFORM_ORIGIN` |
| Marketing | `apps/website` | `ERP_API_ORIGIN`, `ERP_WORKSPACE_ORIGIN` |
| Field Sales | `apps/representative` | `ERP_API_ORIGIN`, `ERP_WORKSPACE_ORIGIN`, `REPRESENTATIVE_WEB_ORIGIN` |

Set the variables in the intended Vercel environment before building. Each value is an HTTPS origin with no path, query or fragment. `ERP_API_ORIGIN` points to the API ingress. `ERP_WORKSPACE_ORIGIN` and `ERP_PLATFORM_ORIGIN` are the corresponding frontend origins. `REPRESENTATIVE_WEB_ORIGIN` is the exact browser origin for Field Sales. Use separate origins and credentials for staging and production. Rebuild after changing a frontend origin because Next.js compiles the rewrites during the build. [Vercel environment variables](https://vercel.com/docs/environment-variables)

## API, worker and data

Run the NestJS API and BullMQ worker as separate persistent processes. The worker waits for Redis jobs and runs billing, reporting, and backup schedules. Vercel Functions have a per-invocation duration limit. Keep the existing worker on a process or container host with PostgreSQL and TCP Redis connectivity. [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration)

Build the backend with `pnpm build`. Start the API with `pnpm --filter @erp/api start` and the worker with `pnpm --filter @erp/worker start`. The API binds to loopback by default. A hosted production API may set `API_HOST=0.0.0.0` behind a TLS ingress and set `API_PORT` to its internal listening port. Keep database, Redis, signing and provider secrets on backend hosts. Use dedicated staging resources and review migration and backup access separately.

For a container host, build the two targets from the repository root.

```sh
docker build --file infrastructure/docker/backend.Dockerfile --target api --tag erp-backend-api .
docker build --file infrastructure/docker/backend.Dockerfile --target worker --tag erp-backend-worker .
```

The API image listens on container port 3401. Configure `DATABASE_URL`, `REDIS_URL`, and `CORS_ORIGINS` on the backend host. The worker image needs `DATABASE_URL` and `REDIS_URL`, and includes PostgreSQL 17 client tools for the installed backup driver. Both images run as an unprivileged user. Apply reviewed migrations separately before starting the services. The Docker build context includes the backend workspace and excludes local environment files, frontend sources, and local artifacts. [Docker multi-stage builds](https://docs.docker.com/build/building/multi-stage/)

## Acceptance

1. Confirm the ERP repository and Vercel team before importing projects. Use protected previews connected to an isolated backend.
2. Check API health at `/api/v1/health/ready` and confirm the worker's BullMQ readiness. Verify that backend connection values stay on the server.
3. Confirm that the builds use the configured HTTPS origins. Exercise browser routes, SSR sessions, cookies and the Field Sales bridge against the staging API when hosted authentication is ready.
4. Complete production sign-in and recovery acceptance, audited mail delivery, provider checks and business sign-off before launch. The production API currently serves health endpoints while production authentication remains disabled. [Authentication gates](AUTHENTICATION.md) · [P14 results](PHASE_P14_REPORT.md)
