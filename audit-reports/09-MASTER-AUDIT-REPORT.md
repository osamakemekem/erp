# Master ERP SaaS product, technical and commercial readiness audit

**Audit date:** 20 December 2026  
**Commercial sequence:** Saudi Arabia, United Arab Emirates, other GCC markets, Egypt and wider Middle East  
**Release decision:** Synthetic demonstrations and design-partner discovery are ready. Public paid SaaS and authoritative Saudi tax issuance are blocked.

## What the founder owns today

This is a custom, bilingual, general-purpose operational ERP with deepest support for trading and distribution. It can connect a prospect and quotation to a reserved order, physical shipment, posted invoice and cash collection. It links purchase requisitions and supplier costs to stock receipts, AP and Treasury. Stock valuation, trace and real double-entry accounting provide a foundation for month-end. Additional CRM, POS, Field Sales, manufacturing, HR/payroll, assets and projects share the data platform. These capabilities are implemented in a monorepo. No dependency on an existing ERP framework was found in application manifests or source organization.

The strongest initial workflow combines sales, purchasing, stock, Treasury and accounting for a single legal entity with one to three sites. Users can work in Arabic or English and have branch-appropriate permissions. Farmed-out payroll, dedicated logistics/restaurant workflows, large enterprise consolidation and advanced manufacturing would exceed established proof and support capacity. Company fit scores and competitor benchmarks are in the [competitive report](06-COMPETITIVE-ADVANTAGES.md).

## Evidence and limitations

Inspected application routes, UI surfaces, shared packages, API/controller and database service wiring, Prisma schema, SQL migration families, worker jobs/integration adapters, manifests, deployment/CI definitions, test source and project docs. The accessible folder contained no Git metadata, so no commit or historical provenance is asserted. The repository describes Egypt as the previous first market. This audit applies the user's Saudi-first commercial brief. Environment files and their values were excluded, and no production or customer data was accessed.

| Evidence level | What is known |
| --- | --- |
| Reproduced in this audit | Repository ESLint passed. Twelve Jest tests from the API/payment suites and three Node ETA adapter cases passed using the existing compiled builds. API cases include sanitized failure, allowed origins, readiness and size limits; payment and ETA transport cases use fixtures. Test start and success do not imply current-source rebuild parity or live acceptance. |
| Prior repository acceptance | P14 reports 46 Playwright cases, 12 Jest and three ETA fixture tests, 11 builds and BullMQ readiness. Reports also describe 62 applied migrations/no drift in the local schemas, Linux API/worker smoke acceptance, virtual WebAuthn and supervised recovery. The local last-run artifact states passed and lacks independent case details. [Project test results](../docs/TEST_RESULTS.md) · [P14](../docs/PHASE_P14_REPORT.md) |
| Static inventory | 170 Prisma models, 62 migration directories, six apps/processes including four Next.js frontends. Verified route registration and module evidence. File presence alone is not treated as functional acceptance. |
| Not established | Full browser rerun, a fresh build, live provider traffic, production hosting/credentials, power-user UX, independent penetration testing, full license clearance, tax compliance, accounting audit opinion, market traction and measured cost/capacity. Standard Playwright wrapper migrates an isolated schema and test cases persist fixtures; it was not invoked to honor the database change constraint. |

Feature labels in this report set distinguish **Fully implemented and verified** in the named local scope, **Implemented but not verified**, **Partially implemented**, **UI only**, **Backend only**, **Missing**, and **Requires further verification**. Where a feature was historically tested, the report identifies repository tests and does not present them as independently rerun. Observed defects and missing production evidence are distinguished in the defensive security report. Financial claims describe software behavior with qualification still required.

### Maturity estimate

Approximately **65% of the narrow distributor capability checklist is locally usable under assisted conditions**. This estimate uses 20 equal items, 11 fully credited, four half credited, five zero. It estimates workflow maturity rather than code completion, revenue readiness or customer adoption.

- **Full local credit:** company/branch setup, role assignment, master catalog/units/pricing, sales, purchasing, inventory receiving/transfers/reservations, inventory trace/valuation, ledger/close, AR/AP/Treasury, CRM, reports.
- **Half credit:** Saudi-friendly Arabic and generic currency/tax presentation, onboarding/opening balances, SaaS billing lifecycle, recovery/backup for customer operations.
- **Zero credit:** supported production access and mail, Saudi fiscal issuance, production security/privacy and monitored operations, live regional merchant settlement, repeatable customer migration/support acceptance.

