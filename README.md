# ERP Platform

Bilingual foundation for a multi-tenant ERP for trade and distribution. The Company Workspace, Platform Administration and public website are separate projects in one monorepo.

## Local setup

Requires Node.js 24, pnpm 10.34.9 and Docker with Compose. Copy `.env.example` to `.env` before starting. Run the following from the repository root.

```sh
pnpm install
pnpm infra:up
pnpm db:migrate
pnpm auth:setup
pnpm dev
```

| Application | Local address |
| --- | --- |
| Company Workspace | http://127.0.0.1:3400 |
| API liveness | http://127.0.0.1:3401/api/v1/health |
| API readiness | http://127.0.0.1:3401/api/v1/health/ready |
| OpenAPI in development | http://127.0.0.1:3401/api/v1/docs |
| Platform Administration | http://127.0.0.1:3402 |
| Marketing website | http://127.0.0.1:3403 |
| Field Sales | http://127.0.0.1:3404 |

The Worker runs as a separate process without a public port. See the [Development Guide](docs/DEVELOPMENT_GUIDE.md) and [local authentication guide](docs/AUTHENTICATION.md).
