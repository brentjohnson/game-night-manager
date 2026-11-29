import { describe, expect, it } from 'vitest';
import {
  fixedClock,
  InMemoryUnitOfWork,
  InMemoryUserRepository,
  sequentialIds,
} from '../../../test/support/in-memory.js';
import { IdentityAlreadyLinkedError } from '../ports/user-repository.js';
import { ResolveActor } from './resolve-actor.js';

const identity = {
  subject: 'google-oauth2|riley',
  email: 'riley@example.com',
  emailVerified: true,
  name: 'Riley Chen',
  picture: null,
};

function setup() {
  const users = new InMemoryUserRepository();
  const useCase = new ResolveActor({
    uow: new InMemoryUnitOfWork(),
    users,
    clock: fixedClock(),
    ids: sequentialIds(),
  });
  return { users, useCase };
}

describe('ResolveActor', () => {
  it('creates a user for a new identity and reuses it afterwards', async () => {
    const { users, useCase } = setup();
    const first = await useCase.execute(identity);
    const second = await useCase.execute(identity);
    expect(second.userId).toBe(first.userId);
    expect(users.rows.size).toBe(1);
  });

  it('recovers when a concurrent request created the user first', async () => {
    const { users, useCase } = setup();
    const original = users.create.bind(users);
    // Simulate the race: another request links the identity just before our insert.
    users.create = async (tx, user, subject) => {
      await original(tx, { ...user, id: 'winner' } as never, subject).catch(() => undefined);
      users.rows.set('winner', { ...user.toProps(), id: 'winner' });
      users.identities.set(subject, 'winner');
      throw new IdentityAlreadyLinkedError(subject);
    };
    const actor = await useCase.execute(identity);
    expect(actor.userId).toBe('winner');
  });
});
