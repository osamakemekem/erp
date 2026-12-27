# OR ERP product evolution roadmap

OR ERP is OR Studio's bilingual multi-tenant ERP. The first commercial scope targets Saudi wholesale, trading and distribution. UAE and further GCC/Egypt and international expansion follow independently accepted country packs. The existing Egypt implementation remains part of the baseline.

## Product objectives

Complete procure-to-pay and order-to-cash with reconciled stock and accounting. Make Arabic and English trade workflows usable across branches and field teams. Prove safe hosted operation, recovery and repeatable onboarding before commercial rollout. Expand through configurable plans, country and industry packs, authorized integrations and permission-aware automation.

## Architecture and baseline

The repository contains four Next.js surfaces (`apps/web`, `apps/admin`, `apps/website`, `apps/representative`), a NestJS modular API and a BullMQ worker. Seven shared packages cover UI, i18n, config, validation, types, persistence and queues. PostgreSQL is authoritative, Prisma supplies persistence, and Redis supports background work. The [legacy roadmap](../ROADMAP.md) and [audit](../../audit-reports/09-MASTER-AUDIT-REPORT.md) record historical local verification. [Module status](MODULE-STATUS.md) shows the evidence boundary.

Retain the modular monolith, transaction-scoped tenant boundaries and existing domain posting services. Use reviewed expand-and-contract migrations, backend entitlements, immutable posted records and provider/country adapters. External work follows committed transactions and applies domain effects idempotently. Automated writes and AI drafts go through domain services and approval where required. See [decisions](ARCHITECTURE-DECISIONS.md).

## Tasks and priorities

Phase files are the task register for this roadmap. IDs here belong to the evolution program. The legacy roadmap keeps its own phase identifiers. Task dependencies identify the prerequisite evidence or capability for completion. Independent preparatory work can proceed. P0 gates real data or commercial safety, P1 gates launch scope, P2 adds validated differentiation, and P3 covers expansion. Use NOT_STARTED, IN_PROGRESS, IMPLEMENTED, VERIFIED, BLOCKED and DEFERRED. VERIFIED requires recorded evidence for the task criteria.

| Phase | Scope and complete task register | Priorities |
| --- | --- | --- |
| P00 | [Baseline and engineering foundation](phases/P00.md) | P0 |
| P01 | [Production readiness and security](phases/P01.md) | P0, P1 |
| P02 | [ERP core and accounting integrity](phases/P02.md) | P0, P1 |
| P03 | [Saudi localization](phases/P03.md) | P0, P1, P3 |
| P04 | [Core module enhancement](phases/P04.md) | P1, P2, P3 |
| P05 | [SaaS platform and commercial operations](phases/P05.md) | P1 |
| P06 | [Premium product design and user experience](phases/P06.md) | P1 |
| P07 | [Customization, automation and extensibility](phases/P07.md) | P2 |
| P08 | [OR AI Copilot and intelligent automation](phases/P08.md) | P2, P3 |
| P09 | [Integrations and external ecosystem](phases/P09.md) | P1, P2, P3 |
| P10 | [Customer and supplier portals](phases/P10.md) | P3 |
| P11 | [Customer onboarding and support](phases/P11.md) | P1 |
| P12 | [Quality assurance and release engineering](phases/P12.md) | P1, P0 |
| P13 | [UAE and regional expansion](phases/P13.md) | P3 |

## Release milestones

| Milestone | Evidence required |
| --- | --- |
| Local engineering baseline | P00-001 and P00-002, reproducible setup and pre-existing failures tracked |
| [Synthetic Saudi distributor demo](SAUDI-DISTRIBUTOR-DEMO.md) | Local rehearsal reconciled traced receiving, partial fulfillment and closure, invoicing, returns, collections and GL/stock. Design partner goals and workflow feedback remain open |
| Authorized real-data pilot | Hosted identity/mail, verified tenancy and privileges, privacy review, independent recovery, accountable support, qualified accounting and stock acceptance, approved legal invoice source and parallel-run scope |
| Commercial Saudi launch | P12-002 and applicable fiscal onboarding/acceptance, repeatable import and month-end, signed pilot criteria, merchant reconciliation, seller/legal/pricing approval and release approval |
| Regional launch | Saudi commercial acceptance plus country-specific P13 evidence |

## Status and blockers

Restricted local Chromium verified keyboard scrolling and persistent shortage acknowledgment in Arabic Inventory at 390 px, focus movement from a Sales quotation result to its first action, and journal-draft editing by keyboard in Arabic and English. The broader role journeys remain in progress. [Phase 6 evidence](phases/P06.md)

The isolated recovery drill compared trade-document and settlement-allocation evidence alongside posted ledger and stock controls. Hosted recovery against agreed objectives remains a release gate. [Phase 1 evidence](phases/P01.md)

API readiness recovered from a PostgreSQL connection stall in the same process. The bounded distributor posting test reconciled concurrent writes and replays across two companies. Hosted alert delivery and launch-volume acceptance remain open. [Operational evidence](phases/P01.md#p01-007--stage-operational-telemetry-and-capacity)

The sales workspace displays stored invoice and credit amounts and the original invoice link in both languages. The synthetic Saudi fixture reconciled the posted SAR amounts. [Saudi localization evidence](phases/P03.md)

The canonical workflow publishes commit-scoped verification evidence for isolated release checks, including a forward migration rehearsal against an already populated schema. The downloaded record matched the tested commit, its migration directories and the individual gate outcomes. [Phase 12 evidence](phases/P12.md)

Phase 0 is verified in an isolated checkout. Phase 1 has local evidence for identity delivery, operator bootstrap, key-authenticated sessions, restricted API and worker roles, and a hosted-mode readiness probe. The Phase 1 hosted identity, delivery and tenant-isolation gates await authorized staging. Phase 2 has synthetic fiscal-close and stock-posting evidence. Phase 4 has local evidence for distributor reconciliation, warehouse aging, the CRM-to-sales handoff, field collection recovery, POS drawer close and independently authorized branch comparisons. Phase 6 verified the reference design workflow and an Arabic mobile report comparison on Chromium. Physical-key recovery, independent restore, qualified accounting, Saudi fiscal issuance and privacy acceptance remain release gates. Merchant access, seller and pricing decisions, customer pilot access and support ownership are external dependencies. [Progress](PROGRESS.md) · [Quality gates](QUALITY-GATES.md) · [Known issues](KNOWN-ISSUES.md)
