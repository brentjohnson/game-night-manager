import { describe, expect, it } from 'vitest';
import { DomainRuleError, DomainValidationError } from '../shared/errors.js';
import { Event, type DateOption } from './event.js';

const now = new Date('2026-11-28T20:00:00Z');
const day = 86_400_000;
const at = (days: number) => new Date(now.getTime() + days * day);
const opt = (id: string, days: number, endsAfterHours?: number): DateOption => ({
  id,
  startsAt: at(days),
  endsAt: endsAfterHours ? new Date(at(days).getTime() + endsAfterHours * 3_600_000) : null,
});

const newEvent = (dateOptions: DateOption[] = [opt('d1', 6), opt('d2', 7), opt('d3', 8)]) =>
  Event.create({
    id: 'e1',
    groupId: 'g1',
    hostId: 'riley',
    timeZone: 'America/Chicago',
    inviteeIds: ['sam', 'priya'],
    dateOptions,
    now,
  });

const codeOf = (fn: () => void) => {
  try {
    fn();
  } catch (err) {
    return (err as DomainRuleError).code;
  }
  throw new Error('expected an error');
};

describe('Event.create', () => {
  it('starts as a draft with defaults, and always invites the host', () => {
    const event = newEvent();
    expect(event.status).toBe('draft');
    expect(event.title).toBe('Game Night');
    expect(event.invitees.map((i) => i.userId)).toEqual(['riley', 'sam', 'priya']);
    expect(event.invitees.every((i) => i.rsvp === 'pending')).toBe(true);
  });

  it('sorts date options by start time', () => {
    const event = newEvent([opt('late', 9), opt('early', 2)]);
    expect(event.dateOptions.map((o) => o.id)).toEqual(['early', 'late']);
  });

  it.each([
    ['a past date', [opt('d', -1)], 'DATE_OPTION_IN_PAST'],
    [
      'an end before the start',
      [{ id: 'd', startsAt: at(2), endsAt: at(1) }],
      'INVALID_DATE_OPTION',
    ],
    ['two options at the same time', [opt('a', 2), opt('b', 2)], 'DUPLICATE_DATE_OPTION'],
    [
      'more than 10 options',
      Array.from({ length: 11 }, (_, i) => opt(`d${i}`, i + 1)),
      'TOO_MANY_DATE_OPTIONS',
    ],
  ])('rejects %s', (_label, options, code) => {
    expect(() => newEvent(options)).toThrow(DomainValidationError);
    expect(codeOf(() => newEvent(options))).toBe(code);
  });

  it('rejects an unknown time zone', () => {
    expect(() =>
      Event.create({
        id: 'e',
        groupId: 'g',
        hostId: 'h',
        timeZone: 'Mars/Base',
        inviteeIds: [],
        dateOptions: [],
        now,
      }),
    ).toThrow(DomainValidationError);
  });
});

describe('publishing', () => {
  it('opens the date poll with two or more options', () => {
    const event = newEvent();
    event.publish(now);
    expect(event.status).toBe('date_polling');
    expect(event.confirmedDate).toBeNull();
  });

  it('skips the poll with a single option', () => {
    const event = newEvent([opt('only', 3)]);
    event.publish(now);
    expect(event.status).toBe('scheduled');
    expect(event.confirmedDate?.id).toBe('only');
  });

  it('needs a date and can only happen once', () => {
    expect(codeOf(() => newEvent([]).publish(now))).toBe('NO_DATE_OPTIONS');
    const event = newEvent();
    event.publish(now);
    expect(codeOf(() => event.publish(now))).toBe('EVENT_NOT_DRAFT');
  });
});

