# Commercial launch readiness and roadmap

Readiness is assessed against a public Saudi distribution SaaS launch. Scores are audit judgments, based on evidence coverage and severity of missing gates. Anchors are 0 absent, 25 groundwork, 50 local partial coverage, 75 strong local evidence and relevant gaps, and 100 production-accepted, supported and repeatable. A good score in one area cannot compensate for a P0 blocker. Effort is person-weeks of mixed engineering/product/operations unless stated and assumes a small team and prompt partner access.

## Readiness matrix

| Category | Score / 100 | Supporting evidence and release gap |
| --- | ---: | --- |
| Product functionality | 78 | Integrated stock, Sales, Purchasing and Treasury with broad module suites. No operator-backed first live customer workflow. `tests/sales-ui.spec.ts`, `tests/inventory-api.spec.ts` |
| SaaS architecture | 66 | Tenant isolation, companies, branches, roles, feature toggles and quotas local. Hosted auth off and regional deployment open. `packages/database/src/organizations.ts`, `tests/platform-billing-ui.spec.ts` |
| Accounting | 76 | Double entry, close, supporting schedules and linked reversals. Independent statutory/opening balance acceptance and deployment proof absent. `tests/ledger-api.spec.ts`, `tests/ledger-ui.spec.ts` |
| Saudi localization | 35 | Arabic LTR/RTL switch, currency and tax primitives, generic docs. Fatoora, country templates and statutory payroll absent. `packages/i18n/src/index.ts`, `docs/api/SALES.md` |
| Regulatory readiness | 15 | Local generic ledger/privacy features. No target market qualified e-invoicing, tax, legal and hosting sign-off. `apps/worker/src/e-invoice-jobs.ts`, `docs/KNOWN_ISSUES.md` |
| Security | 52 | Defensive auth, tenant RLS, WebAuthn/recovery and audit evidence. Production auth, staff operations, data rights and restore gates remain. `apps/api/src/dependencies.ts`, `tests/auth-ui.spec.ts` |
| Performance | 37 | Bounded requests and specific UI/local checks, caps and paginated views. No measured workload envelopes. `packages/database/src/analytics.ts`, `tests/representative-ui.spec.ts` |
| UX | 65 | Consistent shell, language switch, role screens and field PWA. Mobile, Arabic print and accessibility depth need acceptance. `packages/ui/src/index.tsx`, `tests/ui.spec.ts` |
| Billing | 59 | Trial, interval prices, signed Checkout and lifecycle fixtures, no auto-debit and live acceptance. `tests/platform-billing-ui.spec.ts` |
| Onboarding | 45 | Setup journey and UI for first company/branch, manual account mail and migrations. `packages/ui/src/organizations.tsx`, `docs/PHASE_P07_REPORT.md` |
| Customer support | 27 | Internal platform cases and notes. No verified customer intake, training program, help center, support hours or SLA. `packages/database/src/platform.ts` |
| Documentation | 68 | Extensive API and verification docs. End-user instructions, legal copy, Egypt/Saudi strategy alignment and production runbooks open. `docs/api/`, `docs/PROJECT_OVERVIEW.md` |
| Infrastructure | 54 | CI, Compose, backend images, local builds, fixture backup. No inspected remote release, production ingress or recovery. `infrastructure/docker/backend.Dockerfile`, `docs/VERCEL_HOSTING.md` |
| Scalability | 39 | Modular processes and RLS scopes, candidate for managed scaling. No load, restore or failover benchmarks. `apps/worker/src/main.ts`, `packages/database/src/analytics.ts` |
| Integrations | 44 | ETA/Stripe/Paymob/commerce/devices/storage have varying levels of implementation. Target market provider verification and adapters open. `apps/api/src/organizations/payment-providers.ts`, `docs/KNOWN_ISSUES.md` |
| Commercial differentiation | 57 | Trade workflow depth, mobile field sales, traceability and billing loops are demoable. Competitive demand, outcomes and total cost unvalidated. `tests/representative-ui.spec.ts`, `tests/inventory-api.spec.ts` |

Equal-weight mean is **51.1/100** after rounding. This is operational launch readiness, separate from the functional scope estimate in the [master report](09-MASTER-AUDIT-REPORT.md).

| Release context | Assessment | Gate to proceed |
| --- | --- | --- |
| Controlled pilot | Synthetic demos and guided sandbox discovery can start. Real customer data and live invoicing are conditional. | P0 operational access/privacy/isolation, recovery and accounting sign-off, agreed parallel-run boundaries. Confirm compliant legal invoice source and customer approval before cutover. |
| Public Saudi SaaS | Blocked | All P0 gates and contracted P1 scope, Saudi taxpayer onboarding and Fatoora requirements, repeatable onboarding, real billing/support and documented launch acceptance. |
| UAE | Blocked | Repeatable Saudi operations plus UAE VAT/export/ASP mapping, applicable deadlines, privacy and local support/provider acceptance. |
| Wider GCC | Blocked | Apply per-country tax, payroll exclusions/acceptance, financial documents, hosting and provider dependencies. Oman and Egypt have distinct fiscal models. |

