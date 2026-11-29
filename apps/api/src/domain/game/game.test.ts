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
