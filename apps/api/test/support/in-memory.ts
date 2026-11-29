import type { Clock } from '../../src/application/ports/clock.js';
import type { IdGenerator } from '../../src/application/ports/id-generator.js';
import type { Tx, UnitOfWork } from '../../src/application/ports/unit-of-work.js';
import {
  IdentityAlreadyLinkedError,
  UsernameTakenError,
  type UserRepository,
} from '../../src/application/ports/user-repository.js';
import { User, type UserProps } from '../../src/domain/user/user.js';

/** In-memory adapters for fast tests of use cases and HTTP handlers. */
export class InMemoryUnitOfWork implements UnitOfWork {
  run<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return work({} as Tx);
  }
}

export class InMemoryUserRepository implements UserRepository {
  readonly rows = new Map<string, UserProps>();
  readonly identities = new Map<string, string>(); // subject -> userId

  async findById(_tx: Tx, id: string) {
    const row = this.rows.get(id);
    return row ? User.rehydrate(row) : null;
  }

  async findByIdentity(tx: Tx, subject: string) {
    const userId = this.identities.get(subject);
    return userId ? this.findById(tx, userId) : null;
  }

  async isUsernameTaken(_tx: Tx, username: string, exceptUserId: string) {
    return [...this.rows.values()].some((r) => r.username === username && r.id !== exceptUserId);
  }

  async create(_tx: Tx, user: User, subject: string) {
    if (this.identities.has(subject)) throw new IdentityAlreadyLinkedError(subject);
    this.rows.set(user.id, { ...user.toProps() });
    this.identities.set(subject, user.id);
  }

  async save(_tx: Tx, user: User) {
    const props = user.toProps();
    const clash = [...this.rows.values()].some(
      (r) => props.username !== null && r.username === props.username && r.id !== props.id,
    );
    if (clash) throw new UsernameTakenError(props.username ?? '');
    this.rows.set(user.id, { ...props });
  }
}

export const fixedClock = (iso = '2026-11-28T20:00:00Z'): Clock => ({ now: () => new Date(iso) });

export function sequentialIds(): IdGenerator {
  let n = 0;
  return {
    newId: () => `01937d3a-5b7c-7e3f-9a51-${String(++n).padStart(12, '0')}`,
  };
}
