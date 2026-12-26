# ERP SaaS Platform — Master Implementation Prompt

**Product:** Configurable ERP SaaS platform (working name: ERP Platform)  
**Target:** Small and medium-sized trading, wholesale and distribution businesses  
**Initial market:** Egypt; extensible to Saudi Arabia and other markets  
**Languages:** Arabic (RTL) and English (LTR)  
**Delivery:** Production-oriented, multi-tenant, modular ERP built from scratch  
**Execution mode:** Implement one approved phase at a time; start with P01 if no phase is explicitly specified.

---

## 1. Role and mission

Act as a principal software architect, senior full-stack engineer, database architect, ERP business analyst, accounting systems engineer, security engineer, QA engineer, DevOps engineer and enterprise UI/UX designer.

Build an actual commercial ERP SaaS product, not a dashboard template, proof of concept, collection of disconnected CRUD pages, or clone of an existing ERP. Build real, integrated workflows, durable data models, reliable business rules and a polished interface. The product must be suitable for daily operational use by business owners, accountants, sales teams, purchasing teams and warehouse staff after the relevant phases have been verified.

The initial release focuses on trading and distribution. The architecture must support future CRM, POS, HR, payroll, project management, manufacturing, e-commerce and integrations without implementing them prematurely. Do not introduce future modules merely to make the navigation look complete.

## 2. Execution contract — read before touching files

1. Inspect the current repository, `AGENTS.md`, architecture decisions, documentation, existing migrations and working tree before making changes. Never overwrite valid work or discard user changes.
2. If this is a new repository, establish the project blueprint and begin P01. If it is an existing ERP repository, identify the last verified phase from its reports and continue only the phase explicitly requested by the owner. If no phase is requested, finish incomplete P01 work or report the current state rather than silently starting another phase.
3. This document describes the entire product, but does **not** authorize implementing all phases in one run. Treat each phase as an independently verifiable milestone. Do not proceed beyond the current phase without owner approval.
4. Within the authorized phase, implement real files, migrations, UI, tests and documentation. Do not stop at a plan unless blocked by a genuine environment limitation.
5. Before each phase, document scope, dependencies, schema changes, business rules, security impact, test plan and acceptance criteria. Resolve routine technical details using the principles in this document; flag material business or legal decisions that require owner approval.
6. At the end of each phase, run relevant commands, report actual results, save a phase report, and stop. Never claim success for an untested or blocked requirement.
7. Preserve backwards compatibility where practical. Use migrations instead of destructive database resets. Do not weaken security, tests or type checking to get a green build.
8. Do not make commits, push code, deploy, send real emails, charge money, change external services or execute destructive commands unless explicitly authorized. Local implementation and non-destructive local verification are in scope.
9. If a dependency, Docker runtime or tool is unavailable, finish unaffected work and document the exact blocker and commands needed to verify it later.

## 3. Product scope and application boundaries

### 3.1 Initial commercial release (MVP)

| Module | Capabilities |
|---|---|
| Core | Tenant onboarding, companies, branches, users, roles, permissions, settings, audit logs |
| Accounting | Chart of accounts, journals, double-entry ledger, fiscal periods, taxes, opening balances, receivables, payables |
| Contacts | Customers, suppliers, addresses, credit terms, account statements |
| Products | SKUs, categories, units, barcodes, tax and account configuration, prices |
| Inventory | Warehouses, locations, stock movements, reservations, transfers, adjustments, counts, valuation |
| Purchases | Purchase orders, receipts, vendor bills, payments, returns |
| Sales | Quotations, orders, deliveries, invoices, receipts, credit notes and returns |
| Reports | Financial statements, stock and valuation, aging, sales and purchasing analytics |
| SaaS | Tenant administration, plans, entitlements, usage, trial/subscription lifecycle and billing |

### 3.2 Three separate applications

- **Company Workspace (`apps/web`)**: the authenticated operational ERP interface. Users only see authorized tenant/company/branch data and enabled modules.
- **Platform Administration (`apps/admin`)**: separate platform-owner interface for tenants, plans, subscriptions, usage, platform health, support and platform audit. No unrestricted access to customer accounting data by default.
- **Marketing Website (`apps/website`)**: public product pages, features, pricing, contact, legal pages and, after implementation, registration and subscription onboarding.
- **Backend (`apps/api`)**: centralized REST API, business logic, authorization and transactional integrity.
- **Worker (`apps/worker`)**: background processing for approved tasks such as exports, notifications, scheduled jobs, webhook processing and reconciliation jobs.

## 4. Approved technology stack

