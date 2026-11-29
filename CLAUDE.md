# CLAUDE.md

Game Night Manager: pnpm monorepo, TypeScript, spec-first OpenAPI. Read `docs/architecture.md`
for the design and `docs/feature-design.md` for product rules (business rules are numbered BR-n).

## Commands

- `pnpm spec:build`: after any change under `packages/api-spec/openapi/` (regenerates committed files)
- `pnpm db:generate`: after any change to `apps/api/src/infrastructure/db/schema.ts`
- `pnpm lint && pnpm typecheck && pnpm test`: run before calling work done
- `pnpm test:int`: needs Docker, or Podman with `DOCKER_HOST` set (see README)

## Rules

- The OpenAPI spec is the source of truth. Change the spec first, never hand-edit
  `packages/api-spec/dist/` or `src/schema.d.ts`.
- API layers: `domain` → nothing; `application` → `domain` + its own ports; `infrastructure` and
  `http` → inward only. ESLint enforces this; don't disable the rule.
- Errors: throw domain/application errors with a stable `code`; `http/problem.ts` maps them to
  RFC 9457 responses. Add new codes to tests.
- Every HTTP test checks responses with `expectMatchesSpec`.
- ESM with `.js` import suffixes in `apps/api` (NodeNext). Web uses bundler resolution.
- TypeScript is pinned to 5.9.x (typescript-eslint/openapi-typescript don't support 6+ yet).
- Container images use fully qualified names (`docker.io/library/...`) for Podman compatibility.
