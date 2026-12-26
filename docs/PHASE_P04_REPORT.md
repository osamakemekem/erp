# P04 — Users, roles and permissions

**Status — VERIFIED locally on 2026-12-11.**

- Company organizations have configurable roles, scoped permission grants, local encrypted invitations and revocable memberships.
- Invitation acceptance proves control of the invited address. Existing users must sign in as the invited company identity. The API never returns the captured token.
- Company and branch access is checked by application code and PostgreSQL. The UI hides company and team actions the user cannot perform. Tenant ownership is managed separately from role permissions, and the database preserves at least one active owner.
- Invitations, role changes, grants and membership mutations write transactional audit events. Acceptance appends its audit record without granting the invitee the ability to read the log.

The additive P04 migration applied to the ERP and verification schemas. Prisma reported no schema drift. Frozen installation, client generation, lint, strict typechecking, all builds, 6 Jest tests, and zero-write seed passed in the verifier. A host interruption affected three browser/infrastructure cases during that run. A clean `pnpm test:e2e` rerun passed all 19 cases and the BullMQ worker check.

Verification covered invitation acceptance for new and existing identities, replay rejection, branch isolation, owner-only team access, denied role escalation, revoked membership, direct database rejection of last-owner removal, and browser navigation restrictions. External invitation delivery and production authentication are later gates. [Organization access API](api/ORGANIZATION_ACCESS.md)
