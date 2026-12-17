FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* && corepack enable
FROM base AS build
COPY package.json pnpm-lock.yaml* ./
COPY prisma ./prisma
ARG REQUIRE_LOCKFILE=1
RUN if test -f pnpm-lock.yaml; then pnpm install --frozen-lockfile; elif test "$REQUIRE_LOCKFILE" = 0; then pnpm install --no-frozen-lockfile; else echo "pnpm-lock.yaml is required for release builds" >&2; exit 1; fi
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build && pnpm prune --prod
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/prisma ./prisma
COPY --from=build --chown=node:node /app/package.json ./package.json
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
