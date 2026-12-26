# Release and rollback runbook

Use this procedure for the six OR ERP services. Record one release commit and the immutable deployment or image identifier for each of the four frontends, the API and the worker. Record the corresponding identifiers for the currently running release, the release owner, the database migration reviewer and the approval for the target environment.

## Before deployment

1. Confirm that the exact release commit passed the repository build and both restricted suites. Download the run's `isolated-release-checks-<attempt>` artifact and record the CI run, attempt, commit and gate outcomes. Compare the artifact's checked-in migration directories with the running release and record the migrations between the two commits. For the target staging database, record applied migrations separately.
2. Review compatibility in both directions. Record whether the old API and worker can read records written by the new release and operate against the database after the candidate migrations. Rehearse forward application and the chosen rollback path on a dedicated staging dataset.
3. Record the latest recoverable snapshot and confirm the operator can access its archive and key through approved credentials. Record the approved recovery point and recovery time objectives, the independent restore target, and the procedure for preserving or replaying activity after the snapshot. [Backup and recovery](../api/BACKUP_RECOVERY.md)
4. Record which integrations can send mail, capture payments, issue fiscal documents or post business records. Agree how to pause and resume these operations during recovery, and identify who reconciles any externally accepted events.

## Deploy and check

Apply the reviewed migrations through the authorized deployment procedure and record the resulting migration state. Deploy the candidate services in the order confirmed in the compatibility review. Use the same release identifiers recorded before deployment. [Hosting layout](../VERCEL_HOSTING.md)

Check API readiness at `/api/v1/health/ready` and verify the worker can process an approved staging job. Exercise sign-in, tenant boundary checks and the staged posting and reporting journeys. Compare posted journal and inventory totals with the pre-release evidence and the expected effects of the test transactions. Record the observed results and decision before reopening the environment to ordinary traffic. [Quality gates](QUALITY-GATES.md)

## Recover from a failed release

1. Record the failure time, active release identifiers, migration state and affected operations. If transactions or provider effects may be inconsistent, pause the affected writes and workers through the approved incident procedure. Preserve diagnostic evidence and provider references.
2. If the compatibility review and rehearsal established that the previous services can operate with the current database state, redeploy the recorded previous versions as a compatible set. Keep the applied migrations and posted records in place. Confirm readiness and reconcile the affected workflows before restoring traffic.
3. If versions are incompatible, keep traffic paused while the incident owner selects a forward fix or a restoration to the approved empty recovery database. Check the recovered migration history, scoped record counts and financial and inventory totals. Reconcile committed activity and provider effects after the recovery point before requesting a traffic switch. Use the approved recovery procedure for any switch. [Backup and recovery](../api/BACKUP_RECOVERY.md)
4. Record the final service and database identifiers, recovery point, recovery duration, unresolved transactions and reviewer signoff. Resume workers and traffic when the incident owner accepts the reconciliation.

Repository CI and the local synthetic restore are available as evidence. Record the actual staged rollback and independent recovery separately before approving production readiness.

Run `pnpm verify:upgrade` against the local ERP Compose database to rehearse the 85-migration baseline followed by the billing-owner export migration and any subsequent repository migrations. The command creates a new synthetic PostgreSQL schema, posts a journal before the upgrade, compares that entry and the prior migration history afterward, and checks the new export's tenant scope. The isolated CI record reports this rehearsal separately. The running and candidate deployment identifiers still determine which service versions to rehearse on staging.

To produce local recovery evidence, run `pnpm verify:backup --require-control-balances` from the isolated verification checkout after applying the migrations and running the synthetic ledger, inventory and trade fixtures. The command builds the API and worker, restores into a separate local database, and compares posted account totals, stock balances and valuations, posted invoices and bills, opening trade items and settlement allocations. The flag requires populated source controls, including allocations for invoices, bills and opening items. Run the drill after the synthetic writers finish so the source controls and backup represent the same state.
