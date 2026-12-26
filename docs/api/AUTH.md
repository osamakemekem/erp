# Authentication API v1

Local development authentication uses one route group per realm, `/api/v1/auth/company` and `/api/v1/auth/platform`. The matching frontend forwards `/auth-api/*` to its own route group. The API expects exactly `http://127.0.0.1:3400` for company mutations and `http://127.0.0.1:3402` for platform mutations. Use the documented loopback addresses in a browser.

| Method and suffix | JSON body | Result |
| --- | --- | --- |
| `GET /session` | None | 200 with `email` and `realm` for an active session |
| `POST /login` | `email`, `password` | 204 and new access and refresh cookies for a verified identity |
| `POST /refresh` | `{}` | 204 and a rotated cookie pair |
| `POST /logout` | `{}` | 204 and cleared cookies. Revokes the presented session if one exists. |
| `POST /logout-all` | `{}` | 204 and cleared cookies. Requires an active access session and revokes every session for that identity. |
| `POST /request-verification` | `email` | 204 regardless of account eligibility |
| `POST /verify-email` | `token` | 204 after consuming a valid verification token |
| `POST /request-reset` | `email` | 204 regardless of account eligibility |
| `POST /reset-password` | `token`, `password` | 204 after consuming the token, changing the password and revoking all identity sessions |
| `POST /change-password` | `currentPassword`, `password` | 204 after verifying the active session and current password, changing the password and revoking all identity sessions |

Mutation calls require JSON and the realm's exact Origin. Errors use the standard API envelope. Invalid input and links return 400, invalid credentials and sessions return 401, unexpected origins return 403, and rate limiting returns 429. Redis failures on rate-limited requests return 503. Auth responses send `Cache-Control: no-store`.

Access JWTs live up to five minutes and carry an issuer, realm audience, identity ID and session ID. Each protected read confirms that the backing session is active. Refresh credentials are opaque and rotate under a PostgreSQL row lock. Reuse of a rotated refresh credential revokes its session. Company sessions last up to seven days and platform sessions up to twelve hours. Verification links last one hour. Reset links last fifteen minutes. Both link types are single-use.
