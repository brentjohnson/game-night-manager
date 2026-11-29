# Game Night Manager — Architecture

| | |
|---|---|
| **Status** | Draft v0.1 |
| **Last updated** | 2026-11-26 |
| **Companion doc** | [Feature & Product Design](./feature-design.md) |

---

## 1. Overview & Drivers

Game Night Manager is a web application backed by a **spec-first REST API**. The web SPA is the first client. The API is designed so that mobile apps, bots or CLIs can use it later without change.

### 1.1 Architectural drivers

| Driver | Consequence |
|---|---|
| Learning project: "do it properly" | Spec-first OpenAPI, layered (clean/hexagonal) architecture, ADRs, automated tests, CI, containers. |
| Tiny scale (tens of MAU) | One API process, one worker, one Postgres. No Redis, no microservices, no Kubernetes. |
| Self-hosted on Docker | Everything runs in Docker Compose. Stateless app containers plus one stateful DB volume. |
| Third-party auth (Auth0) | No passwords stored locally. The API validates Auth0-issued JWTs. |
| BGG is slow, rate-limited and XML-based | BGG calls happen in background jobs behind an anti-corruption layer, with metadata cached locally. |
| Future clients | Versioned API, generated typed clients, no web-only assumptions in the API (no cookie sessions, no server-rendered HTML). |

### 1.2 Technology summary

| Concern | Choice | Notes |
|---|---|---|
| Language | **TypeScript 6.0** (Node.js 26 LTS) | One language across API, worker, web and generated client. TypeScript 7 waits on typescript-eslint support (ADR 0012). |
| Monorepo | **pnpm workspaces** (+ Turborepo optional) | Shared spec, generated types and lint config. |
| API contract | **OpenAPI 3.1** (hand-written YAML, split into files) | Source of truth. Linted and bundled with **Redocly CLI**. |
| HTTP framework | **Fastify 5** + **fastify-openapi-glue** | Routes and request validation come from the spec. Handlers are bound by `operationId`. |
| Spec → TS types | **openapi-typescript** | Generated types for server handlers and client. |
| Web API client | **openapi-fetch** | Tiny, fully typed fetch client driven by the generated types. |
| Database | **PostgreSQL 18** | Relational data with clear constraints. |
| DB access | **Drizzle ORM** + drizzle-kit migrations | Schema in TypeScript, SQL-like queries, versioned SQL migrations. Used only inside infrastructure. |
| Background jobs | **pg-boss** | Postgres-backed queue with cron. No extra infrastructure. |
| Auth | **Auth0** (free tier) | Universal Login, social connections, email/password with reset. Auth Code + PKCE for the SPA. |
| JWT validation | **jose** | JWKS fetch and cache, RS256 verification. |
| XML parsing (BGG) | **fast-xml-parser** | |
| Web frontend | **React 19 + Vite**, **TanStack Query**, **React Router**, **@auth0/auth0-react**, **Mantine** UI | Mobile-first SPA. |
| Logging | **pino** (Fastify default) | JSON logs with request IDs. |
| Testing | **Vitest**, **Testcontainers**, **Playwright**, **Prism** (mock server) | See §12. |
| Reverse proxy / TLS | **Caddy** | Automatic HTTPS. Serves the SPA and proxies `/api`. |
| CI | **GitHub Actions** → images on **GHCR** | See §13. |

Each significant choice gets an ADR in `docs/adr/` (§15).

---

## 2. System Context

```mermaid
flowchart LR
    user([Player / Host<br/>browser or future app])
    subgraph host[Self-hosted Docker host]
        caddy[Caddy<br/>TLS + static SPA + reverse proxy]
        api[API service<br/>Fastify]
        worker[Worker<br/>pg-boss jobs]
        db[(PostgreSQL)]
        backup[Backup job<br/>pg_dump]
    end
    auth0[[Auth0<br/>Universal Login, JWKS]]
    bgg[[BoardGameGeek<br/>XML API2]]
    email[[Email provider<br/>future]]

    user -- HTTPS --> caddy
    user -- OIDC login --> auth0
    caddy -- /api/* --> api
    api --> db
    worker --> db
    api -. JWKS .-> auth0
    worker -- rate-limited --> bgg
    api -- catalog search fallback --> bgg
    worker -. future .-> email
    backup --> db
```

---

## 3. Repository Layout

```
game-night-manager/
├── apps/
│   ├── api/                      # API + worker (one image, two entrypoints)
│   │   ├── src/
│   │   │   ├── domain/           # Pure business logic. No framework or DB imports.
│   │   │   ├── application/      # Use cases, ports (interfaces), authorization policies
│   │   │   ├── infrastructure/   # Drizzle repos, BGG client, Auth0/JWKS, pg-boss, clock, ids
│   │   │   ├── http/             # Fastify app, openapi-glue handlers, error mapping, auth hook
│   │   │   ├── worker/           # Job handlers & cron registrations
│   │   │   ├── config.ts         # zod-validated env config
│   │   │   ├── container.ts      # Composition root (manual DI)
│   │   │   ├── main.ts           # API entrypoint
│   │   │   └── worker.ts         # Worker entrypoint
│   │   ├── drizzle/              # Generated SQL migrations
│   │   └── test/
│   └── web/                      # React SPA
│       └── src/
│           ├── api/              # openapi-fetch client instance + TanStack Query hooks
│           ├── features/         # groups/, events/, games/, plays/, dashboard/, profile/
│           ├── components/
│           └── routes/
├── packages/
│   ├── api-spec/
│   │   ├── openapi/              # Hand-written, split spec
│   │   │   ├── openapi.yaml      # Root: info, servers, security, $ref paths
│   │   │   ├── paths/            # One file per resource
│   │   │   └── components/       # schemas/, parameters/, responses/
│   │   ├── dist/openapi.yaml     # Bundled single file (generated, committed)
│   │   ├── src/schema.d.ts       # openapi-typescript output (generated, committed)
│   │   └── redocly.yaml          # Lint rules
│   ├── api-client/               # Thin typed client factory re-exported for all TS clients
│   └── config/                   # Shared tsconfig, eslint, prettier
├── deploy/
│   ├── docker-compose.yml
│   ├── docker-compose.dev.yml
│   ├── Caddyfile
│   └── backup/
├── docs/
│   ├── feature-design.md
│   ├── architecture.md
│   └── adr/
└── .github/workflows/
```

