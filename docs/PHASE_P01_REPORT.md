# ERP Foundation — P01 report

**Status — COMPLETE for local P01.** Verified on Windows on 2026-12-09. The P01 verifier exited successfully. All five applications were then started locally and verified on the running stack.

## Scope and implementation

- The pnpm/Turborepo workspace contains three Next.js apps, a NestJS API, a BullMQ worker and seven shared packages. The ADRs cover the modular monolith, planned tenant boundaries and monorepo structure.
- Shared UI provides Arabic and English, RTL and LTR, light and dark themes, and persisted preferences. Company Workspace and Platform Administration show foundation states. Marketing serves six public pages.
- The API validates configuration and uses allowlisted CORS, security headers, bounded request parsers, generated request IDs and sanitized errors. Liveness reports whether the process responds. Readiness checks PostgreSQL and Redis. OpenAPI is available when enabled in development.
- Dedicated Docker Compose services bind PostgreSQL and Redis to loopback. Prisma generates from a datasource-only schema with zero domain models. P01 has zero schema migrations and zero seed records. The worker establishes a BullMQ connection to Redis.

## Changes during verification

| Area | Change |
| --- | --- |
| `packages/database/scripts/generate.mjs` | Switched the workspace command from schema validation to actual Prisma client generation. |
| `apps/api` | Typed the CORS callback while preserving the allowlist, added the master specification’s `/health/live` alias, and verified both liveness routes in the existing Jest case. |
| `packages/ui/package.json` and `pnpm-lock.yaml` | Added the shared UI package’s React type dependency at the version already resolved by the frontend apps. |
| `playwright.config.ts` and `tests/ui.spec.ts` | Set a production environment for built Next.js test servers and checked every marketing route in Arabic and English. |
| `infrastructure/scripts/verify.mjs` | Included the migration and seed commands after Compose is healthy. |
| `docs` | Updated the development guide, health contract, roadmap and phase report. |

## Versions verified

| Layer | Installed versions |
| --- | --- |
| Toolchain | Node.js 24.20.0, npm 11.4.2, pnpm 10.34.9, Turborepo 2.11.14, TypeScript 5.9.3, Docker Compose 5.1.3 |
| Frontend | Next.js 16.5.1, React 19.3.1, Tailwind CSS 4.3.5 |
| API | NestJS 11.2.12, NestJS Swagger 11.4.8, Express 5.3.0, Helmet 8.3.1, Zod 4.6.7 |
| Database and queue | PostgreSQL 17.12, Prisma CLI and client 6.19.3, pg 8.23.1, Redis 7.4.9, BullMQ 5.81.6, ioredis 5.11.1 |
| Quality | ESLint 9.39.5, Prettier 3.10.2, Jest 29.7.0, Playwright 1.65.2, Chromium 159.0.8154.6 |

## Verification results

| Command or check | Observed result |
| --- | --- |
| `pnpm verify` | Passed, including frozen lockfile installation and all listed gate steps. |
| `pnpm db:generate` | Generated Prisma Client 6.19.3. |
| `pnpm db:migrate` | Connected to the ERP PostgreSQL on `127.0.0.1:55432`. Zero pending migrations. |
| `pnpm db:seed` | Completed in development. Zero record writes. |
| `pnpm lint` | Passed. |
| `pnpm typecheck` | All 10 strict typecheck tasks passed. |
| `pnpm test` | One Jest suite, five tests passed, zero failed or skipped. Readiness failure uses a stubbed probe. |
| `pnpm build` | All 10 build tasks passed, including the five applications. |
| `pnpm exec playwright install chromium` | Completed. Headless Chromium also launched for the live browser checks. |
| `pnpm test:e2e` | Three UI tests and one real-infrastructure test passed, zero failed or skipped. The Worker check confirmed BullMQ readiness. |
| Live startup | All five processes started from built artifacts. All eight frontend URLs and five API URLs below returned HTTP 200. Both Compose services were healthy. |

The browser checks covered Arabic RTL and English LTR, light/dark switching, preference persistence across reload on all three surfaces, and Arabic and English headings on all six marketing pages. At 360 px, admin navigation opened, closed with Escape and returned focus to the menu button without horizontal overflow. Swagger rendered its three health operations in Chromium. Live health responses carried generated request IDs. Jest verified the CORS allowlist, security headers, safe errors, malformed JSON handling, request size limits, sanitized configuration errors and a 503 readiness response using the stubbed failure path.

## Local startup and URLs

The running instance uses the existing root `.env`, the built application entry points and the `erp-platform-local` Compose project. `pnpm infra:up` and `pnpm dev` are the normal local development commands. PostgreSQL and Redis are bound to ports `55432` and `56379`. The Worker has no HTTP listener.

| Surface | Verified addresses |
| --- | --- |
| Company Workspace | [127.0.0.1:3400](http://127.0.0.1:3400/) |
| Platform Administration | [127.0.0.1:3402](http://127.0.0.1:3402/) |
| Marketing | [Home](http://127.0.0.1:3403/), [Features](http://127.0.0.1:3403/features), [Pricing](http://127.0.0.1:3403/pricing), [Contact](http://127.0.0.1:3403/contact), [Privacy](http://127.0.0.1:3403/privacy), [Terms](http://127.0.0.1:3403/terms) |
| API | [Health](http://127.0.0.1:3401/api/v1/health), [Liveness](http://127.0.0.1:3401/api/v1/health/live), [Readiness](http://127.0.0.1:3401/api/v1/health/ready), [Swagger UI](http://127.0.0.1:3401/api/v1/docs), [OpenAPI JSON](http://127.0.0.1:3401/api/v1/docs-json) |

## Limitations and next gate

- The separate `pnpm format:check` command flagged existing formatting differences. Repository-wide formatting was left outside the requested verification gate. ESLint passed.
- The live readiness check used healthy dependencies. HTTP 503 behavior was verified with a stubbed probe. Production deployment, restore procedures and full accessibility auditing remain future work.
- Authentication, authorization, tenant enforcement, billing and ERP domain workflows fell outside the P01 verification gate. Follow the [implementation status](IMPLEMENTATION_STATUS.md) for subsequent releases and the [roadmap](ROADMAP.md) for remaining phases.