Separately, the [readiness matrix](08-COMMERCIAL-LAUNCH-ROADMAP.md#readiness-matrix) averages **51.1/100** across 16 public launch categories. No average overrides the P0 gates.

## Critical decisions and risks

| Decision | Why it matters | Evidence and next acceptance |
| --- | --- | --- |
| Keep customer production closed | The production API deliberately initializes no authentication runtime and registers health only. A green readiness check can coexist with unavailable sign-in and business routes. | `apps/api/src/dependencies.ts`, `apps/api/src/app.ts`, `docs/PHASE_P14_REPORT.md`. Host isolated staging, approve secure cookies/ingress/mail, prove physical key recovery and check authenticated business readiness. |
| Choose the Saudi fiscal path early | The Egypt worker submits externally signed JSON; generic invoice and POS UI do not establish Saudi legal issuance. | `apps/worker/src/e-invoice-jobs.ts`, `packages/database/src/sales.ts`. Approve the taxpayer and applicable wave, issue standard/simplified invoices and notes per scope, confirm QR/XML/technical safeguards, clearance/reporting and document archive with a local reviewer and provider. [ZATCA program](https://zatca.gov.sa/en/e-invoicing/pages/default.aspx) |
| Protect finance before going live | Posting integrity is the best technical product strength, but statutory use and opening data need independent acceptance. | `packages/database/src/ledger.ts`, `tests/ledger-api.spec.ts`, `tests/inventory-api.spec.ts`. Reconcile opening stock/AP/AR and GL in shadow operations and complete month-end with accountable sign-off. |
| Approve hosted tenancy and recovery | Shared database RLS protects covered paths. Workers, privileged roles, customers' personal data, exports and off-site recovery must be proven in deployment. | `packages/database/src/organizations.ts`, `apps/worker/src/organization-export.ts`, `apps/worker/src/platform-backups.ts`. Run production-like synthetic multi-tenant tests and independent restore. Define retention, data rights, backup access and RPO/RTO. |
| Keep paid pilot scope simple | There is a workable fixed-price billing catalog and hosted Checkout fixture. Owners pay each renewal. Broad automation, migrations, payment partners and support cost are open. | `packages/database/src/platform-billing.ts`, `tests/platform-billing-ui.spec.ts`. Confirm commercial seller and provider, pay/reconcile a verified authorized transaction and support a governed assisted plan. |

## Capabilities by operational outcome

| Area | Implemented status | Gaps with commercial impact |
| --- | --- | --- |
| Sell and collect | CRM pipeline and conversion, quotations/orders, stock reservation/shipment, posted invoice/credits, collections and aging. Historical local verification covers module handoffs and Field Sales. | Need authorized Saudi issuance and one continuous staged lead-to-cash to bank match. External operational handoffs need a supported integration path. |
| Procure and carry stock | Requisition/supplier quote/approved PO, partial receipt, variance/GRNI, linked vendor bill/return/debit notes, AP settlement. Inventory operations support locations, transfers, counts, lots/serials and FIFO/weighted average. | Validate multi-branch concurrency, change and return edge cases and starting stock from prior systems. No optimized WMS/shipping integration observed. |
| Close and report | Real double entry; scoped chart, journals, groups, periods, budgets, cost centers, rates, taxes, GL/TB/P&L/balance sheet and cash flow. Ledger uses fixed decimals, line conversion rounding, period checks, numbering at post and dated exact reversals. | Cash receipts/payments are primarily base currency. Validate realized FX/remeasurement, actual statutory VAT treatments, immutable history across ops, consolidation requirements and accounting configuration. |
| Manage assets and production | Asset acquisition/depreciation/revaluation/disposal. BOM/routing/planning, reservations, waste/inspection, partial finished output and WIP journals. | Strong local adjuncts. Need specialized operating proofs for heavy manufacturing, maintenance or advanced planning. |
| Manage people and projects | Employee records, documents, attendance, approval, synthetic payroll and Treasury disbursement. Projects with resources, dependencies, time, cost centers and financial profitability. | Saudi/UAE WPS, social insurance/payroll law, employee self-service and attendance hardware acceptance open. Project time-to-invoice and construction-specific claims missing. |
| Sell in stores and field | POS shifts, tenders, stock and cash drawer reconciliation, linked full POS returns and offline sale replay; mobile representative offline drafts, scoped visits and collections. | Local retail fiscal documents, hardware, device safety and live settlement acceptance. |
| Extend and automate | Restricted roles, entitlements, mappings, CRM stages, low-stock alerts, pinned/scheduled reporting, exports and signed commerce/device integrations. | No general CRM campaign engine, customer/supplier portals, arbitrary workflow, template designer, user custom fields, native DMS marketplace or AI. |
| Operate and bill the platform | Multi-company tenants, role-scoped invites, platform cases/limits/suspension, billing plan/price records, monthly/yearly/checkout and backup admin. | No production sign-in, live mail, full tenant export/delete or single-tenant restore. Subscription proration, automated debits, discounts and SaaS refunds absent. |

Returns alter different records via distinct workflows. A physical return restocks eligible inventory, a note adjusts original commercial/ledger values and a provider refund settles money. Do not assume these effects happen in one operation. Historical module and system tests support some links and exact reversals. Approval rules exist per module; no global user-configurable approval editor was found. See the [detailed module and workflow inventory](02-PRODUCT-FEATURE-INVENTORY.md).

## Architecture and operations

Four Next.js App Router surfaces use shared React UI and i18n. NestJS/Express provides REST API and authorizes domain services. PostgreSQL with Prisma and SQL handles posted records with fixed decimals, constraints, RLS and transactional controls. Redis and BullMQ coordinate async work and throttle authentication. Worker processes handle commerce, ETA, reporting, billing and backup. Vercel-style routing and containerized backend runs were tested locally by the project. CI definition exists, and a remote production environment was not inspected. S3-compatible archives and encrypted HR data are scoped file use cases. No general file repository, data cache or real-time transport was found.

Scale risks are PostgreSQL primary and connection pressure, transaction locks on numbers and inventory, report aggregates, whole-schema dump/restore and worker/provider lag. A pooled DB must preserve per-transaction scoping. Business event replays and durable ledger postings are distinct from volatile Redis job state. Qualified staff should own restore, access reviews, processor locations and response. Scope-aware permissions and separate operator identities are strengths. No production tenant isolation guarantee is supported by local evidence alone.

| Companies | Peak concurrent | API calls/day | DB / 14 dumps, modeled GiB |
| ---: | ---: | ---: | ---: |
| 10 | 15 | 15,000 | 2.5 / 14 |
| 50 | 75 | 75,000 | 12.5 / 70 |
| 100 | 150 | 150,000 | 25 / 140 |
| 500 | 750 | 750,000 | 125 / 700 |
| 1,000 | 1,500 | 1,500,000 | 250 / 1,400 |
| 5,000 | 7,500 | 7,500,000 | 1,250 / 7,000 |

The [technical report](03-TECHNICAL-ARCHITECTURE-AUDIT.md) details active users, transaction counts, requests, jobs, conditional storage and cost components, public benchmark prices, support labor and scaling assumptions. Cloud totals remain quote-dependent given production region, capacity and SLAs. No AI usage is assumed. Software dependency licensing review, customer-data storage approval and infrastructure costs must close before contract terms are offered.

## Saudi, UAE and wider GCC

- **Saudi:** Language direction and configurable local currency/rates are a head start. Saudi VAT treatments, Arabic business documents, National Address/CR, standard/simplified document classes and ZATCA Phase 1/2 need qualification. Wave 25 notice covers taxpayers over the threshold for named historical years and sets an integration deadline of 1 February 2027. Confirm each customer's notification and scope. Keep GOSI, Saudi WPS and end-of-service out of initial sale. Review PDPL, regional storage, processor and cross-border obligations and retain transaction evidence. [ZATCA Wave 25](https://zatca.gov.sa/en/MediaCenter/News/Pages/Wave25-E-invoicing.aspx) · [PDPL text](https://misa.gov.sa/app/uploads/2025/08/PersonalDataProtectionLaw.pdf)
- **UAE:** Country-specific VAT and corporate tax reporting inputs, e-invoice format/ASP and WPS need qualification. UAE Ministry of Finance guidance lists 2027 rollout for in-scope businesses and government entities with cohort-specific dates. Treat this as a separate country program. [UAE MoF guidelines](https://mof.gov.ae/wp-content/uploads/2026/10/UAE-Electronic-Invoicing-Guidelines_En.pdf#page=20)
- **Wider GCC/Egypt:** Reuse shared financial and entity primitives; verify country-specific taxes, e-invoice, payroll and privacy separately. Oman Fawtara has a separate protocol and provider model. ETA implementation is an Egyptian starting point with one configured company/issuer and no live acceptance in this audit. [Oman Tax Authority](https://tms.taxoman.gov.om/portal/e-invoicing) · [Egypt integration phase](../docs/PHASE_P10_REPORT.md)

The [market readiness report](05-SAUDI-AND-GCC-MARKET-READINESS.md) includes statutory gap classifications and integration inventory. Priority order is audited email, ZATCA, one local merchant and accepted payment/seller reconciliation, then the first named store connector selected from customer demand. Current provider code includes Stripe, Paymob Egypt, ETA and generic commerce/attendance, with fixture limits. WhatsApp, SMS, bank feeds, shipping and Google/Microsoft/accounting sync are missing. No AI model is integrated; possible opportunities are Arabic analytics and reviewed document extraction once the data and permission controls are established.

## Commercial plan

Lead with wholesale distributors that have enough branch/stock and field complexity to feel the value, with operations simple enough for guided migration. The strongest demonstration shows purchase receipt, lot trace, reservation, delivery, collection and close as a continuous business story. Use current local functional scope and explicit synthetic data. Focus on reductions in re-entry, unexplained stock variation and overdue balances. Do not infer willingness to pay or market differentiation from code depth. Run pilots against real customer tasks and matched competitor workflows.

Odoo and ERPNext have broad enterprise suites. Daftra, Qoyod, Wafeq and Zoho are strong local workflow or accounting comparisons. SAP Business One and Dynamics Business Central are more relevant to complex and partner-led implementations. Vendor features and local invoices have published evidence, but matched costs, buyer ease and competitive performance await validation. See [competitor comparison and segment ratings](06-COMPETITIVE-ADVANTAGES.md).

Proposed package is a fixed company subscription with included users and branches, plus paid implementation. Hypotheses per month are SAR 299–499 Starter, SAR 699–1,199 Growth, SAR 1,499–2,799 Business and from SAR 4,000 Enterprise subject to qualification. Annual hypotheses model ten monthly payments. Possible upsells are field sales, traceability and branch reporting under an approved scope. Preserve basic fiscal eligibility across any advertised plan. Track onboarding and direct support as separately managed unit economics. See [packaging and pricing](07-PRICING-AND-MONETIZATION.md).

## Next milestones and founder decisions

| Horizon | Outcome |
| --- | --- |
| 30 days | Name a Saudi adviser and operator owner, confirm 2–3 design partners, choose seller/hosting/merchant and e-invoicing partners, agree narrow operational scope, start safe staging. |
| 60 days | Verify hosted access and physical recovery, run isolation and restore checks, establish country tax/document mapping and migration playbook, shadow posting and closing. |
| 90 days | Qualify a narrow real-data pilot under accepted fiscal boundaries, repeat finance/stock reconciliation, measure support effort and seek paid conversion after release gates. |
| 6 months | Launch in Saudi only when onboarding, support, tax and operations are repeatable and staging/production evidence passes. Add one integration that solves a verified sales problem. |
| 12 months | Expand with a qualified UAE tax/ASP program and approved paid pipeline. Sequence other countries by customer demand, local compliance and supported operations. |

Founder inputs are seller/entity and IP ownership, access to likely customers and accountant, current production/hosting context, budget and operating team capacity, provider relationships, treatment of statutory payroll in product scope, anonymized sample records and intended support commitments. Avoid expanding sideways into broad AI, ERP marketplaces, specialist restaurant/manufacturing or enterprise customization during the pilot. The [launch roadmap](08-COMMERCIAL-LAUNCH-ROADMAP.md) includes acceptance criteria, effort and dependencies.

## Report index for the 23 requested areas

| Areas | Companion |
| --- | --- |
| 1 Product, 2 module inventory, 3 workflows, 5 accounting | [02 Product feature inventory](02-PRODUCT-FEATURE-INVENTORY.md) |
| 4 SaaS architecture, 9 security and data protection | [04 SaaS and security readiness](04-SAAS-AND-SECURITY-READINESS.md) |
| 6 Saudi, 7 UAE/GCC, 13 integrations | [05 Saudi and GCC market readiness](05-SAUDI-AND-GCC-MARKET-READINESS.md) |
| 8 technology, 10 UX, 11 customization, 12 AI, 15 onboarding, 16 infrastructure | [03 Technical architecture audit](03-TECHNICAL-ARCHITECTURE-AUDIT.md) |
| 17 valuable capabilities, 18 positioning, 19 target segments | [06 Competitive advantages](06-COMPETITIVE-ADVANTAGES.md) |
| 14 monetization and 20 packaging | [07 Pricing and monetization](07-PRICING-AND-MONETIZATION.md) |
| 21 release readiness, 22 roadmap | [08 Commercial launch roadmap](08-COMMERCIAL-LAUNCH-ROADMAP.md) |
| 23 founder questions | [01 Executive summary](01-EXECUTIVE-SUMMARY.md) |
