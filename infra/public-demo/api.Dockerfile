# Vantor API for the public demo on Render (docs/portfolio/demo-online.md).
# Build context is the repository root. Migrations run on every start (idempotent), then the API.
FROM node:26-bookworm-slim AS build
WORKDIR /repo
# Node 25+ no longer ships corepack: install the repository's pnpm (package.json packageManager) directly.
RUN npm install -g pnpm@10.34.6
COPY . .
# Only the API and the workspace packages it depends on.
RUN pnpm install --frozen-lockfile --filter "@vantor/api..."
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN pnpm --filter "@vantor/api^..." build && pnpm --filter @vantor/api build

FROM node:26-bookworm-slim
WORKDIR /repo
COPY --from=build /repo /repo
ENV NODE_ENV=production TZ=Asia/Jakarta
WORKDIR /repo/apps/api
CMD ["sh", "-c", "npx prisma migrate deploy && node --enable-source-maps dist/main.js"]
