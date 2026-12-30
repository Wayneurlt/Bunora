# Bunora for a single server: one image builds everything, then two small runtimes.
#   docker compose -f deploy/contabo/docker-compose.yml up -d --build
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# Scripts are skipped: `nuxt prepare` needs the source, and the build below does it anyway.
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build -w @bunora/shared \
 && npm run build -w @bunora/api \
 && npm run build -w @bunora/web

# API: keeps the workspace node_modules (Prisma CLI is needed for `migrate deploy`).
FROM build AS api
WORKDIR /app/apps/api
ENV NODE_ENV=production PORT=3001
EXPOSE 3001
CMD ["node", "dist/main.js"]

# Web: Nuxt's server output is self-contained.
FROM node:22-bookworm-slim AS web
WORKDIR /app
COPY --from=build /app/apps/web/.output ./.output
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
