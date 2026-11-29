import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UsernameTakenError } from '../../src/application/ports/user-repository.js';
import { User } from '../../src/domain/user/user.js';
import { createDatabase } from '../../src/infrastructure/db/client.js';
import { DrizzleUnitOfWork } from '../../src/infrastructure/db/unit-of-work.js';
import { DrizzleUserRepository } from '../../src/infrastructure/repositories/drizzle-user-repository.js';
import { uuidV7Generator } from '../../src/infrastructure/system.js';

/**
 * Runs the real migrations and repository against a throwaway Postgres container.
 * Needs Docker (or Podman with DOCKER_HOST set). Run with `pnpm test:int`.
 */
let container: StartedPostgreSqlContainer;
let pool: pg.Pool;
let uow: DrizzleUnitOfWork;
const repo = new DrizzleUserRepository(uuidV7Generator);
const now = new Date('2026-11-28T20:00:00Z');

const newUser = (name: string) =>
  User.provision({
    id: uuidV7Generator.newId(),
    displayName: name,
    email: `${name.toLowerCase()}@example.com`,
    emailVerified: true,
    avatarUrl: null,
    now,
  });

beforeAll(async () => {
  container = await new PostgreSqlContainer('docker.io/library/postgres:18-alpine').start();
  const database = createDatabase(container.getConnectionUri());
  pool = database.pool;
  await migrate(database.db, {
    migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)),
  });
  uow = new DrizzleUnitOfWork(database.db);
});

afterAll(async () => {
  await pool?.end();
  await container?.stop();
});

describe('DrizzleUserRepository', () => {
  it('creates a user linked to an identity and finds it again', async () => {
    const user = newUser('Riley');
    await uow.run((tx) => repo.create(tx, user, 'google-oauth2|riley'));

    const byIdentity = await uow.run((tx) => repo.findByIdentity(tx, 'google-oauth2|riley'));
    expect(byIdentity?.id).toBe(user.id);
    expect(byIdentity?.email).toBe('riley@example.com');
    expect(byIdentity?.createdAt.toISOString()).toBe(now.toISOString());
  });

  it('persists profile changes', async () => {
    const user = newUser('Sam');
    await uow.run((tx) => repo.create(tx, user, 'github|sam'));
    user.chooseUsername('sam', now);
    user.changeTimeZone('America/Chicago', now);
    await uow.run((tx) => repo.save(tx, user));

    const loaded = await uow.run((tx) => repo.findById(tx, user.id));
    expect(loaded?.username).toBe('sam');
    expect(loaded?.timeZone).toBe('America/Chicago');
    expect(await uow.run((tx) => repo.isUsernameTaken(tx, 'sam', uuidV7Generator.newId()))).toBe(
      true,
    );
    expect(await uow.run((tx) => repo.isUsernameTaken(tx, 'sam', user.id))).toBe(false);
  });

  it('enforces unique usernames in the database', async () => {
    const a = newUser('Priya');
    const b = newUser('Jordan');
    await uow.run((tx) => repo.create(tx, a, 'auth0|priya'));
    await uow.run((tx) => repo.create(tx, b, 'auth0|jordan'));
    a.chooseUsername('dupe', now);
    b.chooseUsername('dupe', now);
    await uow.run((tx) => repo.save(tx, a));
    await expect(uow.run((tx) => repo.save(tx, b))).rejects.toBeInstanceOf(UsernameTakenError);
  });
});