Use stable, mutually compatible versions; inspect official documentation and existing repository constraints before selecting versions. Record exact installed versions in the phase report and commit a lockfile only when authorized.

| Layer | Technology |
|---|---|
| Language | TypeScript strict mode |
| Monorepo | pnpm workspaces + Turborepo |
| Frontend | Next.js App Router |
| Backend | NestJS modular monolith |
| Database | PostgreSQL |
| ORM | Prisma; reviewed SQL migrations where required |
| UI | Tailwind CSS, shadcn/ui, Lucide icons |
| Server state | TanStack Query |
| Data tables | TanStack Table |
| Client state | Zustand only where appropriate |
| Validation | Zod and compatible NestJS validation integration |
| Cache and jobs | Redis + BullMQ |
| File storage | S3-compatible storage behind an interface; private objects |
| Authentication | JWT access tokens, rotating refresh sessions, secure cookies where appropriate |
| Testing | Jest, integration tests using real isolated services, Playwright |
| Infrastructure | Docker Compose for local development; Docker production images |
| Quality | ESLint, Prettier, CI, dependency and secret scanning |

Do not use MongoDB for the ERP data model. Do not introduce microservices, unnecessary event infrastructure, or heavy abstraction without an approved architecture decision. Use a modular monolith, with explicit module interfaces and transactional boundaries. Durable asynchronous effects use an outbox pattern when required; Redis is not the source of truth for accounting or inventory.

## 5. Project isolation and local environment

The ERP is independent of every existing project. Do not modify external repositories, databases, containers, volumes, reverse proxies, global environment variables, production systems or unrelated processes.

Use the current directory only if it is dedicated to this ERP or empty. Otherwise create a new independent `erp-platform/` directory. Check port availability before startup; choose and document alternatives rather than killing unrelated processes. Support Windows and Linux development.

| Service | Preferred local port |
|---|---:|
| Company Workspace | 3400 |
| API | 3401 |
| Super Admin | 3402 |
| Marketing Website | 3403 |
| PostgreSQL | 55432 |
| Redis | 56379 |

Bind development-only services to localhost by default. Use a unique Compose project and dedicated named volumes/network. Never use global Docker prune or `docker compose down -v` without explicit authorization. Never use real production credentials or default admin passwords.

## 6. Repository layout

```text
erp-platform/
├── apps/
│   ├── web/
│   ├── admin/
│   ├── website/
│   ├── api/
│   └── worker/
├── packages/
│   ├── ui/
│   ├── database/
│   ├── types/
│   ├── validation/
│   ├── config/
│   └── i18n/
├── infrastructure/
│   ├── docker/
│   └── scripts/
├── docs/
│   ├── architecture/
│   ├── business-rules/
│   ├── modules/
│   ├── api/
│   ├── decisions/
│   └── roadmap/
├── tests/
├── .github/workflows/
├── .env.example
├── .gitignore
├── AGENTS.md
├── README.md
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```

Use explicit package exports; no circular dependencies. Frontends must never import database clients, secrets or server-only implementation. Share public DTOs/contracts and design tokens, not privileged backend code.

Organize NestJS modules around business domains. Each owns its rules and exposes intentional services/contracts. Avoid direct cross-domain writes except through approved transactional orchestration. Provide central configuration, correlation IDs, structured logging, validation, error filters, security middleware, authorization guards and infrastructure adapters. API version prefix: `/api/v1`. Document OpenAPI contracts; enable interactive documentation in development and disable public access in production by default.

## 7. Multi-tenancy and organization hierarchy

```text
Platform
  └── Tenant (subscriber / isolation boundary)
      ├── Company A (legal or operational accounting entity)
      │   ├── Branch 1
      │   ├── Branch 2
      │   └── Warehouses (optionally branch-associated)
      └── Company B
```

A user identity may have memberships in multiple tenants. A tenant may have multiple companies, each with independent books, fiscal periods, base currency, taxes, numbering and inventory. A company may have branches and warehouses. Never assume a warehouse belongs to a branch when company-level storage is appropriate.

### Isolation requirements

