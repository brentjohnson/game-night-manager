# 0012. Toolchain update: Node 26 LTS, pnpm 12, TypeScript 6, Postgres 18

- **Status:** Accepted
- **Date:** 2026-11-29
- **Supersedes:** the version choices in 0002 and 0005

## Context

Node 26 ("Lithium") became the active LTS line. pnpm 12 is current. TypeScript 7 (the native
compiler) is released, and Postgres 19.0 shipped two months ago.

## Decision

| Tool | Version | Why |
|---|---|---|
| Node.js | 26 LTS (`.nvmrc`, `engines`, `node:26-slim` images) | Active LTS, supported into 2029 |
| pnpm | 12.x (`packageManager`) | Current. Its supply-chain defaults are kept on purpose (below). |
| TypeScript | 6.0.x | Newest version typescript-eslint supports (`<6.1`). TypeScript 7 waits for it. |
| PostgreSQL | 18 | Mature (18.7). 19.0 is a fresh major; move to it once it reaches a few minor releases. |
| GitHub Actions | checkout v7, setup-node v7, pnpm/action-setup v6, docker/* v4/v7 | Current majors, all on the node24 runtime |

Consequences of the new versions that the repo now handles:

- **Node 25+ no longer bundles Corepack.** Developers run `npm install --global corepack` once.
  The Dockerfiles install exactly the `packageManager` spec with npm, so they cannot drift from it.
- **pnpm 12 refuses packages published less than 24 hours ago** (`minimumReleaseAge`) and fails on
  unreviewed install scripts. Both stay on. Each script is decided explicitly in `allowBuilds` in
  `pnpm-workspace.yaml`; only esbuild is allowed.
- **openapi-typescript declares a TypeScript ^5 peer.** Its output with TS 6 is byte-identical, so
  the range is allowed in `peerDependencyRules` until it widens upstream.
- **Postgres 18 images store data in `/var/lib/postgresql/<major>/docker`**, so volumes now mount at
  `/var/lib/postgresql`. This lets a future major upgrade run `pg_upgrade` inside the same volume.

## Consequences

Revisit TypeScript 7 when typescript-eslint supports it, and Postgres 19 at 19.2 or later.
