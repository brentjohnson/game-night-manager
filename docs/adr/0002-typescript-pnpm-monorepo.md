# 0002. TypeScript monorepo with pnpm workspaces

- **Status:** Accepted. Tool versions superseded by [0012](0012-toolchain-update-node-26.md).
- **Date:** 2026-11-28

## Context

The API, worker, web app and future clients share one contract and its generated types.

## Decision

One repository with pnpm workspaces: `apps/api`, `apps/web`, `packages/api-spec`,
`packages/api-client`. TypeScript everywhere, Node 24 LTS, ESM only. TypeScript is pinned to the
latest 5.x because typescript-eslint and openapi-typescript do not support 6/7 yet.

`injectWorkspacePackages` is enabled so `pnpm deploy` can produce self-contained images.

## Consequences

Changes to the spec and its consumers land in one commit. No Turborepo yet; add it if builds get slow.
