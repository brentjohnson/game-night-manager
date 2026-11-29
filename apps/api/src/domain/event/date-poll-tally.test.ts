import { describe, expect, it } from 'vitest';
import { tallyDatePoll } from './date-poll-tally.js';
import { Event, type Availability } from './event.js';

const now = new Date('2026-11-28T20:00:00Z');
const at = (days: number) => new Date(now.getTime() + days * 86_400_000);

function poll(answers: Record<string, Partial<Record<'d1' | 'd2' | 'd3', Availability>>>) {
  const event = Event.create({
    id: 'e1',
    groupId: 'g1',
    hostId: 'a',
    timeZone: 'UTC',
    inviteeIds: ['b', 'c', 'd'],
    dateOptions: [
      { id: 'd3', startsAt: at(8), endsAt: null },
      { id: 'd1', startsAt: at(6), endsAt: null },
      { id: 'd2', startsAt: at(7), endsAt: null },
    ],
    now,
  });
  event.publish(now);
  for (const [user, byOption] of Object.entries(answers)) {
    event.setAvailability(
      user,
      Object.entries(byOption).map(([dateOptionId, availability]) => ({
        dateOptionId,
        availability: availability!,
      })),
      now,
    );
  }
  return tallyDatePoll(event);
}

describe('tallyDatePoll', () => {
  it('counts answers per option, earliest first', () => {
    const tally = poll({ a: { d1: 'yes', d2: 'no' }, b: { d1: 'if_needed' } });
    expect(
      tally.options.map((o) => [o.dateOption.id, o.yes, o.ifNeeded, o.no, o.noResponse]),
    ).toEqual([
      ['d1', 1, 1, 0, 2],
      ['d2', 0, 0, 1, 3],
      ['d3', 0, 0, 0, 4],
    ]);
  });

  it('suggests the most yes', () => {
    expect(poll({ a: { d2: 'yes' }, b: { d2: 'yes', d1: 'yes' } }).bestDateOptionId).toBe('d2');
  });

  it('breaks ties by fewest no, then most if-needed, then earliest', () => {
    expect(poll({ a: { d1: 'yes', d2: 'yes' }, b: { d1: 'no' } }).bestDateOptionId).toBe('d2');
    expect(poll({ a: { d1: 'yes', d3: 'yes' }, b: { d3: 'if_needed' } }).bestDateOptionId).toBe(
      'd3',
    );
    expect(poll({}).bestDateOptionId).toBe('d1');
  });
});
