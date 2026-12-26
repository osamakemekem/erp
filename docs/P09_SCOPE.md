# P09 scope and verification

Connect supplier records, purchase requests, requests for quotation, approval and purchase orders to stock receipts and vendor bills. Store ordered, received, returned and billed quantities against their originating lines. Snapshot product, supplier, unit, price, currency, tax and account data when publishing business documents.

Partial receipts and bill matching must preserve remaining quantities. Purchase receipts use the inventory posting engine, and vendor bills clear received value and establish the supplier payable. Record any approved price difference separately. Supplier returns and debit notes reference their original receipt and bill and preserve the stock and ledger histories. Payment allocation follows in P11.

The enterprise expansion adds supplier-specific price lists and requires verification of the requisition-to-request and approval workflow. Price lookup must be scoped to company, supplier, product, unit, currency and effective date. Orders must retain the agreed price when source price lists change. Supplier statements and payments are P11. Cross-module purchase reporting is P12.

Verify the complete documented path from a purchase order through multiple receipts and vendor billing. Exercise scoped approvals, insufficient or excess receipt quantities, duplicate posting, multi-document matching, returns, accounting reconciliation and rollback when any posting step fails. Verify purchase pricing and requisition behavior before signing off the expanded phase. Continue with P10 once the P09 gate passes.
