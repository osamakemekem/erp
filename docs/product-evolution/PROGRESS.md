# Progress

Updated 2026-12-27. P00 verified locally. P01 hosted acceptance awaits staging. The synthetic Riyadh distributor journey reconciled under restricted credentials. The latest canonical workflow passed restricted infrastructure and browser checks and the isolated release gates.

| Phases | Verified phases | Tasks | Verified | Implemented pending verification | In progress | Blocked | Not started | Deferred | Remaining |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 14 | 1 | 147 | 101 | 1 | 19 | 7 | 10 | 9 | 46 |

Counts include parent tasks and registered subtasks. They measure recorded acceptance. Engineering effort is tracked by dependencies, required evidence and release blockers.

| Task | Result and evidence |
| --- | --- |
| P00-001 | Verified. Indexed all 14 program phases with 48 stable task IDs and checked dependency references. Mapped six applications, seven shared packages and the nine-report historical audit. |
| P00-002 | Verified. Node 24.20.0, pnpm 10.34.9 and healthy Compose PostgreSQL and Redis supported a clean application checkout. Schema validation passed. The verification schema reports all 62 migrations applied. |
| P01-001 | Verified. Jest/Supertest covers successful, rejected and failed auth operations, correlation and severity, allowlisting, and exclusion of credentials and internal failures. |
| P01-008 | Verified. Jest/Supertest covers both cookies on issuance and clearing with HTTPS and loopback HTTP realm configuration. |
| P01-002.01, P01-002.02 and P01-003.01 | Verified. API build, lint and 22 API tests passed, including paired HTTPS origins, trusted ingress address resolution and token fragments for all three identity links. |
| P01-003.02 | Verified. New verification and reset challenges create durable encrypted delivery state. PostgreSQL verifies exclusive claims, stale and exhausted work, lease recovery and function-only access. A synthetic sender received a verification link accepted by the API. |
| P01-003.03 | Verified. New invitations queue atomically. Claims exclude ineligible tenants, former owners, revoked or superseded links and accepted or expired invitations. A synthetic invitation link was accepted by the API. |
| P01-003.04 | Staging blocked. The opt-in Resend candidate, restricted login readiness, retry cutoff and request contract passed local tests. Provider approval, a verified sender domain, dedicated worker credentials and authorized recipients are required for hosted acceptance. |
| P01-003.05 | Verified locally. A separate approver and provisioner consumed a one-use grant and queued verification atomically. Enrollment sessions cannot reach operator functions. Actual browser key proof is stored and enrollment is audited. |
| P01-002.03 and P01-004.02 | Verified locally. The hosted ingress gate rejects ambiguous or untrusted transport and administrative database credentials. An isolated non-owner connection with no direct invitation read or update grants accepted an invitation through the scoped functions. |
| P01-003.06 | Staging blocked. Requires approved endpoints and personnel, authorized mail and two separately held physical keys per operator. |
| P00-002.01 | Verified. Frozen install, Prisma generation, lint, root typecheck, tests, build and Chromium install passed in the scratch checkout. Playwright passed 28 browser and 19 infra cases, and the Redis worker check passed on ports 3500–3504. |
| P01-004.01 | Verified. Real PostgreSQL confirmed role and actor reset after commit and rollback on the same backend connection. |
| P01-004.04 | Verified. All 28 infrastructure cases passed with restricted API and export worker credentials. Password-reset delivery queues in the challenge transaction and export jobs recheck session and tenant access. |
| P01-004.05 | Verified. Scoped scheduler credentials ran saved reports, concurrent claims produced one result, and the restricted API denied an unauthorized export. |
| P01-004.06 | Verified. The restricted API accepted a signed attendance device delivery once, rejected an invalid signature and reconciled the resulting payroll. |
| P01-004.07 | Verified. Restricted API and commerce worker logins synchronized a signed storefront fixture and processed an order and posted refund. |
| P01-004.08 | Verified. Scoped company payment callbacks and checkout and refund completion passed with the in-process synthetic provider. Drawer cash remained unchanged. |
| P01-004.09 | Verified. Scoped platform billing processed synthetic signed renewals, deduplicated callbacks and generated one renewal invoice under concurrent scheduling. |
| P01-004.10 | Verified. The company-bound ETA worker submitted once under concurrent leases, queried status and could not use an unassigned environment. The synthetic provider handled all requests. |
| P02-001.01 | Verified. Concurrent fiscal close requests produced one retained-earnings entry, the unrelated tenant was denied and the synthetic financial statements reconciled. |
| P02-001.02 | Verified. Competing supplier payments left one settlement, one journal, and a reconciled open-bill and statement balance. |
| P02-002.01 | Verified. Competing dispatches produced one stock and ledger posting. The second draft stayed unposted and the remaining quantity and cost reconciled to the ledger. |
| P02-002.02 | Verified. The 38 restricted API cases passed. Competing dispatch, invoice and credit pairs each posted once, retried safely and reconciled stock and receivables. |
| P02-002.03 | Verified. A concurrent year-end close posted once and transferred SAR 120.0000 into retained earnings. Stock and supplier balances remained reconciled and receivables stayed at zero. |
| P02-003.01 | Verified. The restricted distributor fixture reconciled one traced lot across a receiving branch and a separate dispatch branch. It passed on 86 migrations. |
| P06-001 | Verified on Chromium. The mobile workspace preserved its selected branch in both directions. Keyboard navigation and light and dark primary action contrast passed. |
| P01-006.01 | Verified. Current synthetic backup and isolated restoration passed against the loopback storage fixture. P01-006 remains blocked for independent staging recovery. |
| P01-006.02 | Verified locally. The recovered fixture matched 4,767 posted account totals, 1,126 stock balances and 933 stock valuations by their company scope. |
| P03-001.01 | Verified official Saudi sources and logged dated links. P03-001 is blocked on the pilot entity's taxpayer notice, issuance owner and qualified tax/privacy review. |
| P03-002.01 | Verified. One SAR fixture reconciled traced receiving, sales, linked returns, treasury allocations and the ledger. [Demo](SAUDI-DISTRIBUTOR-DEMO.md) |
| P03-002.02 | Verified. Restricted Chromium confirmed the posted invoice and credit breakdown in English and Arabic at 390 px. The restricted Saudi API fixture verified the posted SAR line amounts and original invoice relationship. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52076040818) passed. |
| P03-002.03 | Verified. Restricted Saudi API fixtures verified split invoices, the four-decimal partial-credit remainder, exact replays and final reconciliation of customer statements, stock and the ledger. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52106041602) passed. |
| P03-002.04 | Verified. The company settings API preserved omitted trading identifiers and rejected cross-tenant updates. The additive migration and restricted integration passed. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52107879434) |
| P03-002.05 | Verified. Bilingual company and branch address fields passed additive upgrade, API scope and persistence, branch export and browser checks. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52109035146) |
| P03-002.06 | Verified. The posted invoice retained the original company address while a subsequent credit captured the updated company address. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52109830745) |
| P01-006.04 | Verified. The strict isolated restore matched the stored seller data across posted documents, including 36 populated snapshots. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52110711741) |
| P03-002.07 | Verified. Posted sales lines retained their historical dispatch and return branch details. The isolated restore compared 36 populated branch snapshots. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52111629192) |
| P03-002.08 | Verified. Invoices and credits retained the recorded buyer after a contact update, and the isolated restore matched the snapshots. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52112553280) |
| P03-002.09 | Verified. An internal review download preserved the posted credit amounts, linked invoice and stored snapshots. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52147413041) |
| P03-002.10 | Verified. The printable Arabic review copy preserved credit amounts and the original reference, and hid the print control in print media. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52148494809) |
| P05-001.03 | Verified. Billing owner downloads preserved company trading identifiers and company and branch addresses after expiry and suspension. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52149467833) |
| P05-002.01 | Verified. A suspended tenant's billing owner downloaded a paid subscription record that matched the recorded invoice. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52150442831) |
| P05-002.02 | Verified. Standard and restricted Chromium confirm that an underpayment leaves the invoice, checkout and subscription unchanged before an exact payment activates the term. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52151436262) |
| P05-002.03 | Verified. The operator matched an underpayment to the displayed amount, currency, provider mode and readable mismatch explanation in standard and restricted Chromium. Root lint passed. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52152060781) |
| P05-002.04 | Verified. Standard and restricted Chromium confirmed that the exact amount in USD left the EGP invoice, checkout and subscription unchanged. The subsequent EGP payment activated the term. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52153168786) |
| P05-002.05 | Verified. Standard and restricted Chromium found an older paid invoice and its payment record beyond the latest 20 rows, returned to page one and switched organizations from page two without carrying over invoices. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52153599643) |
| P05-002.06 | Verified. Standard and restricted Chromium checked the checkout and transaction references and localized settlement outcome in the operator billing list. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52154554080) |
| P05-002.07 | Implemented. An operator can record a completed provider refund after matching it to the original payment, with an audit record and invoice preservation. [Canonical CI pending](https://github.com/osamakemekem/erp/actions/runs/52264586073) |
| P01-007.01 | Verified. Persisted backup and restore outcomes emit structured timing and failure data. The isolated fixture checked upload and archive integrity failures. |
| P01-007.02 | Verified. Invalid workbook contents return HTTP 400. Reader deadlines and failures return HTTP 503 with bounded operational logging. Three Jest and nine focused restricted API tests passed. |
| P01-007.03 | Verified. The worker connected to Redis and completed graceful SIGTERM shutdown in Linux CI. Local Windows readiness passed. |
| P01-007.04 | Verified. Liveness stayed HTTP 200 and readiness returned HTTP 503 with the failed dependency identified in separate PostgreSQL and Redis failure scenarios. CI run 51963793055 passed. |
| P12-001.01 | Verified in canonical GitHub Actions run [51918635909](https://github.com/osamakemekem/erp/actions/runs/51918635909). Commit 29c20d5 passed lint, typecheck, unit tests, builds and standard tests, followed by 38 restricted API and 32 restricted Chromium cases. |
| P12-001.02 | Verified. The downloaded JSON artifact matched the canonical run's commit, attempt 1, 86 migration directories and 13 successful isolated checks. Local fixtures verified failed and skipped outcomes. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/51985974634) |
| P12-001.03 | Verified. The 85-to-86 migration rehearsal preserved a posted journal and the applied history, checked owner export scope, and verified a no-op repeat deploy. The downloaded artifact confirms the successful migration check. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/51988136837) |
| P01-007.05 | Verified. Isolated PostgreSQL accepted TCP and then stalled. Readiness returned 503 within the test deadline, reused one driver attempt, and recovered to 200 without restarting the API. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52073424045) passed. |
| P01-007.06 | Verified. The 20-request stock and journal posting batch reconciled across two companies. Elapsed times were 794 ms locally, 236 ms in standard CI and 282 ms in restricted CI. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/52074561496) passed. |
| P11-001.01 | Verified. Contact CSV preview and atomic confirmation preserved independent company datasets, rejected view-only users and recorded one creation event per contact under retry. [Contacts API](../api/MASTER_DATA.md#contact-import) |
| P11-001.02 | Verified. Product CSV imports resolve active company references, preserve leading-zero barcodes and recheck conflicts under the commit lock. [Products API](../api/MASTER_DATA.md#product-import) |
| P11-001.03 | Verified. Employee CSV confirmation checks branch management access and records one scoped audit event per new person. The 33 restricted API cases and 17 Chromium cases passed on 78 migrations. [HR API](../api/HR_PAYROLL.md#employee-import) |
| P11-001.04 | Verified. Balanced opening general ledger CSV confirmation created one draft under concurrent retry on 78 migrations. Posting required the separate ledger action. All 34 restricted API and 17 Chromium cases passed. [Accounting API](../api/LEDGER.md#opening-balance-import) |
| P11-001.05 | Verified. Excel support shares CSV authorization and confirmation. The 34 restricted API and 17 Chromium cases passed, covering formula denial, a cross-format replay and workbook imports for products, employees and opening journal drafts. [Import formats](../api/MASTER_DATA.md#import-file-formats) |
| P11-001.06 | Verified. Two synthetic Saudi companies imported shared master identifiers with independent data and reconciled distinct SAR opening balances. All 35 restricted API cases passed. [Onboarding reconciliation procedure](ONBOARDING-RECONCILIATION.md) |
| P11-001.07 | Verified. A clerk imported opening stock without posting authority. The reviewer posted SAR 31.1250 once and the FIFO issue reconciled remaining valuation and ledger to SAR 21.4750. All 36 restricted API and 18 Chromium cases passed on 80 migrations. [Inventory API](../api/INVENTORY.md#opening-stock-import) |
| P11-001.08 | Verified. Opening trade CSV and Excel imports stage audited drafts, post separately and support ordinary allocation and reversal. Opening balances agree across aging, statements and control accounts. The 37 restricted API cases included the complete two-company synthetic cutover. [Treasury API](../api/TREASURY.md#opening-receivables-and-payables) |
| P11-002.01 | Verified. Customer support cases enter the operator queue with one audit event, author-only visibility and live status refresh. All 38 restricted API and 20 Chromium cases passed. |
| P11-002.02 | Verified. Bilingual setup reviews retain company-scoped state and evidence references. Retries and reopening produced the expected audit history. All 38 restricted API and 20 Chromium cases passed on 85 migrations. |
| P04-003.01 | Verified. The warehouse inactivity report uses current balances and the last posted movement by product and location. The 38 restricted API and 20 Chromium cases passed on 85 migrations. |
| P04-003.02 | Verified. The 38 restricted API cases passed on 85 migrations. Two branch warehouses reconciled quantities, FIFO transfers, a count and depot shrinkage to company stock assets. |
| P04-003.03 | Verified. Restricted Chromium drove barcode input from the keyboard and posted a stock transfer. Location balances changed as expected and company valuation reconciled. |
| P04-003.04 | Verified. Inventory receipt aging reconciled trace, FIFO, cutover and unknown quantities. All 38 restricted API and 20 Chromium tests passed. |
| P04-004.01 | Verified. The restricted CRM journey followed assignment and follow-up through one submitted order. The representative retained the quotation status without Sales order access. |
| P04-004.02 | Verified. Monthly forecast totals and pipeline stage counts use the same scoped opportunities. The restricted CRM browser case passed before and after assignment and conversion. |
| P04-005.01 | Verified. Field Chromium recovered a posted collection after a lost response, reconciled one allocation and left visit coordinates empty when location was not selected. |
| P04-006.01 | Verified. Restricted POS Chromium reconciled cash, card, refund, stock and ledger. One offline sale synchronized and the cashier closed at EGP 122.0000. |
| P04-009.01 | Verified. Transaction reports compared periods with the same filters and permissions. Focused Analytics and POS Chromium checks passed. |
| P04-009.02 | Verified locally. Treasury showed EGP 15 and EGP 5 in two independently authorized branches. The API denied a branch-limited user access to the alternate branch. Analytics and POS passed in restricted Chromium. |
| P06-002.01 | Verified locally. Restricted Chromium exercised English and Arabic Treasury branch comparisons. At 390 px in RTL, the EGP 10 difference rendered, both table regions received Tab focus and the page stayed within the viewport. Analytics and POS passed the focused run. All 20 cases in the subsequent `test:restricted-ui` regression passed. Root lint passed. |
| P02-001.03 | Verified locally. Both focused restricted Ledger API cases passed on 86 migrations. The reversal kept the January exchange-rate snapshot after a new February quote and offset EGP 501.2345 per line. Posted reports reconciled and lint passed. |
| P02-003.02 | Verified locally. Restricted Purchasing API accepted distinct concurrent orders with consecutive numbers and replayed the original number for the identical request. A changed replay was refused. January opened at PO-2027-000001 and December continued its own sequence. |
| P04-003.05 | Verified locally. Chromium passed on freshly built frontends. A repeated barcode scan kept the three expected units, and the count posted with a zero variance. |
| P02-001.04 | Verified locally. Restricted Treasury Chromium posted the first EGP 400 statement against an EGP 425 book balance. Its continuation carried forward the opening balance and cleared the previously unmatched EGP 25. Neither posting remained available to match. |
| P02-001.05 | Verified locally. Restricted Chromium confirmed EGP 3,800 of revalued assets, then verified zero carrying balances, EGP 4,000 proceeds, an EGP 200 net disposal gain and a balanced trial balance. |
| P11-001.09 | Verified locally. All 21 restricted Chromium and 38 serial restricted API cases passed after separating worker startup and parsing deadlines with a parent read signal. The five workbook Jest cases, isolated API build and root lint passed. |
| P06-002.02 | Verified locally. Both restricted Chromium cases passed for English and Arabic navigation search, one result per destination, read-only access, and Escape dismissal. Root lint passed. |
| P06-002.03 | Verified locally on 2026-12-26. Both restricted navigation Chromium cases passed. Native browser validation rejected slashes and accepted underscores and hyphens for company and branch codes. Root lint passed. |
| P06-002.04 | Verified locally on 2026-12-26. The focused restricted Inventory and Treasury Chromium cases passed. At 390 px in Arabic, Tab reached the results and shortage action, keyboard scrolling stayed inside the table, and acknowledgment persisted after reload. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/51980945236) passed. |
| P06-002.05 | Verified locally on 2026-12-26. Restricted Sales Chromium verified that Enter on a quotation result focuses its details and Tab reaches Mark as sent. Order conversion and reconciliation passed in the same case. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/51981374406) passed. |
| P06-002.06 | Verified on 2026-12-26. Restricted Accounting Chromium verified keyboard entry into an existing journal draft and focus restoration after cancel and save, including on a 390 px Arabic viewport. The saved draft posted and balanced at EGP 125.5000 per side. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/51983841645) passed. |
| P01-006.03 | Verified on 2026-12-26. The strict isolated recovery drill matched posted customer and vendor documents, opening trade items and settlement allocations against the source, alongside accounting and inventory controls. [Canonical CI](https://github.com/osamakemekem/erp/actions/runs/51984373252) passed. |
| P04-001.01 | Verified. Partial order closure released only the unused reservation. Posted deliveries remained billable and returnable. Collections reconciled the customer statement and receivables to zero. |
| P04-001.02 | Verified. Sales gross margin reconciled SAR 280.0000 revenue and SAR 160.0000 stock cost. The full restricted API and focused Sales Chromium checks passed. |
| P04-002.01 | Verified. Competing bills matched the remaining received quantity once. Stock, payables, approved price variance and the goods-received clearing account reconciled. |
| P04-002.02 | Verified. Supplier delivery performance passed the restricted API and Purchasing Chromium cases on 86 migrations. The report distinguishes full, partial, late and undated orders as of the selected cutoff. |
| P05-001.01 | Verified. The 20 restricted Chromium cases passed. A synthetic paid tier change enforced a lower branch limit. The owner retained paid invoice history through service expiry and suspension. |
| P05-001.02 | Verified. The restricted Chromium billing case downloaded the scoped owner snapshot during suspension. The API verified ownership and tenant isolation. Broader regression retries are tracked in the handoff. |

## Commands and scope

- `trs cmd /c pnpm lint`, `trs cmd /c pnpm exec turbo typecheck --output-logs=errors-only`, `trs cmd /c pnpm exec turbo build --concurrency=2` and `trs cmd /c pnpm exec turbo test --output-logs=errors-only` passed with the existing generated client. The final API rebuild compiled the cookie change.
- `trs cmd /c pnpm --filter @erp/api build` and `trs cmd /c pnpm --filter @erp/api test` passed after the authentication changes. The API suites passed 14 tests.
- From `packages/database`, `trs node --env-file=../../.env node_modules/prisma/build/index.js validate` passed.
- `trs cmd /c pnpm test:infra` with process-scoped `API_PORT=3491` passed all 18 cases and the BullMQ connection check. The harness used the isolated `erp_auth_verify` schema. It exercised real API readiness, auth, session revocation, tenant/branch scope, export jobs, ledger, inventory and purchasing.
- Clean checkout ran `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm exec playwright install chromium`, and `pnpm test:e2e` with `ERP_VERIFY_PORT_BASE=3500` and the Compose connections. `pnpm verify:backup` passed on the synthetic verification schema.
- After the ingress change, the fresh checkout rebuilt the API and re-ran `pnpm test:infra`. All 19 cases and the BullMQ worker check passed again.
- After the mail outbox change, the isolated checkout generated Prisma, built the API and worker and applied migration `20261220006000_auth_mail_delivery` to `erp_auth_verify`. Lint, 22 API tests, 23 infrastructure cases and the BullMQ connection check passed. The schema reported 63 migrations and zero pending.
- Invitation and retry-window migrations `20261220006100_auth_mail_invitations` and `20261220006200_auth_mail_retry_window` brought `erp_auth_verify` to 65 migrations with zero pending. Latest local API and worker builds, 22 API tests, seven worker tests, 25 infrastructure cases and the BullMQ connection check passed.
- Key-proof, bootstrap and scoped-invitation migrations brought the isolated schema to 68 migrations. The key-proof checkpoint passed 28 browser tests, including two virtual keys and supervised recovery. Subsequent API and worker builds, lint, 26 API tests, 27 infrastructure cases and the BullMQ connection check passed. A hosted startup probe on the isolated database rejected its administrative login without binding.
- API and worker builds and `pnpm test:restricted-api` passed on `erp_auth_verify` with 71 migrations. The database fixture used one scoped API login and a separate scoped organization export login.
- `pnpm test:restricted-ui` passed 11 Chromium cases with 72 migrations. Coverage included virtual operator key enrollment and supervised recovery, finance report generation under the dedicated scheduler login, and the reference design-system workflow.
- The restricted browser suite then passed 12 cases with 73 migrations, adding attendance delivery and payroll reconciliation under the restricted API login.
- At 74 migrations, the restricted browser suite passed 13 cases, adding the signed storefront and commerce worker flow.
- At 75 migrations, 14 restricted browser cases passed, including the company payment provider and refund reconciliation scenario.
- At 76 migrations, 15 restricted browser cases passed, adding subscription signup, provider renewal, entitlements and scoped billing jobs. The API and worker unit test task also passed.
- With the ETA scope migration, Prisma Client regenerated and all 16 restricted Chromium cases passed on 77 isolated migrations.
- On the same 77 migrations, all 29 restricted infrastructure cases passed after the API began waiting for its initial Redis connection. The hosted-mode probe accepted the restricted API login and rejected the database administrator. The startup check used local services and did not rely on hosted ingress.
- The first standard Chromium run returned a sanitized HTTP 500 on the POS cashier invitation. The focused POS check and the standard rerun passed without a source change for that failure. The standard rerun passed 30 browser and 28 infrastructure cases and BullMQ readiness. The hosted-readiness case runs in the restricted suite.
- The synthetic backup check on 77 migrations restored to a separate database in 6,319 ms from a snapshot measured at 3,262 ms old.
- The focused restricted sales case passed after seeding a second synthetic submission. The ETA login left the unassigned environment's job queued with zero attempts.
- On 2026-12-21, all 30 restricted infrastructure cases passed on 77 migrations. The new Riyadh distributor case reconciled six boxes worth SAR 240, SAR 122 receivables, SAR 210 payables and SAR 120 profit. The worker build, lint and extended backup drill passed. Restore took 6,496 ms from a snapshot measured at 3,015 ms old.
- The contact import checkpoint passed 31 restricted API and 17 restricted Chromium cases, plus lint and API and worker builds. The first API run hit the onboarding rate limit. The master-data tests now use the existing company fixture and a fresh full API run passed with the application limit intact.
- The product import checkpoint passed 32 restricted API cases, builds and lint. The initial browser run passed 16 cases and failed an assertion that matched both stockable products. The focused master-data rerun passed with the assertion scoped to the intended product row.
- The original working copy still has a Windows native engine lock during Prisma generation and occupied standard frontend ports. The clean alternate-port run established the baseline. This workspace has no Git metadata. See [known issues](KNOWN-ISSUES.md).

## Remaining P0 work

Hosted ingress and deployed role review, provider delivery, physical-key recovery, independent restore, qualified accounting review and Saudi fiscal onboarding remain release gates. The platform and payment fixtures used local providers. [Master roadmap](MASTER-ROADMAP.md)

P01-005 is in progress. Runtime dependency audit initially reported three high and three moderate advisories. Commit 0fe9b6e reduced the findings to one high and one moderate, and canonical CI run 51920673153 passed. Deepmerge-ts and cron-parser remediation remains open.

P01-005.01 is VERIFIED. The six reported production dependency advisories were resolved, the follow-up audit reported zero, and canonical CI run 51921857196 passed every gate on commit 8c83b77. P01-005 remains IN_PROGRESS for the rest of its security/privacy scope.

P01-005 now has a persistent production dependency audit gate. Canonical CI run 51922619297 passed it and all regression stages. Retention periods and the approving owner were requested for lifecycle controls. Task counts are unchanged.

P01-005.02 is VERIFIED in CI run 51923341492. All four frontends return the expected isolation headers and 33 restricted Chromium cases passed.

P01-005.03 is VERIFIED. The read-only retention inventory passed locally and in CI run 51953501797. It reports five aggregate counts for an explicit past UTC cutoff. Policy approval remains pending.
