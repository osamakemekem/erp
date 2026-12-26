# Payment gateways

Company routes are relative to `/workspace/tenants/{tenantId}/companies/{companyId}/payment-gateways`. Access requires the Accounting and Payments entitlements and company-wide Treasury permissions. Mutations require the company session, workspace origin and a JSON body. Provider credentials and hosted checkout links are encrypted. Event history records provider references, amounts, normalized status and matching decisions.

| Method and route | Operation |
| --- | --- |
| `GET /setup` | List provider connections, eligible clearing accounts, card methods and bank journals. |
| `POST /connections` | Link a Stripe or Paymob account in test or live mode. |
| `PATCH /connections/{id}` | Activate, deactivate or replace credentials with the current connection version. |
| `GET /connections/{id}/events?page=1` | Review authenticated callback and inquiry outcomes. |
| `GET /requests?page=1&invoiceId={id}`, `GET /requests/{id}` | Read payment requests, hosted links when open, refund status and Treasury references. |
| `POST /requests` | Create a hosted payment link using an invoice ID, connection ID and idempotency key. Paymob also requires a billing name, email and international phone number. |
| `POST /requests/{id}/refresh` | Read payment status from the provider over its authenticated API. |
| `POST /requests/{id}/reconcile` | Post an eligible confirmed live collection in Treasury for the specified fiscal date. |
| `POST /requests/{id}/refunds` | Request a full or partial refund with a decimal amount and idempotency key. |
| `POST /requests/{id}/refunds/{refundId}/refresh` | Confirm a pending refund with the provider. |
| `POST /requests/{id}/refunds/{refundId}/reconcile` | Post the verified refund on the specified fiscal date. |

The amount is derived from the posted invoice's open balance in company currency, then converted exactly to provider minor units. The Paymob Egypt adapter uses EGP. Configure `PAYMENT_PUBLIC_API_ORIGIN` as the public HTTPS origin of the ERP API, for example `https://erp-api.example.com`. Set `PAYMENT_LIVE_ENABLED=true` for live provider operations. Hosted checkout returns to the ERP workspace. Payment status comes from authenticated provider responses.

Register `POST /api/v1/payment-webhooks/{connectionId}` in Stripe for Checkout completed, asynchronous success or failure and expiration. Stripe checks the raw body, signed timestamp and endpoint secret. Paymob supplies the notification URL when the intention is created. The ERP verifies the transaction HMAC and uses an authenticated inquiry to check the captured transaction, merchant, integration and environment. Provider order, currency and amount are matched to the ERP request before accepting payment. The transaction reference and logged callback identity prevent duplicate accounting effects. [Stripe Checkout Sessions](https://docs.stripe.com/api/checkout/sessions/create) · [Stripe webhook signatures](https://docs.stripe.com/events/manage-webhook-endpoints) · [Paymob Intention](https://developers.paymob.com/paymob-docs/developers/intention-apis/create-intention) · [Paymob HMAC](https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/hmac) · [Paymob transaction inquiry](https://developers.paymob.com/paymob-docs/developers/transaction-inquiry-apis/by-transaction-id)

Treasury reconciliation posts a full collection against the current eligible invoice balance. An authorized operator posts each refund separately from its verified provider result. A refund reduces the clearing balance and reopens the corresponding part of receivables. Provider test payments stay outside posted Treasury. Clear fees and bank payouts using the existing Treasury controls. A provider mutation with an ambiguous response remains under review to avoid a second attempt issuing another charge or refund. [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests) · [Stripe refunds](https://docs.stripe.com/api/refunds/create) · [Paymob refunds](https://developers.paymob.com/paymob-docs/developers/manage-payment-apis/refund)

At an eligible POS register, choosing a live gateway issues the invoice and posts its fulfillment with an open receivable. Use **Manage online payment** on the invoice to create the hosted link. The collection and refunds use the gateway clearing account. Cash drawer totals continue to use register cash settlements. Resolve outstanding hosted payment activity before crediting the POS invoice.
