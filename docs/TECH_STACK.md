# Technology stack

Node.js 24, pnpm 10, Turborepo 2 and strict TypeScript 5.9. Frontends target Next.js 16 and React 19, with Tailwind CSS 4, local font packages and Lucide icons. The backend targets NestJS 11, PostgreSQL 17 and Prisma 6.19. BullMQ 5 and ioredis 5 connect to Redis 7. Zod 4 validates configuration and provides the request schema convention. ESLint 9, Prettier 3, Jest 29 and Playwright 1 provide quality tooling.

Dependency ranges are declared in package manifests. The phase report records whether they resolved. TanStack Query, TanStack Table and Zustand are reserved for screens that need server state, data tables or client state.
