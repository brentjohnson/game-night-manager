import { desc, sql } from 'drizzle-orm';
import type { NotificationPayload } from '../../domain/notification/notification.js';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Column names are snake_case in Postgres (see `casing` in drizzle.config.ts and client.ts).
const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey(),
    /** Stored lowercase; null until onboarding. */
    username: text().unique(),
    displayName: text().notNull(),
    /** Verified email only, stored lowercase. */
    email: text(),
    emailVerified: boolean().notNull().default(false),
    avatarUrl: text(),
    timeZone: text().notNull().default('UTC'),
    bggUsername: text(),
    ...timestamps,
  },
  (t) => [index().on(t.email)], // exact-match lookup for invites
);

/** Maps identity-provider subjects (one or more per user) to local users. */
export const userIdentities = pgTable(
  'user_identities',
  {
    id: uuid().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    providerSub: text().notNull().unique(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);

export const groupRole = pgEnum('group_role', ['owner', 'admin', 'member']);
export const inviteStatus = pgEnum('invite_status', ['pending', 'accepted', 'declined', 'revoked']);

export const groups = pgTable('groups', {
  id: uuid().primaryKey(),
  name: text().notNull(),
  description: text(),
  ...timestamps,
  /** Set when the owner deletes the group; archived groups are hidden everywhere. */
  archivedAt: timestamp({ withTimezone: true }),
  /** Optimistic-concurrency counter, bumped on every save. Exposed as the ETag. */
  version: integer().notNull().default(0),
});

export const groupMembers = pgTable(
  'group_members',
  {
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: groupRole().notNull(),
    joinedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.userId] }),
    index().on(t.userId),
    // BR-7: at most one owner per group (the aggregate guarantees at least one).
    uniqueIndex('group_members_one_owner')
      .on(t.groupId)
      .where(sql`${t.role} = 'owner'`),
  ],
);

export const groupInvites = pgTable(
  'group_invites',
  {
    id: uuid().primaryKey(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    inviteeId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    invitedById: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: inviteStatus().notNull().default('pending'),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('group_invites_one_pending')
      .on(t.groupId, t.inviteeId)
      .where(sql`${t.status} = 'pending'`),
    index().on(t.inviteeId, t.status),
  ],
);

export const groupJoinLinks = pgTable(
  'group_join_links',
  {
    id: uuid().primaryKey(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    /** SHA-256 hex of the URL token (BR-8: secrets are stored hashed). */
    tokenHash: text().notNull().unique(),
    /** SHA-256 hex of the normalized short code. */
    codeHash: text().notNull().unique(),
    createdById: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }),
    maxUses: integer(),
    useCount: integer().notNull().default(0),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.groupId)],
);

export const eventStatus = pgEnum('event_status', [
  'draft',
  'date_polling',
  'scheduled',
  'completed',
  'cancelled',
]);
export const availability = pgEnum('availability', ['yes', 'if_needed', 'no']);
export const rsvp = pgEnum('rsvp', ['pending', 'going', 'maybe', 'declined']);
export const gameMode = pgEnum('game_mode', ['fixed', 'host_list']);
export const voteMethod = pgEnum('vote_method', ['approval']);
export const gameSelectionStatus = pgEnum('game_selection_status', [
  'not_started',
  'voting',
  'voting_closed',
  'decided',
]);

export const events = pgTable(
  'events',
  {
    id: uuid().primaryKey(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    hostId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    description: text(),
    location: text(),
    /** IANA zone for display; all instants are stored in UTC (BR-11). */
    timeZone: text().notNull(),
    status: eventStatus().notNull().default('draft'),
    availabilityDeadline: timestamp({ withTimezone: true }),
    /** One of this event's date options (not a FK, to avoid a cycle with event_date_options). */
    confirmedDateOptionId: uuid(),
    gameMode: gameMode().notNull().default('fixed'),
    /** Null for `fixed`. */
    voteMethod: voteMethod(),
    gameSelectionStatus: gameSelectionStatus().notNull().default('not_started'),
    votingDeadline: timestamp({ withTimezone: true }),
    liveResults: boolean().notNull().default(false),
    ...timestamps,
    /** Optimistic-concurrency counter for host edits. Exposed as the ETag. */
    version: integer().notNull().default(0),
  },
  (t) => [index().on(t.groupId, t.status)],
);

export const eventDateOptions = pgTable(
  'event_date_options',
  {
    id: uuid().primaryKey(),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.eventId)],
);

export const eventInvitees = pgTable(
  'event_invitees',
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rsvp: rsvp().notNull().default('pending'),
    rsvpAt: timestamp({ withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] }), index().on(t.userId)],
);

