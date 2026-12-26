# SaaS billing and subscriptions

Platform subscription charges are separate from the invoices, payments and ledgers of customer companies. The platform operator publishes a price against an existing active plan, including its currency, monthly or yearly interval, trial length and grace period. Publishing another price keeps existing invoice amounts and subscription history intact.

| Route | Access and operation |
| --- | --- |
| `GET /public-billing/prices` | Public catalog of published prices on active plans. |
| `POST /auth/company/sign-up` | Register a company identity when onboarding is enabled and a price is published. The existing email-verification flow applies. |
| `POST /workspace/onboarding` | Create the organization, first company and branch, and attach the selected `priceId`. Public registrations require a price. |
| `GET /platform/billing` | Platform operator view of pricing, subscriptions, invoices and provider events. |
| `POST /platform/billing/prices`, `PATCH /platform/billing/prices/{id}` | Publish a new price or change its availability in the catalog. |
| `GET /workspace/billing` | Owner view of subscriptions and published prices. |
| `POST /workspace/billing/{tenantId}/start` | Start a subscription for an existing organization with an eligible plan. |
| `PATCH /workspace/billing/{tenantId}/subscription` | Schedule a plan change, cancel at period end or resume. |
| `GET /workspace/billing/{tenantId}/invoices`, `POST /workspace/billing/{tenantId}/invoices` | Read subscription invoices or prepare the next eligible invoice. |
| `GET /workspace/billing/{tenantId}/organization-export` | Export the company and branch directory for an organization the signed-in user owns. |
| `POST /workspace/billing/{tenantId}/invoices/{invoiceId}/checkout` | Open Stripe-hosted checkout for the saved amount using an idempotency key. |
| `POST /workspace/billing/{tenantId}/checkouts/{checkoutId}/refresh` | Retrieve the session from Stripe and apply its verified state. |
| `POST /platform-billing-webhook` | Receive signed Stripe Checkout status, reject mismatches and deduplicate notifications. |

Set `PLATFORM_BILLING_STRIPE_KEY` and `PLATFORM_BILLING_WEBHOOK_SECRET` in the platform API secret environment. Configure the existing `PAYMENT_PUBLIC_API_ORIGIN`. Live payment processing also requires `PAYMENT_LIVE_ENABLED=true`. Register the Checkout completed, asynchronous success or failure and expiration events on the platform billing webhook. Test payments leave commercial subscription access unchanged. [Stripe Checkout Sessions](https://docs.stripe.com/api/checkout/sessions/create) · [Stripe webhook signatures](https://docs.stripe.com/events/manage-webhook-endpoints)

The worker prepares renewal invoices when the period ends. The organization owner pays each renewal through hosted checkout. The platform keeps provider references and encrypted checkout links. Verified payments advance the paid period and apply eligible plan changes. Access after the period depends on the grace deadline. Owners can reach billing after their workspace access expires. Platform administrative suspension remains independent. Existing organizations can continue under their assigned plans until they enroll.

Use **Billing → Download company and branch details** to export an owned organization's directory after a plan change, service expiry, or administrative suspension. The JSON contains the company and branch fields from the existing workspace snapshot. Each request requires a current owner membership, and the selection includes owned organizations with or without a subscription.