## Priority register

- **P0** · Production auth/email with secure ingress, checked operator roles and hardware recovery. Hosted tenant/branch/job/export isolation validation, operational restore, data processing and retention controls before real data. Saudi accountant sign-off and compliant issuance for authoritative operation. Fund and staff incident/support ownership. Separately approve seller identity and subscription transaction/invoice path before charging.
- **P1** · Guided import templates and reconciliation, beta landing/contact/help and support policies, live merchant/reconciliation, basic telemetry and OS/vendor dependency review, Arabic document/mobile/voice-of-customer QA, load/failover/DR thresholds and opt-in pilot outcomes before public launch.
- **P2** · Adopt requested field/retail extensions, first Salla/Zid partner, automated renewals/dunning with underwriting, more efficient reporting, enhanced customer exports and support analytics. Start UAE ASP implementation only with market intent and partner timelines.
- **P3** · Heavier manufacturing, SaaS reseller tooling, generic workflow/plugins, broader payroll, broad integration portfolio and AI. Start with validated customer demand and clear sustained support ownership.

## Delivery plan

| Horizon and objective | Work | Priority and dependencies | Effort / expected impact |
| --- | --- | --- | --- |
| Days 1–30 · Pick a repeatable Saudi use case | Interview 8–12 target companies, recruit 2–3 similar design partners, select tax/accounting adviser and Fatoora/provider path, agree Saudi seller/entity, product scope, document types and operational ownership. Prepare two bilingual synthetic demos and pricing interview. | P0, founder/partner access and prototype data. | 2–4 product/advisory weeks. Tests demand, rollout constraints and ability to deliver first customers. |
| Days 1–30 · Establish release safety | Design hosted identity, secure cookies/ingress, audited external email, privileged secure bootstrap and key/retention policy. Set up isolated stage with role separation and a valid restart/recovery plan. Map data and subprocessors. | P0, regional service and security approvals. | 5–9 engineering/security weeks. Removes the immediate access barrier. |
| Days 31–60 · Prove initial operations | Exercise production-like sign-in, physical keys, supervised recovery, backup/PITR and off-site restore, tenant checks for jobs/reports/webhooks, finance month-end and branch stock tie-out. Publish operational runbooks with test evidence. | P0, staging and accountant acceptance data. | 5–8 weeks. Enables real-data pilot decision. |
| Days 31–60 · Saudi issuing and onboarding | Build or contract country invoice/notes mapping, ZATCA testing, status/retry and archive; validate commercial/tax identifiers, SAR rounding and printable Arabic. Design validated reusable imports and opening AR/AP/stock playbook. | P0/P1. Provider documentation/credentials, sample books and tax reviewer. | 7–15 weeks including partner work; may extend beyond day 60. Reduces compliance and cutover risk. |
| Days 61–90 · Convert initial design partners | Run assisted sandbox and shadow finance close. Confirm the tax source, regional support, observed support hours, paid implementation terms and restricted availability. Use verified live provider where in scope; check sales SKU and supplier restock end to end. | P0/P1, customer consent, all real-use gates, provider path, deposits/approved legal contract. | 3–6 weeks across 2–3 customers. Target paid scoped conversion only after acceptance. |
| Months 4–6 · Saudi launch after pilot | Repeat migration and month-end in at least two independent tenants. Improve Arabic print/mobile, onboarding and support. Test production-like volume, backups and rollout rollback, controlled public registration and merchant reconciliation. Add one requested partner integration. | P1/P2, signed pilot results, SLOs, seller billing and operational owners. | 8–16 weeks. Repeatable acquisition with measured margin. |
| Months 7–12 · Regional expansion | Build UAE country pack and ASP workflow once partner and early buyers are confirmed, measure capacity and billing improvements, qualify Oman/Egypt based on buyer pipeline and provider evidence. | P2, UAE adviser and contract, stable Saudi cohorts and region-approved operations. | 12–24+ weeks, independent country and provider timelines. Opens a second validated market. |

Time windows indicate when to start work. Regulatory or partner delays and staffing can shift release dates. A phased rollout is preferred over opening self-service while accounting or fiscal acceptance remains unresolved.

## Gate metrics

- **Isolation and authentication:** Stage exercises approved tenant, cross-tenant, permission, operator and revocation cases with no unauthorized outcomes. Physical key and supervised recovery complete. Mail and auth monitor are live.
- **Finance and fulfillment:** Accountant signs balanced TB and matching inventory valuation, AR/AP, GRNI, cash, returns and close under agreed scope. No unexplained accounting differences during two pilot month-end cycles.
- **Regulatory:** Tax reviewer signs cases and merchant issuance responsibilities per entity. Applicable provider acceptance, rejected document operations and retained evidence demonstrated with an approved environment.
- **Operational:** Independent restore meets agreed RPO/RTO, incident contacts assigned, support case response tracked and hosted peak workload measured against an agreed SLO.
- **Commercial:** 2–3 design partners, distinct tenant deployments, price and implementation terms accepted, transaction costs and support time measured, and an approved post-pilot continuation plan.