- Resolve tenant context from authenticated membership and validated selection, never a header, route parameter or client claim alone.
- Verify tenant, company and branch permissions server-side on every operation, including reads, searches, exports, nested relations, batch endpoints, attachments, notifications and jobs.
- Scope domain rows by tenant and company where applicable. Use composite constraints and foreign keys to prevent cross-tenant/company references. Shared reference data must be deliberately defined and access-controlled.
- Use PostgreSQL row-level security (RLS) as a defense-in-depth mechanism for sensitive tenant-scoped tables. Set validated context in the same database transaction/connection used for queries; use a non-owner, non-BYPASSRLS application role and test with actual connection pooling. Do not enable RLS in a way that creates unsafe fallback behavior. Privileged migrations and maintenance use separate roles.
- Namespaced cache keys, queues, object storage paths and exports. Workers revalidate scope and operate under controlled context. Do not leak data through error messages, IDs, metrics or filenames.
- Super admins have separate authorization. Any future customer-data support access must be explicitly authorized, time-limited, purpose-bound and audited; no silent impersonation.
- Test adversarial tenant isolation at the API and database levels, including guessed IDs and mismatched tenant/company references.

## 8. Database, security and business invariants

- UUID identifiers; use actual foreign keys, unique constraints, check constraints and indexes where appropriate. Use UTC for event timestamps and explicit business dates and company timezone for document/reporting dates.
- Monetary amounts, tax rates, exchange rates, quantities and unit costs must use appropriate fixed-precision decimal types, documented precision/scale and decimal arithmetic. Never use JavaScript floating-point for financial calculations. Serialize decimals safely through API contracts.
- Use transactions for all coupled business changes, row locks or other proven concurrency control where needed, retry safely, and verify consistency under concurrent operations. Do not rely on preflight checks alone.
- Model explicit state machines for business documents. Validate state transitions, permissions, period locks and invariants server-side. Use optimistic concurrency for editable drafts where appropriate.
- Posted financial records and completed stock movements are immutable through ordinary operations. Correct them with auditable reversal, credit, return or adjustment documents. Never silently rewrite history or allow cascading deletes of posted transactions.
- Unique document sequences per company and configurable scope. Allocate numbers atomically; do not promise gapless sequences unless legally required and correctly designed. Drafts and official documents have distinct numbering behavior.
- Use idempotency keys and unique source-event references for financial posting, stock moves, payment processing, webhook processing and retries. Prevent double posting and double delivery.
- Minimize personal data collection. Use encryption in transit, secure secret handling, sanitized logging, authorization, rate limits and safe file uploads. Do not include secrets in the browser bundle, logs, audit events or repository.
- Never implement fake authentication, hardcoded passwords or production bypasses. Distinguish local-only development seeds from production onboarding.
- Audit meaningful security and business actions with actor, scope, target, timestamp, correlation ID and sanitized change summary. Restrict audit access and preserve records according to an approved retention policy.
- Implement backup and recovery procedures with tested restores; retention, RPO and RTO are deployment decisions to approve, not assumed guarantees.

## 9. Design system and UX requirements

Design a premium modern enterprise SaaS product built for long daily usage. Do not use a generic AI dashboard template, excessive gradients, decoration, giant cards, excessive whitespace or inconsistent modules.

- IBM Plex Sans Arabic for Arabic, Inter for English; use appropriate font delivery and licenses. Arabic defaults for initial setup; English fully supported. Default display currency EGP only before company configuration; actual books use configured base currency.
- Semantic tokens for backgrounds, surfaces, text, muted text, borders, primary/secondary actions, status colors, focus, typography, spacing, radius, charts and density. Light/dark modes and fully mirrored RTL/LTR using logical CSS properties.
- Shared components: buttons, forms, input/select/combobox, date picker, checkbox/radio/switch, badge, card, dialog, alert dialog, sheet, dropdown, tooltip, popover, tabs, breadcrumbs, skeleton, empty/error/loading states, toast, pagination, page header, data table, stat card and command palette foundation.
- Workspace shell: collapsible sidebar, top bar, breadcrumbs, global search, notifications, company/branch selectors, theme/language switches, user menu and responsive mobile drawer. Navigation respects permissions and module entitlements; inaccessible features are hidden or clearly explained, never misleading.
- Super Admin has an appropriately distinct shell using shared components. Marketing website uses a separate public layout and configurable branding.
- Data-heavy screens: searchable, filterable, sortable, paginated tables with column controls, useful bulk actions with confirmation, status indicators, and export only when implemented and authorized. Server-side filtering/pagination for large datasets.
- Document forms: clear customer/vendor/warehouse context, editable lines, quantity/price/discount/tax inputs, totals, status and action bar, related documents, audit history and validation feedback. Prevent accidental loss of unsaved drafts.
- Do not invent operational balances, revenue, customer counts, testimonials, compliance claims or statistics. Empty and unavailable screens must accurately represent implementation status. Use real test fixtures only in development and label sample data appropriately.
- Ensure accessible labels, keyboard navigation, focus states, contrast, responsive layout, usable tables, reduced motion and localized messages. Target WCAG 2.2 AA; do not claim conformance without an audit.
- Translate all implemented user-facing strings; localize dates, numbers and currency. Do not build two separate UI codebases for Arabic and English.

