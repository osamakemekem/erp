# P10 scope and verification

Connect customer quotations, approved orders, credit limits, reservations, deliveries and invoices. Snapshot product, customer, unit, price, tax and currency information on published documents. Track remaining deliverable and billable quantities per line. Record reservations before delivery and release unused quantities on cancellation.

Use the inventory posting engine for stockable products. Service lines fulfill and invoice without stock movements. Invoices establish customer receivables and report sales revenue and tax. Returns reference original deliveries, and credit notes reverse the appropriate portions of those invoices. Record adjustments through linked transactional events. Customer payment applications follow in P11.

Apply approved customer prices and discounts at order entry and snapshot the result. Record commissions from the configured sale events. Add a provider-neutral e-invoicing contract and an Egypt ETA adapter with separate submission state, durable retry, and a provider reference tied to the posted invoice. Test the adapter against supported fixtures or a sandbox and report live acceptance separately. Customer statements and collections follow in P11. Sales report building follows in P12.

Verify approved credit limits, concurrency, partial and complete delivery, cancellation, exact valuation and posting, returns, credit allocation, service lines, tenant isolation and report reconciliation. Start P10 implementation after the P09 verification gate.
