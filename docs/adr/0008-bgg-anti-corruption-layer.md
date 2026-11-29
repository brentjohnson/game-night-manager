# 0008. BGG behind an anti-corruption layer with process-wide rate limiting

- **Status:** Accepted (search in Phase 1, imports in Phase 2)
- **Date:** 2026-11-28

## Context

BoardGameGeek's XML API is slow, rate-limited, sometimes answers `202 Accepted` while it prepares
data, and requires a registered application token.

## Decision

The application depends on a `BggGateway` port that speaks domain types. Only
`infrastructure/bgg/` knows about XML, retries and the token. All BGG calls go through one limiter in
the worker. BGG is called only for user-initiated imports and catalog search misses, never on a
schedule, with a per-user daily import cap (see feature design BR-12).

## Consequences

If BGG changes or revokes access, the impact is confined to one adapter; manual game entry still works.
