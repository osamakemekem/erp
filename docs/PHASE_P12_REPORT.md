# P12 advanced reporting and report builder

The workspace report builder covers 13 datasets across finance, sales, purchasing, warehouses, inventory valuation, POS, CRM, payroll, fixed assets, projects, manufacturing, treasury and tax. Company, branch and source-module permissions apply to preview, saved reports, dashboard widgets, scheduled snapshots and exports. The analytics entitlement defaults to the active platform feature and honors a tenant-level denial.

Users can filter, group, sort and drill into results. They can save reports, pin dashboard widgets, and schedule one snapshot per day at the chosen UTC hour. Exports include CSV, Excel and PDF and return up to 1,500 rows. CSV protects text fields from spreadsheet formula interpretation. Excel preserves values beyond its numeric precision as text. PDF supports Arabic text.

The focused Playwright test passed against the ERP verification schema. It exercised all 13 dataset queries, warehouse branch filters, dated ledger grouping and drill-down, numeric sorting, three export downloads, scheduled snapshot deduplication and cross-tenant denial. The ledger fixture posted debits of EGP 125 and EGP 45 against an EGP 170 credit and produced a zero balance.

The full `pnpm verify` gate passed with 11 Jest tests, three ETA fixtures, 11 builds, 43 Playwright tests and BullMQ readiness. Both local ERP schemas have 60 migrations and Prisma detected no drift. [Analytics API and report definitions](api/ANALYTICS.md)
