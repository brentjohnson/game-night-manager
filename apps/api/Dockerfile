# syntax=docker/dockerfile:1
# API + worker image. Build from the repo root:
#   docker build -f apps/api/Dockerfile -t gnm-api .
# One image, three entrypoints: dist/main.js (API), dist/worker.js, dist/migrate.js.

FROM docker.io/library/node:24-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile --filter @gnm/api...
RUN pnpm --filter @gnm/api build \
 && pnpm --filter @gnm/api deploy --prod /out \
 && rm -rf /out/src /out/test

FROM docker.io/library/node:24-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
