# P10 Sales verification

The local gate passed with six Jest tests, three ETA transport fixture tests, 10 build tasks, 30 Playwright tests and BullMQ readiness. All 26 migrations were applied to the existing public and verification schemas.

- The workspace set a customer price list and commission rate, captured an accepted quotation and converted it into one sales order with the original terms and price snapshots. The API denied conversion of unaccepted or expired quotations and cross-tenant access.
- Approval enforced customer credit and serialized competing stock reservations. Partial cancellation released unused stock. Deliveries and returns preserved stock links, valued the returned unit at its original issue cost and reconciled inventory to the ledger.
- The API posted a three-unit invoice with EGP 60 revenue and EGP 6 output tax. The workspace credited one returned unit for EGP 22, reversed the matched receivable and retained the original commission rate. Posted invoices were immutable.
- The ETA workflow verified the signed-document handoff, amount matching, duplicate protection, scoped worker claiming, and persistence of provider identifiers and valid status with fixtures. The transport tests verified authentication, request bytes, status polling, throttling, and review for an uncertain submission.

Live and pre-production ETA acceptance remains external. It requires the taxpayer's credentials, approved signing access and the corresponding service environment. The ERP accepts signed JSON from that signing system. [Sales API](api/SALES.md) · [ETA submission requirements](https://sdk.invoicing.eta.gov.eg/einvoicingapi/01-submit-documents/)
