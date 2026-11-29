# Game Night Manager — Feature & Product Design

| | |
|---|---|
| **Status** | Draft v0.1 |
| **Last updated** | 2026-11-26 |
| **Companion doc** | [Architecture](./architecture.md) |

---

## 1. Purpose

Game Night Manager helps groups of friends organize board game nights:

1. **Pick a date.** The host proposes dates and members mark when they're available.
2. **Pick the game(s).** The host fixes the game, offers a shortlist, or lets players suggest games, and then everyone votes.
3. **Use what people own and love.** Collections, Top 10 lists and "want to play" lists, optionally imported from BoardGameGeek (BGG), feed the game choice.
4. **Remember what happened.** Log plays, scores and winners, see group stats, and optionally sync plays to BGG.

### 1.1 Goals

- Low-friction scheduling for small groups (a few dozen monthly active users in total).
- A clean, versioned REST API (OpenAPI 3.1) that the web app uses and future clients (mobile, CLI, bots) can use too.
- A learning project that follows good practice: spec-first API, layered architecture, automated tests, containerized deployment.

### 1.2 Non-goals (for now)

- Email or push notifications. In-app only at first, but the design allows adding them later.
- Public event discovery or a marketplace. Everything is private to groups.
- Real-time chat.
- Native mobile apps. The API supports them later.

---

## 2. Personas

| Persona | Description | Primary needs |
|---|---|---|
| **Host** | Organizes a night for their group. | Propose dates quickly, see who can come, settle on a game without endless chat threads. |
| **Player** | Member of one or more groups. | See what needs their response, mark availability, vote on games, see results. |
| **Group owner/admin** | Creates and manages a group. | Add and remove members, share join links, manage roles. |
| **Stats nerd** | Cares about history. | Log plays accurately and see win rates and most-played games. |

One user can play all of these roles, and any user can host in any group they belong to.

---

## 3. Core Concepts & Glossary

| Term | Meaning |
|---|---|
| **User** | A registered account. Registration is open: anyone can sign up through Auth0 (social login or email/password). |
| **Group** | A named play group. It has one **owner**, optional **admins**, and **members**. Users can create and join any number of groups. |
| **Event** (Game Night) | A planned get-together that belongs to exactly one group. It has a host, invitees, date options, and game selection. |
| **Invitee** | A group member invited to a specific event. This can be all members or a subset. |
| **Date option** | One proposed start (and optional end) time for an event. |
| **Availability** | An invitee's answer to a date option: `yes`, `if_needed`, or `no`. |
| **RSVP** | Once a date is confirmed, an invitee's attendance: `going`, `maybe`, or `declined`. |
| **Game mode** | How candidate games are chosen for an event: `fixed`, `host_list`, or `open_suggestions`. |
| **Vote method** | How candidate games are decided: `approval`, `ranked`, or `scored`. The host picks it per event. |
| **Collection** | The games a user owns, imported from BGG and/or added manually. |
| **Top 10** | A user's ordered list of up to 10 favorite games. |
| **Want to Play** | A user's unordered list of games they're keen to play soon. |
| **Play** | A record of one game being played: players, scores, winners, notes. |
| **Guest** | A play participant who has no account and is recorded by name only. |

---

## 4. Feature Specifications

Priority key: **P0** = MVP, **P1** = soon after MVP, **P2** = nice to have later.

### 4.1 Accounts & Profile (P0)

- **Sign up / sign in** through Auth0 Universal Login. Supports Google, Apple, Microsoft, GitHub, Discord and others as enabled in Auth0, plus email/password with Auth0-hosted password reset.
- **First login provisioning.** When a new Auth0 identity first calls the API, a local user record is created automatically. The user is then asked to choose a unique **username** and a **display name**.
- **Profile fields**
  - Username (unique, used for search and adding to groups)
  - Display name
  - Avatar (from the identity provider by default)
  - Time zone (detected from the browser, editable)
  - **BGG username** (optional). Note that BGG identifies users by *username*; there is no separate numeric ID that users see.
- **Account deletion** (P1). Removes personal data. Plays keep the participant as an anonymized guest ("Former member") so other people's history survives.

### 4.2 BoardGameGeek Integration (P0 import, P2 play sync)

#### 4.2.1 Collection import (P0)
- **Import triggers.** Only these two events start an import. There are no scheduled or automatic imports.
  1. The user **adds or changes their BGG username** on their profile. This starts one import automatically.
  2. The user clicks **Import from BGG** on their profile or collection page.
