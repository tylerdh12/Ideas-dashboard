# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
COPY src/lib/db-url.ts ./src/lib/db-url.ts
# prisma generate (postinstall) reads prisma.config.ts, which needs a URL but never connects.
ARG BUILD_DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN DATABASE_URL=$BUILD_DATABASE_URL pnpm install --frozen-lockfile

FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ARG BUILD_DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN DATABASE_URL=$BUILD_DATABASE_URL pnpm prisma generate && DATABASE_URL=$BUILD_DATABASE_URL pnpm build

FROM node:22-alpine AS run
WORKDIR /app
# Commit and release the image was built from (CI passes them). Production images come only from releases on main.
ARG GIT_SHA=unknown
ARG APP_VERSION=dev
LABEL org.opencontainers.image.revision=$GIT_SHA org.opencontainers.image.version=$APP_VERSION org.opencontainers.image.source=https://github.com/tylerdh12/Ideas-dashboard
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 GIT_SHA=$GIT_SHA APP_VERSION=$APP_VERSION
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]

# Migrations and the worker use the full toolchain image:
FROM build AS tools
USER node
CMD ["pnpm", "worker"]
