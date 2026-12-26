# syntax=docker/dockerfile:1
FROM node:24-trixie-slim AS base
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /erp

FROM base AS dependencies
RUN npm install --global pnpm@10.34.9
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY packages/config/package.json packages/config/
COPY packages/database/package.json packages/database/
COPY packages/queue/package.json packages/queue/
COPY packages/types/package.json packages/types/
COPY packages/validation/package.json packages/validation/
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --store-dir=/pnpm/store

FROM dependencies AS build
COPY tsconfig.base.json ./
COPY apps/api/ apps/api/
COPY apps/worker/ apps/worker/
COPY packages/ packages/
RUN pnpm db:generate \
    && pnpm --filter @erp/api... --filter @erp/worker... build
RUN mkdir /runtime \
    && cp -a package.json node_modules /runtime/ \
    && for package in apps/api apps/worker packages/config packages/database packages/queue packages/types packages/validation; do \
        mkdir -p "/runtime/$package"; \
        cp -a "$package/package.json" "$package/dist" "/runtime/$package/"; \
        if [ -d "$package/node_modules" ]; then cp -a "$package/node_modules" "/runtime/$package/"; fi; \
    done

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /runtime/ ./

FROM runtime AS api
ENV API_HOST=0.0.0.0 API_PORT=3401
EXPOSE 3401
USER node
CMD ["node", "apps/api/dist/main.js"]

FROM runtime AS worker
RUN apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-17 \
    && rm -rf /var/lib/apt/lists/*
USER node
CMD ["node", "apps/worker/dist/main.js"]
