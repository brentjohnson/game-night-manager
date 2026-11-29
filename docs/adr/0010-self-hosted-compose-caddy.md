# 0010. Self-hosted Docker Compose with Caddy, same-origin SPA and API

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

Tiny scale and a preference for self-hosting.

## Decision

`deploy/docker-compose.yml` runs Postgres, a one-shot `migrate`, `api`, `worker`, `web` (Caddy with
the SPA baked in, reverse-proxying `/api` and `/health`), and a nightly `pg_dump` backup. Caddy
provides automatic HTTPS. The SPA and API share one origin, so no CORS configuration is needed, and
Caddy sets the SPA's Content Security Policy. Images use fully qualified names
(`docker.io/library/...`) so they work under both Docker and Podman.

CI builds both images on every PR and pushes them to GHCR from `main`.

## Consequences

One host to run. App containers are stateless; the database volume and backups are the only state.
