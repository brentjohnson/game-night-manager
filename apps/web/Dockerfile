# syntax=docker/dockerfile:1
# Caddy image with the built SPA baked in. It serves the SPA and proxies /api to the API.
# Build from the repo root; Auth0 settings are public and baked into the bundle:
#   docker build -f apps/web/Dockerfile --build-arg VITE_AUTH0_DOMAIN=... -t gnm-web .

FROM docker.io/library/node:24-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter @gnm/web...
ARG VITE_AUTH0_DOMAIN
ARG VITE_AUTH0_CLIENT_ID
ARG VITE_AUTH0_AUDIENCE
ARG VITE_API_BASE_URL=/api/v1
RUN pnpm --filter @gnm/web build

FROM docker.io/library/caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv/web
