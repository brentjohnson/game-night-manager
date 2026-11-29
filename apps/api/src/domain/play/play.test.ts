import { describe, expect, it } from 'vitest';
import { Play, type ParticipantInput } from './play.js';

const now = new Date('2026-11-28T20:00:00Z');
const log = (overrides: Partial<Parameters<typeof Play.log>[0]> = {}) =>
  Play.log({
    id: 'p1',
    groupId: 'g1',
    eventId: null,
    gameId: 'game',
    playedAt: now,
    recordedById: 'u1',
    participants: [{ userId: 'u1', score: 42, isWinner: true }, { guestName: '  Aunt   May ' }],
    now,
    ...overrides,
  });

describe('Play', () => {
  it('logs a play with members and guests, normalizing input', () => {
    const play = log({ notes: '  close game  ', durationMinutes: 90 });
    expect(play.participants).toEqual([
      { userId: 'u1', guestName: null, score: 42, position: null, isWinner: true },
      { userId: null, guestName: 'Aunt May', score: null, position: null, isWinner: false },
    ]);
    expect(play.notes).toBe('close game');
    expect(play.memberIds()).toEqual(['u1']);
    expect(play.version).toBe(1);
  });

  it.each<[ParticipantInput[], string]>([
    [[], 'PLAY_NEEDS_PLAYERS'],
    [Array.from({ length: 31 }, (_, i) => ({ guestName: `G${i}` })), 'TOO_MANY_PLAYERS'],
    [[{}], 'INVALID_PARTICIPANT'],
    [[{ userId: 'u1', guestName: 'x' }], 'INVALID_PARTICIPANT'],
    [[{ guestName: '   ' }], 'INVALID_GUEST_NAME'],
    [[{ userId: 'u1' }, { userId: 'u1' }], 'DUPLICATE_PARTICIPANT'],
    [[{ guestName: 'Kim' }, { guestName: 'kim' }], 'DUPLICATE_PARTICIPANT'],
    [[{ userId: 'u1', score: Number.NaN }], 'INVALID_SCORE'],
    [[{ userId: 'u1', position: 0 }], 'INVALID_POSITION'],
  ])('rejects participants %#', (participants, code) => {
    expect(() => log({ participants })).toThrow(expect.objectContaining({ code }));
  });

  it('rejects plays in the future, bad durations and long notes', () => {
    expect(() => log({ playedAt: new Date(now.getTime() + 3_600_000) })).toThrow(
      expect.objectContaining({ code: 'PLAYED_IN_FUTURE' }),
    );
    expect(log({ playedAt: new Date(now.getTime() + 60_000) }).playedAt).toBeDefined();
    expect(() => log({ durationMinutes: 0 })).toThrow(
      expect.objectContaining({ code: 'INVALID_DURATION' }),
    );
    expect(() => log({ notes: 'x'.repeat(2001) })).toThrow(
      expect.objectContaining({ code: 'INVALID_NOTES' }),
    );
  });

  it('edits only what is given, and clears with null', () => {
    const play = log({ notes: 'n', durationMinutes: 30 });
    const later = new Date(now.getTime() + 1000);
    play.edit({ notes: null, participants: [{ guestName: 'Kim', isWinner: true }] }, later);
    expect(play.notes).toBeNull();
    expect(play.durationMinutes).toBe(30);
    expect(play.participants.map((p) => p.guestName)).toEqual(['Kim']);
    expect(play.updatedAt).toEqual(later);
  });
});
