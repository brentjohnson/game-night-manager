# 0004. Clean/hexagonal layering with enforced boundaries

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

We want business rules that are easy to test and independent of Fastify, Drizzle and Auth0.

## Decision

`apps/api/src` has four layers: `domain` (entities, no imports outside itself), `application`
(use cases + port interfaces), `infrastructure` (adapters implementing ports), and `http` / `worker`
(driving adapters). `container.ts` wires them by hand; there is no DI framework.

The dependency rule is enforced with ESLint `no-restricted-imports` per layer (`eslint.config.js`).
We chose this over eslint-plugin-boundaries because it needs no extra plugin and its config is
readable at a glance.

## Consequences

Use cases are tested with in-memory adapters in milliseconds, and HTTP tests run the real app on the
same fakes. The cost is some ceremony (ports, mappers) for simple features.
