/**
 * Wall-clock times in a named IANA time zone, without a date library.
 * `<input type="datetime-local">` speaks "YYYY-MM-DDTHH:mm" with no zone; events say which
 * zone that wall time is in, and the API speaks UTC instants (BR-11).
 */

/** How far the zone's wall clock is ahead of UTC at a given instant, in ms. */
function offsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return wall - Math.floor(instant / 1000) * 1000;
}

/** "2026-12-04T19:00" in `timeZone` → ISO instant in UTC. */
export function zonedInputToIso(local: string, timeZone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match) throw new Error(`Not a datetime-local value: ${local}`);
  const [, y, mo, d, h, mi] = match.map(Number) as [number, number, number, number, number, number];
  const asIfUtc = Date.UTC(y, mo - 1, d, h, mi);
  // Two passes settle the offset correctly around DST changes.
  let utc = asIfUtc - offsetMs(asIfUtc, timeZone);
  utc = asIfUtc - offsetMs(utc, timeZone);
  return new Date(utc).toISOString();
}

/** ISO instant → "YYYY-MM-DDTHH:mm" wall time in `timeZone`. */
export function isoToZonedInput(iso: string, timeZone: string): string {
  const instant = Date.parse(iso);
  const wall = new Date(instant + offsetMs(instant, timeZone));
  return wall.toISOString().slice(0, 16);
}

/** "Fri, Dec 4" */
export function formatDay(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/** "7:00 PM" */
export function formatTime(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "Fri, Dec 4 · 7:00 PM", or with an end: "Fri, Dec 4 · 7:00 PM – 11:00 PM" */
export function formatWhen(startsAt: string, endsAt: string | null, timeZone: string): string {
  const start = `${formatDay(startsAt, timeZone)} · ${formatTime(startsAt, timeZone)}`;
  return endsAt ? `${start} – ${formatTime(endsAt, timeZone)}` : start;
}
