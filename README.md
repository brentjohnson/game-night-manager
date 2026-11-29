# Game Night Manager

Schedule board game nights, vote on what to play, and track results, with optional
BoardGameGeek integration. A personal project built as a learning exercise in clean architecture,
with a spec-first OpenAPI contract.

- [Feature & product design](docs/feature-design.md)
- [Architecture](docs/architecture.md) · [Decision records](docs/adr/)
- [Screen mockups](docs/mockups/index.html) (open in a browser)
- [Auth0 setup](docs/auth0-setup.md)

**Status:** Phase 1 (MVP) in progress. Sign-in, onboarding, groups (roles, direct invites,
join links and codes), event scheduling (drafts, date polls, confirming a date, RSVPs) and game
selection (host pick, or a shortlist with a thumbs-up vote; custom games) work end to end, as do
in-app notifications, the home dashboard, and basic play logging (members and guests, scores,
places and winners). Game search falls back to BoardGameGeek; until the BGG API token arrives it
runs against a local fake BGG server (`pnpm bgg:fake`).

## Repository layout

```
apps/
  api/            Fastify API + pg-boss worker (one image, three entrypoints)
    src/domain/          Business rules. No framework imports (enforced by ESLint).
    src/application/     Use cases and ports (interfaces)
    src/infrastructure/  Drizzle repositories, Auth0 token verifier, ...
    src/http/            Routes come from the OpenAPI spec; handlers call use cases
    drizzle/             SQL migrations (generated, reviewed, committed)
  web/            React SPA (Vite, Auth0, TanStack Query)
packages/
  api-spec/       OpenAPI 3.1 source of truth → bundled YAML + generated TS types
  api-client/     Typed fetch client for any TypeScript client
deploy/           Docker Compose (prod + dev), Caddyfile, backups
docs/             Design docs, ADRs, mockups
```

## Prerequisites

- Node.js 26 LTS (`nvm use` reads `.nvmrc`)
- pnpm 12, pinned in `package.json`. Node 25+ no longer bundles Corepack, so install it first:
  `npm install --global corepack && corepack enable pnpm`
- Docker or Podman (for Postgres, integration tests and deployment)
- An Auth0 tenant: follow [docs/auth0-setup.md](docs/auth0-setup.md)

## Local development

```sh
pnpm install
cp .env.example .env                       # API settings: DATABASE_URL, AUTH0_*
cp apps/web/.env.example apps/web/.env.local  # SPA settings: VITE_AUTH0_*

docker compose -f deploy/docker-compose.dev.yml up -d   # Postgres on localhost:5432
pnpm db:migrate                            # apply migrations
pnpm dev                                   # API on :3000, web on :5173 (proxies /api)
pnpm dev:worker                            # optional: background worker
```

Open http://localhost:5173. API docs are at http://localhost:3000/api/docs.

**BoardGameGeek search:** without `BGG_API_TOKEN`, game search covers only games already in the
catalog plus custom games. To try BGG search without a token, run `pnpm bgg:fake` (a stand-in
for the XML API with a couple of dozen well-known games) and set the `BGG_*` lines it prints in
`.env`.

## Common tasks

| Command | What it does |
|---|---|
| `pnpm spec:build` | Lint and bundle the OpenAPI spec, regenerate TS types. Run after editing `packages/api-spec/openapi/`. |
| `pnpm db:generate` | Write a new SQL migration after changing `apps/api/src/infrastructure/db/schema.ts` |
| `pnpm db:migrate` | Apply pending migrations to `DATABASE_URL` |
| `pnpm lint` | ESLint (including layer rules) and Prettier check |
| `pnpm typecheck` | `tsc` across all packages |
| `pnpm test` | Unit and HTTP contract tests (no database needed) |
| `pnpm test:int` | Repository tests against a real Postgres via Testcontainers |
| `pnpm build` | Build everything |
| `pnpm bgg:fake` | Fake BoardGameGeek XML API on :4100 for local development |

**Podman users:** Testcontainers needs a Docker-compatible socket:

```sh
systemctl --user start podman.socket
export DOCKER_HOST=unix://$XDG_RUNTIME_DIR/podman/podman.sock TESTCONTAINERS_RYUK_DISABLED=true
pnpm test:int
```

### Adding an endpoint

1. Describe it in `packages/api-spec/openapi/` (with an `operationId`), then run `pnpm spec:build`.
2. `tsc` now reports a missing handler in `apps/api/src/http/app.ts`. Write a use case in
   `application/`, a handler in `http/handlers/`, and register it.
3. Add an HTTP test that checks the response with `expectMatchesSpec`.
4. Web code gets the new path and types from `@gnm/api-client` automatically.

## Deployment

The full guide, including every secret and setting, is [docs/deployment.md](docs/deployment.md).
In short:

```sh
cd deploy
cp .env.example .env    # set SITE_ADDRESS, POSTGRES_PASSWORD, AUTH0_*
docker compose up -d --build
```

This starts Postgres, runs migrations, then starts the API, worker, Caddy (HTTPS, serves the SPA and
proxies `/api`) and a nightly backup job. CI also publishes images to GHCR from `main`, so a server
can run `docker compose pull && docker compose up -d` instead of building.
