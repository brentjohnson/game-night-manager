import { boolean, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Column names are snake_case in Postgres (see `casing` in drizzle.config.ts and client.ts).
const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable('users', {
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
});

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
