# 0007. pg-boss for background jobs

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

BGG imports and deadline reminders must run outside request handling. We already run Postgres.

## Decision

pg-boss, a Postgres-backed queue, in its own `pgboss` schema. The worker is the same image as the API
with a different entrypoint (`dist/worker.js`). Job handlers call application use cases.

## Consequences

No Redis to run or back up. Jobs can be enqueued in the same transaction as the state change that
triggers them.
