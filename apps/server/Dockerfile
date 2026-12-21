# KRIKBUZZ LIVE — API / worker image. Build context: repository root.
#   docker build -f apps/server/Dockerfile -t krikbuzz-api .
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ── deps + build ────────────────────────────────────────────────────────────
FROM base AS build
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci -w apps/server --include-workspace-root --ignore-scripts --no-audit --no-fund
COPY apps/server apps/server
RUN cd apps/server && npx prisma generate && npm run build

# ── migrate/seed job: keeps the Prisma CLI (dev dependency) ────────────────
FROM build AS migrate
WORKDIR /app/apps/server
ENV NODE_ENV=production
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/prisma/seed.js"]

# ── runtime ─────────────────────────────────────────────────────────────────
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/apps/server/package.json apps/server/package.json
COPY --from=build /app/apps/web/package.json apps/web/package.json
RUN npm ci -w apps/server --omit=dev --ignore-scripts --no-audit --no-fund
# generated Prisma client (query engine for debian-openssl-3.0.x)
COPY --from=build /app/node_modules/.prisma node_modules/.prisma
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/server/prisma apps/server/prisma
WORKDIR /app/apps/server
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/src/index.js"]
