# Health API v1

- `GET /api/v1/health` and `GET /api/v1/health/live` return 200 and `{"status":"ok"}`.
- `GET /api/v1/health/ready` returns dependency statuses under `checks.postgres` and `checks.redis`. Status values are `ok` and `unavailable`. HTTP status is 200 when both checks succeed and 503 otherwise.
- Responses include a server-generated `X-Request-Id`. The error envelope contains `error.code`, `error.message` and `requestId`.
- Development OpenAPI UI and JSON are available at `/api/v1/docs` and `/api/v1/docs-json` when enabled.