export const availabilityResponses = pgTable(
  'availability_responses',
  {
    dateOptionId: uuid()
      .notNull()
      .references(() => eventDateOptions.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Denormalized so a whole event's answers load with one indexed query. */
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    availability: availability().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.dateOptionId, t.userId] }), index().on(t.eventId)],
);

// ---- Games ----

export const games = pgTable(
  'games',
  {
    id: uuid().primaryKey(),
    /** BoardGameGeek thing ID; null for custom games. */
    bggId: integer().unique(),
    name: text().notNull(),
    year: integer(),
    minPlayers: integer(),
    maxPlayers: integer(),
    minPlaytime: integer(),
    maxPlaytime: integer(),
    /** BGG complexity, 1–5. */
    weight: real(),
    thumbnailUrl: text(),
    imageUrl: text(),
    isCustom: boolean().notNull().default(false),
    /** Who added a custom game; it is visible to people who share a group with them. */
    createdById: uuid().references(() => users.id, { onDelete: 'set null' }),
    metadataRefreshedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.createdById)],
);

// ---- Game selection ----

export const eventCandidates = pgTable(
  'event_candidates',
  {
    id: uuid().primaryKey(),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    gameId: uuid()
      .notNull()
      .references(() => games.id),
    addedById: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.eventId, t.gameId)],
);

/** BR-10: one ballot per voter and event. An approval ballot may tick nothing. */
export const ballots = pgTable(
  'ballots',
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    method: voteMethod().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);

export const ballotEntries = pgTable(
  'ballot_entries',
  {
    eventId: uuid().notNull(),
    userId: uuid().notNull(),
    candidateId: uuid()
      .notNull()
      .references(() => eventCandidates.id, { onDelete: 'cascade' }),
    /** Approval: 1. (Ranked: position; scored: 0–5, in Phase 2.) */
    value: smallint().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId, t.candidateId] }),
    foreignKey({
      columns: [t.eventId, t.userId],
      foreignColumns: [ballots.eventId, ballots.userId],
    }).onDelete('cascade'),
  ],
);

export const eventSelectedGames = pgTable(
  'event_selected_games',
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    gameId: uuid()
      .notNull()
      .references(() => games.id),
    position: smallint().notNull(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.gameId] })],
);

// ---- Notifications ----

export const notificationType = pgEnum('notification_type', [
  'group_invite',
  'member_joined',
  'event_invite',
  'date_confirmed',
  'voting_opened',
  'games_decided',
  'event_cancelled',
]);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: notificationType().notNull(),
    /** A snapshot of names and dates at the time, so it reads like a sent message. */
    payload: jsonb().$type<NotificationPayload>().notNull(),
    readAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Newest-first listing (UUIDv7 IDs sort by time) and the unread count.
    index('notifications_user_newest').on(t.userId, desc(t.id)),
    index('notifications_unread')
      .on(t.userId)
      .where(sql`${t.readAt} is null`),
  ],
);

// ---- Plays ----

export const plays = pgTable(
  'plays',
  {
    id: uuid().primaryKey(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    // Only drafts can be deleted and they can't have plays, but don't lose history if one goes.
    eventId: uuid().references(() => events.id, { onDelete: 'set null' }),
    gameId: uuid()
      .notNull()
      .references(() => games.id, { onDelete: 'restrict' }),
    playedAt: timestamp({ withTimezone: true }).notNull(),
    durationMinutes: smallint(),
    notes: text(),
    recordedById: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    version: integer().notNull().default(1),
  },
  (t) => [
    index('plays_group_recent').on(t.groupId, desc(t.playedAt), desc(t.id)),
    index().on(t.eventId),
    index().on(t.groupId, t.gameId),
  ],
);

export const playParticipants = pgTable(
  'play_participants',
  {
    playId: uuid()
      .notNull()
      .references(() => plays.id, { onDelete: 'cascade' }),
    /** Display order within the play. */
    seat: smallint().notNull(),
    // Past plays stay attributed after someone leaves the group (BR-5). Account deletion turns
    // the participant into a "Former member" guest first, so deleting a user never orphans one.
    userId: uuid().references(() => users.id, { onDelete: 'restrict' }),
    guestName: text(),
    score: numeric({ mode: 'number' }),
    position: smallint(),
    isWinner: boolean().notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.playId, t.seat] }),
    uniqueIndex().on(t.playId, t.userId),
    index().on(t.userId),
    check(
      'play_participants_member_or_guest',
      sql`(${t.userId} is null) <> (${t.guestName} is null)`,
    ),
  ],
);
