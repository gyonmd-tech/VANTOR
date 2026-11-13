# Vantor ERP — one image for the local demo (migrate + seed, API, web). See infra/demo/README.md.
# Build context is the repository root:  docker compose -f infra/demo/docker-compose.yml build
FROM node:26-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
# Next.js bakes the /api rewrite target in at build time: inside Compose the API is http://api:4000.
ARG API_ORIGIN=http://api:4000
# Prisma reads its config at generate time; no database is contacted during the build.
ENV API_ORIGIN=${API_ORIGIN} \
    DATABASE_URL=postgresql://build:build@localhost:5432/build \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter "./packages/*" build \
 && pnpm --filter @vantor/api build \
 && pnpm --filter @vantor/web build

FROM node:26-bookworm-slim
WORKDIR /repo
RUN corepack enable
COPY --from=build /repo /repo
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
EXPOSE 3000 4000
CMD ["node", "apps/api/dist/main.js"]
