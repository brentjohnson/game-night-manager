import { and, eq, inArray, ne } from 'drizzle-orm';
import {
  IdentityAlreadyLinkedError,
  UsernameTakenError,
  type UserRepository,
} from '../../application/ports/user-repository.js';
import type { IdGenerator } from '../../application/ports/id-generator.js';
import type { Tx } from '../../application/ports/unit-of-work.js';
import { User } from '../../domain/user/user.js';
import { uniqueViolation } from '../db/client.js';
import { userIdentities, users } from '../db/schema.js';
import { asDbTx } from '../db/unit-of-work.js';

type UserRow = typeof users.$inferSelect;

const toDomain = (row: UserRow): User =>
  User.rehydrate({
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    email: row.email,
    emailVerified: row.emailVerified,
    avatarUrl: row.avatarUrl,
    timeZone: row.timeZone,
    bggUsername: row.bggUsername,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });

export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly ids: IdGenerator) {}

  async findById(tx: Tx, id: string): Promise<User | null> {
    const [row] = await asDbTx(tx).select().from(users).where(eq(users.id, id)).limit(1);
    return row ? toDomain(row) : null;
  }

  async findByIdentity(tx: Tx, subject: string): Promise<User | null> {
    const [row] = await asDbTx(tx)
      .select({ user: users })
      .from(userIdentities)
      .innerJoin(users, eq(users.id, userIdentities.userId))
      .where(eq(userIdentities.providerSub, subject))
      .limit(1);
    return row ? toDomain(row.user) : null;
  }

  async findByUsername(tx: Tx, username: string): Promise<User | null> {
    const [row] = await asDbTx(tx)
      .select()
      .from(users)
      .where(eq(users.username, username))
      .limit(1);
    return row ? toDomain(row) : null;
  }

  async findByEmail(tx: Tx, email: string): Promise<User | null> {
    // Emails aren't unique (two unlinked sign-in methods can share one); prefer the oldest.
    const [row] = await asDbTx(tx)
      .select()
      .from(users)
      .where(eq(users.email, email))
      .orderBy(users.createdAt)
      .limit(1);
    return row ? toDomain(row) : null;
  }

  async findByIds(tx: Tx, ids: readonly string[]): Promise<User[]> {
    if (ids.length === 0) return [];
    const rows = await asDbTx(tx)
      .select()
      .from(users)
      .where(inArray(users.id, [...ids]));
    return rows.map(toDomain);
  }

  async isUsernameTaken(tx: Tx, username: string, exceptUserId: string): Promise<boolean> {
    const [row] = await asDbTx(tx)
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, username), ne(users.id, exceptUserId)))
      .limit(1);
    return !!row;
  }

  async create(tx: Tx, user: User, subject: string): Promise<void> {
    const db = asDbTx(tx);
    try {
      await db.insert(users).values(user.toProps());
      await db
        .insert(userIdentities)
        .values({ id: this.ids.newId(), userId: user.id, providerSub: subject });
    } catch (err) {
      if (uniqueViolation(err)) throw new IdentityAlreadyLinkedError(subject, { cause: err });
      throw err;
    }
  }

  async save(tx: Tx, user: User): Promise<void> {
    const { id, createdAt: _createdAt, ...changes } = user.toProps();
    try {
      await asDbTx(tx).update(users).set(changes).where(eq(users.id, id));
    } catch (err) {
      if (uniqueViolation(err)) throw new UsernameTakenError(user.username ?? '', { cause: err });
      throw err;
    }
  }
}
