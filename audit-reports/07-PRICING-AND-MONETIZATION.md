# Saudi pricing, packaging and monetization

Prices below are founder test hypotheses in SAR, exclusive of applicable taxes. They are neither competitor quotes nor an authorization to advertise. Validate willingness to pay, implementation burden and contribution margin in interviews and pilots. Selling live subscriptions depends on the [launch gates](08-COMMERCIAL-LAUNCH-ROADMAP.md).

## What the repository can monetize

`packages/database/src/platform-billing.ts`, `apps/api/src/platform/billing-controller.ts`, `apps/worker/src/platform-billing.ts`, `packages/ui/src/platform-billing.tsx` and schema models PlatformPlan, PlatformPlanPrice, PlatformSubscription, PlatformBillingInvoice, PlatformBillingCheckout and PlatformBillingEvent are the main implementation. Tenant company/branch/member quotas and feature toggles are in `platform.ts` and related migrations. [SaaS billing API](../docs/api/PLATFORM_BILLING.md)

| Element | Current capability | Commercial implication |
| --- | --- | --- |
| Monthly/annual subscriptions, price tiers and trials | Prices attach to plans, with currency, interval, trial and grace. Public registration consumes a published price. Historic amount remains tied to invoice. | Supports fixed-price organization plans with monthly or annual terms. Test tax treatment and real settlement. |
| Per-company, per-branch and per-user | Company, branch and member count limits exist, separate from price. | Bundle quotas. No automatic charges based on current company/branch/seat counts. Additional pack can be handled by manual plan change or contract. |
| Per-module and gating | Tenant feature assignments and SQL business gates. | Manually enable contracted scope. Verify plan-to-entitlement rules for every route. Automatic purchasing of module add-ons was not observed. |
| Usage and storage | No defensible usage-rating, overage, metered events or enforced plan storage seen. | Quote individually and show only contract/service limits that can be measured. Defer metered billing. |
| Changes, cancellation and proration | Schedule plan change, cancel at period end, resume and apply eligible changes after payment. Full proration not evidenced. | Offer change at renewal. Define refund and override policy and handle exceptions through finance. |
| Automated renewals | Worker prepares renewal invoice. Owner must use Stripe-hosted Checkout again. | Invoice automation, with manual payment. No auto-debit or stored mandate lifecycle found. |
| Payment failure and grace | Failed/expired checkout states, renewal/grace and workspace service gating; owners can still reach billing. | Test reminders, reconciliation and support procedures. No complete dunning program or audited external notifications today. |
| Invoices, billing portal and refunds | Owner workspace shows plan, invoices and Checkout. Operator can manage plans and see events. Company payment gateway module supports separate customer refunds. | SaaS invoicing record is not a Saudi statutory seller invoice by itself. Subscription refunds and provider-native billing portal not observed. |
| Coupons, discounts, add-ons, channel sales | Published prices allow catalog variation. No first-class coupon, promo rules, add-on line items, affiliate or reseller attribution. | Pilot pricing through named contracts; delay coupon engine and channel tooling until traction. |

**Recommended model:** One tenant/company subscription with included users and branches, optional fixed packages and separate implementation. Company and branch limits fit the architecture immediately. Per-seat only penalizes shift/branch adoption before value is proven. Module-only pricing makes buyers assemble a viable accounting workflow. Per-branch only can be tested as an expansion metric. Metered volume should be reserved for demonstrable incremental cost after instrumentation. Manual renewals and assisted billing are reasonable for a tiny controlled pilot once seller invoicing and payer operations are cleared.

## Proposed plans

All prices are hypotheses and depend on government and operational acceptance for included use cases. Annual ranges below model ten monthly payments. User and branch counts are proposed, not observed baselines. Limits list nominal targets for packaging measurement, with storage enforcement currently absent.

| Plan | Included modules and limits | Storage / support | Monthly SAR | Annual SAR |
| --- | --- | --- | ---: | ---: |
| Starter | One company, 5 users, 1 branch. Catalog, Sales/Purchases, core Inventory and Ledger, Treasury and standard reports. Fiscal workflow for the launch scope once qualified. | 2 GiB target, business-hours email, paid migration. Optional extra training. | 299–499 | 2,990–4,990 |
| Growth | One company, 15 users, 3 branches. Starter plus CRM, branch warehouses, advanced trace, saved analytics, budgets and configurable team roles. | 10 GiB target, guided onboarding and priority business-hours support. Field Sales and accepted POS as optional packages. | 699–1,199 | 6,990–11,990 |
| Business | Up to two companies, 35 users, 6 branches. Growth plus approved Field Sales, advanced treasury/reporting and fixed assets. Manufacturing or store connector only after separate acceptance. | 25 GiB target, named onboarding lead and enhanced support. Accepted POS and integration capacity can be quoted. | 1,499–2,799 | 14,990–27,990 |
| Enterprise | Contract-scoped companies, branches and users after performance and support qualification. Approved module selection. Consolidations, SSO and other unproven features stay outside the statement of work. | 100 GiB planning target or negotiated, named success manager, scoped SLA and dedicated hosting subject to engineering/legal approval. | 4,000–10,000+ | 40,000–100,000+ |

Keep tiers easy to explain. Use field productivity, traceable inventory, multi-branch control and saved reports as premium evidence. Package local tax support in applicable commercial tiers. Keep payroll and unfinished regional integrations outside launch commitments. Selling training, onboarding and data migration separately helps protect recurring economics and sets expectations for cutover work.

| Fee opportunity | Hypothesis or model | Contract boundary |
| --- | --- | --- |
| Implementation | SAR 2,500–8,000 for standard trading deployment; quote complex entities | Tables/counters, fiscal setup, roles, scenario acceptance, cutover and named sign-off |
| Migration | SAR 1,500–6,000 for structured inputs with named record limits | Data mapping, trial load, balances and reconciliation; additional cleanup by scoped change |
| Training | SAR 750–2,000 per scheduled session or team cohort | Bilingual roles and materials, cap time/attendees and include remote follow-up terms |
| Custom development | Fixed discovery fee or time and materials after architecture review | Reusable tenant-safe changes, compatibility tests and ownership/maintenance terms |
| Premium support | SAR 500–2,000/month hypothesis | Availability window, severity definitions, support languages and response terms validated with staffing |
| Dedicated hosting | Provider pass-through plus managed service charge, quote only | Region, backups, identity, incident, recovery and tenant isolation responsibilities |
| Integration | Setup fee plus ongoing provider/runtime cost at contract rate | Merchant and provider fees separate; onboarding, maintenance, callback and reconciliation acceptance |

## Unit-economics validation

For each paid design partner track actual onboarding hours, monthly support, refund/collection effort, SaaS payment fees, hosting allocation, minimum provider/ZATCA cost, storage/backup and monitoring. A first-pass monthly contribution calculation is net subscription revenue less allocated variable cloud/provider fees, merchant fees and direct customer support hours times the loaded rate. Track onboarding contribution separately. Example hypothesis for SAR 899/month excluding applicable taxes: with SAR 120 allocated hosting/provider costs and two hours of support at SAR 120/h, contribution is SAR 539 before merchant fees and shared overhead, about 60%. With five support hours, contribution drops to SAR 179 before those deductions. Values are sensitivity inputs, not forecasts. Test 2–3 matched pilot customers with paid implementation and clearly bounded support before committing public pricing. See [infrastructure cost assumptions](03-TECHNICAL-ARCHITECTURE-AUDIT.md#capacity-scenarios).
