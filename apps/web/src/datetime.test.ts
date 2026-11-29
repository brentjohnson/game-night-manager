import { describe, expect, it } from 'vitest';
import { isoToZonedInput, zonedInputToIso } from './datetime';

describe('zoned datetime-local conversion', () => {
  it.each([
    ['2026-12-04T19:00', 'America/Chicago', '2026-12-05T01:00:00.000Z'],
    ['2026-07-04T19:00', 'America/Chicago', '2026-07-05T00:00:00.000Z'], // daylight time
    ['2026-12-04T19:00', 'UTC', '2026-12-04T19:00:00.000Z'],
    ['2026-12-04T19:30', 'Asia/Kolkata', '2026-12-04T14:00:00.000Z'],
    ['2027-03-14T03:30', 'America/New_York', '2027-03-14T07:30:00.000Z'], // just after spring-forward
  ])('%s in %s is %s', (local, tz, iso) => {
    expect(zonedInputToIso(local, tz)).toBe(iso);
  });

  it('round-trips', () => {
    for (const tz of ['America/Chicago', 'Europe/Berlin', 'Australia/Sydney', 'UTC']) {
      expect(isoToZonedInput(zonedInputToIso('2026-12-04T19:00', tz), tz)).toBe('2026-12-04T19:00');
    }
  });

  it('rejects malformed input', () => {
    expect(() => zonedInputToIso('tomorrow', 'UTC')).toThrow();
  });
});
