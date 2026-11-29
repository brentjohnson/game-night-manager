# 0011. API conventions: Problem Details, cursor pagination, UUIDv7

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

Consistency across endpoints makes clients simpler.

## Decision

- Errors are RFC 9457 `application/problem+json` with a stable machine-readable `code` and, for
  validation failures, `errors[]` with field paths. One error handler maps all errors.
- IDs are UUIDv7 (time-sortable), generated in the application layer.
- Timestamps are RFC 3339 UTC strings.
- Partial updates are `PATCH` with JSON Merge Patch semantics; `application/json` is also accepted.
- Lists use cursor pagination (`limit`, `cursor` → `{ items, nextCursor }`), starting with the first
  list endpoint in Phase 1.
- The base path is versioned (`/api/v1`).

## Consequences

Clients can branch on `code` instead of parsing messages.
