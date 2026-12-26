# Development guide

## Windows and Linux

Create the local environment file with `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` on Linux. Run `pnpm install`, `pnpm infra:up`, `pnpm db:migrate`, `pnpm auth:setup` and `pnpm dev`. On Windows, call `pnpm.cmd` if the PowerShell shim is blocked. Run `pnpm infra:status` to inspect Compose services. `pnpm infra:down` leaves named volumes intact.

Compose defaults to loopback ports 55432 and 56379. Frontend ports are defined in app scripts. API_PORT defaults to 3401. If ports are occupied, coordinate updates across app scripts, Compose mappings, env URLs, CORS and Playwright before running. Stop the development processes before running browser smoke tests, which own the same ports.

Keep the `pnpm dev` terminal open while using the local URLs. If the workspace on port 3400 times out, check that the startup command reached Next.js readiness. Check `/api/v1/health/ready` on the API port to verify PostgreSQL and Redis independently of the frontend.

The four frontends disable Turbopack's persistent development cache to limit disk usage. Next.js still writes compiled development files and logs under `.next/dev`. If it reports `ENOSPC` or Windows error 112, free space on the workspace drive and restart the development command.

`pnpm db:generate` generates Prisma Client. `pnpm db:migrate` applies reviewed migrations to development PostgreSQL on loopback. `pnpm db:seed` writes zero records. Identities are provisioned explicitly through the [local authentication commands](AUTHENTICATION.md).

## Verification

Run `pnpm verify` from the repository root for the local phase gate. It copies `.env.example` only if `.env` is absent, installs the workspace, checks lint, types and unit tests, builds the apps, starts Compose, runs migrations and seed, and tests the verified ERP domains in Chromium and the API. It stops on the first failure. Compose services remain available for inspection until `pnpm infra:down`. [Phase test results](TEST_RESULTS.md)

Run individual checks when needed.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

Run `pnpm test:infra` for the API, authentication and Worker checks with Compose up and the API port free. The Playwright runner uses real PostgreSQL and Redis, a dedicated `erp_auth_verify` PostgreSQL schema and a random per-run key. It provisions unique `example.invalid` fixtures without touching the development identity tables. API Jest tests use stubbed dependencies. Run `pnpm format:check` to inspect formatting.

The CI workflow also runs `pnpm test:restricted-api` and `pnpm test:restricted-ui` sequentially to verify short-lived API and worker logins against the same schema. Run them after building the API and worker. The standalone BullMQ startup check also targets `erp_auth_verify` and leaves ETA submission and configured backup jobs disabled.

To verify while the standard ports are in use, build the backend in a separate checkout and set `ERP_VERIFY_PORT_BASE` before running `pnpm test:e2e`. For example, in PowerShell set `$env:ERP_VERIFY_PORT_BASE = '3500'` to use ports 3500 through 3504. The runner rebuilds the four frontend bundles against the alternate API origin, binds to loopback and uses the same verification schema. Keep runs against that schema sequential. In a separate checkout, the local Postgres and Redis URLs may be passed through its process environment.

Tests for onboarding use the authenticated workspace route. Domain tests that need an existing company can use the scoped organization fixture in the verification schema. The fixture keeps the application rate limits available for the journeys that test them.
