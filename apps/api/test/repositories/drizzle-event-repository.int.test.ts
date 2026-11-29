import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StaleEventError } from '../../src/application/ports/event-repository.js';
import { Event } from '../../src/domain/event/event.js';
import { Group } from '../../src/domain/group/group.js';
import { User } from '../../src/domain/user/user.js';
import { createDatabase } from '../../src/infrastructure/db/client.js';
import { DrizzleUnitOfWork } from '../../src/infrastructure/db/unit-of-work.js';
import { DrizzleEventRepository } from '../../src/infrastructure/repositories/drizzle-event-repository.js';
import { DrizzleGroupRepository } from '../../src/infrastructure/repositories/drizzle-group-repository.js';
import { DrizzleUserRepository } from '../../src/infrastructure/repositories/drizzle-user-repository.js';
import { uuidV7Generator as ids } from '../../src/infrastructure/system.js';

/** Real migrations and the event repository against a throwaway Postgres (`pnpm test:int`). */
let container: StartedPostgreSqlContainer;
let pool: pg.Pool;
let uow: DrizzleUnitOfWork;
const users = new DrizzleUserRepository(ids);
const groups = new DrizzleGroupRepository();
const events = new DrizzleEventRepository();
const now = new Date('2026-11-28T20:00:00Z');
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000);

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

/** A group with a host and members, plus a published 3-date poll. */
async function setup(memberCount = 2) {
  const host = await newUser('host');
  const members = await Promise.all(
    Array.from({ length: memberCount }, (_, i) => newUser(`m${i}`)),
  );
  const group = Group.create({ id: ids.newId(), name: 'Crew', ownerId: host, now });
  members.forEach((m) => group.addMember(m, now));
  await uow.run((tx) => groups.create(tx, group));
  const event = Event.create({
    id: ids.newId(),
    groupId: group.id,
    hostId: host,
    timeZone: 'America/Chicago',
    inviteeIds: members,
    dateOptions: [6, 7, 8].map((d) => ({ id: ids.newId(), startsAt: inDays(d), endsAt: null })),
    now,
  });
  await uow.run((tx) => events.create(tx, event));
  return { host, members, group, event };
}

const load = (id: string) => uow.run((tx) => events.findById(tx, id));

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

describe('DrizzleEventRepository', () => {
  it('round-trips an event with its children', async () => {
    const { event, members } = await setup();
    const loaded = (await load(event.id))!;
    expect(loaded.status).toBe('draft');
    expect(loaded.timeZone).toBe('America/Chicago');
    expect(loaded.dateOptions.map((o) => o.startsAt)).toEqual([inDays(6), inDays(7), inDays(8)]);
    expect(loaded.invitees.map((i) => i.userId).sort()).toEqual([event.hostId, ...members].sort());
  });

  it('saves host changes, bumps the version, and rejects stale copies', async () => {
    const { event } = await setup();
    const a = (await load(event.id))!;
    const b = (await load(event.id))!;
    a.publish(now);
    a.removeDateOption(a.dateOptions[0]!.id, now);
    await uow.run((tx) => events.save(tx, a));
    expect(a.version).toBe(1);

    const loaded = (await load(event.id))!;
    expect(loaded.status).toBe('date_polling');
    expect(loaded.dateOptions).toHaveLength(2);

    b.edit({ title: 'Stale' }, now);
    await expect(uow.run((tx) => events.save(tx, b))).rejects.toBeInstanceOf(StaleEventError);
  });

  it('saves one invitee’s answers without touching the version or other answers', async () => {
    const { event, members } = await setup();
    event.publish(now);
    await uow.run((tx) => events.save(tx, event));
    const [d1, d2] = event.dateOptions.map((o) => o.id);

    for (const [user, value] of [
      [members[0]!, 'yes'],
      [members[1]!, 'no'],
    ] as const) {
      await uow.run(async (tx) => {
        const e = (await events.findById(tx, event.id, { forUpdate: true }))!;
        e.setAvailability(user, [{ dateOptionId: d1!, availability: value }], now);
        await events.saveResponses(tx, e, user);
      });
    }
    const loaded = (await load(event.id))!;
    expect(loaded.version).toBe(1);
    expect(loaded.answersOf(members[0]!).map((a) => a.availability)).toEqual(['yes']);
    expect(loaded.answersOf(members[1]!).map((a) => a.availability)).toEqual(['no']);

    // Withdrawing a date (a host save) deletes its answers.
    loaded.removeDateOption(d1!, now);
    loaded.setInvitees(members, now);
    await uow.run((tx) => events.save(tx, loaded));
    expect((await load(event.id))!.availability).toEqual([]);
    expect(d2).toBeDefined();
  });

  it('serializes concurrent poll answers through the row lock (none are lost)', async () => {
    const { event, members } = await setup(8);
    event.publish(now);
    await uow.run((tx) => events.save(tx, event));
    const d1 = event.dateOptions[0]!.id;

    await Promise.all(
      members.map((user) =>
        uow.run(async (tx) => {
          const e = (await events.findById(tx, event.id, { forUpdate: true }))!;
          e.setAvailability(user, [{ dateOptionId: d1, availability: 'yes' }], now);
          await events.saveResponses(tx, e, user);
        }),
      ),
    );
    expect((await load(event.id))!.availability).toHaveLength(8);
  });

  it('persists confirmation and RSVPs', async () => {
    const { event, members } = await setup();
    event.publish(now);
    event.setAvailability(
      members[0]!,
      [{ dateOptionId: event.dateOptions[1]!.id, availability: 'if_needed' }],
      now,
    );
    event.confirmDate(event.dateOptions[1]!.id, now);
    await uow.run((tx) => events.save(tx, event));
    const loaded = (await load(event.id))!;
    expect(loaded.confirmedDate?.startsAt).toEqual(inDays(7));
    expect(loaded.rsvpOf(members[0]!)).toBe('maybe');

    loaded.setRsvp(members[1]!, 'going', now);
    await uow.run((tx) => events.saveResponses(tx, loaded, members[1]!));
    expect((await load(event.id))!.rsvpOf(members[1]!)).toBe('going');
  });

  it('lists by scope, hiding other people’s drafts, and finds open events', async () => {
    const { event, group, members } = await setup();
    const list = (viewerId: string, scope: 'upcoming' | 'past') =>
      uow.run((tx) => events.listForGroup(tx, group.id, { viewerId, scope, limit: 10 }));
    expect((await list(event.hostId, 'upcoming')).map((e) => e.id)).toEqual([event.id]);
    expect(await list(members[0]!, 'upcoming')).toEqual([]);

    event.cancel(now);
    await uow.run((tx) => events.save(tx, event));
    expect((await list(members[0]!, 'past')).map((e) => e.id)).toEqual([event.id]);
    expect(await uow.run((tx) => events.listOpenForGroup(tx, group.id))).toEqual([]);
  });

  it('deletes an event and its children', async () => {
    const { event } = await setup();
    await uow.run((tx) => events.delete(tx, event.id));
    expect(await load(event.id)).toBeNull();
  });
});
