# Quality gates

## Local task gate

- Pin Node 24+ and pnpm 10.34.9. Follow the [development guide](../DEVELOPMENT_GUIDE.md) and [local authentication instructions](../AUTHENTICATION.md). On Windows, `trs cmd /c pnpm ...` invokes the installed shim.
- Run targeted tests and `pnpm lint`; verify `pnpm typecheck`, `pnpm test`, `pnpm build` and isolated `pnpm test:e2e` at a release checkpoint. The root wrappers generate Prisma Client. A direct Turbo run with an existing client provides narrower evidence. Record the command and exact scope.
- Validate schema and migration review. Exercise forward application and staged rollback or recovery on isolated synthetic data. Preserve posted balances, audit provenance and scoped refs.
- Review permissions, tenant transaction/RLS scope and negative cases through affected entry points. For UI changes, exercise RTL, LTR, keyboard and responsive behavior.

## Before real data and customer release

| Gate | Required artifact |
| --- | --- |
| Identity and access | HTTPS realm journeys, secure sessions/revocation, production-like isolated role and job/export denial results, approved delivery and physical key/recovery drill |
| Security and privacy | Closed critical findings, audited secrets/retention, access reviews, approved hosting/subprocessors, incident and data-rights owners |
| Recovery and capacity | Independent restore against agreed RPO/RTO, alert exercise, production-volume thresholds and reconciled concurrent stock and financial flows |
| Accounting and fiscal | Signed migration, inventory, AR/AP and close reconciliations; scoped tax acceptance and authorized fiscal integration evidence |
| Release engineering | Built release artifacts, safe migration plan, staging/test logs, known limitations, deploy/rollback/restore rehearsal and explicit release approval. [Release and rollback runbook](RELEASE-ROLLBACK.md) |
| Commercial | Authorized merchant reconciliation, approved seller/legal terms/pricing, support ownership, accepted pilot scope and results |

Collect worker events named `platform.backup.job` for persisted backup and restore outcomes. A failed event carries the job kind, elapsed milliseconds and a bounded application error code. A successful restore also carries the snapshot age at the start of restoration. Use job history in the platform console to investigate the outcome. Test routing a failed event to the named owner during the independent recovery drill.

The restricted Saudi distributor fixture emits `verification.distributor.postingBurst` after the bounded 20-request posting batch and financial reconciliation pass. Record the number of attempts, elapsed time and longest request for the isolated run. Qualify the hosted workload separately against its agreed volume and latency targets.
