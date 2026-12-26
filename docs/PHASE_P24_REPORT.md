# P24 payment gateways

Lint, strict TypeScript, 11 builds, 11 Jest tests and three ETA fixtures passed. The corrected `pnpm test:e2e` run passed 24 browser tests, 17 API tests and BullMQ readiness. Both ERP schemas have 53 migrations with no Prisma drift.

Stripe Checkout and Paymob Egypt Unified Checkout use amounts derived from posted invoices. Provider credentials and hosted links are encrypted. Signed callbacks and authenticated inquiries check the merchant, provider order, environment, amount and currency. Duplicate delivery retains one provider event and one Treasury collection. Test-mode payments stay outside posted Treasury.

The POS fixture issued a hosted-payment invoice with an open receivable. The verified collection posted EGP 125 to the clearing account. A posted EGP 25 refund reopened EGP 25 of receivables and left EGP 100 in clearing. After posting the remaining EGP 100 refund, the POS credit closed the receivable and restored the item to stock. The drawer balance stayed unchanged. A forged callback and a signed callback with an incorrect amount left the invoice unpaid.

The first runs identified missing raw-body capture on the webhook route, a Treasury constraint that omitted customer refunds and an authentication rate bucket with a four-event limit. The corrections were applied and the end-to-end suite passed on rerun. A signed asynchronous failure released the invoice for a fresh checkout link.

The fixture used the isolated ERP verification schema and a local provider transport. Real merchant sandbox and live acceptance require configured credentials and webhook endpoints. [Payment gateways API](api/PAYMENT_GATEWAYS.md)