Generated artifacts (`dist/openapi.yaml`, `schema.d.ts`) are committed so diffs show up in review. CI fails if they're stale.

---

## 4. API Design (Spec-First)

### 4.1 Workflow

```mermaid
flowchart LR
    A[Edit openapi/*.yaml] --> B[redocly lint]
    B --> C[redocly bundle → dist/openapi.yaml]
    C --> D[openapi-typescript → schema.d.ts]
    D --> E[API handlers typed by operationId]
    D --> F[openapi-fetch client in web / future clients]
    C --> G[fastify-openapi-glue: routing + request validation]
    C --> H[Prism mock server for frontend work]
    C --> I[Redoc / Scalar docs at /api/docs]
```

1. Design changes in the spec first and review the PR as an API change.
2. Run `pnpm spec:build` to lint, bundle and generate types.
3. The TypeScript compiler then flags missing or incorrect handlers and client calls.
4. Request bodies, params and query strings are validated by Fastify/AJV from the spec. Responses are validated against the spec **in tests** (§12).

### 4.2 Conventions

| Topic | Convention |
|---|---|
| Base path | `/api/v1`. A breaking change means `/api/v2`, with both served during migration. |
| Style | Resource-oriented REST. Plural nouns. Sub-resources for ownership (`/groups/{groupId}/events`). Actions as sub-resources where state transitions aren't plain CRUD (`POST /events/{id}/confirm-date`). |
| Field naming | `camelCase` JSON. |
| IDs | UUIDv7 strings (time-sortable). Never expose DB sequence numbers. |
| Timestamps | RFC 3339 in UTC (`2026-12-05T01:00:00Z`). Events also carry an IANA `timeZone`. |
| Pagination | Cursor-based: `?limit=25&cursor=…` → `{ "items": [...], "nextCursor": "…" \| null }`. Small bounded sub-collections of one resource (a group's members, invites, join links) return `{ "items": [...] }` without a cursor. |
| Errors | **RFC 9457** `application/problem+json` with extra `code` (machine-readable, e.g. `GROUP_NOT_FOUND`, `VOTING_CLOSED`) and `errors[]` for validation details. |
| Partial updates | `PATCH` with JSON Merge Patch semantics (`application/merge-patch+json`). |
| Concurrency | `ETag` + `If-Match` on event and group updates. Mismatch returns `412`. (Good practice and good learning; low cost.) An event's ETag tracks host edits only: invitees' availability and RSVPs don't change it, so answering a poll never invalidates the host's edit form. |
| Auth | `Authorization: Bearer <Auth0 access token>` on every endpoint except `/health*`. |
| Not found vs forbidden | Resources in groups you're not a member of return **404** (don't leak existence). A member lacking a role gets **403**. |
| Async operations | Long-running BGG work returns `202 Accepted` with a job resource (`/me/bgg/sync-jobs/{id}`) to poll. |
| Rate limiting | `@fastify/rate-limit` per user, checked after authentication (`RATE_LIMITED`, `429` with `Retry-After`). 300 requests/min across the API, plus a separate 10/min bucket for guessable lookups (join links and codes, user lookup). In-memory counters suit the single API instance; several instances would need a shared store. Configurable via `RATE_LIMIT_PER_MINUTE` and `RATE_LIMIT_LOOKUPS_PER_MINUTE`. |
| Docs | Bundled spec served at `/api/v1/openapi.yaml`. Interactive docs (Scalar) at `/api/docs`. |

### 4.3 Endpoint inventory (v1, initial)

**Me & profile**

| Method | Path | Purpose |
|---|---|---|
| GET | `/me` | Current user (provisions on first call) |
| PATCH | `/me` | Update username, display name, time zone, BGG username, BGG import preferences |
| GET | `/me/dashboard` | Aggregated home view: needs-response items, upcoming events, groups, recent results (latest 5 plays), unread count (see §4.4) |
| GET | `/me/notifications` | Paginated notifications |
| POST | `/me/notifications/mark-read` | Mark some or all as read |
| GET | `/me/group-invites` | Pending group invites |
| POST | `/me/group-invites/{inviteId}/accept` · `/decline` | Respond to an invite |
| POST | `/me/bgg/sync-jobs` | Start a BGG collection (and optional Top/Hot) import → `202`, or `429` when the daily limit is reached |
| GET | `/me/bgg/sync-jobs/{jobId}` | Poll import status |
| DELETE | `/me` | Delete account (P1) |

**Users, games & lists**

| Method | Path | Purpose |
|---|---|---|
| GET | `/users/lookup?username=` / `?email=` | Exact-match lookup for inviting (returns minimal public profile) |
| GET | `/users/{userId}` | Public profile (only if you share a group) |
| GET | `/users/{userId}/collection` | Collection (shared-group visibility) |
| GET / PUT | `/users/{userId}/lists/top10` | Get, or replace the whole ordered list (PUT only for self) |
| GET / PUT | `/users/{userId}/lists/want-to-play` | Same |
| POST / DELETE | `/me/collection/{gameId}` | Manually add or remove a game |
| GET | `/games?query=` | Catalog search (local catalog, BGG fallback on a miss). Custom games show only to people sharing a group with their creator. |
| GET | `/games/{gameId}` | Game details |
| POST | `/games` | Create a custom (non-BGG) game. Pulled into Phase 1 so games can be chosen before BGG access (ADR 0008). |

