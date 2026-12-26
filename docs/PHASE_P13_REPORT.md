# P13 SaaS billing and subscriptions

The final build passed all 11 tasks, API Jest passed 11 tests, and the `pnpm test:e2e` rerun passed 25 browser and 17 API tests plus BullMQ readiness. Both schemas have 57 migrations and Prisma reported zero drift.

Platform operators can publish monthly and annual subscription prices with trial and grace periods. The public catalog exposes published prices. Public registration uses the existing verified-email workflow and requires a selected plan when creating the first organization. Owner billing remains available after the grace deadline restricts the business workspace.

The local fixture created a 14-day trial, scheduled an annual plan and verified a signed EGP 7,200 checkout. Concurrent renewal runs produced one invoice. A signed renewal extended access after the simulated deadline, and the fixture exercised cancellation and resumption. The browser verified invoice history for the owner and subscription history for the platform operator. The existing POS receipt now opens its linked hosted-payment record from the workspace root.

The worker creates renewal invoices. Owners authorize payment through hosted checkout each period. Merchant and email delivery acceptance and publication of approved commercial prices remain open. [SaaS billing API](api/PLATFORM_BILLING.md)
