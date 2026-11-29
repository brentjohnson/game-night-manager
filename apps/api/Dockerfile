# syntax=docker/dockerfile:1
# API + worker image. Build from the repo root:
#   docker build -f apps/api/Dockerfile -t gnm-api .
# One image, three entrypoints: dist/main.js (API), dist/worker.js, dist/migrate.js.

FROM docker.io/library/node:26-slim AS base
WORKDIR /repo

FROM base AS build
COPY . .
# Node 25+ no longer ships Corepack. Install exactly the pnpm pinned in package.json
# ("packageManager": "pnpm@x.y.z" is a valid npm package spec).
RUN npm install --global --no-fund --no-audit "$(node -p 'require("./package.json").packageManager')"
RUN pnpm install --frozen-lockfile --filter @gnm/api...
RUN pnpm --filter @gnm/api build \
 && pnpm --filter @gnm/api deploy --prod /out \
 && rm -rf /out/src /out/test

FROM docker.io/library/node:26-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