## 10. Financial engine — mandatory business rules

Implement in P06 and integrate subsequent modules. Obtain owner/accounting review before commercial use. The system must not claim legal/tax compliance until country-specific requirements are verified.

### Ledger

- Company-specific chart of accounts with account types, code, hierarchy, posting/non-posting accounts and control accounts. Journals, journal entries and journal lines with debit and credit amounts, accounting date, document currency, company currency, source references and posting status.
- Draft entries can be edited by authorized users. Posting validates non-empty lines, balanced base-currency debit and credit totals, valid accounts, fiscal period, currency, source uniqueness and permissions. Posted entries cannot be changed or deleted through normal operations.
- Implement reversal entries referencing originals, with appropriate date and open period. Audit reversals and prevent duplicate reversals unless explicitly modeled.
- Support fiscal years and periods, opening balances, lock dates, closing workflow, trial balance, general ledger, balance sheet, profit and loss, receivable/payable subledgers and aged balances. Reports derive from posted ledger and reconciliations, not editable dashboard totals.
- Track foreign amounts, rate source/date and conversion. Define rounding, currency minor units, exchange differences and rounding accounts. Include tested multi-currency posting and settlement; do not silently discard discrepancies.
- Support configurable tax rates, inclusive/exclusive tax, line/document discounts and rounding policy. Preserve tax and account snapshots on posted documents. Do not hardcode tax rates or statutory reporting requirements.
- Model payment allocations and partial payments, unapplied advances, overpayments, credits and reconciliation. Do not mark a document paid merely because a payment exists; calculate settled and open amounts from valid allocations.

### Example posting rules (illustrative; confirm configured mappings)

| Event | Debit | Credit |
|---|---|---|
| Sales invoice | Accounts receivable | Revenue and output tax |
| Customer receipt | Bank/cash | Accounts receivable |
| Goods delivery | Cost of goods sold | Inventory asset |
| Purchase receipt under perpetual valuation | Inventory asset | Goods received not invoiced (GRNI) |
| Vendor bill for received goods | GRNI and input tax where applicable | Accounts payable |
| Vendor payment | Accounts payable | Bank/cash |

Actual postings depend on company accounting configuration, tax treatment, valuation policy, timing, currency and returns. Prevent inventory double capitalization when a receipt and vendor bill both occur. Price and quantity differences require explicit variance rules. Use controlled reversal/credit flows. The table is not a substitute for an accountant-approved posting specification.

## 11. Inventory, purchasing and sales rules

### Inventory

- Products: SKU, category, stockable/service classification, base unit of measure, conversion rules, barcode, tax and account mappings, active status and pricing. Company-specific stock and valuation. Service products do not generate stock movements.
- Warehouses and locations, on-hand quantity, reserved quantity, available quantity, receipts, deliveries, transfers, stock counts, adjustments and returns. Distinguish internal, transit and external locations when required.
- Quantity ledger based on immutable completed movements; derived balances must reconcile to movement history. Reserve/release atomically. Prevent overselling and negative stock by default; do not add exceptions without explicit policies.
- Select and document a single initial valuation method: perpetual moving weighted average (proposed MVP default, subject to accounting approval). Do not allow unsupported costing methods or unrestricted backdated stock movements. Define cost precision, return costs, transfer valuation, zero-stock behavior, adjustments and invoice price variances. FIFO and landed cost extensions may follow later.
- Support partial movements and remaining quantities, cancellation of uncompleted operations, returns linked to originals and stock count variance posting. Ensure idempotent transaction coupling with accounting.
- Lot/serial and expiry tracking are future extensions unless explicitly approved for the MVP; avoid promising them in the initial interface.

### Purchases

Vendor → Purchase Order → Goods Receipt (partial/full) → Vendor Bill (matched quantities/prices) → Payment → Reconciliation.

Implement order approvals, configurable matching policies and tolerances, outstanding quantities, receipt status, billing status and related document references. Prevent unauthorized over-receipt, duplicate bills and overbilling. Support supplier returns and vendor credit notes independently but reconcile related financial and physical effects. Handle services without warehouse operations. Preserve vendor pricing, tax, currency and payment terms snapshots as appropriate.

### Sales

Customer → Quotation → Sales Order → Stock Reservation → Delivery (partial/full) → Sales Invoice → Payment → Reconciliation.

