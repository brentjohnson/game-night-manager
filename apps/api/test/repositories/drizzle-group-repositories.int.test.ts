import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InviteAlreadyPendingError } from '../../src/application/ports/group-invite-repository.js';
import { StaleGroupError } from '../../src/application/ports/group-repository.js';
import { Group } from '../../src/domain/group/group.js';
import { GroupInvite } from '../../src/domain/group/group-invite.js';
import { JoinLink } from '../../src/domain/group/join-link.js';
import { User } from '../../src/domain/user/user.js';
import { createDatabase, type Database } from '../../src/infrastructure/db/client.js';
import { DrizzleUnitOfWork } from '../../src/infrastructure/db/unit-of-work.js';
import { DrizzleGroupInviteRepository } from '../../src/infrastructure/repositories/drizzle-group-invite-repository.js';
import { DrizzleGroupRepository } from '../../src/infrastructure/repositories/drizzle-group-repository.js';
import { DrizzleJoinLinkRepository } from '../../src/infrastructure/repositories/drizzle-join-link-repository.js';
import { DrizzleUserRepository } from '../../src/infrastructure/repositories/drizzle-user-repository.js';
import { uuidV7Generator as ids } from '../../src/infrastructure/system.js';

/** Real migrations and repositories against a throwaway Postgres. Run with `pnpm test:int`. */
let container: StartedPostgreSqlContainer;
let pool: pg.Pool;
let db: Database;
let uow: DrizzleUnitOfWork;
const users = new DrizzleUserRepository(ids);
const groups = new DrizzleGroupRepository();
const invites = new DrizzleGroupInviteRepository();
const links = new DrizzleJoinLinkRepository();
const now = new Date('2026-11-28T20:00:00Z');

async function newUser(name: string) {
  const user = User.provision({
    id: ids.newId(),
    displayName: name,
    email: `${name}@example.com`,
    emailVerified: true,
    avatarUrl: null,
    now,
  });
  await uow.run((tx) => users.create(tx, user, `auth0|${name}-${user.id}`));
  return user.id;
}

async function newGroup(ownerId: string, name = 'Friday Crew') {
  const group = Group.create({ id: ids.newId(), name, ownerId, now });
  await uow.run((tx) => groups.create(tx, group));
  return group;
}

const load = (id: string) => uow.run((tx) => groups.findById(tx, id));

beforeAll(async () => {
  container = await new PostgreSqlContainer('docker.io/library/postgres:18-alpine').start();
  ({ db, pool } = createDatabase(container.getConnectionUri()));
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  uow = new DrizzleUnitOfWork(db);
});

afterAll(async () => {
  await pool?.end();
  await container?.stop();
});

describe('DrizzleGroupRepository', () => {
  it('round-trips a group with members and bumps the version on save', async () => {
    const [riley, sam] = [await newUser('riley'), await newUser('sam')];
    const group = await newGroup(riley);
    group.addMember(sam, now);
    group.edit({ description: 'Every other Friday.' }, now);
    await uow.run((tx) => groups.save(tx, group));
    expect(group.version).toBe(1);

    const loaded = (await load(group.id))!;
    expect(loaded.description).toBe('Every other Friday.');
    expect(loaded.version).toBe(1);
    expect(loaded.members.map((m) => [m.userId, m.role])).toEqual([
      [riley, 'owner'],
      [sam, 'member'],
    ]);
  });

  it('transfers ownership without tripping the one-owner index', async () => {
    const [riley, sam] = [await newUser('riley'), await newUser('sam')];
    const group = await newGroup(riley);
    group.addMember(sam, now);
    await uow.run((tx) => groups.save(tx, group));

    group.transferOwnership(sam, now);
    await uow.run((tx) => groups.save(tx, group));
    const loaded = (await load(group.id))!;
    expect(loaded.ownerId).toBe(sam);
    expect(loaded.roleOf(riley)).toBe('admin');
  });

  it('enforces at most one owner in the database (BR-7)', async () => {
    const [riley, sam] = [await newUser('riley'), await newUser('sam')];
    const group = await newGroup(riley);
    await expect(
      db.execute(
        sql`insert into group_members (group_id, user_id, role) values (${group.id}, ${sam}, 'owner')`,
      ),
    ).rejects.toThrow();
  });

  it('removes members', async () => {
    const [riley, sam] = [await newUser('riley'), await newUser('sam')];
    const group = await newGroup(riley);
    group.addMember(sam, now);
    await uow.run((tx) => groups.save(tx, group));
    group.removeMember(sam, now);
    await uow.run((tx) => groups.save(tx, group));
    expect((await load(group.id))!.memberCount).toBe(1);
  });

  it('rejects a save from a stale copy', async () => {
    const riley = await newUser('riley');
    const group = await newGroup(riley);
    const copyA = (await load(group.id))!;
    const copyB = (await load(group.id))!;
    copyA.edit({ name: 'A' }, now);
    await uow.run((tx) => groups.save(tx, copyA));
    copyB.edit({ name: 'B' }, now);
    await expect(uow.run((tx) => groups.save(tx, copyB))).rejects.toBeInstanceOf(StaleGroupError);
    expect((await load(group.id))!.name).toBe('A');
  });

  it('lists a member’s groups newest first, paged, without archived ones', async () => {
    const riley = await newUser('riley');
    const [g1, g2, g3] = [
      await newGroup(riley, 'One'),
      await newGroup(riley, 'Two'),
      await newGroup(riley, 'Three'),
    ];
    g2.archive(now);
    await uow.run((tx) => groups.save(tx, g2));
    expect(await load(g2.id)).toBeNull();

    const page1 = await uow.run((tx) => groups.listForMember(tx, riley, { limit: 1 }));
    expect(page1.map((g) => g.id)).toEqual([g3.id]);
    const page2 = await uow.run((tx) =>
      groups.listForMember(tx, riley, { limit: 5, afterId: g3.id }),
    );
    expect(page2.map((g) => g.id)).toEqual([g1.id]);
    expect(page2[0]!.memberCount).toBe(1);
  });
});