**Groups**

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/groups` | My groups / create group |
| GET / PATCH / DELETE | `/groups/{groupId}` | Details / edit / delete |
| POST | `/groups/{groupId}/transfer-ownership` | Owner only |
| GET | `/groups/{groupId}/members` | Members and roles |
| PATCH / DELETE | `/groups/{groupId}/members/{userId}` | Change role / remove (or leave, if self) |
| GET / POST | `/groups/{groupId}/invites` | List / create direct invites |
| DELETE | `/groups/{groupId}/invites/{inviteId}` | Revoke invite |
| GET / POST | `/groups/{groupId}/join-links` | List / create join links |
| DELETE | `/groups/{groupId}/join-links/{linkId}` | Revoke |
| GET | `/join/{token}` | Preview group for a token (name, member count) |
| POST | `/join/{token}` | Join via link or code |
| GET | `/groups/{groupId}/library?eventId=&players=&maxPlaytime=` | Combined library with signals |
| GET | `/groups/{groupId}/stats` | Group stats (P1) |

**Events**

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/groups/{groupId}/events` | List (filter by status) / create |
| GET / PATCH / DELETE | `/events/{eventId}` | Details / edit / delete draft |
| POST | `/events/{eventId}/publish` | Draft → DatePolling or Scheduled |
| POST | `/events/{eventId}/cancel` | Cancel |
| POST | `/events/{eventId}/complete` | Mark complete |
| PUT | `/events/{eventId}/invitees` | Replace invitee set |
| POST / DELETE | `/events/{eventId}/date-options[/{optionId}]` | Manage date options |
| PUT | `/events/{eventId}/availability` | Caller's availability for all options in one call |
| GET | `/events/{eventId}/availability` | Tally matrix |
| POST | `/events/{eventId}/confirm-date` | Host picks the final date option |
| PUT | `/events/{eventId}/rsvp` | Caller's RSVP |
| POST | `/events/{eventId}/candidates` | Add a candidate (host shortlist; invitee suggestions in Phase 2). Candidates are listed in the event's `gameSelection`. |
| DELETE | `/events/{eventId}/candidates/{candidateId}` | Remove (suggester or host) |
| POST | `/events/{eventId}/game-selection/open-voting` · `/close-voting` | Lifecycle transitions |
| PUT | `/events/{eventId}/ballot` | Caller's ballot (shape depends on vote method; `oneOf` discriminated by `method`) |
| GET | `/events/{eventId}/results` | Vote tally (hidden until closed unless live results are enabled) |
| PUT | `/events/{eventId}/selected-games` | Host confirms winning game(s) |

**Plays**

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/groups/{groupId}/plays` | List (filter by game, event, date) / log a play |
| GET / PATCH / DELETE | `/plays/{playId}` | Details / edit / delete |
| POST | `/plays/{playId}/bgg-sync` | Experimental BGG push for caller (P2) |

**Ops**: `GET /health` (liveness), `GET /health/ready` (DB reachable, migrations current). Both are unauthenticated and not under `/v1`.

### 4.4 Why a `/me/dashboard` endpoint?

The dashboard needs data from groups, events, invites and votes. Rather than have every client make 5+ calls and recompute "needs response" logic, the API exposes one read-optimized endpoint backed by a dedicated query (§5.4). This keeps business rules on the server, which is important when several clients exist, while the resource endpoints stay pure.

---

## 5. Backend Architecture

### 5.1 Layers (clean / hexagonal)

```mermaid
flowchart TB
    subgraph http[http — driving adapter]
        H[openapi-glue handlers<br/>auth hook, error mapper, DTO ⇄ command]
    end
    subgraph worker[worker — driving adapter]
        W[pg-boss job handlers, cron]
    end
    subgraph app[application]
        UC[Use cases<br/>CreateEvent, ConfirmDate, CastBallot, ImportBggCollection...]
        P[Ports: repositories, BggGateway, JobQueue, Notifier, Clock, IdGen, UnitOfWork]
        AZ[Authorization policies]
        Q[Query services: Dashboard, Library, Stats]
    end
    subgraph domain[domain]
        E[Entities & aggregates: Group, Event, Play, UserLists]
        VO[Value objects: Availability, Ballot, Score, TimeZone]
        DS[Domain services: VoteTally strategies, DatePollTally, LibraryScoring]
        DE[Domain events]
    end
    subgraph infra[infrastructure — driven adapters]
        R[Drizzle repositories + UnitOfWork]
        B[BGG XML client + rate limiter]
        J[pg-boss JobQueue]
        N[InApp notifier, future Email notifier]
        A[Auth0 JWKS verifier]
    end
    H --> UC
    W --> UC
    UC --> AZ
    UC --> domain
    UC --> P
    Q --> P
    R -. implements .-> P
    B -. implements .-> P
    J -. implements .-> P
    N -. implements .-> P