Support quote expiry, conversion to order, approval where configured, partial fulfillment, invoicing policy, outstanding quantities, cancellations, credit notes and customer returns. Prevent duplicate fulfillment/invoicing, stock overselling and unauthorized credit overrides. Keep order, delivery, invoice and payment states distinct. Do not generate stock moves for service lines. Support direct invoices only after documented rules ensure no double movement or posting. Credit notes and physical returns are related but separate operations; each must have independent authorization, state and audit history.

### Integration acceptance scenario

With taxes and discounts disabled, base currency EGP, and no beginning balances: purchase 10 units at EGP 100 each, receive and bill them, then sell and deliver 3 units at EGP 150 each and invoice the customer. Expected inventory is 7 units valued at EGP 700, revenue EGP 450, COGS EGP 300, gross profit EGP 150, AR EGP 450, AP EGP 1,000 before payments. Receive EGP 200 from the customer: AR becomes EGP 250. Pay EGP 400 to the vendor: AP becomes EGP 600. Verify trial balance equality and source-document links. Add tests for duplicate requests, concurrent reservation, partial receipt/delivery, credit notes and reversals, closed periods, tax rounding, exchange rates and cross-tenant access. This is a test fixture, not real business data.

## 12. API, files, notifications and reporting conventions

- REST resources use consistent pagination, filtering, sorting, response envelopes where appropriate, structured errors, status codes, validated DTOs and versioned documentation. Do not expose internal exception traces or secrets.
- Health endpoints: `GET /api/v1/health`, `/api/v1/health/live`, `/api/v1/health/ready`. Readiness checks required infrastructure; liveness must not fail merely because an optional dependency is unavailable. Public responses reveal minimal operational detail.
- Authentication and authorization failures must be appropriately differentiated without exposing resource existence across tenants. Rate-limit sensitive endpoints.
- Generate invoices, quotations, orders and statements from authorized real data, with Arabic/English print templates, company identity, configurable numbering and currency. PDFs must have correct RTL shaping and formatting. Distinguish internal documents from jurisdiction-specific electronic invoices.
- File storage uses private objects, scoped authorization, short-lived signed access, MIME/size checks and a malware-scanning strategy. Prevent cross-tenant URL reuse and unsafe upload paths.
- Notifications are tenant scoped; durable jobs for external delivery when approved. No real emails or external messages during local tests. Exports must be authorization-checked at request and delivery time, safely handle CSV formula injection, and include report scope/date/currency.
- Dashboards and reports use real derived metrics and explicit definitions. Financial reports reconcile to the ledger; inventory reports reconcile to stock movement history. Cache only with correct tenant and report parameter scope. Provide accessible tabular equivalents for charts.

## 13. SaaS billing and commercial model

Build plan and entitlement infrastructure without inventing prices. Proposed plan names: Starter, Business, Enterprise. Owner approves module access, seat/company/branch/warehouse limits, trial length, billing intervals and price/currency before public activation.

- Separate platform subscription billing from tenants' own ERP accounting and invoice data.
- Plans, versioned pricing, subscription state, trial, renewal, cancellation, grace period, failed payment, plan changes and usage limits. Do not hardcode unapproved policies; define them and document decisions.
- Enforce entitlements server-side, not only through hidden menus. Handle concurrent usage limit changes safely. Downgrades must not delete customer data; use an approved access/retention policy and allow permitted recovery/export.
- Integrate payment providers through adapters only after owner selection and review. Use sandbox mode first. Verify webhook authenticity using the provider's documented mechanism; deduplicate events, reconcile out-of-order notifications and never trust client-reported payment success.
- Do not store raw card data. Do not charge real customers, create live provider resources or use production secrets without explicit approval.
- Marketing pages must reflect actual available features. Pricing, privacy, terms and legal text remain drafts until approved. Avoid unsupported compliance, revenue, performance and customer claims.

---

## 14. Implementation roadmap and phase gates

Each phase must end with migrations (if needed), tests, documentation, UI verification where applicable, a completion report and a stop for owner review. Earlier phases must remain functional. Implement only the current phase.

### P00 — Blueprint and documentation

Record product vision, target customers, MVP, exclusions, organizational hierarchy, architecture, data invariants, roadmap and decisions. Use this master prompt as the baseline. Track unresolved decisions (branding, legal entity, accounting configuration, tax localization, hosting, payment provider, subscription pricing). Do not mark unimplemented functionality complete.

### P01 — Foundation & monorepo

