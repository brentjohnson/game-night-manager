# 0003. Spec-first OpenAPI 3.1

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

The API must serve the web app and future clients, and the project is meant to teach good API design.

## Decision

The hand-written OpenAPI 3.1 spec in `packages/api-spec/openapi/` is the source of truth.

- **Redocly CLI** lints (with custom rules: camelCase properties and operationIds, Problem Details on
  4xx) and bundles it into `dist/openapi.yaml`.
- **openapi-typescript** generates `src/schema.d.ts`.
- **fastify-openapi-glue** registers routes and request validation straight from the bundled spec;
  handlers are bound by `operationId` and typed from the generated types. A `satisfies
  ServiceHandlers` check fails compilation if an operation has no handler.
- **openapi-fetch** gives clients a fully typed fetch wrapper.
- Tests validate every response body against the spec (`test/support/spec.ts`).

Generated files are committed; CI fails if they are stale.

## Consequences

API changes start as spec changes, which forces design thinking first. Some Fastify features need
care to express in OpenAPI (e.g. `application/merge-patch+json` needs a content-type parser).
