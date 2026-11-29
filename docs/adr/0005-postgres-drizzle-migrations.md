# 0005. PostgreSQL with Drizzle ORM; migrations as a one-shot service

- **Status:** Accepted. Postgres version superseded by [0012](0012-toolchain-update-node-26.md).
- **Date:** 2026-11-28

## Context

Relational data with real constraints (unique usernames, foreign keys, one owner per group).

## Decision

PostgreSQL 17. Drizzle ORM with the schema in TypeScript (`infrastructure/db/schema.ts`, snake_case
columns). `drizzle-kit generate` writes SQL migrations to `apps/api/drizzle/`, which are reviewed and
committed. Migrations run as a separate `migrate` service before `api` and `worker` start, never
implicitly at app boot. CI fails if the schema changed without a migration.

Usernames and emails are stored lowercase with plain unique constraints instead of `citext`, to keep
migrations free of extensions.

## Consequences

Drizzle is used only inside infrastructure, so swapping it would not touch use cases.
