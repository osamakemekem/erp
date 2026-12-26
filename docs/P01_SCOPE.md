# P01 scope and acceptance

Five applications in a pnpm/Turborepo workspace. Use Next.js for three surfaces, NestJS for the API, Prisma with PostgreSQL, and BullMQ with Redis. No domain schema or seed records are required in P01. Local infrastructure must use dedicated Compose resources and loopback ports.

Validate environment configuration on startup. Separate process liveness from connectivity readiness. Apply an origin allowlist, security response headers, body size limits, request correlation and safe errors. Authentication and tenant data isolation are later phase gates.

Verify configuration validation, HTTP behavior, real service readiness, keyboard/mobile navigation, locale and theme persistence, build, lint and strict type checking. Record actual outcomes at the phase gate.