- Establish repository structure, workspaces, strict TypeScript, shared packages, lint/format/build tooling, `.env.example`, project-specific local Docker Compose for PostgreSQL and Redis, Prisma lifecycle, safe migration/seed workflow and BullMQ worker connectivity foundation.
- Implement NestJS configuration validation, structured logs, request IDs, consistent error handling, request validation, CORS allowlist, security headers, request size limits, graceful shutdown, OpenAPI and health endpoints.
- Initialize all three Next.js apps; create polished shared UI system and Arabic/English, RTL/LTR, light/dark switching with persisted preferences. Build responsive company/admin shells and marketing routes `/`, `/features`, `/pricing`, `/contact`, `/privacy`, `/terms` with honest draft/empty states. Future navigation is clearly unavailable.
- Do not implement domain schemas, fake ERP data, financial calculations, authentication, tenant enforcement, subscription flows or fake contact submissions. Document future security and tenant architecture without claiming implementation.
- Setup tests for env validation, API responses, infrastructure readiness, theme/language switching, responsive navigation and application smoke tests; create CI and startup scripts.
- Gate: all apps build, API/worker start, PostgreSQL and Redis connectivity verified, health responses correct, translations/directions/themes correct, lint/typecheck/tests/builds pass and documentation exists. Mark any environment-dependent check unverified if it cannot run. Local-only; not production-ready.

### P02 — Authentication & security

- Design identities, credentials, verified email flows, session records, refresh token rotation, logout/revoke, password reset, brute-force protection, secure password hashing (Argon2id or reviewed equivalent) and secrets management. Use short-lived access tokens; protect browser sessions against XSS/CSRF with an appropriate cookie/origin/token design.
- Implement separate authenticated company and platform-admin entry points. Establish privileged admin bootstrap through an explicit local/secure procedure; no publicly accessible admin registration or default credentials.
- Implement login, logout, reset, session-expired handling and account security screens. Use development email capture rather than real outbound emails. Document MFA and recovery strategy; require MFA for production privileged access before launch.
- Gate: unauthenticated access blocked, expired/revoked/replayed refresh sessions rejected, CSRF/origin and rate-limit tests, sensitive data excluded from logs, valid session lifecycle verified. Do not claim full tenant enforcement yet.

### P03 — Multi-tenancy & companies

- Implement tenants, membership, companies, branches, company settings, fiscal configuration foundations, organization creation and validated active context switching. Establish tenant-aware data access, composite constraints, RLS protections, jobs/cache/storage boundaries and onboarding setup.
- Ensure newly created tenant/company setup is transactional and repeat-safe. Enforce explicit separation of platform and tenant identities/permissions.
- Gate: two tenants and multiple companies cannot access each other's protected data via list/detail/write/export/job/direct database tests; context switching works without stale data. No production launch until P04 permissions and P14 checks.

### P04 — Users, roles & permissions

- Implement role/permission catalog, user invitations, membership lifecycle, company/branch scope, explicit actions (view/create/update/approve/post/reverse/export/admin), least privilege and segregation of sensitive responsibilities.
- Define initial role templates such as Tenant Owner, Company Admin, Accountant, Sales, Purchases, Warehouse and Read-only; role assignments remain configurable. Prevent accidental loss of last authorized owner and privilege escalation. Audit invitations, changes and revocations.
- Gate: server-side authorization matrix tests including object-level access, unauthorized role assignments, revoked membership, UI navigation and action restrictions. Verify no admin bypass or client-only enforcement.

### P05 — Platform / SaaS administration

- Implement platform tenant directory, status management, onboarding controls, system health, feature catalog, support workflow foundation and platform audit. Plan/entitlement foundation may be created here; provider billing is P13.
- Show only authorized operational metadata; access to tenant contents requires explicitly approved audited support controls. Suspension behavior must not silently alter customer records.
- Gate: platform/tenant boundary tests, admin actions audited, correct tenant statuses, actual metrics only, no unrestricted customer-data access.

### P06 — Accounting engine

- Implement Section 10: chart of accounts, journals, entries/lines, fiscal years/periods, numbering, posting/reversal, opening balances, configurable taxes, currencies/exchange rates, foundational receivable/payable controls and accounting reports.
- Include accountant-facing setup and document screens; use company-specific account mappings and posting service contracts for future modules. Keep complex tax localization behind explicit configuration and review.
- Gate: balanced-entry and rounding tests, posting immutability, period locking, reversal/idempotency, concurrent numbering and tenant/company isolation. Trial balance and ledger reconcile. Obtain accounting review before financial production use.

### P07 — Contacts & product catalog

