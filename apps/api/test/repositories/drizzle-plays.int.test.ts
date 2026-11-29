import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Game } from '../../src/domain/game/game.js';
import { Group } from '../../src/domain/group/group.js';
import { Play, type ParticipantInput } from '../../src/domain/play/play.js';
import { User } from '../../src/domain/user/user.js';
import { createDatabase } from '../../src/infrastructure/db/client.js';
import { asDbTx, DrizzleUnitOfWork } from '../../src/infrastructure/db/unit-of-work.js';
import { DrizzleGameRepository } from '../../src/infrastructure/repositories/drizzle-game-repository.js';
import { DrizzleGroupRepository } from '../../src/infrastructure/repositories/drizzle-group-repository.js';
import { DrizzlePlayRepository } from '../../src/infrastructure/repositories/drizzle-play-repository.js';
import { DrizzleUserRepository } from '../../src/infrastructure/repositories/drizzle-user-repository.js';
import { uuidV7Generator as ids } from '../../src/infrastructure/system.js';

let container: StartedPostgreSqlContainer;
let pool: pg.Pool;
let uow: DrizzleUnitOfWork;
const users = new DrizzleUserRepository(ids);
const groups = new DrizzleGroupRepository();
const games = new DrizzleGameRepository();
const plays = new DrizzlePlayRepository();
const now = new Date('2026-11-28T20:00:00Z');

let me: string;
let groupId: string;
let gameId: string;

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

const newPlay = (playedAt: Date, participants: ParticipantInput[] = [{ userId: me }]) =>
  Play.log({
    id: ids.newId(),
    groupId,
    eventId: null,
    gameId,
    playedAt,
    participants,
    recordedById: me,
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
  me = await newUser('me');
  const group = Group.create({ id: ids.newId(), name: 'Crew', ownerId: me, now });
  groupId = group.id;
  await uow.run((tx) => groups.create(tx, group));
  const game = Game.createCustom({ id: ids.newId(), name: 'Azul', createdById: me, now });
  gameId = game.id;
  await uow.run((tx) => games.create(tx, game));
});

afterAll(async () => {
  await pool?.end();
  await container?.stop();
});

describe('DrizzlePlayRepository', () => {
  it('round-trips participants in order, with decimal scores', async () => {
    const play = newPlay(now, [
      { guestName: 'Aunt May', score: 12.25, position: 2 },
      { userId: me, score: -3, position: 1, isWinner: true },
    ]);
    await uow.run((tx) => plays.create(tx, play));
    const loaded = await uow.run((tx) => plays.findById(tx, play.id));
    expect(loaded!.participants).toEqual([
      { userId: null, guestName: 'Aunt May', score: 12.25, position: 2, isWinner: false },
      { userId: me, guestName: null, score: -3, position: 1, isWinner: true },
    ]);
    expect(loaded!.version).toBe(1);
  });

  it('saves edits, replacing participants and bumping the version', async () => {
    const play = newPlay(now);
    await uow.run((tx) => plays.create(tx, play));
    await uow.run(async (tx) => {
      const locked = (await plays.findById(tx, play.id, { forUpdate: true }))!;
      locked.edit({ notes: 'edited', participants: [{ guestName: 'Kim' }] }, now);
      await plays.save(tx, locked);
      expect(locked.version).toBe(2);
    });
    const loaded = await uow.run((tx) => plays.findById(tx, play.id));
    expect(loaded!.notes).toBe('edited');
    expect(loaded!.participants.map((p) => p.guestName)).toEqual(['Kim']);
    expect(loaded!.version).toBe(2);
  });

  it('pages by played time then ID, including ties', async () => {
    const other = Group.create({ id: ids.newId(), name: 'Paging', ownerId: me, now });
    await uow.run((tx) => groups.create(tx, other));
    const t = (h: number) => new Date(now.getTime() - h * 3_600_000);
    const made = [t(5), t(1), t(1), t(3)].map((when) => ({
      ...newPlay(when).toProps(),
      groupId: other.id,
    }));
    for (const props of made) await uow.run((tx) => plays.create(tx, Play.rehydrate(props)));

    const pageOf = (afterId?: string) =>
      uow.run((tx) => plays.listForGroup(tx, other.id, { limit: 2, afterId }));
    const first = await pageOf();
    const second = await pageOf(first[1]!.id);
    const order = [...first, ...second].map((p) => p.id);
    // The two t(1) plays come first, higher ID first, then t(3), then t(5).
    const [a, b] = [made[1]!.id, made[2]!.id].sort().reverse();
    expect(order).toEqual([a, b, made[3]!.id, made[0]!.id]);
  });

  it('enforces member-or-guest and one entry per member in the database', async () => {
    const play = newPlay(now);
    await uow.run((tx) => plays.create(tx, play));
    await expect(
      uow.run((tx) =>
        asDbTx(tx).execute(
          sql`insert into play_participants (play_id, seat) values (${play.id}, 9)`,
        ),
      ),
    ).rejects.toThrow();
    await expect(
      uow.run((tx) =>
        asDbTx(tx).execute(
          sql`insert into play_participants (play_id, seat, user_id) values (${play.id}, 9, ${me})`,
        ),
      ),
    ).rejects.toThrow();
  });

  it('lists the latest plays across the given groups only', async () => {
    const make = async (name: string) => {
      const g = Group.create({ id: ids.newId(), name, ownerId: me, now });
      await uow.run((tx) => groups.create(tx, g));
      return g.id;
    };
    const [a, b, c] = [await make('A'), await make('B'), await make('C')];
    const at = (h: number) => new Date(now.getTime() - h * 3_600_000);
    const put = async (gId: string, h: number) => {
      const play = Play.rehydrate({ ...newPlay(at(h)).toProps(), groupId: gId });
      await uow.run((tx) => plays.create(tx, play));
      return play.id;
    };
    const a3 = await put(a, 3);
    const b1 = await put(b, 1);
    await put(c, 0); // not asked for
    await put(a, 9);

    const recent = await uow.run((tx) => plays.listRecentForGroups(tx, [a, b], 2));
    expect(recent.map((p) => p.id)).toEqual([b1, a3]);
    expect(recent[0]!.participants).toHaveLength(1);
    expect(await uow.run((tx) => plays.listRecentForGroups(tx, [], 5))).toEqual([]);
  });

  it('deletes a play with its participants', async () => {
    const play = newPlay(now);
    await uow.run((tx) => plays.create(tx, play));
    await uow.run((tx) => plays.delete(tx, play.id));
    expect(await uow.run((tx) => plays.findById(tx, play.id))).toBeNull();
    const { rows } = await pool.query(
      'select count(*)::int as n from play_participants where play_id = $1',
      [play.id],
    );
    expect(rows[0].n).toBe(0);
  });
});
