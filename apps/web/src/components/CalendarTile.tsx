/** The little calendar page next to an event: month, day, weekday, or "?" while polling. */
export function CalendarTile({
  startsAt,
  timeZone,
}: {
  startsAt: string | null;
  timeZone: string;
}) {
  if (!startsAt) {
    return (
      <div className="cal tbd" aria-hidden="true">
        <div className="m">Date</div>
        <div className="d">?</div>
        <div className="w">TBD</div>
      </div>
    );
  }
  const d = new Date(startsAt);
  const part = (opts: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString(undefined, { timeZone, ...opts });
  return (
    <div className="cal" aria-hidden="true">
      <div className="m">{part({ month: 'short' })}</div>
      <div className="d">{part({ day: 'numeric' })}</div>
      <div className="w">{part({ weekday: 'short' })}</div>
    </div>
  );
}