- Implement customers/suppliers (a contact can have both roles), addresses, payment terms, credit settings, company-scoped account mapping, products/categories/SKUs/barcodes, units/conversions, price lists, tax mappings and active/archive behavior.
- Provide validated CRUD, data tables, searchable selectors and safe CSV import preview/validation if implemented. Do not delete referenced masters; retain snapshots on posted documents.
- Gate: uniqueness, data validation, permissions, import safety, service versus stockable product rules and correct reference integrity.

### P08 — Inventory management

- Implement warehouse/location models, movements, balances, reservations, transfers, stock counts, adjustments, returns foundation, moving weighted average valuation and accounting posting integration as specified in Section 11. Provide operational documents, stock card and stock valuation reports.
- Gate: concurrent reservation cannot oversell, immutable movement history, quantities and values reconcile, duplicate moves rejected, transfer preserves total company quantity/value, valuation and ledger reconcile, reversals auditable. Validate backdate policy.

### P09 — Purchase management

- Implement purchase orders, approvals, receipts, partial receipts, vendor bills, matching, supplier returns/credit notes and linked documents with status tracking. Connect to inventory and accounting through transactional posting services. Payment settlement is completed in P11.
- Gate: full/partial purchase flows, over-receipt and overbilling prevention, GRNI/accounting reconciliation, service lines, tax/rounding, returns and concurrency/idempotency. No duplicate asset posting.

### P10 — Sales management

- Implement quotes, sales orders, approval, stock reservations, deliveries, partial deliveries, invoices, credit notes and customer returns. Connect to product, inventory and accounting services; expose PDF/print documents and related records.
- Gate: full/partial sales flows, credit rules, reservation release, no double invoice/delivery, correct COGS and receivables, returns, taxes, rounding and closed-period enforcement.

### P11 — Payments & financial reports

- Implement cash/bank journals, customer receipts, vendor payments, partial/unapplied allocations, refunds, credits, reconciliation, bank statement import/matching where approved, exchange differences and aging. Complete financial reporting, trial balance, P&L, balance sheet, account statements and exports. If cash-flow statement is included, specify and verify its accounting classification/method before exposing it.
- Gate: settlement and open amounts derive from ledger/allocation data; no over-allocation; duplicate payments rejected; reversal and currency handling verified; complete Section 11 integration scenario passes and reports reconcile.

### P12 — Dashboards & operational analytics

- Build role-aware dashboards using actual data: sales, gross profit, cash/bank, receivables/payables, stock valuation, low stock, outstanding orders and operational trends. Define all metrics and avoid calling invoice revenue cash received.
- Add report filters, company/branch/date scope, safe exports, drill-down to source records and accessible tables/charts. Performance-test representative datasets and document query budgets.
- Gate: every KPI traces to verified data and respects permissions/company scope; empty/error states honest; no fake metrics; responsive RTL/LTR verified.

### P13 — Subscriptions & billing

- Implement Section 13: plans, entitlements, trials, subscriptions, usage limits, billing state, renewals, plan changes, provider adapter and sandbox checkout/webhooks if provider approved. Integrate public registration/onboarding, pricing and tenant subscription screens.
- Separate platform billing from tenant books; provide audited platform billing operations. Protect data during suspension/cancellation. Public legal pages stay draft until approved.
- Gate: sandbox flow and signature verification, idempotent/out-of-order webhook handling, server-side entitlements and concurrent usage limits, approved trial/renewal/downgrade policies, no real charges.

### P14 — QA, security & production readiness

- Run complete regression, end-to-end workflows, real integration tests, tenant/RLS and authorization tests, financial and inventory reconciliation tests, concurrency tests, accessibility and localization checks, dependency/security scans and representative performance/load tests.
- Harden session/MFA, headers, CSP where appropriate, rate limiting, secrets, storage, backups, monitoring, alerting, audit access, worker recovery, migration safety and rollback procedures. Build production containers, staging setup and deployment runbook. Verify backup restoration in a safe isolated environment.
- Document market-specific accounting/tax/e-invoicing requirements and obtain qualified review before claiming compliance. Egypt and Saudi Arabia have separate requirements; use jurisdiction-specific adapters only after verified specifications and approvals.
- Gate: zero unresolved critical security/data-integrity defects, agreed accounting acceptance, reproducible tests and builds, tested restoration and staging, owner-approved legal/billing/operational requirements. Do not deploy live until owner separately authorizes deployment and production configuration.

### Post-MVP expansion (not authorized by this prompt)

Possible future modules: CRM pipeline and leads; POS and offline/sync policy; HR; jurisdiction-specific payroll; project and timesheet management; manufacturing/BOM/MRP and costing; e-commerce; multi-company consolidation; lot/serial/expiry; FIFO/landed cost; country-specific electronic invoicing; third-party integrations; read-only AI assistance with scoped access. Each requires its own scope, business rules, security model, integration specification, roadmap and approval. Never permit an AI assistant to post financial transactions autonomously without an explicit approved control model.

