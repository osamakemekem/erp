# Organization access API

The Company Workspace uses the `/api/v1/workspace` prefix. Organization owners use the following routes within `/tenants/:tenantId`. Requests require an active company session. Mutations require JSON and the exact Company Workspace Origin.

| Route | Operation |
| --- | --- |
| `GET /team` | Access roster, grants, role definitions, pending invitations and recent access audit events. |
| `POST /roles` | Create a role from the supported permission keys. |
| `PATCH /roles/:roleId` | Update a role in the same tenant. Changes apply to its grants. |
| `POST /invitations` | Issue an invitation scoped by email, role, company and optional branch. |
| `POST /invitations/:invitationId/revoke` | Revoke an unaccepted link. |
| `POST /members/:memberId/grants` | Assign or reactivate a scoped grant. |
| `POST /grants/:grantId/revoke` | Remove a grant from effective permission calculation. |
| `POST /members/:memberId/revoke` | Revoke the membership and all of its grants. |
| `POST /members/:memberId/ownership` | Confer ownership on an active member. |

Grants accept `roleId`, nullable `companyId` and nullable `branchId`. A branch requires its company. Roles require `workspace.read`. Tenant ownership is managed separately from role grants. The database rejects removal of the last active owner.

`POST /api/v1/workspace/accept-invitation` accepts a one-time token and optionally a new password. An existing invitee must sign in as the invited company identity. The link is invalid after acceptance, revocation or expiry. In development the local mailbox captures the encrypted token. Public responses carry only invitation metadata.

Effective permission checks are applied through the restricted organization transaction. Non-owners see only companies and branches covered by active grants. Revoking membership removes its permissions immediately. The account and its memberships in other tenants are preserved.