describe('DrizzleGroupInviteRepository', () => {
  it('allows one pending invite per user and group, and finds it', async () => {
    const [riley, casey] = [await newUser('riley'), await newUser('casey')];
    const group = await newGroup(riley);
    const make = () =>
      GroupInvite.create({
        id: ids.newId(),
        groupId: group.id,
        inviteeId: casey,
        invitedById: riley,
        now,
      });
    const first = make();
    await uow.run((tx) => invites.create(tx, first));
    await expect(uow.run((tx) => invites.create(tx, make()))).rejects.toBeInstanceOf(
      InviteAlreadyPendingError,
    );
    expect(
      (await uow.run((tx) => invites.listPendingForInvitee(tx, casey))).map((i) => i.id),
    ).toEqual([first.id]);

    // Once answered, a new invite is allowed again.
    first.decline(now);
    await uow.run((tx) => invites.save(tx, first));
    await uow.run((tx) => invites.create(tx, make()));
    expect(await uow.run((tx) => invites.listPendingForGroup(tx, group.id))).toHaveLength(1);
  });
});

describe('DrizzleJoinLinkRepository', () => {
  it('finds a link by token or code hash and persists use and revocation', async () => {
    const riley = await newUser('riley');
    const group = await newGroup(riley);
    const link = JoinLink.create({
      id: ids.newId(),
      groupId: group.id,
      tokenHash: `token-${group.id}`,
      codeHash: `code-${group.id}`,
      createdById: riley,
      maxUses: 5,
      now,
    });
    await uow.run((tx) => links.create(tx, link));

    await uow.run(async (tx) => {
      const locked = (await links.findBySecretHash(tx, `code-${group.id}`, { forUpdate: true }))!;
      locked.recordUse(now);
      await links.save(tx, locked);
    });
    const byToken = (await uow.run((tx) => links.findBySecretHash(tx, `token-${group.id}`)))!;
    expect(byToken.useCount).toBe(1);

    byToken.revoke(now);
    await uow.run((tx) => links.save(tx, byToken));
    const [listed] = await uow.run((tx) => links.listForGroup(tx, group.id));
    expect(listed!.statusAt(now)).toBe('revoked');
  });
});

describe('DrizzleUserRepository lookups', () => {
  it('finds users by username, email and ID list', async () => {
    const id = await newUser('lookup_me');
    const user = (await uow.run((tx) => users.findById(tx, id)))!;
    user.chooseUsername('lookup_me', now);
    await uow.run((tx) => users.save(tx, user));

    expect((await uow.run((tx) => users.findByUsername(tx, 'lookup_me')))?.id).toBe(id);
    expect((await uow.run((tx) => users.findByEmail(tx, 'lookup_me@example.com')))?.id).toBe(id);
    expect(
      (await uow.run((tx) => users.findByIds(tx, [id, ids.newId()]))).map((u) => u.id),
    ).toEqual([id]);
  });
});
