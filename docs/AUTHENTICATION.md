# Local authentication operations

Company Workspace and Platform Administration use independent identities. An email address can identify a separate account in each realm. Company accounts access tenant data through scoped memberships.

## Local setup and bootstrap

Run `pnpm infra:up`, `pnpm db:migrate`, `pnpm auth:setup` and `pnpm build` from the ERP root. The setup script creates the ignored `.env.auth` file once with a random 256-bit key. Keep the file private. Removing or replacing the key invalidates existing access cookies and prevents decryption of links already captured under the old key. Follow an operator-approved key rotation procedure before adding production keys or mail.

Use an interactive terminal to provision an identity. Omit passwords from arguments and environment variables. The CLI prompts twice with input hidden, requires at least 15 characters and refuses duplicate identities.

```sh
pnpm auth:local provision company worker@example.invalid
pnpm auth:local provision platform operator@example.invalid
```

Start with `pnpm dev`. Use the mailbox command in an interactive terminal to retrieve a verification or reset link. For example, `pnpm auth:local mail platform operator@example.invalid verify`. To retrieve a link requested through the password reset screen, replace `verify` with `reset`. Mail stays in the ERP database as an encrypted local capture. Treat the link as a credential and open it only in the matching browser portal. The browser removes the token fragment from its address after reading it.

Company organization invitations are available through `pnpm auth:local mail company <email> invitation`. The command opens access to the latest active invitation for the address through a one-time browser link. Existing users sign in as the invited identity before accepting.

## Durable verification, reset and invitation delivery

New verification and reset challenges and new organization invitations write delivery state in the same transaction as the encrypted mail capture. Historical captures remain available through the local mailbox. Invitation claims recheck expiry, revocation, acceptance, the active tenant and the issuer's active ownership. The delivery role can execute the PostgreSQL claim and settlement functions. Use a dedicated worker login with permission to assume that role and give the worker only the derived mail key, separate from the API root secret.

