# P02 authentication and security

P02 adds realm-scoped identities and credentials, verified email, password recovery, and revocable sessions for Company Workspace and Platform Administration. Identity bootstrap is an explicit local operator action. Company memberships, tenant scope, role policies and public registration are future phases.

The additive Prisma migration creates identities, sessions, refresh history, one-time email challenges and an encrypted local mail capture table. Redis holds expiring authentication counters. Node scrypt hashes passwords and a JOSE library signs short-lived access JWTs. Browser requests use HTTP-only cookies and separate exact origin checks for each realm.

Verify both sign-in entry points, email verification and password recovery, current and all-session revocation, session expiry and refresh reuse, rejection of cross-realm requests, CSRF protection, rate limits and log hygiene. Run the P01 quality gate as a regression check. Privileged production sign-in requires audited MFA and recovery, secure mail delivery and deployment review.
