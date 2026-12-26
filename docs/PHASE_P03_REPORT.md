# P03 — Tenants, companies and isolation

**Status — VERIFIED locally.** The organization migration was applied to the dedicated ERP database and the separate verification schema. The full verifier exited successfully.

## Delivered

- Verified company identities can create an organization, its owner membership, first company, first branch and active context in one transaction. Concurrent repeats with the same key return the same organization. Reusing a key with different data returns a conflict.
- The workspace supports company creation and settings, branch creation and editing, branch search and sorting, and persisted organization, company and branch selection. The shared shell uses slate and zinc surfaces, the existing bilingual typography, a collapsible sidebar, keyboard navigation search and an account menu.
- The PostgreSQL organization model uses composite foreign keys and forced row security. Each business transaction assumes a non-owner role without bypass privileges, sets authenticated scope locally and rechecks membership.
- Company exports use BullMQ. The worker validates the originating company session and requested company scope before reading PostgreSQL. Results are retrievable only with the originating session and scope until the request expires. Verification workers use the same queue logic in a separate schema namespace.
- Password hashing retains four concurrent operations and now queues up to eight additional requests. The updated bound resolves the transient rejection observed under normal parallel verification without removing overload protection.

## Verification

`pnpm verify` passed with frozen install, Prisma generation and migration, zero-write seed, lint, 10 strict typecheck tasks, 10 build tasks, 6 Jest tests, 16 Playwright tests and a real BullMQ connection. Playwright exercised organization onboarding, company changes and branches, scoped downloads, RTL/LTR, dark mode and responsive navigation. It also verified cross-tenant and cross-company denial at the API, worker and restricted database role, composite foreign key rejection, revoked export sessions and transaction-local scope cleanup.

The Phase 03 workspace supports owner membership. Delegated authorization, invitations and role administration are P04. Subscription, accounting, inventory and document workflows remain later phases. Readiness and environment details remain in the development guide. [Organization API](api/ORGANIZATIONS.md)
