# P04 scope and verification

Add configurable tenant roles, company and branch grants, secure local email invitations, membership revocation and transactional access audit records. Tenant ownership remains an explicit protected membership property. Company and branch operations must use an effective grant verified on the server and narrow the PostgreSQL view to the allowed scope.

Existing verified identities keep their current accounts. New invitees prove control of the invited email through a time-limited local capture token. Invitations and public acceptance cannot confer ownership. Owner changes must retain at least one active owner. Invitations, role changes and revocation must be audited without storing credential material in audit records.

Verify invitations, role assignment and revocation, restricted branch views, cross-tenant rejection, last-owner protection, audit access and navigation permissions. The production email provider and platform administration remain separate phases.