The worker uses a bounded lease and a stable delivery ID across attempts. An eventual provider adapter must pass that ID as its idempotency key, honor the deadline on each attempt, and suppress recipient, link and payload data in logs. Provider acceptance records acceptance by the transport. Expired or superseded challenges are skipped before a claim, and the API independently enforces challenge expiry and one-time use. [PostgreSQL queue locking](https://www.postgresql.org/docs/17/sql-select.html) · [PostgreSQL function privilege controls](https://www.postgresql.org/docs/17/sql-createfunction.html)

### Hosted transport acceptance

The worker starts mail dispatch only when `ERP_AUTH_MAIL_PROVIDER=resend` is set with `NODE_ENV=production`. The supported adapter is a candidate pending provider and sender approval. Set `ERP_AUTH_MAIL_DATABASE_URL` to a dedicated login on the same ERP database and schema. Grant only membership in `erp_platform_auth_mail` and the database access it needs to connect. The worker checks the effective login and rejects broad access. Set `ERP_AUTH_MAIL_KEY` to the 32-byte derived `mail` purpose key encoded as unpadded base64url. Inject it through the secret store. Provide the send-only `ERP_AUTH_MAIL_RESEND_KEY`, verified `ERP_AUTH_MAIL_FROM` address and the same two HTTPS realm origins used by the API.

The worker uses the durable delivery ID as the provider's idempotency key. It bounds requests by the database lease, the challenge expiry and the local HTTP timeout. Retries stop within 23 hours of the first claim to stay within the provider's 24-hour deduplication window. Earlier pending attempts without a durable first-claim timestamp stop for operator review. [Resend send API](https://resend.com/docs/api-reference/emails/send-email) · [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)

Before enabling stage, approve the sender and provider data handling, and disable link tracking for the sender domain. Check verification, reset and invitation through the original HTTPS link, plus retry and permanent-failure behavior. Inspect outbox state counts by status without fetching recipients, links or encrypted payloads. The `accepted` state means the provider accepted the send request. [Resend domain tracking settings](https://resend.com/blog/introducing-custom-tracking-domain)

## Security and recovery

Passwords use salted scrypt at N=32768, r=8 and p=3, with process-level concurrency bounds. JWT signing, rate-key hashing and local-mail encryption use different keys derived from the root secret. One-time token and refresh records store digests. HTTP logs record request IDs, methods, status and duration. Redis throttles authentication by endpoint and address, with additional normalized account limits for credentials and email challenges. The API uses the direct socket peer for development.

The browser uses host-only, HTTP-only, SameSite=Strict session cookies, per-realm origin checks and no-store auth responses. Cookie issuance and clearing set Secure for HTTPS-configured realms. The platform and company apps use SSR session checks before rendering their account or console content. The loopback authentication setup remains development-only. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

The API emits an `Authentication` JSON log event for allowlisted authentication mutations with the correlation ID, realm, action and HTTP status. Statuses below 400 log at info, 4xx at warning and 5xx at error. These events describe the HTTP result. In particular, a successful reset or verification request gives no information about account existence or mail delivery. Credentials, identifiers entered by users and internal errors are excluded.

## Local platform security keys

Open Platform Administration at `http://localhost:3402` and go to Account security. Register two external security keys using the account password. The browser verifies user presence and verification during enrollment and sign-in. When the second key is registered, the ERP revokes all existing sessions and requires the password and an enrolled key for future sign-ins. A password reset preserves that requirement. Keep both keys available separately.

The key flow uses `localhost` as its WebAuthn relying party. Operators who start sign-in at `http://127.0.0.1:3402` with keys enabled are redirected to the local key origin. A configured loopback platform port is retained on redirect. Challenges expire after five minutes, are consumed once and are rejected if the account password changes. The ERP verifies the registered key, challenge, origin, relying party ID and user verification before issuing a session. [WebAuthn relying party identifier](https://developer.mozilla.org/en-US/docs/Web/API/PublicKeyCredentialCreationOptions)

## Production access

Before enabling production access, require HTTPS and Secure cookies, separate hostnames, trusted ingress configuration with a reviewed client-address policy, private signing and encryption keys with rotation, audited verified mail delivery, and retention for expired session and capture records. Require production enrollment with two independently held authenticators for privileged accounts and exercise recovery with the appointed reviewers. Physical keys, production hostnames and recovery notifications through audited external mail remain open for acceptance.

Hosted authentication is off by default. For an approved staging rollout, set `ERP_HOSTED_AUTH_ENABLED=true` with `NODE_ENV=production`, a separate `ERP_HOSTED_AUTH_SECRET`, exact `ERP_WORKSPACE_ORIGIN` and `ERP_PLATFORM_ORIGIN` on distinct HTTPS hostnames, and the approved proxy addresses. Production mode skips `.env.auth`. Derive the worker's mail key from the hosted secret and keep only that derived key in the worker and provisioning environment.

Use a non-admin API database login that inherits `erp_platform_api`. Its organization, operator and payment provider roles must be available through `SET ROLE` inside scoped transactions. Use distinct logins for migrations, workers, and bootstrap approval and consumption. Hosted startup checks PostgreSQL and Redis before binding. The startup gate rejects superusers, role administrators, RLS-bypass logins and memberships in dedicated worker or bootstrap roles. Verify the deployed role grants on staging before enabling hosted auth.

Set `AUTH_TRUSTED_PROXY_IPS` in production only after reviewing the ingress chain. Use the exact IP addresses of proxies controlled by the deployment, and restrict direct access to the API. The ingress must overwrite untrusted forwarding headers. When the list is absent, authentication throttling uses the socket peer. With the list set, Express stops at the first untrusted address from the API outward. Verify the real hosted path before enabling authentication. [Express proxy trust](https://expressjs.com/en/guide/behind-proxies/)

When hosted auth is enabled, the API requires the immediate trusted ingress to send exactly `X-Forwarded-Proto: https`. Only the liveness and readiness probes allow direct requests. This assumes the ingress terminates TLS and replaces incoming forwarding headers before forwarding the request.

### Controlled hosted operator bootstrap

Use separate named database logins for approval and provisioning. Grant the approver membership in `erp_platform_bootstrap_approver` and the provisioner membership in `erp_platform_bootstrap_provisioner`. These roles can execute only their corresponding bootstrap function and have no direct access to the approval records. Keep bootstrap credentials disabled or unavailable outside the approved operation.

1. In the approved change case, confirm the operator's identity and exact email address. Create a random 32-byte approval value encoded as unpadded base64url and share it with the provisioner through the approved secret channel.
2. The approver uses `pnpm --filter @erp/api auth:bootstrap approve` in a production-mode terminal with `ERP_OPERATOR_APPROVAL_DATABASE_URL` set via the secret store. Enter the email, approval value and case reference at the hidden prompts.
3. Within one hour, a distinct provisioner uses `pnpm --filter @erp/api auth:bootstrap provision` with `ERP_OPERATOR_BOOTSTRAP_DATABASE_URL` and the derived `ERP_AUTH_MAIL_KEY`. Enter the same email and approval value and set the initial password at the hidden prompts. The committed grant names both database logins and links the resulting operator identity and verification delivery. The approval value is stored by digest.
4. After verifying the email, the operator signs in on the approved HTTPS platform origin. The short password session opens Account security and can enroll keys or sign out. Once two credentials are enrolled, all previous sessions are revoked. Confirm the operator signs in with a registered key before opening the operator, billing or backup console. Rehearse this with independently held physical keys during staging acceptance. [NIST authenticator binding and lifecycle](https://pages.nist.gov/800-63-4/sp800-63b.html)

Hosted operator access requires a current key assertion recorded on the session. Existing sessions without that proof require a fresh sign-in. Key enrollment records an audit event without credential values. Opening the hosted authentication runtime and provisioning a real operator require separate release approval.

## Supervised platform key recovery

1. After sign-in with a security key, generate recovery codes in Account security using the account password. The ERP displays five codes once and retains their digests. Generating a new set voids unused codes in the previous set.
2. If both keys are lost, open **Recover security keys** and provide the account email, password, and one saved recovery code. Save the private recovery ticket and share only the request ID with the reviewers. The request expires after 24 hours.
3. Two distinct platform operators independently confirm the account holder's identity and enter their case references under Account security. Each operator must have signed in with a security key within the past 15 minutes. The requester cannot review their own case. The second approval revokes existing sessions and blocks password-and-old-key sign-in.
4. The requester uses the private recovery ticket to register two replacement keys. Completing registration revokes the old keys and remaining recovery codes. The requester signs in normally using a replacement key and can generate fresh recovery codes.

An expired approved request keeps old-key sign-in blocked. The requester may open another case with a different unused recovery code. A password change invalidates a pending request. Cases, approval events and completion are recorded in the platform audit. The implementation uses hashed saved codes, as described in the [NIST account recovery guidance](https://pages.nist.gov/800-63-4/sp800-63b/events/#account-recovery).

[OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) · [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)
