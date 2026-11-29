import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Event } from '../../src/domain/event/event.js';
import { Game } from '../../src/domain/game/game.js';
import { Group } from '../../src/domain/group/group.js';
import { User } from '../../src/domain/user/user.js';
import { createDatabase, type Database } from '../../src/infrastructure/db/client.js';
import { games as gamesTable } from '../../src/infrastructure/db/schema.js';
import { DrizzleUnitOfWork } from '../../src/infrastructure/db/unit-of-work.js';
import { DrizzleEventRepository } from '../../src/infrastructure/repositories/drizzle-event-repository.js';
import { DrizzleGameRepository } from '../../src/infrastructure/repositories/drizzle-game-repository.js';
import { DrizzleGroupRepository } from '../../src/infrastructure/repositories/drizzle-group-repository.js';
import { DrizzleUserRepository } from '../../src/infrastructure/repositories/drizzle-user-repository.js';
import { uuidV7Generator as ids } from '../../src/infrastructure/system.js';

/** The game catalog and game selection persistence against a throwaway Postgres. */
let container: StartedPostgreSqlContainer;
let pool: pg.Pool;
let db: Database;
let uow: DrizzleUnitOfWork;
const users = new DrizzleUserRepository(ids);
const groups = new DrizzleGroupRepository();
const events = new DrizzleEventRepository();
const games = new DrizzleGameRepository();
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

async function bggGame(name: string) {
  const id = ids.newId();
  await db.insert(gamesTable).values({ id, name, bggId: Math.floor(Math.random() * 1e9) });
  return id;
}

async function customGame(name: string, createdById: string) {
  const game = Game.createCustom({ id: ids.newId(), name, createdById, now });
  await uow.run((tx) => games.create(tx, game));
  return game.id;
}

async function groupOf(ownerId: string, memberIds: string[]) {
  const group = Group.create({ id: ids.newId(), name: 'Crew', ownerId, now });
  memberIds.forEach((m) => group.addMember(m, now));
  await uow.run((tx) => groups.create(tx, group));
  return group;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('docker.io/library/postgres:18-alpine').start();
  const database = createDatabase(container.getConnectionUri());
  pool = database.pool;
  db = database.db;
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  uow = new DrizzleUnitOfWork(db);
});

afterAll(async () => {
  await pool?.end();
  await container?.stop();
});

describe('DrizzleGameRepository', () => {
  it('searches by name: exact, then prefix, then substring, escaping wildcards', async () => {
    const viewer = await newUser('viewer');
    const tag = `zq${Date.now()}`;
    await bggGame(`Pre ${tag} Later`);
    await bggGame(`${tag} Prefix`);
    await bggGame(tag);
    await bggGame('50% Off Sale');
    const search = (text: string) =>
      uow.run((tx) => games.search(tx, { text, viewerId: viewer, limit: 10 }));

    expect((await search(tag.toUpperCase())).map((g) => g.name)).toEqual([
      tag,
      `${tag} Prefix`,
      `Pre ${tag} Later`,
    ]);
    expect((await search('0%')).map((g) => g.name)).toEqual(['50% Off Sale']);
    expect(await search('_')).toEqual([]);
  });

  it('shows custom games only to their creator and people sharing a group with them', async () => {
    const maker = await newUser('maker');
    const friend = await newUser('friend');
    const stranger = await newUser('stranger');
    await groupOf(maker, [friend]);
    const id = await customGame(`Homebrew ${ids.newId()}`, maker);
    const visible = (viewer: string) =>
      uow.run(async (tx) => (await games.findVisible(tx, [id], viewer)).length);

    expect([await visible(maker), await visible(friend), await visible(stranger)]).toEqual([
      1, 1, 0,
    ]);
    const found = await uow.run((tx) =>
      games.search(tx, { text: 'homebrew', viewerId: stranger, limit: 50 }),
    );
    expect(found.map((g) => g.id)).not.toContain(id);
  });

  it('upserts BGG games by BGG ID, keeping the catalog ID and refreshing details', async () => {
    const bggId = 700_000 + Math.floor(Math.random() * 100_000);
    const fromBgg = (name: string, weight: number | null) =>
      Game.fromBgg({
        id: ids.newId(),
        bggId,
        name,
        year: 2020,
        minPlayers: 2,
        maxPlayers: 4,
        minPlaytime: 30,
        maxPlaytime: 60,
        weight,
        thumbnailUrl: 'https://example.com/t.jpg',
        imageUrl: null,
        now,
      });

    const [first] = await uow.run((tx) =>
      games.upsertBggGames(tx, [fromBgg('Old Name', null)], now),
    );
    const later = new Date(now.getTime() + 86_400_000);
    const [second] = await uow.run((tx) =>
      games.upsertBggGames(tx, [fromBgg('New Name', 2.5)], later),
    );
    expect(second!.id).toBe(first!.id);
    expect(second!.toProps()).toMatchObject({ name: 'New Name', weight: 2.5, isCustom: false });

    const found = await uow.run((tx) => games.findByBggIds(tx, [bggId, 1]));
    expect(found.map((g) => g.id)).toEqual([first!.id]);
    const [row] = await db.select().from(gamesTable).where(eq(gamesTable.bggId, bggId));
    expect(row!.metadataRefreshedAt).toEqual(later);
  });
});

