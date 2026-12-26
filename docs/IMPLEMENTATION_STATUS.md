# ERP implementation status

P00-P02 have historical reports. The ERP has separate local frontends, an API and a background worker. The [enterprise audit](ENTERPRISE_SCOPE.md) records existing code and remaining scope for all 16 systems. The [feature matrix](FEATURE_MATRIX.md) records delivery status.

## Current milestone

P03 is verified locally. The ERP has owner onboarding, company and branch management, persistent context, transaction-local row security, and scoped background exports. [P03 report](PHASE_P03_REPORT.md)

P04 is verified locally. The scope includes role configuration, scoped permission grants, invitations, membership revocation, protected ownership and access audit. [P04 report](PHASE_P04_REPORT.md)

P05 is verified locally. The platform directory, tenant lifecycle, plan limits, feature entitlements, support and operator audit are available in Platform Administration. [P05 report](PHASE_P05_REPORT.md)

P06 is verified locally. The accounting API and workspace cover ledger setup, control-account mappings, journal drafts, posting, reversals, account activity and financial statements. [P06 report](PHASE_P06_REPORT.md)

P07 is verified locally. Contacts, addresses, contact people, product classifications, units, conversions, price lists and their activity history are available through the workspace and scoped API. [P07 report](PHASE_P07_REPORT.md)

P08 is verified locally. Warehouses, stock documents, reservations, counts, reorder rules, valuation and accounting postings passed the phase gate. [P08 report](PHASE_P08_REPORT.md)

P09 is verified locally. The purchasing workspace and API cover requisitions, quotations, dated supplier prices, orders, receipts, bills, returns and debit notes, with inventory and general ledger reconciliation. [P09 report](PHASE_P09_REPORT.md)

P10 is verified locally. The Sales workspace and API cover customer pricing, quotations, approvals, reservations, partial delivery and cancellation, invoicing, returns, credit notes and commission. ETA passed fixture-based verification and awaits external acceptance. [P10 report](PHASE_P10_REPORT.md)

P11 is verified locally. Cash and bank setup, transfers, base-currency receipts and payments, settlement, reversals, aging, contact statements, cash closing and bank reconciliation passed the local gate. [P11 report](PHASE_P11_REPORT.md)

P15 is verified locally. Account groups, cost centers, budget versus actual, cash flow, fiscal closing, FIFO costing, product variants, barcode lookup, low-stock notifications and lot, serial and expiry tracing passed the full local gate. [P15 report](PHASE_P15_REPORT.md)

P16 is verified locally. Branch terminals, cashier shifts, barcode checkout, mixed tender, printable receipts, full refunds and offline replay passed the local gate. [P16 report](PHASE_P16_REPORT.md)

P17 is verified locally. CRM sources, segments, lead and opportunity workflows, activities, reminders, forecasting and duplicate-safe conversion passed the local gate. [P17 report](PHASE_P17_REPORT.md)

P18 is verified locally. The dedicated Field Sales app passed sign-in, assignments, stock and prices, visit location, offline synchronization, sales fulfillment, invoicing, cash collection and performance reporting. [P18 report](PHASE_P18_REPORT.md)

P19 is verified with a local store fixture. Signed connections, catalog and stock feeds, order import, fulfillment status, linked credits, retries and credential rotation passed the local gate. Live store acceptance is open. [P19 report](PHASE_P19_REPORT.md)

P20 fixed assets is verified locally. The register, capitalizations, depreciation, transfers, maintenance, class revaluation, disposals, sales and ledger reconciliation passed. [P20 report](PHASE_P20_REPORT.md)

P21 HR and payroll is verified with local policy and attendance fixtures. The gate covered documents, attendance, leave, payroll approval, payslips, loan recovery and Treasury disbursements. [P21 report](PHASE_P21_REPORT.md)

P22 project management is verified locally. Tasks, milestones, dependencies, time, budgets, project finance and reversals passed the full gate. [P22 report](PHASE_P22_REPORT.md)

P23 manufacturing is verified locally. Multi-level planning, capacity, stock reservations, partial production, waste, labor, overhead, inspections, traceability and WIP reconciled through Inventory and Ledger. [P23 report](PHASE_P23_REPORT.md)

P24 payment gateways are verified locally. Hosted checkout, signed callbacks, authenticated inquiries, POS invoicing, partial refunds and clearing-account reconciliation passed with local fixtures. Merchant acceptance remains open. [P24 report](PHASE_P24_REPORT.md)

P13 SaaS billing is verified locally. Public signup, published prices, a trial, signed payments, plan changes, renewal and grace-period access passed with local fixtures. [P13 report](PHASE_P13_REPORT.md)

P25 backup and recovery is verified locally. The drill checked encryption, integrity, multipart storage, isolation, scheduling and retention. Remote storage acceptance remains open. [P25 report](PHASE_P25_REPORT.md)

P12 advanced reporting is verified locally. The workspace has 13 scoped datasets, saved reports, dashboard widgets, scheduled snapshots, drill-down and CSV, Excel and PDF exports. [P12 report](PHASE_P12_REPORT.md)

P14 local tenant acceptance passed. A subscriber started a trial, configured its company, branch, warehouse and employee, and renewed through the signed billing fixture. Platform entitlement and suspension changes were enforced on the same tenant. Local WebAuthn and supervised recovery passed with virtual keys and the full ERP regression suite. Production access and external provider acceptance remain open. [P14 report](PHASE_P14_REPORT.md)

Local ERP ports are 3400 for Company Workspace, 3401 for API, 3402 for Platform Administration, 3403 for Marketing, 55432 for PostgreSQL and 56379 for Redis. Existing infrastructure stays in the ERP Compose project.
