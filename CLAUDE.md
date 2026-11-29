# CLAUDE.md

Game Night Manager: pnpm monorepo, TypeScript, spec-first OpenAPI. Read `docs/architecture.md`
for the design and `docs/feature-design.md` for product rules (business rules are numbered BR-n).

## Commands

- `pnpm spec:build`: after any change under `packages/api-spec/openapi/` (regenerates committed files)
- `pnpm db:generate`: after any change to `apps/api/src/infrastructure/db/schema.ts`
- `pnpm lint && pnpm typecheck && pnpm test`: run before calling work done
- `pnpm test:int`: needs Docker, or Podman with `DOCKER_HOST` set (see README)

## Rules

- Work directly on `main` unless told otherwise: no feature branches.
- The OpenAPI spec is the source of truth. Change the spec first, never hand-edit
  `packages/api-spec/dist/` or `src/schema.d.ts`.
- API layers: `domain` → nothing; `application` → `domain` + its own ports; `infrastructure` and
  `http` → inward only. ESLint enforces this; don't disable the rule.
- Errors: throw domain/application errors with a stable `code`; `http/problem.ts` maps them to
  RFC 9457 responses. Add new codes to tests.
- Every HTTP test checks responses with `expectMatchesSpec`.
- ESM with `.js` import suffixes in `apps/api` (NodeNext). Web uses bundler resolution.
- Toolchain: Node 26 LTS, pnpm 12, TypeScript 6.0.x (not 7: typescript-eslint supports <6.1). See ADR 0012.
- pnpm 12 blocks packages published in the last 24h and unreviewed install scripts. New install
  scripts must be decided in `allowBuilds` in `pnpm-workspace.yaml`; don't disable the policies.
- Container images use fully qualified names (`docker.io/library/...`) for Podman compatibility.
