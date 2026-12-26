# ERP Authentication and Security — P02 report

**Status — COMPLETE for local P02.** Verified on Windows on 2026-12-09. P03 requires owner approval.

## Delivered

- Company Workspace and Platform Administration have independent identities, sign-in screens and realm-specific authorization. The server checks the active session before rendering each protected console and account page.
- Arabic and English screens cover sign-in, email verification and resend, password recovery, password changes, session resumption, sign-out and sign-out everywhere. They use the P01 theme and direction preferences.
- Operators provision identities explicitly through a local CLI. The password prompt is hidden, and only verified identities can sign in. Account mail is captured locally with encrypted payloads. The test suite provisioned only disposable identities in its own schema.
- Five-minute access JWTs, opaque rotating refresh credentials and PostgreSQL session checks support immediate revocation. Reset and password changes revoke all sessions for the identity. Concurrent reuse of a refresh credential revokes its session family.
- Authentication mutations enforce the realm’s exact browser origin and JSON content. Redis counter limits guard login, recovery and other sensitive actions. Auth replies disable caching, and HTTP logs contain request metadata.

## Source, dependencies and migration

| Area | Changes |
| --- | --- |
| API | Auth controller, password and token crypto, email challenges, session lifecycle, realm-aware CORS and safe request handling under `apps/api/src`. |
| Database | Prisma models and the additive `20261209000100_p02_auth` migration. It adds identity, session, refresh-history, challenge and local mail-capture tables with realm/email uniqueness and foreign keys. |
| Frontends | Protected console and account pages, auth rewrites and response headers in `apps/web` and `apps/admin`. Shared bilingual components and styles are in `packages/ui`. |
| Tooling | Local key setup and operator CLI, P02 Playwright runner, auth fixtures and suites, CI migration step, and updated verification flow. |
| Documentation | Phase scope, authentication API and operations guides, security principles, architecture, roadmap and phase report. |

Node.js 24.20.0, pnpm 10.34.9, Prisma 6.19.3, NestJS 11.2.12, PostgreSQL 17.12, Redis 7.4.9, Next.js 16.5.1, Playwright 1.65.2 and Chromium 159.0.8154.6 were used. The added JOSE dependency resolved to 6.3.1. Passwords use Node scrypt.

## Observed verification

| Check | Result |
| --- | --- |
| `pnpm verify` | Passed, including frozen install, lint, 10 strict typecheck tasks and 10 build tasks. |
| Jest | 6 passed, 0 failed or skipped. Verified safe responses, request correlation, and exclusion of credentials and internal error text from logs. |
| Playwright UI | 5 passed, 0 failed or skipped. Exercised email verification and reset, real sign-ins, sign-out, admin password change and resumption after access-cookie expiry. Rechecked language and theme persistence, keyboard/mobile admin navigation and public routes. |
| Playwright infrastructure | 6 passed, 0 failed or skipped. Verified real readiness, unverified and cross-realm rejection, Origin rejection, one-time email verification, refresh rotation, expiry and revocation, concurrent refresh reuse, throttling, and revocation across sessions. |
| Database | Applied the migration to the ERP development schema and to the separate verification schema. Prisma detected no drift in the development schema. Seed wrote zero records. |
| Worker and live services | All five apps started. BullMQ reported ready. API liveness, readiness and OpenAPI returned 200. Anonymous session requests in both realms returned 401 with no-store. All six marketing pages returned 200. Both sign-in and recovery screens rendered in Chromium, and protected account pages redirected to sign-in. |
| Provisioning and production guards | Core provisioning and local capture verified using disposable test accounts. The CLI rejected non-interactive provisioning. The production configuration did not initialize the local authentication runtime. |

## Local addresses and configuration

- Company Workspace sign-in and account security, [port 3400](http://127.0.0.1:3400/sign-in).
- Platform Administration sign-in and account security, [port 3402](http://127.0.0.1:3402/sign-in).
- Marketing, [port 3403](http://127.0.0.1:3403/).
- NestJS [readiness](http://127.0.0.1:3401/api/v1/health/ready) and [OpenAPI](http://127.0.0.1:3401/api/v1/docs). PostgreSQL on 55432 and Redis on 56379 are scoped to the ERP Compose project.

The running instance uses the existing `.env` and an ignored `.env.auth` file generated locally. The development identity table has zero records. Setup and bootstrap commands are in the [local authentication guide](AUTHENTICATION.md). The complete endpoint contract is in the [Authentication API](api/AUTH.md).

## Limits and decisions

- Local authentication uses secure password hashing, HTTP-only SameSite cookies on loopback HTTP, exact portal origins and separate realm sessions. Production authentication is disabled pending TLS and Secure cookies, audited mail delivery and privileged MFA and recovery. No real email was sent.
- The interactive operator prompt was reviewed in source. Verification exercised provisioning and local capture through their shared service and confirmed the CLI refuses non-interactive use. An owner account was deliberately left unprovisioned.
- Tenant isolation, company membership and role permissions remain outside P02. P03 will add tenant and company context after owner approval.
