# Roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| P00 | Project blueprint and decisions | Documented |
| P01 | Foundation and monorepo | Complete, verified locally |
| P02 | Authentication and security | Complete, verified locally |
| P03 | Tenants, companies and isolation | Verified locally |
| P04 | Roles and permissions | Verified locally |
| P05 | SaaS administration | Verified locally |
| P06 | Accounting engine | Verified locally |
| P07 | Contacts and product catalog | Verified locally |
| P08 | Inventory | Verified locally |
| P09 | Purchasing | Verified locally |
| P10 | Sales and invoicing, including an Egypt ETA adapter | Verified locally with ETA fixtures |
| P11 | Cash and treasury, settlement, reconciliation and aging | Verified locally |
| P15 | Shared accounting and inventory expansion | Verified locally |
| P16 | Point of sale | Verified locally |
| P17 | CRM | Verified locally |
| P18 | Mobile sales representative application | Verified locally |
| P19 | E-commerce integrations | Verified with a local store fixture |
| P20 | Fixed assets | Verified locally |
| P21 | HR and payroll | Verified with local fixtures |
| P22 | Project management | Verified locally |
| P23 | Manufacturing | Verified locally |
| P24 | Payment gateway integrations | Verified locally |
| P13 | SaaS billing and subscriptions | Verified locally |
| P25 | Automated daily backup and recovery | Verified locally |
| P12 | Advanced reporting, report builder and analytics | Verified locally |
| P14 | Integrated acceptance and production readiness | Local tenant acceptance, WebAuthn and supervised recovery passed. Production readiness open. |

The table is in execution order. Existing phase identifiers stay stable. P15 expands the P06 ledger and P08 inventory foundations before POS and manufacturing rely on them. P13 builds on the P24 provider framework, and P12 follows the operational modules that supply its datasets. The owner authorized sequential delivery across the expanded roadmap. Each phase requires verified functionality and a phase report. See the [enterprise scope and code audit](ENTERPRISE_SCOPE.md), [implementation status](IMPLEMENTATION_STATUS.md), [feature matrix](FEATURE_MATRIX.md), [known issues](KNOWN_ISSUES.md), and [test results](TEST_RESULTS.md).

The [OR ERP product evolution roadmap](product-evolution/MASTER-ROADMAP.md) tracks the Saudi-first program and uses its own task identifiers. This page preserves the evidence and identifiers from the original implementation roadmap.