describe('the date poll (BR-4)', () => {
  const polling = () => {
    const event = newEvent();
    event.publish(now);
    return event;
  };

  it('records and replaces an invitee’s answers', () => {
    const event = polling();
    event.setAvailability('sam', [{ dateOptionId: 'd1', availability: 'yes' }], now);
    event.setAvailability(
      'sam',
      [
        { dateOptionId: 'd2', availability: 'no' },
        { dateOptionId: 'd3', availability: 'if_needed' },
      ],
      now,
    );
    expect(event.answersOf('sam').map((a) => a.dateOptionId)).toEqual(['d2', 'd3']);
    expect(event.hasAnsweredAllDates('sam')).toBe(false);
  });

  it('counts invitees who answered every date', () => {
    const event = polling();
    const all = ['d1', 'd2', 'd3'].map((id) => ({
      dateOptionId: id,
      availability: 'yes' as const,
    }));
    event.setAvailability('sam', all, now);
    expect(event.respondedCount).toBe(1);
  });

  it('rejects answers for unknown or repeated dates', () => {
    const event = polling();
    expect(
      codeOf(() =>
        event.setAvailability('sam', [{ dateOptionId: 'nope', availability: 'yes' }], now),
      ),
    ).toBe('UNKNOWN_DATE_OPTION');
    expect(
      codeOf(() =>
        event.setAvailability(
          'sam',
          [
            { dateOptionId: 'd1', availability: 'yes' },
            { dateOptionId: 'd1', availability: 'no' },
          ],
          now,
        ),
      ),
    ).toBe('DUPLICATE_ANSWER');
  });

  it('is closed before publishing and after confirming', () => {
    expect(codeOf(() => newEvent().setAvailability('sam', [], now))).toBe('AVAILABILITY_CLOSED');
    const event = polling();
    event.confirmDate('d1', now);
    expect(codeOf(() => event.setAvailability('sam', [], now))).toBe('AVAILABILITY_CLOSED');
  });

  it('drops answers when a date is withdrawn, but keeps at least one date', () => {
    const event = polling();
    event.setAvailability('sam', [{ dateOptionId: 'd1', availability: 'yes' }], now);
    event.removeDateOption('d1', now);
    expect(event.answersOf('sam')).toEqual([]);
    event.removeDateOption('d2', now);
    expect(codeOf(() => event.removeDateOption('d3', now))).toBe('LAST_DATE_OPTION');
  });
});

describe('confirming a date', () => {
  it('schedules the event and pre-fills RSVPs from availability', () => {
    const event = newEvent();
    event.publish(now);
    event.setAvailability('riley', [{ dateOptionId: 'd2', availability: 'yes' }], now);
    event.setAvailability('sam', [{ dateOptionId: 'd2', availability: 'if_needed' }], now);
    event.setAvailability('priya', [{ dateOptionId: 'd1', availability: 'no' }], now);
    event.confirmDate('d2', now);
    expect(event.status).toBe('scheduled');
    expect(event.confirmedDate?.id).toBe('d2');
    expect(event.invitees.map((i) => [i.userId, i.rsvp])).toEqual([
      ['riley', 'going'],
      ['sam', 'maybe'],
      ['priya', 'pending'],
    ]);
  });

  it('freezes the dates afterwards', () => {
    const event = newEvent();
    event.publish(now);
    event.confirmDate('d1', now);
    expect(codeOf(() => event.addDateOption(opt('d9', 9), now))).toBe('DATE_ALREADY_CONFIRMED');
    expect(codeOf(() => event.confirmDate('d2', now))).toBe('EVENT_NOT_POLLING');
  });
});

describe('RSVPs (BR-4)', () => {
  const scheduled = () => {
    const event = newEvent([opt('only', 3)]);
    event.publish(now);
    return event;
  };

  it('are editable until the event starts', () => {
    const event = scheduled();
    event.setRsvp('sam', 'going', now);
    event.setRsvp('sam', 'declined', at(2));
    expect(event.rsvpOf('sam')).toBe('declined');
    expect(codeOf(() => event.setRsvp('sam', 'going', at(3)))).toBe('RSVP_CLOSED');
  });

  it('are closed while the date is still being polled', () => {
    const event = newEvent();
    event.publish(now);
    expect(codeOf(() => event.setRsvp('sam', 'going', now))).toBe('RSVP_CLOSED');
  });
});

describe('invitees', () => {
  it('keeps the host and drops removed invitees’ answers', () => {
    const event = newEvent();
    event.publish(now);
    event.setAvailability('sam', [{ dateOptionId: 'd1', availability: 'yes' }], now);
    event.setInvitees(['priya', 'jordan'], now);
    expect(event.invitees.map((i) => i.userId)).toEqual(['riley', 'priya', 'jordan']);
    expect(event.answersOf('sam')).toEqual([]);
  });

  it('removes a departing member (BR-5) but never the host', () => {
    const event = newEvent();
    event.removeInvitee('sam', now);
    expect(event.isInvitee('sam')).toBe(false);
    expect(codeOf(() => event.removeInvitee('riley', now))).toBe('HOST_MUST_STAY_INVITED');
  });
});

describe('ending', () => {
  it('completes only once started', () => {
    const event = newEvent([opt('only', 3)]);
    event.publish(now);
    expect(codeOf(() => event.complete(now))).toBe('EVENT_NOT_STARTED');
    event.complete(at(3));
    expect(event.status).toBe('completed');
    expect(codeOf(() => event.cancel(at(4)))).toBe('EVENT_CLOSED');
  });

  it('can be cancelled from draft, polling or scheduled, and then is frozen', () => {
    const event = newEvent();
    event.cancel(now);
    expect(event.status).toBe('cancelled');
    expect(codeOf(() => event.edit({ title: 'x' }, now))).toBe('EVENT_CLOSED');
    expect(codeOf(() => event.complete(now))).toBe('EVENT_NOT_SCHEDULED');
  });
});