- **Daily limit.** Each user may start at most **X imports per rolling 24-hour period**. X is a server setting (`BGG_IMPORT_DAILY_LIMIT`), suggested default 3.
  - The automatic import when adding or changing a BGG username counts toward the limit.
  - Imports that fail because of a BGG or server error do not count. Imports that fail because the username doesn't exist on BGG do count.
  - At the limit, the import button is disabled and shows when the next import becomes available. The API rejects extra requests (see BR-12).
  - Changing the BGG username at the limit still saves the username, but no import starts until the window allows one.
- Imports games where `own=1`. Optionally also imports BGG statuses such as *want to play*, *wishlist* and *previously owned* as metadata (P1).
- Import runs **asynchronously**. BGG queues collection requests and may take seconds to minutes. The UI shows status: `queued → running → succeeded / failed`, a last-imported timestamp, and imports remaining today.
- Merge rules:
  - BGG-sourced entries are added or removed to match BGG on each sync.
  - Manually added entries are never removed by a sync.
  - If a game exists both manually and from BGG, it is shown once, with the source marked as `bgg`.

#### 4.2.2 Game catalog
- Game metadata comes from the BGG `thing` API: name, year, min/max players, playing time, weight, thumbnail, image. It is cached locally. Cached metadata is only fetched or updated during a user-initiated import or a catalog search miss, never on a schedule.
- Users can **search the catalog** (local cache first, then fall back to BGG search) to add games manually or suggest them for events.
- Games with no BGG entry (homebrew or prototypes) can be added as **custom games** with minimal fields (P1).

#### 4.2.3 BGG Top 10 / Hot 10 import (P1)
- BGG profiles have a user-curated **Top 10** and **Hot 10**.
- The user chooses where each one goes:
  - BGG Top 10 → local **Top 10** (replace, or merge with a review step)
  - BGG Hot 10 → local **Want to Play** (replace or merge)
  - or "don't import"
- Choices are saved as preferences and applied as part of each BGG import (§4.2.1). Lists are never refreshed automatically, and a Top 10 / Hot 10 import counts toward the same daily limit as the collection import.

#### 4.2.4 Play sync to BGG (P2, experimental)
- Optionally push logged plays to the BGG play log of each participant who has linked BGG and opted in.
- **Caveat:** BGG has no official, documented write API. Logging plays relies on the same endpoint the BGG website uses, which requires the user's BGG credentials or session. That makes it fragile and sensitive. See Architecture §8.4 for constraints. The feature ships behind a feature flag, is opt-in per user, and is clearly labeled experimental.
- Sync status is tracked per play per user (`pending`, `synced`, `failed`), with a retry action.

#### 4.2.5 Attribution
- BGG's terms require attribution, so data from BGG is shown with a "Powered by BGG" mark and links back to BGG game pages.

### 4.3 Personal Game Lists (P0)

| List | Ordered | Max size | Source |
|---|---|---|---|
| Collection (owned) | No | Unlimited | BGG import + manual |
| Top 10 | Yes (rank 1–10) | 10 | Manual, or imported from BGG Top 10 |
| Want to Play | No (optional "priority" flag, P2) | 25 (soft cap) | Manual, or imported from BGG Hot 10 |

- Lists can contain games the user **doesn't own**.
- Lists are visible to fellow group members, never to the public.
- Lists feed event game selection (§4.6.3).

### 4.4 Groups (P0)

#### 4.4.1 Lifecycle
- Any user can **create** a group (name, optional description and image) and becomes its **owner**.
- The owner can **rename**, **edit**, **transfer ownership** to another member, or **archive / delete** the group. Deleting is a soft delete with a 30-day grace period (P1).

#### 4.4.2 Roles & permissions

| Action | Owner | Admin | Member |
|---|:-:|:-:|:-:|
| View group, members, events, stats | ✅ | ✅ | ✅ |
| Create (host) an event | ✅ | ✅ | ✅ |
| Log plays for the group | ✅ | ✅ | ✅ |
| Invite users / manage join links | ✅ | ✅ | ❌ (configurable, P2) |
| Remove members | ✅ | ✅ (not owner or admins) | ❌ |
| Promote / demote admins | ✅ | ❌ | ❌ |
| Edit group details | ✅ | ✅ | ❌ |
| Transfer ownership / delete group | ✅ | ❌ | ❌ |
| Leave group | ❌ (must transfer first) | ✅ | ✅ |

#### 4.4.3 Joining a group
There are two ways in, and both are P0:

