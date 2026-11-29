import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Event } from '../../src/domain/event/event.js';
import { Group } from '../../src/domain/group/group.js';
import { Notification } from '../../src/domain/notification/notification.js';
import { User } from '../../src/domain/user/user.js';
import { createDatabase } from '../../src/infrastructure/db/client.js';
import { DrizzleUnitOfWork } from '../../src/infrastructure/db/unit-of-work.js';
import { DrizzleEventRepository } from '../../src/infrastructure/repositories/drizzle-event-repository.js';
import { DrizzleGroupRepository } from '../../src/infrastructure/repositories/drizzle-group-repository.js';
import { DrizzleNotificationRepository } from '../../src/infrastructure/repositories/drizzle-notification-repository.js';
import { DrizzleUserRepository } from '../../src/infrastructure/repositories/drizzle-user-repository.js';
import { uuidV7Generator as ids } from '../../src/infrastructure/system.js';

let container: StartedPostgreSqlContainer;
let pool: pg.Pool;
let uow: DrizzleUnitOfWork;
const users = new DrizzleUserRepository(ids);
const groups = new DrizzleGroupRepository();
const events = new DrizzleEventRepository();
const notifications = new DrizzleNotificationRepository();
const now = new Date('2026-11-28T20:00:00Z');

async function newUser(name: string) {
  const user = User.provision({
    id: ids.newId(),
    displayName: name,
    email: null,
    emailVerified: false,
    avatarUrl: null,
    now,
  });
  await uow.run((tx) => users.create(tx, user, `auth0|${name}-${user.id}`));
  return user.id;
}

const note = (userId: string, title: string) =>
  Notification.create({
    id: ids.newId(),
    userId,
    type: 'event_invite',
    payload: {
      actorName: 'Riley',
      groupId: ids.newId(),
      groupName: 'Crew',
      eventId: ids.newId(),
      eventTitle: title,
      startsAt: null,
      timeZone: 'UTC',
      gameNames: [],
    },
    createdAt: now,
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

describe('DrizzleNotificationRepository', () => {
  it('lists newest first with a JSON payload, counts and marks read per user', async () => {
    const me = await newUser('me');
    const other = await newUser('other');
    const mine = ['A', 'B', 'C'].map((t) => note(me, t));
    const theirs = note(other, 'X');
    await uow.run((tx) => notifications.createMany(tx, [...mine, theirs]));

    const list = await uow.run((tx) => notifications.listForUser(tx, me, { limit: 2 }));
    expect(list.map((n) => n.payload.eventTitle)).toEqual(['C', 'B']);
    const rest = await uow.run((tx) =>
      notifications.listForUser(tx, me, { limit: 2, afterId: list[1]!.id }),
    );
    expect(rest.map((n) => n.payload.eventTitle)).toEqual(['A']);

    await uow.run((tx) => notifications.markRead(tx, me, [mine[0]!.id, theirs.id], now));
    expect(await uow.run((tx) => notifications.countUnread(tx, me))).toBe(2);
    expect(await uow.run((tx) => notifications.countUnread(tx, other))).toBe(1);
    await uow.run((tx) => notifications.markRead(tx, me, 'all', now));
    expect(await uow.run((tx) => notifications.countUnread(tx, me))).toBe(0);
  });

  it('rolls back with the change that caused it (same transaction)', async () => {
    const me = await newUser('rollback');
    await expect(
      uow.run(async (tx) => {
        await notifications.createMany(tx, [note(me, 'Lost')]);
        throw new Error('the change failed');
      }),
    ).rejects.toThrow('the change failed');
    expect(await uow.run((tx) => notifications.countUnread(tx, me))).toBe(0);
  });
});

describe('DrizzleEventRepository.listOpenForUser', () => {
  it('returns open events the user is invited to, and only their own drafts', async () => {
    const host = await newUser('host');
    const guest = await newUser('guest');
    const outsider = await newUser('outsider');
    const group = Group.create({ id: ids.newId(), name: 'Crew', ownerId: host, now });
    group.addMember(guest, now);
    group.addMember(outsider, now);
    await uow.run((tx) => groups.create(tx, group));
    const make = async (title: string, inviteeIds: string[], publish: boolean) => {
      const event = Event.create({
        id: ids.newId(),
        groupId: group.id,
        hostId: host,
        title,
        timeZone: 'UTC',
        inviteeIds,
        dateOptions: [
          { id: ids.newId(), startsAt: new Date(now.getTime() + 86_400_000), endsAt: null },
        ],
        now,
      });
      if (publish) event.publish(now);
      await uow.run((tx) => events.create(tx, event));
      return event;
    };
    await make('Published', [guest], true);
    await make('Draft', [guest], false);
    const cancelled = await make('Cancelled', [guest], true);
    cancelled.cancel(now);
    await uow.run((tx) => events.save(tx, cancelled));

    const titles = async (userId: string) =>
      (await uow.run((tx) => events.listOpenForUser(tx, userId))).map((e) => e.title).sort();
    expect(await titles(host)).toEqual(['Draft', 'Published']);
    expect(await titles(guest)).toEqual(['Published']);
    expect(await titles(outsider)).toEqual([]);
  });
});