describe('game selection persistence', () => {
  async function shortlistEvent(voterCount = 2) {
    const host = await newUser('host');
    const voters = await Promise.all(
      Array.from({ length: voterCount }, (_, i) => newUser(`v${i}`)),
    );
    const group = await groupOf(host, voters);
    const [a, b, c] = await Promise.all(['Azul', 'Brass', 'Cascadia'].map((n) => bggGame(n)));
    const event = Event.create({
      id: ids.newId(),
      groupId: group.id,
      hostId: host,
      timeZone: 'UTC',
      inviteeIds: voters,
      dateOptions: [
        { id: ids.newId(), startsAt: new Date(now.getTime() + 86_400_000), endsAt: null },
      ],
      gameSelection: { mode: 'host_list', liveResults: true },
      now,
    });
    [a, b, c].forEach((gameId, i) =>
      event.addCandidate(
        {
          id: ids.newId(),
          gameId: gameId!,
          addedById: host,
          createdAt: new Date(now.getTime() + i),
        },
        now,
      ),
    );
    event.publish(now);
    await uow.run((tx) => events.create(tx, event));
    return { event, voters, gameIds: [a!, b!, c!] };
  }

  const load = (id: string) => uow.run(async (tx) => (await events.findById(tx, id))!);

  it('round-trips settings, candidates, ballots and selected games', async () => {
    const { event, voters, gameIds } = await shortlistEvent();
    const [azul, brass] = event.gameSelection.candidates.map((c) => c.id);
    await uow.run(async (tx) => {
      const e = (await events.findById(tx, event.id, { forUpdate: true }))!;
      e.castApprovalBallot(voters[0]!, [azul!, brass!], now);
      await events.saveResponses(tx, e, voters[0]!);
      e.castApprovalBallot(voters[1]!, [], now);
      await events.saveResponses(tx, e, voters[1]!);
    });

    let loaded = await load(event.id);
    expect(loaded.version).toBe(0);
    const gs = loaded.gameSelection;
    expect([gs.mode, gs.voteMethod, gs.status, gs.liveResults]).toEqual([
      'host_list',
      'approval',
      'voting',
      true,
    ]);
    expect(gs.candidates.map((c) => c.gameId)).toEqual(gameIds);
    expect(gs.ballotOf(voters[0]!)?.approvedCandidateIds.sort()).toEqual([azul, brass].sort());
    expect(gs.ballotOf(voters[1]!)?.approvedCandidateIds).toEqual([]);

    // A host save rewrites the children, keeping ballots; removing a candidate drops its votes.
    loaded.removeCandidate(azul!, now);
    loaded.closeVoting(now);
    loaded.selectGames([gameIds[2]!, gameIds[1]!], now);
    await uow.run((tx) => events.save(tx, loaded));

    loaded = await load(event.id);
    expect(loaded.gameSelection.status).toBe('decided');
    expect(loaded.gameSelection.ballotOf(voters[0]!)?.approvedCandidateIds).toEqual([brass]);
    expect(loaded.gameSelection.ballots).toHaveLength(2);
    expect(loaded.gameSelection.selectedGameIds).toEqual([gameIds[2], gameIds[1]]);
  });

  it('serializes concurrent ballots through the row lock (none are lost)', async () => {
    const { event, voters } = await shortlistEvent(8);
    const first = event.gameSelection.candidates[0]!.id;
    await Promise.all(
      voters.map((voter) =>
        uow.run(async (tx) => {
          const e = (await events.findById(tx, event.id, { forUpdate: true }))!;
          e.castApprovalBallot(voter, [first], now);
          await events.saveResponses(tx, e, voter);
        }),
      ),
    );
    expect((await load(event.id)).gameSelection.ballots).toHaveLength(8);
  });
});