---

## 15. Documentation and permanent agent rules

Maintain at least these files (extend them as phases progress):

```text
README.md
AGENTS.md
docs/PROJECT_OVERVIEW.md
docs/ARCHITECTURE.md
docs/ROADMAP.md
docs/DEVELOPMENT_GUIDE.md
docs/TECH_STACK.md
docs/SECURITY_PRINCIPLES.md
docs/DATABASE_CONVENTIONS.md
docs/UI_GUIDELINES.md
docs/MULTI_TENANCY.md
docs/business-rules/ACCOUNTING_PRINCIPLES.md
docs/business-rules/INVENTORY_PRINCIPLES.md
docs/business-rules/SALES.md
docs/business-rules/PURCHASES.md
docs/decisions/ADR-001-MODULAR-MONOLITH.md
docs/decisions/ADR-002-MULTI-TENANCY.md
docs/decisions/ADR-003-MONOREPO.md
docs/PHASE_P01_REPORT.md
```

In P01, documents about future modules state planned rules, not implemented features. For every phase, update roadmap status, relevant architecture/business rules, data model, API contracts and test instructions. Record architectural changes as ADRs, including reasons and alternatives. Add `docs/PHASE_PXX_REPORT.md` for each phase.

`AGENTS.md` must permanently instruct coding agents to read relevant docs, respect scope and architecture, never modify unrelated projects, preserve tenant isolation and accounting integrity, never use insecure shortcuts or destructive commands without approval, verify actual functionality, maintain docs, and distinguish implemented, tested, blocked and planned features. Do not persist secrets in documentation.

## 16. Development commands and CI

Provide working root-level scripts with Windows/Linux-compatible commands (document prerequisites and any intentional exceptions):

```bash
pnpm dev
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm format
pnpm format:check
pnpm infra:up
pnpm infra:down
pnpm infra:status
pnpm db:generate
pnpm db:migrate
pnpm db:seed
```

Provide non-destructive migration and development-only seed commands. Document first-time setup, environment variables, Docker requirements, URLs, test database and troubleshooting. CI must install from lockfile, lint, typecheck, run unit/integration tests with isolated services, build and run browser smoke tests as appropriate. Do not skip assertions, disable strict checks, fake test results or conceal failing commands. Distinguish unit tests with mocks from integration tests using real infrastructure. Use test tenants and test secrets only.

## 17. Definition of done — every phase

A phase is complete only when its approved scope is implemented and verified against its specific gate. The following apply to every phase:

- Working code, relevant database migrations and clean dependency boundaries.
- Validated business rules, correct authorization, appropriate tenant/company scope and safe errors.
- Functional Arabic/English, RTL/LTR and light/dark UI for new user-facing screens.
- Meaningful automated tests for success, failure, authorization, data integrity and relevant concurrency.
- Actual lint, typecheck, tests and build results; infrastructure/browser verification when relevant.
- Documentation, configuration and reproducible commands updated.
- No unintended changes to unrelated systems, no fake data or unimplemented functionality presented as real.
- Known issues, unverified items, deployment/security limitations and owner decisions clearly recorded.

## 18. Required phase report

Save `docs/PHASE_PXX_REPORT.md` and summarize it in the final response to the owner:

1. Phase identifier and scope.
2. Executive summary and exact functionality implemented.
3. Changed files/directories and architecture decisions.
4. Dependency versions and schema/migration changes.
5. Local URLs, configuration and startup commands.
6. Infrastructure/API/database status.
7. Test commands, actual pass/fail/skip counts and build/lint/typecheck results.
8. Screens and workflows verified, including languages and themes.
9. Security and business invariants verified; what remains unverified.
10. Known issues, blockers, scope exclusions and decisions made without owner guidance.
11. Required owner approvals and proposed next phase.
12. Explicit phase status: COMPLETE, PARTIAL or BLOCKED, with evidence.

## 19. Start instruction

Inspect the workspace now. If this is a new project, record P00 and implement **P01 — Project Foundation & Monorepo only**. Complete its actual code, local configuration, shared UI, tests and documentation. Do not implement P02 or any ERP domain logic in P01. If the owner explicitly requests a different phase in an existing repository, verify its prerequisites and execute only that phase. Report results honestly and stop at the phase gate.

**START IMPLEMENTATION OF THE AUTHORIZED PHASE NOW.**
