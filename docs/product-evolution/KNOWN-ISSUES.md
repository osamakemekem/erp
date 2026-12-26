# Known issues

| ID | Severity | Module | Evidence / reproduction | Resolution | Status |
| --- | --- | --- | --- | --- | --- |
| EVO-I01 | High | Developer toolchain | With the current local processes running, root `pnpm typecheck` failed in Prisma generation with Windows EPERM replacing the native engine DLL. Direct Turbo checks passed using the existing client | Run regeneration from an idle or fresh isolated checkout. Recheck the root wrappers | Open |
| EVO-I02 | Medium | Source control | The user supplied osamakemekem/erp and authorized its initial commit and push. Canonical checkout D:/Web/ERP-canonical is connected to main. GitHub Actions run 51918635909 passed | Continue checkpoints in the canonical checkout and preserve the original workspace | Resolved for P12-001.01 |
| EVO-I03 | Critical | Hosted identity | Hosted startup checks and restricted local workflows passed. Approved hosted ingress and real delivery acceptance remain outstanding | P01-002 and P01-003, staged HTTPS and provider delivery | Open |
| EVO-I04 | Critical | Saudi fiscal | Audit and current scope document Egypt fixtures and no accepted Saudi issuance workflow | P03-001 through P03-003, qualified scoped acceptance | Open |
| EVO-I05 | High | Hosted operations and commercial | No supplied production-like authorization, restore evidence, approved merchant, accounting or legal signoff | P01-004 through P01-007 and P12-002 | Open |
| EVO-I06 | Medium | Browser baseline | Existing local frontend processes occupy Playwright-managed ports 3400, 3402, 3403 and 3404 | Verified on alternate ports 3500–3504 with `ERP_VERIFY_PORT_BASE` in a separate checkout | Resolved by P00-002.01 |
| EVO-I07 | High | Pilot regulatory scope | Official requirements are available but no pilot entity's taxpayer notice, invoice ownership, or named tax and privacy reviewers are on record | Obtain those inputs and record scoped applicability and reviewer acceptance in P03-001 | Blocked |
| EVO-I08 | High | Hosted recovery | Current restored artifacts came from loopback fixture storage and synthetic records | Supply authorized off-site staging storage and restore target, name the backup-alert owner and agree RPO/RTO for a representative workload | Blocked under P01-006 |
| EVO-I09 | High | Hosted identity mail | Local verification, reset and invitation delivery and the provider contract passed with synthetic inputs | Approve provider data handling and a verified sender with tracking disabled, stage a dedicated worker login and derived mail key, and authorize staging recipients. Verify delivery, expiry and retry behavior | Blocked under P01-003.04 |
| EVO-I10 | High | Hosted operator bootstrap and recovery | Local approval and provisioning, enrollment restrictions and virtual-key recovery passed | Approve staging ingress and recipients, name operators, approver, provisioner and recovery reviewers, and supply two independently held physical keys per operator | Blocked under P01-003.06 |
| EVO-I11 | High | Customer cutover acceptance | Two synthetic Saudi companies reconciled opening ledger, stock and Treasury subledgers. No approved customer opening extract or signed accounting and warehouse reconciliation is on record | Supply the authorized extract, name finance and warehouse reviewers, and apply the [onboarding reconciliation procedure](ONBOARDING-RECONCILIATION.md) | External acceptance blocked under P11-001 |
| EVO-I12 | High | Assisted pilot and support | Company setup reviews and a customer-to-operator case handoff passed locally with synthetic participants | Name the design partner and support owner, authorize the pilot environment and run the assisted setup and tracked case handoff | External acceptance blocked under P11-002 |

The legacy [known issues](../KNOWN_ISSUES.md) describe existing provider, accounting and payroll dependencies.

## Runtime dependency follow-up, 2026-12-26

pnpm audit --prod still reports a high advisory in deepmerge-ts 7.1.5 through Prisma configuration and a moderate advisory in cron-parser 4.9.0 through BullMQ. P01-005 owns compatibility-reviewed upgrades. The patched resolutions for Effect, semver, unzipper and uuid passed canonical CI run 51920673153.

The runtime dependency follow-up above is resolved by commit 8c83b77. BullMQ 6.9.2 and Prisma-specific deepmerge-ts 8 passed canonical CI run 51921857196. The production audit reported zero advisories on 2026-12-26.
