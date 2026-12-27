# Module status

The verification column summarizes the source evidence for current scope, primarily the [legacy feature matrix](../FEATURE_MATRIX.md), [test results](../TEST_RESULTS.md) and [audit scope](../../audit-reports/02-PRODUCT-FEATURE-INVENTORY.md). Staging and commercial acceptance remain open across all rows.

| Module or surface | Local capability | Automated evidence | Open acceptance |
| --- | --- | --- | --- |
| Core infrastructure and worker | Implemented locally | Clean baseline with 28 browser cases, 19 infrastructure cases and BullMQ readiness | Stage capacity, alerts and runbooks |
| Authentication and recovery | Partial | Local auth, virtual keys, HTTPS ingress gate, durable mail, one-time dual-control provisioning and privilege gating | Authorized hosted provider, real ingress, physical keys and supervised recovery |
| Tenancy and permissions | Implemented locally | Tenant, branch, export, pooled transaction cleanup and non-owner invitation acceptance | Restricted API login across workflows and hosted runtime role review |
| Platform administration | Implemented locally | Platform API/UI tests | Tenant operations and support |
| SaaS billing | Partial | Local trial, checkout and lifecycle fixtures | Approved plans, live merchant and reconciliation |
| Finance and accounting | Implemented locally | Arabic and English keyboard editing of journal drafts, and distributor stock and trade balances reconciled through concurrent fiscal close | Qualified finance and accounting close |
| Contacts and product catalog | Implemented locally | Master data API and UI tests | Pilot data and import validation |
| Inventory | Implemented locally | Counts, barcode-driven transfers, receipt aging, Arabic mobile shortage acknowledgment, reservations, valuation and concurrent posting | Pilot stock reconciliation |
| Purchasing | Implemented locally | Partial receipts, competing bills, approved variance, supplier returns, GRNI and supplier delivery performance | Pilot AP and stock tie-out |
| Sales and invoicing | Implemented locally | Keyboard navigation, bilingual posted invoice and credit breakdown, partial order close, traced returns, customer statements, gross margin and Egypt ETA fixtures | Saudi accepted invoice source and pilot AR |
| Treasury and bank reconciliation | Implemented locally | Local settlement, aging and reconciliation | Pilot AR/AP and bank cutover |
| POS | Implemented locally | Barcode, offline sale, split-tender refund and drawer-to-ledger reconciliation | Physical device, connectivity and fiscal acceptance |
| CRM | Implemented locally | Scoped lead and quotation conversion, order handoff, forecast and stage breakdown | Pilot pipeline and campaign acceptance |
| Field sales | Implemented locally | Representative PWA, offline order, lost-response collection recovery and optional visit location | Pilot routes, collections and synchronization |
| E-commerce | Partial | Local store fixture | Selected live provider and monitoring |
| Fixed assets | Implemented locally | Restricted Chromium acquisition and depreciation, with ledger tie-out for revaluation and disposal | Accounting review |
| HR and payroll | Partial | Synthetic payroll and attendance fixtures | Independent statutory review |
| Projects | Implemented locally | Local costs and reporting | Pilot workflow acceptance |
| Manufacturing | Implemented locally | Local WIP and actual costs | Contracted scope and production planning |
| Payment gateways | Partial | Provider and reconciliation fixtures | Merchant approval and settlement |
| Backup and recovery | Implemented locally | Isolated restore through the local S3 fixture reconciled ledger, stock, trade documents and settlement allocations | Independent hosted restore/RPO/RTO |
| Reporting and analytics | Implemented locally | Local builder, exports, schedules and date and branch comparisons with independent branch grants | Authoritative report tie-out and load |
| Shared UI and marketing | Partial | Local UI and routes | AR/EN, accessibility and approved legal copy |
| Saudi fiscal and UAE packs | Missing | — | Current requirements and technical/professional acceptance |
| Configurable workflows and industry packs | Missing | — | Reference workflows and pilot acceptance |
| AI and external portals | Missing | — | Permissions and end-to-end acceptance |
