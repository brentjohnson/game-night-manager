# Running Game Night Manager on a Linux server

Production runs as one Docker Compose stack on one host (ADR 0010). That fits the expected scale
(a few groups of friends up to a few thousand users) on a small VPS. [Moving to Kubernetes later](#moving-to-kubernetes-later)
covers what would change if traffic outgrows one machine.

## What runs

`deploy/docker-compose.yml` starts:

| Service | Image | Job |
|---|---|---|
| `postgres` | `postgres:18-alpine` | The database. Data lives in the `pgdata` volume. Not reachable from outside the stack. |
| `migrate` | `game-night-manager-api` | Applies database migrations, then exits. `api` and `worker` wait for it. |
| `api` | `game-night-manager-api` | The REST API on port 3000, internal only. |
| `worker` | `game-night-manager-api` | Background jobs (pg-boss). Idle today; BGG imports and reminders land here later. |
| `web` | `game-night-manager-web` | Caddy: HTTPS with automatic Let's Encrypt certificates, serves the web app, proxies `/api` and `/health` to `api`. The only service with published ports (80 and 443). |
| `backup` | `postgres:18-alpine` | `pg_dump` once a day into the `backups` volume, keeping 14 days. |

The web app and the API share one origin (`https://your.domain` and `https://your.domain/api`), so
there is no CORS to configure.

## Server requirements

- **A Linux host** with 1 vCPU, 1–2 GB RAM and 20 GB disk. Any distribution that runs Docker.
- **Docker Engine with the Compose plugin** (`docker compose version` should print v2.x).
  Podman with `podman compose` also works: every image uses a fully qualified name. Rootless
  Podman can't bind ports below 1024 by default; set `net.ipv4.ip_unprivileged_port_start=80`
  with `sysctl` or publish 8080/8443 and forward to them.
- **A domain name** with an `A` record (and `AAAA` for IPv6) pointing at the server.
- **Ports 80 and 443 open** to the internet (TCP, plus UDP 443 for HTTP/3). Caddy needs them to get
  and renew certificates. On a home network, a Cloudflare Tunnel avoids port forwarding.
- **An Auth0 tenant** for production, set up as in [auth0-setup.md](auth0-setup.md), with
  `https://your.domain` in the application's callback, logout and web origin URLs.

## Keys, secrets and settings

There is one settings file: `deploy/.env` on the server. Compose reads it and passes values to the
containers. Start from `deploy/.env.example`. Never commit `deploy/.env`.

### Secrets (keep private)

| Variable | Required | What it is | Where it comes from |
|---|---|---|---|
| `POSTGRES_PASSWORD` | Yes | The database password. Compose builds `DATABASE_URL` from it. | Make one up: `openssl rand -base64 32 \| tr -d '/+='`. Use letters, digits, `-` and `_` only, because it goes into a `postgres://` URL. Set it before the first start: Postgres stores it when the volume is created, and changing `.env` later doesn't change the database. |
| `BGG_API_TOKEN` | No | BoardGameGeek registered-application token. Without it, game search covers games already in the catalog plus custom games. | Issued by BoardGameGeek when API access is approved. |

That's the full list. Auth0 needs **no** secret on the server: the web app signs in with
Authorization Code + PKCE, and the API checks tokens against Auth0's public signing keys.

### Public settings

These are not secret (the Auth0 values ship in the browser bundle), but they must be right.

| Variable | Required | What it is |
|---|---|---|
| `SITE_ADDRESS` | Yes | Your domain, e.g. `gamenight.example.com`. Caddy gets a certificate for it. The default `:80` serves plain HTTP, which is only useful for a quick try on a LAN. |
| `AUTH0_DOMAIN` | Yes | Tenant domain, e.g. `game-night.us.auth0.com`. |
| `AUTH0_AUDIENCE` | Yes | The Auth0 API identifier, e.g. `https://gamenight.example.com/api`. |
| `AUTH0_CLIENT_ID` | Yes | The Auth0 single-page application's client ID. Baked into the web image when it is built. |
| `LOG_LEVEL` | No | `info` by default. |
| `RATE_LIMIT_PER_MINUTE` | No | Requests per user per minute. Default 300. |
| `RATE_LIMIT_LOOKUPS_PER_MINUTE` | No | Join-link and user lookups per user per minute. Default 10. |
| `BGG_MIN_INTERVAL_MS` | No | Minimum gap between BoardGameGeek requests. Default 2500. |
| `BACKUP_KEEP_DAYS` | No | Days of nightly backups to keep. Default 14. |
| `IMAGE_PREFIX`, `IMAGE_TAG` | No | Which published images to pull. Defaults: `ghcr.io/brentjohnson/game-night-manager` and `latest`. |
| `HTTP_PORT`, `HTTPS_PORT` | No | Host ports for Caddy. Defaults 80 and 443. |

### Settings outside the server

| Where | What |
|---|---|
| Auth0 dashboard | Callback, logout and web origin URLs set to `https://your.domain`; the post-login Action from [auth0-setup.md](auth0-setup.md). |
| GitHub → repository → Settings → Secrets and variables → Actions → **Variables** | `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_AUDIENCE`. CI bakes these into the web image it publishes. Only needed if you pull images instead of building them on the server (see below). |

## First deployment

```sh
# 1. Get the deployment files (the whole repo is needed if you build images on the server).
git clone https://github.com/brentjohnson/game-night-manager.git
cd game-night-manager/deploy

# 2. Settings.
cp .env.example .env
chmod 600 .env
$EDITOR .env          # SITE_ADDRESS, POSTGRES_PASSWORD, AUTH0_DOMAIN, AUTH0_AUDIENCE, AUTH0_CLIENT_ID

# 3. Build and start.
docker compose up -d --build

# 4. Check.
docker compose ps                       # migrate "exited (0)", the rest "running"/"healthy"
curl -fsS https://your.domain/health/ready
```

Then open `https://your.domain`, sign in, and pick a username.

### Build on the server, or pull from GHCR?

CI publishes both images to GHCR on every push to `main` (`:latest` and `:<commit sha>`).

- **The API image** has no build-time settings, so pulling it always works.
- **The web image** has the Auth0 domain, client ID and audience baked in at build time. CI uses
  the GitHub repository variables listed above. **They are not set yet**, so the published web
  image has empty Auth0 settings and sign-in won't work with it.

Pick one:

1. **Build on the server** (works now): `docker compose up -d --build` builds both images from the
   checkout, using `deploy/.env`. To build only the web image and pull the API:
   `docker compose pull api && docker compose build web && docker compose up -d`.
2. **Pull everything**: set the three GitHub variables, push to `main` (or re-run the CI workflow),
   then on the server `docker compose pull && docker compose up -d`. The server then only needs
   `deploy/` (compose file, `.env`, `backup/`), not the whole repository.

## Updating

```sh
cd game-night-manager
git pull                                 # compose file and Caddyfile changes
cd deploy
docker compose up -d --build             # or: docker compose pull && docker compose up -d
docker image prune -f
```

`migrate` runs before the new `api` and `worker` start. If a migration fails, they don't start
and `docker compose logs migrate` shows why.

**Rolling back:** set `IMAGE_TAG=<older commit sha>` in `.env` and run `docker compose up -d` (or
check out the older commit and rebuild). Migrations only go forward, so if the bad release changed
the database, restore the backup taken before the update (see below) as well.

## Operating it

| Task | Command (from `deploy/`) |
|---|---|
| Status | `docker compose ps` |
| Logs | `docker compose logs -f api` (JSON lines; `worker`, `web`, `backup` likewise) |
| Health | `curl https://your.domain/health` (process up) and `/health/ready` (database reachable) |
| Restart a service | `docker compose restart api` |
| Database shell | `docker compose exec postgres psql -U gnm gnm` |
| Stop everything | `docker compose down` (volumes, and so data, are kept; `down -v` deletes them) |

### Backups and restore

The `backup` service writes `gnm-<UTC timestamp>.dump` to the `backups` volume once a day. That
volume is on the same disk as the database, so **copy backups off the server**, e.g. a nightly
cron job running `restic` or `rclone` against the volume's directory
(`docker volume inspect game-night_backups --format '{{ .Mountpoint }}'`).

Before an update, take an extra backup:

```sh
docker compose exec -T postgres pg_dump -U gnm --format=custom gnm > gnm-before-update.dump
```

Restore (stop the app first so nothing writes during the restore):

```sh
docker compose stop api worker
docker compose exec -T postgres pg_restore -U gnm -d gnm --clean --if-exists < gnm-<timestamp>.dump
docker compose start api worker
```

Practise a restore on a spare machine at least once, so you know it works before you need it.

### Security checklist

- `deploy/.env` is `chmod 600` and not in git.
- Only ports 22, 80 and 443 are open (e.g. `ufw allow 22,80,443/tcp && ufw allow 443/udp`).
- SSH uses keys, not passwords. Unattended security updates are on.
- Postgres and the API publish no ports; only Caddy is reachable.
- Never set `AUTH_TEST_SECRET` in production (the API refuses to start if it is set with
  `NODE_ENV=production`, which the compose file sets).

## Moving to Kubernetes later

Compose on one host is the plan for now, and it has plenty of headroom: one small VPS serves
thousands of users for an app like this. Before Kubernetes, the cheaper steps are a bigger VPS,
moving Postgres to a managed database, and running a second `api` replica behind Caddy.

The app was built to make a later move straightforward:

- **Stateless containers.** The API keeps no sessions (every request carries a JWT) and all state
  is in Postgres. `api` can run as a Deployment with several replicas.
- **Configuration is all environment variables**, validated at startup, so it maps directly onto
  ConfigMaps (public settings) and Secrets (`DATABASE_URL`, `BGG_API_TOKEN`).
- **Probes exist:** `/health` for liveness and `/health/ready` for readiness.
- **Migrations are a separate entrypoint** (`node dist/migrate.js`), so they run as a Job (or a
  Helm pre-upgrade hook) before a rollout.
- **Background work goes through pg-boss in Postgres**, so `worker` scales as its own Deployment
  without adding a message broker.

How the pieces would map:

| Compose | Kubernetes |
|---|---|
| `web` (Caddy: TLS, SPA, proxy, CSP header) | An Ingress controller with cert-manager for TLS, routing `/api` and `/health` to the API Service and everything else to a small static-file Deployment (the current web image works as-is behind it). The Content-Security-Policy header moves to the Ingress or stays in the web container. |
| `api` | Deployment (2+ replicas), Service, HorizontalPodAutoscaler on CPU. |
| `worker` | Deployment. |
| `migrate` | Job, run by the deploy pipeline before rolling out a new `api` image. |
| `postgres` + `backup` | A managed Postgres (with its own backups and point-in-time recovery), or the CloudNativePG operator in the cluster. |
| `deploy/.env` | Secrets and ConfigMaps (or an external secrets manager). |

Two things in the code assume a single API instance and would need changing first:

1. **Rate limits are counted in memory per process.** With N replicas, each user effectively gets
   N times the limit. `@fastify/rate-limit` supports a Redis store; add Redis (or Valkey) and point
   the limiter at it.
2. **The BoardGameGeek limiter is per process too** (architecture §8.2). Several replicas would
   each call BGG at the configured rate. The planned fix is the existing design: run BGG calls in
   the worker through pg-boss with one queue, so there is one limiter however many API pods run.

Everything else (Auth0, the database schema, the images) carries over unchanged.
