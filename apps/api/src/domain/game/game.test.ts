import { describe, expect, it } from 'vitest';
import { DomainValidationError } from '../shared/errors.js';
import { Game } from './game.js';

const base = { id: 'g1', createdById: 'u1', now: new Date('2026-11-28T00:00:00Z') };

describe('Game.createCustom', () => {
  it('trims the name and marks the game custom', () => {
    const game = Game.createCustom({ ...base, name: '  Kitchen Table Quest ', minPlayers: 2 });
    expect(game.toProps()).toMatchObject({
      name: 'Kitchen Table Quest',
      bggId: null,
      isCustom: true,
      minPlayers: 2,
      maxPlayers: null,
      createdById: 'u1',
    });
  });

  it.each([
    [{ name: '  ' }, 'INVALID_GAME_NAME'],
    [{ name: 'x'.repeat(201) }, 'INVALID_GAME_NAME'],
    [{ name: 'X', minPlayers: 5, maxPlayers: 2 }, 'INVALID_PLAYER_COUNT'],
    [{ name: 'X', minPlaytime: 90, maxPlaytime: 30 }, 'INVALID_PLAYTIME'],
  ])('rejects %j', (input, code) => {
    expect(() => Game.createCustom({ ...base, ...input })).toThrow(
      expect.objectContaining({ code }) as DomainValidationError,
    );
  });
});

describe('Game.fromBgg', () => {
  const thing = {
    id: 'g2',
    bggId: 224517,
    name: ' Brass: Birmingham ',
    year: 2018,
    minPlayers: 2,
    maxPlayers: 4,
    minPlaytime: 60,
    maxPlaytime: 120,
    weight: 3.87,
    thumbnailUrl: 'https://example.com/t.jpg',
    imageUrl: null,
    now: base.now,
  };

  it('makes a catalog entry that nobody owns', () => {
    expect(Game.fromBgg(thing).toProps()).toMatchObject({
      bggId: 224517,
      name: 'Brass: Birmingham',
      isCustom: false,
      createdById: null,
      weight: 3.87,
    });
  });

  it('tidies odd upstream data instead of rejecting it', () => {
    const game = Game.fromBgg({
      ...thing,
      name: '   ',
      minPlayers: 6,
      maxPlayers: 3,
      weight: 0,
    }).toProps();
    expect(game).toMatchObject({
      name: 'BoardGameGeek #224517',
      minPlayers: 3,
      maxPlayers: 6,
      weight: null,
    });
    expect(Game.fromBgg({ ...thing, name: 'x'.repeat(300) }).name).toHaveLength(200);
  });
});