```

**Dependency rule:** arrows point inward only. `domain` imports nothing outside itself. `application` imports `domain`. `infrastructure` and `http` import `application` and `domain`. This is enforced in CI with per-layer ESLint `no-restricted-imports` rules (`eslint.config.js`, ADR 0004).

### 5.2 Domain model (aggregates)

| Aggregate | Root & contents | Key invariants |
|---|---|---|
| **User** | User, identities, profile, BGG link, preferences | Unique username. At least one identity. |
| **UserLists** | Top 10 entries, Want to Play entries, collection entries | Top 10 ≤ 10 with contiguous ranks. No duplicate games per list. |
| **Group** | Group, memberships | Exactly one owner. Ownership moves only by transfer. Optimistic `version` (the ETag) serializes concurrent changes. |
| **GroupInvite** | One direct invite | Only pending invites change. One pending invite per user and group. |
| **JoinLink** | One join link | Hashed secrets. Expired, revoked or used-up links are rejected (BR-8). `use_count` is incremented under a row lock. |
| **Event** | Event, invitees, date options, availability, RSVPs, game selection (candidates, ballots, selected games) | State machine transitions (feature doc §4.5.2, §4.6.4). Invitees ⊆ group members (checked in the use case through the Group repo). One ballot per voter. Ballot shape matches vote method. |
| **Play** | Play, participants | 1–30 participants, each a member or a named guest, no duplicates. Not in the future. Winners are ticked, not derived (ties and "no winner" happen). Co-op plays (Phase 3) have a group result. |
| **Game** | Catalog entry (BGG or custom) | Read-mostly reference data. |

Invites and join links started inside Group but were split out: their invariants don't involve memberships, and keeping them separate means a group command doesn't load the group's whole invite history. Use cases check group roles before touching them.

Event is the largest aggregate. At this scale, loading the whole event with its children per command is fine and keeps invariants simple. Revisit if events ever grow large.

Every event command locks the event row (`SELECT … FOR UPDATE`) for its transaction, so concurrent poll answers serialize instead of overwriting each other. Host commands save the whole aggregate and bump `version`; invitee commands (availability, RSVP) save only that invitee's rows and leave `version` alone. When a member leaves a group (BR-5), open events they host are cancelled and they are dropped from the rest. Availability deadlines are shown but not enforced yet; the host closes the poll by confirming a date.

Game selection is a `GameSelection` object inside the Event aggregate, with its own status: `not_started` → `voting` → `voting_closed` → `decided` (a `fixed` pick goes straight to `decided`). Publishing opens the vote when the shortlist has 2+ games. Results are hidden from everyone, host included, until voting closes, unless the host turns on live results. Ballots are invitee responses like availability: saved per voter, no version bump.

**Vote tallying** uses the strategy pattern:

```ts
interface VoteTallyStrategy<B extends Ballot> {
  method: VoteMethod;                    // 'approval' | 'ranked' | 'scored'
  validate(ballot: B, candidates: CandidateId[]): Result<void, DomainError>;
  tally(ballots: B[], candidates: CandidateId[]): TallyResult; // ordered, with ties flagged
}
```

These are pure functions and easy to unit test exhaustively. Adding instant-runoff later means adding one strategy class.

### 5.3 Use case anatomy

```ts
// application/events/confirm-date.ts
export class ConfirmDate {
  constructor(private deps: {
    uow: UnitOfWork; events: EventRepository; notifier: Notifier; clock: Clock;
  }) {}