1. **Direct invite.** An owner or admin searches registered users by **exact username or exact email** (no browsing or fuzzy search of other people's emails, for privacy). The invitee sees a **pending group invite** on their dashboard and can **accept** or **decline**.
2. **Join link / code.** An owner or admin generates a shareable link (`/join/{token}`) and a short code (`XXXX-XXXX`, case-insensitive). Options: expiry date, maximum uses. Links can be **revoked** or **regenerated**. Anyone signed in who opens a valid link joins as a member, after a confirmation screen showing the group name. Because links are stored hashed (BR-8), the link and code are shown only when created; to share again, make a new one.

### 4.5 Events — Scheduling (P0)

#### 4.5.1 Creating an event
The host (any group member) provides:

- Title (default: "Game Night"), description, location (free text plus an optional map link)
- **Time zone.** Defaults to the host's. All date options are shown in each viewer's local time, with the event's time zone noted.
- **Invitees.** All group members (the default) or a chosen subset. The host is always an invitee.
- **Date options.** One or more proposed start times, each with an optional end time.
  - If only **one** date is proposed, the poll is skipped: the event is scheduled straight away and invitees just RSVP.
- **Availability deadline** (optional)
- **Game selection settings** (see §4.6)

#### 4.5.2 Event lifecycle

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> DatePolling: publish (≥2 date options)
    Draft --> Scheduled: publish (1 date option)
    DatePolling --> Scheduled: host confirms a date
    Scheduled --> Completed: host marks complete / date passes + plays logged
    Scheduled --> DatePolling: host reopens poll (P1)
    Draft --> Cancelled
    DatePolling --> Cancelled
    Scheduled --> Cancelled
    Completed --> [*]
    Cancelled --> [*]
```

- **Draft.** Only the host can see it. Optional: the host can publish immediately.
- **DatePolling.** Invitees mark each option `yes` / `if_needed` / `no`. They can change answers until the host confirms.
- **Scheduled.** The host has **confirmed one date**. Invitees RSVP `going` / `maybe` / `declined`. Invitees who answered `yes` to the chosen date are pre-filled as `going`, `if_needed` as `maybe`, and `no` as `declined`, all editable.
- **Completed.** The event happened. Plays can be logged against it. An event moves here automatically 24h after its start time (if not cancelled), or when the host marks it complete.
- **Cancelled.** The host cancelled it. Invitees see it as cancelled, and it drops off the pending list after 7 days.

#### 4.5.3 Date poll tally
The host sees a matrix of invitees × date options, with totals per option:

- `yes` count, `if_needed` count, `no` count, no-response count
- A suggested "best" option: the most `yes`, ties broken by fewest `no`, then most `if_needed`. This is advisory only; **the host always confirms manually.**

#### 4.5.4 Editing
- The host can edit details at any time.
- Adding or removing date options during polling is allowed. Removing an option deletes its responses.
- After scheduling, changing the confirmed time resets RSVPs to pending (P1).
- The host can add invitees later. Removing an invitee deletes their responses.
- Co-hosts (P2).

### 4.6 Events — Game Selection (P0)

Game selection runs **alongside** date scheduling. It has its own small lifecycle so people can vote on games while the date is still being decided.

#### 4.6.1 Game modes (chosen by the host)

| Mode | Behavior |
|---|---|
| `fixed` | The host picks one game (or a fixed set of games for the night). No voting. |
| `host_list` | The host provides a shortlist of candidates. Invitees vote. |
| `open_suggestions` | Invitees (and the host) suggest candidates up to a deadline, or until the host closes suggestions. Then voting opens. The host can seed the list. |

#### 4.6.2 Vote methods (chosen by the host for `host_list` and `open_suggestions`)

| Method | Ballot | Tally |
|---|---|---|
| `approval` | Tick every game you'd happily play. | Most approvals wins. |
| `ranked` | Rank some or all candidates. | **Borda count** (n−1 points for 1st, …); unranked = 0. Instant-runoff as an option (P2). |
| `scored` | Give each candidate 0–5 stars. | Highest total score. Average shown as secondary. |

- Results stay **hidden until voting closes** by default. The host can choose "show live results" instead. Hidden means hidden from the host too; everyone sees how many have voted.
- The host closes voting manually or at a deadline. The host can then **pick the top N** winners (for a night with multiple games), or override the result.
- Ties are shown to the host, who chooses.

#### 4.6.3 Smart suggestions — the "combined library" (P0 basic, P1 rich)
When adding candidates (host shortlist or player suggestions), the UI offers a **Combined Library** view built from all invitees:

- **Owned by:** union of invitee collections, showing who owns each game (so you know who should bring it).
- **Filters:** fits the current headcount (`min_players ≤ n ≤ max_players`, where *n* = yes/going count or invitee count), max playtime, weight range.
- **Signals** shown per game (and usable for sorting):
  - ⭐ in N invitees' Top 10 (with ranks)
  - 🔥 on N invitees' Want to Play lists
  - 📅 last played by this group (date) / times played
- **Sort options:** "Most wanted" (a weighted score of Top 10 rank + Want to Play), "Not played recently", "Best fit for player count".

Suggested P1 scoring for "Most wanted" (tunable):
`score = Σ over invitees ( top10 ? (11 − rank) : 0 ) + 5 × (want_to_play count) − recency_penalty`

Optional P2: show these signals as context on the ballot, and/or let the host choose "auto-shortlist the top 5 by score".

#### 4.6.4 Game selection lifecycle

```mermaid
stateDiagram-v2
    [*] --> NotStarted
    NotStarted --> Decided: mode = fixed
    NotStarted --> Suggesting: mode = open_suggestions
    NotStarted --> Voting: mode = host_list
    Suggesting --> Voting: host closes suggestions / deadline
    Voting --> Decided: host closes voting / deadline, confirms winner(s)
    Decided --> Voting: host reopens (P1)
```

### 4.7 Dashboard / Home (P0)

On signing in, the user lands on a dashboard with:

1. **Needs your response** (top, highlighted), with a badge count in the nav:
   - Pending **group invites** (accept / decline)
   - Events in `DatePolling` where the user hasn't answered every date option
   - Events in game `Suggesting` / `Voting` where the user hasn't suggested or voted
   - `Scheduled` events where the user's RSVP is still pending
   - Each item shows the deadline, if one is set, with "closes in 2 days" urgency
2. **Upcoming events** across all groups: date (or "date TBD — polling"), group, chosen game(s), the user's RSVP.
3. **My groups:** groups the user owns or belongs to, with role badge, member count, and next event.
4. **Recent results** (P1): the latest plays from the user's groups.

**Notifications (P0, in-app).** There is a notifications list (bell icon), with entries such as "Alex invited you to *Friday Crew*", "Date confirmed for *Game Night*: Fri Dec 5, 7pm", "Voting closes tomorrow". Each can be marked read individually or all at once. Email (and later push) will plug into the same notification system. See Architecture §9.

### 4.8 Results Tracking (P0 basic, P1 rich)

#### 4.8.1 Logging a play
- Logged from an event ("Log a play for this night"), or directly in a group without an event.
- Fields:
  - Game (required), date played (defaults to the event date), duration (optional)
  - **Participants:** group members and/or guests by name
  - Per participant: score (optional, decimal), **winner** flag, finishing position (optional), **team** (optional), new-player flag (P1)
  - **Co-op games:** mark the play as co-op, with a single group result (`won` / `lost`) and an optional score
  - Notes, optional photo (P2)
- **Multiple plays per event** are supported (several games in one night, or rematches).
- Any group member can log plays. Edits are limited to the recorder, the event host, and group admins/owner.
- A play can be logged against a game night once it has started. Logging the first play of a started, scheduled night marks it completed (the "date passes + plays logged" transition in §4.5.2).
- Members who have left the group stay on their past plays (BR-5), and can stay when such a play is edited; anyone newly added must be a current member or a guest.

#### 4.8.2 Stats (P1)
- **Per group:** most played games, play count over time, win leaderboard (wins, plays, win %), per-game leaderboard, high scores, co-op win rate, "last played" per game.
- **Per user:** games played, win rate overall and by game, favorite opponents (P2), H-index (P2).
- Stats count only plays visible to the viewer, which means plays in groups they belong to.

#### 4.8.3 BGG play sync (P2)
See §4.2.4.

---

## 5. Key User Flows

### 5.1 First-time user
1. Visit the site, then **Sign in** (Auth0 Universal Login). Choose Google or similar, or email/password.
2. Back in the app, see the welcome screen: choose a username and display name, and confirm the time zone.
3. Optional: enter a BGG username. This starts the first collection import automatically, in the background.
4. The dashboard is empty, with two calls to action: **Create a group** or **Join with a code**.

### 5.2 Host schedules a night with open suggestions
1. Group page, then **New game night**.
2. Enter the title and propose 3 date options. Invitees default to all members. Set the availability deadline to Wednesday.
3. Game selection: `open_suggestions`, vote method `approval`, suggestions close Wednesday and voting closes Friday noon.
4. Publish. Members see "Needs your response" on their dashboards.
5. Members mark availability and suggest games from the Combined Library.
6. Wednesday: the host reviews the tally and confirms Saturday 7pm. Suggestions close and voting opens.
7. Friday noon: voting closes. The host confirms the top 2 games, and the event shows the date and games.
8. After the night, the host logs two plays with scores and winners.

### 5.3 Joining via link
1. An admin creates a join link (expires in 7 days, 10 uses) and pastes it in the group's chat.
2. A new person clicks it, signs up (Auth0), lands on the confirmation screen ("Join *Friday Crew*?"), and is now a member.

---

## 6. Business Rules Summary

| # | Rule |
|---|---|
| BR-1 | Every event belongs to exactly one group. Invitees must be current members of that group. |
| BR-2 | Any group member may host an event in that group. |
| BR-3 | Only the host (and later co-hosts) may confirm a date, close voting, choose winners, cancel, or edit an event. Group admins/owner may cancel any event in their group (moderation). |
| BR-4 | Availability answers are editable until a date is confirmed. RSVPs are editable until the event starts. |
| BR-5 | A user leaving or being removed from a group is removed as an invitee from that group's *future* events. Their past plays stay attributed to them. |
| BR-6 | Top 10 holds at most 10 entries with unique ranks 1..n and no gaps. |
| BR-7 | A group always has exactly one owner. The owner cannot leave without transferring ownership. |
| BR-8 | Join links are stored hashed. Expired, revoked or exhausted links are rejected. |
| BR-9 | A user's lists and collection are visible only to users who share at least one group with them. |
| BR-10 | Each voter has at most one ballot per event. Ballots can be changed until voting closes. |
| BR-11 | All timestamps are stored in UTC. Events carry an IANA time zone for display. |
| BR-12 | BGG imports start only when a user adds or changes their BGG username, or manually starts one. A user may start at most X imports (`BGG_IMPORT_DAILY_LIMIT`) in any rolling 24-hour window. Imports that fail from BGG or server errors don't count. Only one import per user can be queued or running at a time. |

---

## 7. Non-Functional Requirements

| Area | Requirement |
|---|---|
| Scale | Tens of MAU, a handful of groups. Design for correctness and clarity, not scale. |
| Performance | p95 API latency under 300 ms for non-BGG endpoints on modest hardware. |
| Availability | Best effort (self-hosted). Nightly DB backups, with a tested restore procedure. |
| Security | OIDC/JWT auth, authorization checks in the application layer, OWASP ASVS L1 as a guideline, secrets never in the repo. |
| Privacy | Minimal personal data (email, display name, avatar, BGG username). Data is visible only within shared groups. |
| Accessibility | WCAG 2.1 AA target for the web app. |
| Responsiveness | Mobile-first responsive web UI, since most voting happens on phones. |
| API | Versioned (`/api/v1`). OpenAPI 3.1 is the source of truth. Backward-compatible changes within a major version. |
| Observability | Structured logs, health checks, basic request metrics. |

---

## 8. Release Plan

| Phase | Scope |
|---|---|
| **0 — Foundations** | Repo, CI, OpenAPI skeleton, Auth0 integration, user provisioning, Docker Compose deployment. |
| **1 — MVP** | Profiles; groups with direct invite and join links; events with date poll, host confirm and RSVP; game modes `fixed` and `host_list` with `approval` voting; manual game search via BGG; in-app dashboard and notifications; basic play logging. |
| **2 — BGG & Lists** | BGG collection import (async jobs), Top 10 / Want to Play lists, Combined Library with filters, `open_suggestions` mode, `ranked` and `scored` voting. |
| **3 — Stats & Polish** | Group and user stats, BGG Top 10 / Hot 10 import, account deletion, teams and co-op in plays, deadlines with automatic close. |
| **4 — Extras** | Email notifications (Resend/Brevo/SMTP), experimental BGG play sync, co-hosts, poll reopening, PWA / push notifications, calendar (.ics) export. |

---

## 9. Open Questions

1. **BGG API access.** BGG now requires registering an application and using an access token for XML API2. We need to register and confirm the current rate limits and terms, including whether a small personal app may cache data.
2. **BGG play sync.** Are we comfortable asking users for their BGG password, even encrypted? An alternative is a "copy to BGG" helper link or an export file. Decide before Phase 4.
3. **Guests in stats.** Should frequently used guest names be "claimable" by a user who registers later, merging their history? (P2 candidate)
4. **Recurring events** (e.g. "every other Friday"). Not requested yet, but a common ask. Would need a series concept.
5. **Calendar export.** An `.ics` download per event (cheap to build) vs a subscribable per-user feed.