  async execute(actor: Actor, cmd: { eventId: EventId; dateOptionId: DateOptionId; ifMatch?: string }) {
    return this.deps.uow.run(async (tx) => {
      const event = await this.deps.events.get(tx, cmd.eventId);   // NotFound if missing
      assertCanManageEvent(actor, event);                           // policy → Forbidden / NotFound
      event.confirmDate(cmd.dateOptionId, this.deps.clock.now());   // domain enforces state machine
      await this.deps.events.save(tx, event, cmd.ifMatch);          // optimistic concurrency
      await this.deps.notifier.publish(tx, event.pullDomainEvents()); // same transaction
      return toEventView(event);
    });
  }
}
```

- **Actor** = `{ userId, ... }`, resolved by the HTTP auth hook (§6).
- Errors are typed (`NotFoundError`, `ForbiddenError`, `ConflictError`, `ValidationError`, `PreconditionFailedError`, `DomainRuleError(code)`) and mapped to Problem Details in one place, `http/error-mapper.ts`.
- **Composition root:** `container.ts` wires concrete adapters into use cases by hand. There is no DI framework. This keeps wiring explicit, which is useful for learning.

### 5.4 Read side (queries)

Writes go through aggregates. Read-heavy views (dashboard, combined library, stats, tallies) use **query services** that run SQL directly through Drizzle and return view DTOs. They don't hydrate aggregates. This is a lightweight CQRS split without separate stores.

"Needs response" (dashboard) is computed by one SQL query per category, unioned:

- pending `group_invites` for user
- invitee of event in `date_polling` with fewer `availability` rows than the event has date options
- invitee of event whose game selection is `suggesting` (no suggestion from the user, shown as soft/optional) or `voting` (no ballot)
- invitee of `scheduled` event with `rsvp = 'pending'`

### 5.5 Authorization

- **Authentication** (who you are) is Auth0. **Authorization** (what you may do) lives entirely in the app's `application/authz` policies. Auth0 RBAC is not used, because permissions depend on group membership, which is app data.
- Policies are plain functions: `assertGroupRole(actor, membership, ['owner','admin'])`, `assertCanManageEvent(actor, event, membership)`, `assertSharesGroup(actorId, targetUserId)`.
- Every use case and query service applies a policy. Integration tests include a **permission matrix suite** that runs the role table from feature doc §4.4.2 against the HTTP API.

---

## 6. Authentication (Auth0)

### 6.1 Auth0 tenant setup

| Item | Setting |
|---|---|
| Application | **Single Page Application** (Auth Code + PKCE, refresh token rotation, refresh tokens in memory or local storage per SDK default) |
| API | Identifier/audience e.g. `https://gamenight.example.com/api`, RS256, access token lifetime ~1h |
| Connections | Username-Password-Authentication (email verification on, password reset on), Google, Apple, Microsoft, GitHub, Discord (enable as desired) |
| Post-login Action | Adds namespaced claims to the **access token**: `https://gamenight/email`, `email_verified`, `name`, `picture`. By default access tokens carry only `sub`. |
| Account linking | Post-login Action (or Auth0's account-linking extension) that links identities with the same **verified** email. Prevents duplicate local users for the same person across social providers. |
| Environments | Separate Auth0 tenants (or at least separate applications) for `dev` and `prod`. |

### 6.2 Request flow

```mermaid
sequenceDiagram
    participant B as Browser (SPA)
    participant A0 as Auth0
    participant C as Caddy
    participant API as API
    participant DB as Postgres
    B->>A0: loginWithRedirect (PKCE)
    A0-->>B: code → tokens (access token for API audience)
    B->>C: GET /api/v1/me  (Bearer token)
    C->>API: proxy
    API->>API: verify JWT (jose, cached JWKS): sig, iss, aud, exp
    API->>DB: find user_identities by (provider_sub)
    alt first time
        API->>DB: insert user + identity (from token claims)
    end
    API-->>B: 200 user (needsOnboarding: true if no username yet)
```

- `user_identities` maps one local user to one or more Auth0 `sub` values. This supports account linking and avoids keying the users table directly on `sub`.
- Email from token claims is stored only if `email_verified = true`. Exact-email invite lookup only matches verified emails.
- **Future clients:** a mobile app uses Auth0's native SDK (Auth Code + PKCE with a custom scheme) against the same API audience. No API change is needed.
- **Tests and local e2e:** with `AUTH_TEST_SECRET` set, the API additionally trusts HS256 tokens from a local test issuer, so Playwright and HTTP tests can mint tokens. A startup guard refuses to boot with this enabled when `NODE_ENV=production`.

---

## 7. Data Model

```mermaid
erDiagram
    users ||--|{ user_identities : has
    users ||--o{ group_members : ""
    groups ||--|{ group_members : ""
    groups ||--o{ group_invites : ""
    groups ||--o{ group_join_links : ""
    users ||--o{ collection_entries : owns
    users ||--o{ list_entries : ""
    games ||--o{ collection_entries : ""
    games ||--o{ list_entries : ""
    groups ||--o{ events : ""
    events ||--|{ event_invitees : ""
    events ||--o{ event_date_options : ""
    event_date_options ||--o{ availability_responses : ""
    events ||--o{ event_candidates : ""
    events ||--o{ ballots : ""
    ballots ||--o{ ballot_entries : ""
    event_candidates ||--o{ ballot_entries : ""
    events ||--o{ event_selected_games : ""
    groups ||--o{ plays : ""
    events |o--o{ plays : ""
    games ||--o{ plays : ""
    plays ||--|{ play_participants : ""
    users ||--o{ notifications : ""
    users ||--o{ bgg_sync_jobs : ""
```

### 7.1 Tables (key columns)

| Table | Key columns |
|---|---|
| `users` | `id` uuid PK, `username` citext unique null (null until onboarding), `display_name`, `email` citext null, `email_verified`, `avatar_url`, `time_zone`, `bgg_username` null, `bgg_import_prefs` jsonb, `created_at`, `deleted_at`. Index on `email` (exact-match invite lookup). |
| `user_identities` | `id`, `user_id` FK, `provider_sub` unique (e.g. `google-oauth2\|123`), `created_at` |
| `groups` | `id`, `name`, `description`, `created_at`, `updated_at`, `archived_at`, `version` int (ETag). The owner is the `owner` row in `group_members` (no `owner_id` copy to keep in sync). |
| `group_members` | PK(`group_id`,`user_id`), `role` enum(`owner`,`admin`,`member`), `joined_at`. Partial unique index on (`group_id`) where role = owner (BR-7). |
| `group_invites` | `id`, `group_id`, `invitee_id`, `invited_by_id`, `status` enum(`pending`,`accepted`,`declined`,`revoked`), `created_at`, `responded_at`. Partial unique index on (`group_id`,`invitee_id`) where pending. |
| `group_join_links` | `id`, `group_id`, `token_hash` (SHA-256) unique, `code_hash` (SHA-256 of the normalized short code) unique, `created_by_id`, `created_at`, `expires_at`, `max_uses`, `use_count`, `revoked_at`. Both secrets are hashed (BR-8), so the link and code are shown only when created. |
| `games` | `id`, `bgg_id` int unique null, `name`, `year`, `min_players`, `max_players`, `min_playtime`, `max_playtime`, `weight` real, `thumbnail_url`, `image_url`, `is_custom`, `created_by_id` null (FK, set null), `metadata_refreshed_at`, `created_at` |
| `collection_entries` | PK(`user_id`,`game_id`), `source` enum(`bgg`,`manual`), `bgg_status` jsonb, `added_at` |
| `list_entries` | PK(`user_id`,`list_type`,`game_id`), `list_type` enum(`top10`,`want_to_play`), `rank` smallint null. Unique(`user_id`,`list_type`,`rank`) where rank is not null. |
| `events` | `id`, `group_id`, `host_id`, `title`, `description`, `location`, `time_zone`, `status` enum(`draft`,`date_polling`,`scheduled`,`completed`,`cancelled`), `availability_deadline`, `confirmed_date_option_id` null, `game_mode` enum, `vote_method` enum null, `game_selection_status` enum(`not_started`,`voting`,`voting_closed`,`decided`; `suggesting` in Phase 2), `suggestions_deadline` (Phase 2), `voting_deadline`, `live_results` bool, `version` int (ETag), timestamps. Index on (`group_id`,`status`). `confirmed_date_option_id` has no FK (the options are rewritten on host saves); the aggregate keeps it valid. |
| `event_invitees` | PK(`event_id`,`user_id`), `rsvp` enum(`pending`,`going`,`maybe`,`declined`), `rsvp_at` |
| `event_date_options` | `id`, `event_id`, `starts_at` timestamptz, `ends_at` null |
| `availability_responses` | PK(`date_option_id`,`user_id`), `event_id` FK (indexed, for loading an event's answers in one query), `availability` enum(`yes`,`if_needed`,`no`), `updated_at` |
| `event_candidates` | `id`, `event_id`, `game_id`, `added_by_id`, `created_at`. Unique(`event_id`,`game_id`). |
| `ballots` | PK(`event_id`,`user_id`) (BR-10), `method`, `updated_at`. A ballot can have no entries (an approval vote for nothing). |
| `ballot_entries` | PK(`event_id`,`user_id`,`candidate_id`), FK (`event_id`,`user_id`) → `ballots` and `candidate_id` → `event_candidates`, both cascading. `value` smallint (approval=1, ranked=position, scored=0–5) |
| `event_selected_games` | PK(`event_id`,`game_id`), `position` |
| `plays` | `id`, `group_id`, `event_id` null (set null), `game_id` (restrict), `played_at`, `duration_minutes`, `notes`, `recorded_by_id` null, `created_at`, `updated_at`, `version` (ETag). Index on (`group_id`, `played_at` desc, `id` desc) for keyset paging. Phase 3 adds `is_coop`, `coop_result`. |
| `play_participants` | PK(`play_id`,`seat`), `seat` = display order, `user_id` null (restrict: account deletion turns the row into a "Former member" guest first), `guest_name` null (check: exactly one set), `score` numeric null, `position` null, `is_winner`. Unique(`play_id`,`user_id`). Phase 3 adds `team`, `is_new_player`. |
| `play_bgg_syncs` | PK(`play_id`,`user_id`), `status`, `bgg_play_id`, `last_error`, `updated_at` (P2) |
| `bgg_sync_jobs` | `id`, `user_id`, `kind`, `trigger` enum(`username_set`,`manual`), `status` enum(`queued`,`running`,`succeeded`,`failed`), `error_kind` enum(`upstream`,`user`) null, `stats` jsonb, `error`, timestamps. Index (`user_id`,`created_at`) for the daily-limit count. |
| `notifications` | `id`, `user_id`, `type`, `payload` jsonb, `read_at`, `created_at`. Index (`user_id`,`read_at`,`created_at desc`). |
| `outbox` | `id`, `event_type`, `payload` jsonb, `created_at`, `processed_at` (for future external channels, §9) |

pg-boss manages its own tables in a `pgboss` schema.

### 7.2 Migrations

- Drizzle schema in `infrastructure/db/schema.ts`. `drizzle-kit generate` produces SQL migrations that are committed and reviewed.
- Migrations run as a **one-shot Compose service** (`api migrate`) before `api` and `worker` start. They are never run implicitly on app boot.

---

## 8. BoardGameGeek Integration

### 8.1 Anti-corruption layer

`application/ports/bgg-gateway.ts` defines what the app needs, using domain types:

```ts
interface BggGateway {
  fetchCollection(username: string): Promise<BggCollectionItem[]>;   // handles 202 retry internally
  fetchThings(bggIds: number[]): Promise<BggThing[]>;                // batches of ≤20
  search(query: string): Promise<BggSearchHit[]>;
  fetchUserLists(username: string): Promise<{ top: number[]; hot: number[] }>; // /user?top=1&hot=1
}
```

`infrastructure/bgg/` implements it with XML API2 (`/collection`, `/thing`, `/search`, `/user`). Nothing outside this folder knows BGG speaks XML.

### 8.2 Access, rate limiting & resilience

- **Registration and token:** BGG now requires registered applications to send an access token with XML API calls. The token is stored as a secret (`BGG_API_TOKEN`). Confirm current terms and limits during Phase 0 (feature doc open question 1).
- **Process-wide limiter:** all BGG calls go through one limiter (e.g. `p-queue` with concurrency 1 and a minimum interval of ~2–5 s, configurable), which spaces requests apart.
- **Collection `202` handling:** BGG returns `202 Accepted` while it builds the collection. Retry with backoff (e.g. 2 s, 4 s, 8 s … capped, max ~2 min).
- **429/5xx:** exponential backoff with jitter. pg-boss retries the job (limited retries) on failure.
- **No scheduled BGG calls:** BGG is only called as part of a user-initiated import or a catalog search miss. There are no cron jobs that touch BGG.
- **Caching:** game metadata is upserted into `games`. Entries older than 30 days are refreshed only when a user-initiated import encounters them. Search hits the local `games` table first and calls BGG only on a miss, capped by the limiter (a `pg_trgm` index can be added when the catalog grows).
- **Search miss (Phase 1):** a miss is a query of 3+ characters with fewer than `limit` local results and no exact name match. The API calls `/search`, ranks hits like local search, fetches `/thing` details in one call for the top hits not yet cached, upserts them, and returns local and BGG results together. Search results are reused per query for an hour (in process). The limiter (`BGG_MIN_INTERVAL_MS`, default 2.5 s) refuses rather than queues once 3 requests are waiting, and any BGG failure falls back to the local results. This runs in the API process; until the worker hosts BGG calls, each API instance has its own limiter.
- **Development without a token:** `pnpm bgg:fake` (`apps/api/dev/fake-bgg/`) serves `/search` and `/thing` in BGG's XML shape from a fixed catalog with real BGG IDs; tests use it to exercise the real adapter over HTTP. Parsing is also tested against recorded-style fixtures in `apps/api/test/fixtures/bgg/`.

### 8.3 Collection import job

```mermaid
sequenceDiagram
    participant U as User (SPA)
    participant API
    participant Q as pg-boss
    participant W as Worker
    participant BGG
    participant DB
    U->>API: POST /me/bgg/sync-jobs
    API->>DB: insert bgg_sync_jobs(queued)
    API->>Q: send bgg.importCollection {jobId}
    API-->>U: 202 {jobId}
    W->>Q: fetch job
    W->>DB: status=running
    W->>BGG: /collection?username=…&own=1 (retry on 202)
    W->>DB: diff & upsert collection_entries (source=bgg)
    W->>BGG: /thing?id=… for unknown or stale games (batches of 20)
    W->>DB: upsert games
    opt user import prefs set
        W->>BGG: /user?name=…&top=1&hot=1
        W->>DB: apply to list_entries per prefs
    end
    W->>DB: status=succeeded, stats; insert notification
    U->>API: GET /me/bgg/sync-jobs/{jobId} (poll, or see notification)
```

Use a pg-boss **singleton key per user** so a user can't queue overlapping imports.

**Import triggers and daily limit** (feature doc BR-12):

- Imports are enqueued only by `POST /me/bgg/sync-jobs` (manual), or by `PATCH /me` when `bggUsername` is added or changed. Both go through the same `StartBggImport` use case.
- `StartBggImport` counts the user's `bgg_sync_jobs` created in the last 24 hours, excluding rows with `status = 'failed'` and `error_kind = 'upstream'` (BGG or server errors). If the count is at least `BGG_IMPORT_DAILY_LIMIT` (config, default 3), it fails with `429` (`code: BGG_IMPORT_LIMIT_REACHED`) and a `Retry-After` set to when the oldest counted job leaves the window.
- If the limit is hit on a username change, `PATCH /me` still saves the username and returns `200` with `bggImport: { started: false, nextAvailableAt }`.
- To avoid a race between two simultaneous requests, the count and insert run in one transaction with `SELECT … FOR UPDATE` on the user row.
- `GET /me` exposes `bggImportQuota: { limit, remaining, nextAvailableAt }` so clients can disable the button.

### 8.4 Play sync to BGG (experimental, P2)

- BGG has **no official write API**. Third-party apps log plays by logging in to the website (`/login/api/v1`) and POSTing to `/geekplay.php` with the session cookie.
- Constraints for this design:
  1. Behind feature flag `FEATURE_BGG_PLAY_SYNC`, with per-user opt-in.
  2. **Preferred:** the user enters their BGG password at sync time. The worker uses it once to obtain a session, and the password is never persisted. Optionally keep the session cookie encrypted (AES-256-GCM, key from secret) with a short TTL.
  3. Never log credentials or cookies. Redact them in pino serializers.
  4. Isolated in `infrastructure/bgg/play-logger.ts` behind a `BggPlayLogger` port, so it can be dropped or swapped if BGG changes.
  5. Fallback: a "copy details and open BGG log-play page" link if automation fails.
- Re-evaluate against BGG's terms of use before building.

---

## 9. Notifications

Design goal: **in-app now, email or push later, with no use case changes.**

```mermaid
flowchart LR
    UC[Use case] -- domain events --> N[Notifier port]
    N --> IA[InAppChannel<br/>insert notifications rows<br/>same transaction]
    N --> OB[outbox row<br/>same transaction]
    OB --> D[Worker: outbox dispatcher]
    D -. later .-> EM[EmailChannel<br/>Resend / Brevo / SMTP]
    D -. later .-> PU[PushChannel<br/>Web Push / FCM]
```

- Domain events (e.g. `GroupInviteCreated`, `EventPublished`, `DateConfirmed`, `VotingOpened`, `VotingClosingSoon`, `EventCancelled`, `BggImportFinished`) are turned into notification records by a **NotificationPolicy** that decides who gets what.
- In-app notifications are written in the **same transaction** as the state change, so no update can be lost.
- The outbox row is also written in the same transaction. In Phase 1 the dispatcher only marks rows processed. Adding email later means adding a channel plus per-user preferences (`notification_prefs` table).
- **Deadline reminders** ("voting closes tomorrow") come from a pg-boss cron job (every 15 min) that finds upcoming deadlines and emits `*ClosingSoon` events once (deduplicated with a pg-boss singleton key or a `reminders_sent` table).
- **As built in Phase 1:** use cases report a `NotificationFact` to the `Notifier`
  (`application/notifications/`). `planNotification` (the policy) picks recipients and never
  notifies the actor; drafts never notify. Each row stores a **payload snapshot** (actor, group
  and event names, date, game names), so old notifications read like sent messages even after
  renames. Facts: group invite, member joined (owner and admins), event invite (on publish, and
  to people added later), date confirmed, voting opened, games decided, event cancelled
  (including BR-5 cancellations when a host leaves).
- **Deferred:** the outbox (until the first external channel exists, since nothing would
  consume it) and deadline reminders (with `events.autoClose`, Phase 3).
- Clients poll `GET /me/dashboard` or `/me/notifications` on focus and every ~60 s. That is enough at this scale. SSE or WebSockets are a possible later improvement.

---

## 10. Background Jobs

| Job | Trigger | Purpose |
|---|---|---|
| `bgg.importCollection` | API only: BGG username added or changed, or manual import | Sync collection, games, optional Top/Hot. Subject to the daily limit (§8.3). |
| `bgg.syncPlay` | API (P2) | Push play to BGG |
| `events.autoClose` | Cron every 5 min | Close suggestions or voting at deadlines (P1). Auto-complete events 24 h after start. |
| `events.reminders` | Cron every 15 min | Emit closing-soon notifications |
| `outbox.dispatch` | Cron every 30 s / on insert | Fan out to external channels (future) |

The worker is the same image as the API with a different entrypoint (`node dist/worker.js`). Handlers call the **same use cases** as HTTP, using a system actor where needed.

---

## 11. Deployment (Self-Hosted Docker)

Step-by-step instructions, secrets and the path to Kubernetes are in [deployment.md](deployment.md).

### 11.1 Compose topology

```mermaid
flowchart TB
    internet((Internet)) -->|443| caddy
    subgraph compose[docker compose — network: internal]
        caddy[caddy:2<br/>serves /srv/web static SPA<br/>proxies /api → api:3000]
        api[gnm-api<br/>node dist/main.js]
        worker[gnm-api<br/>node dist/worker.js]
        migrate[gnm-api<br/>migrate, one-shot]
        pg[(postgres:18<br/>volume: pgdata)]
        backup[backup<br/>nightly pg_dump → volume + offsite]
    end
    caddy --> api
    api --> pg
    worker --> pg
    migrate --> pg
    backup --> pg
```

- **Images:** `gnm-api` (multi-stage Node build, distroless or `node:24-slim`, non-root) and `gnm-web` (Caddy image with the built SPA baked in). Both are built in CI and pushed to GHCR, tagged with git SHA and semver.
- **Same origin:** Caddy serves the SPA and `/api` on one domain, so no CORS configuration is needed for the web app. CORS is configured for explicit origins only if future web clients appear.
- **Exposure:** Postgres is not published to the host network. If the host is on a home network, use **Cloudflare Tunnel** or similar instead of port-forwarding, or a small VPS with Caddy handling Let's Encrypt.
- **Secrets:** `.env` file on the host (`chmod 600`, not in git) or Docker secrets. Required: `DATABASE_URL`, `AUTH0_DOMAIN`, `AUTH0_AUDIENCE`, `ENCRYPTION_KEY` (P2). Optional: `BGG_API_TOKEN` (without it, game search is local only). Config is validated at boot with zod, and the app fails fast if anything is missing.
- **Backups:** nightly `pg_dump -Fc`, keeping 14 daily and 8 weekly copies, synced offsite (e.g. restic or rclone to cloud storage). A documented restore drill runs at least once per phase.
- **Updates:** `docker compose pull && docker compose up -d` (migrate runs first through `depends_on: condition: service_completed_successfully`). Optional: a GitHub Actions deploy job over SSH.

### 11.2 Local development

- `docker compose -f deploy/docker-compose.dev.yml up` starts Postgres (plus optional Prism mock and Mailpit later).
- `pnpm dev` runs API (tsx watch), worker and Vite with hot reload. Vite proxies `/api` to localhost:3000.
- Auth0 dev application allows `http://localhost:5173` callbacks.

---

## 12. Testing Strategy

| Level | Tooling | What |
|---|---|---|
| Spec | Redocly lint (custom rules: operationId required, problem+json errors, camelCase, examples present) | Contract quality |
| Domain unit | Vitest | State machines, vote strategies (property-based with fast-check), date-poll tally, library scoring, list invariants |
| Application | Vitest + in-memory fake adapters | Use case orchestration, authorization policies |
| Integration | Vitest + **Testcontainers** Postgres | Repositories, query services (dashboard, library), migrations apply cleanly |
| HTTP / contract | Fastify `inject()` + response validation against bundled spec | Every operation: happy path + error shapes. Permission matrix suite. Fails if a response doesn't match the spec. |
| BGG adapter | Recorded XML fixtures (no live calls in CI). Optional manual smoke script. | Parsing, 202 retry, batching |
| End-to-end | Playwright against Compose stack with `AUTH_TEST_SECRET` | Key flows: onboarding, create group, join link, schedule and vote, log play |
| Frontend | Vitest + Testing Library. Prism mock for isolated UI work. | Components and hooks |

Coverage goal: high on `domain` and `application`, pragmatic elsewhere.

---

## 13. CI/CD

GitHub Actions workflow on every PR:

1. `pnpm install --frozen-lockfile`
2. `pnpm spec:build`, then `git diff --exit-code` (generated spec and types are current)
3. Lint (ESLint including boundary rules) and `tsc --noEmit` for all packages
4. Unit, integration (Testcontainers) and contract tests
5. Build Docker images. On `main`: push to GHCR and run the Playwright e2e job against the built images
6. Optional: **oasdiff** breaking-change check on the spec against `main`, which fails if `/v1` changes are breaking

Dependency updates come from Renovate or Dependabot. Container scanning with Trivy is optional.

---

## 14. Cross-Cutting Concerns

| Concern | Approach |
|---|---|
| **Security** | JWT verification on every request. App-layer authz policies. Parameterized SQL (Drizzle). `@fastify/helmet` headers. CSP on the SPA via Caddy. Rate limits. Join tokens with 128-bit randomness, stored hashed. Non-root containers. Secrets out of git. Pino redaction of `authorization`, cookies and credentials. |
| **Privacy** | Minimal personal data. Visibility limited to shared groups. Account deletion anonymizes play participants. No analytics trackers. |
| **Time** | `timestamptz` everywhere. API speaks UTC. Events carry IANA `time_zone`. Frontend formats with `Intl.DateTimeFormat`. An injected `Clock` port makes time testable. |
| **Observability** | Pino JSON logs with `reqId` and `userId`. `/health` and `/health/ready`. Optional `fastify-metrics` (Prometheus) plus Uptime Kuma for uptime alerts. pg-boss job failure counts surfaced in logs. |
| **Error handling** | Typed application errors mapped to RFC 9457 in one place. Unknown errors become `500` with a correlation ID and no stack traces in responses. |
| **Feature flags** | Env-based flags (`FEATURE_*`) read through config. They're exposed to the SPA via `GET /me` (`features: {...}`) so clients don't hard-code them. |
| **Internationalization** | English only at first. Keep UI strings in one module to allow i18n later. |

---

## 15. Architecture Decision Records

Kept in `docs/adr/NNNN-title.md` (MADR template). Initial set to write in Phase 0:

| ADR | Decision |
|---|---|
| 0001 | Record architecture decisions (MADR) |
| 0002 | TypeScript monorepo with pnpm workspaces |
| 0003 | Spec-first OpenAPI 3.1 with Redocly, openapi-typescript and fastify-openapi-glue |
| 0004 | Clean/hexagonal layering with enforced dependency boundaries |
| 0005 | PostgreSQL + Drizzle ORM. Migrations as a one-shot service. |
| 0006 | Auth0 for authentication. App-level authorization. `user_identities` mapping. |
| 0007 | pg-boss for background jobs (no Redis) |
| 0008 | BGG behind an anti-corruption layer with process-wide rate limiting |
| 0009 | In-app notifications with transactional outbox for future channels |
| 0010 | Self-hosted Docker Compose with Caddy, same-origin SPA + API |
| 0011 | RFC 9457 Problem Details, cursor pagination, UUIDv7 IDs |

---

## 16. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| BGG API access terms or limits change, or the token is revoked | Imports break | Anti-corruption layer, local game cache, manual game entry and custom games still work. |
| BGG play sync breaks (unofficial endpoint) | Sync feature fails | Experimental flag, fallback link, isolated adapter. |
| Auth0 free-tier terms change | Need to migrate auth | Standard OIDC/JWT usage. `user_identities` abstraction. Another OIDC provider (Clerk, Keycloak, Zitadel) needs only config and claim mapping changes. |
| Self-hosted box failure | Downtime or data loss | Offsite backups with restore drills. Stateless app containers redeploy anywhere. |
| Spec and implementation drift | Broken clients | Spec-driven routing and validation, response validation in tests, generated-file check and oasdiff in CI. |
| Over-engineering for a small app | Slow progress | Keep the layers thin. Don't add CQRS stores, microservices or event sourcing. Ship the MVP in phases (feature doc §8). |
